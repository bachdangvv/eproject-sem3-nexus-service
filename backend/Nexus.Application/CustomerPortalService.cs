using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Nexus.Domain;

namespace Nexus.Application;

public sealed record CustomerProfileView(
    int Id,
    string Code,
    string Name,
    string Phone,
    string Address,
    string CityCode,
    string? TaxId,
    string? Email,
    string? ContactPerson,
    string? CustomerType,
    string Status,
    string Username,
    bool Active);

/// <summary>Application service implementing owner-scoped Customer Portal self-service operations.</summary>
public sealed class CustomerPortalService(
    ICustomerPortalStore portal,
    ICatalogStore catalog,
    IOperationsStore operations,
    BillingService billing,
    OperationsService operationsService,
    IPasswordService passwords,
    IBillingStore? billingStore = null,
    IPayPalGateway? payPalGateway = null)
{
    private static readonly Regex PayPalOrderIdPattern = new("^[A-Za-z0-9-]{9,57}$", RegexOptions.Compiled);

    private IBillingStore Bills => billingStore ?? (operations as IBillingStore)
        ?? throw new InvalidOperationException("IBillingStore is required for PayPal checkout operations.");
    /// <summary>Changes the authenticated customer's portal password after verifying current credentials and rotating the security stamp.</summary>
    public async Task<AuthenticatedEmployee> ChangePasswordAsync(int actorId, ChangeCustomerPasswordInput input)
    {
        var (employee, _) = await RequireCustomerActorAsync(actorId, allowSuspendedForRead: false, tracking: true);

        if (string.IsNullOrWhiteSpace(input.NewPassword))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "New password cannot be blank.");

        if (input.NewPassword.Length is < 12 or > 128)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "New password must be 12 to 128 characters.");

        if (!passwords.Verify(employee, input.CurrentPassword))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Current password is incorrect.");

        if (string.Equals(input.NewPassword, input.CurrentPassword, StringComparison.Ordinal))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "New password must be different from your current password.");

        employee.PasswordHash = passwords.Hash(employee, input.NewPassword);
        employee.PasswordChangedByUser = true;
        employee.SecurityStamp = Guid.NewGuid().ToString("N");
        await portal.SaveChangesAsync();
        return new AuthenticatedEmployee(StaffService.ToView(employee), employee.SecurityStamp);
    }

    public async Task<CustomerProfileView> ProfileAsync(int actorId)
    {
        var (employee, customer) = await RequireCustomerActorAsync(actorId, allowSuspendedForRead: true);
        return ToProfileView(customer, employee);
    }

    public async Task<CustomerProfileView> UpdateProfileAsync(int actorId, CustomerProfileInput input)
    {
        var (employee, customer) = await RequireCustomerActorAsync(actorId, allowSuspendedForRead: false, tracking: true);

        var name = input.Name.Trim();
        if (string.IsNullOrWhiteSpace(name))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Name is required.");

        var address = input.Address.Trim();
        if (string.IsNullOrWhiteSpace(address))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Address is required.");

        if (!await catalog.CityExistsAsync(input.CityCode))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Select an existing city.");

        var phone = input.Phone.Trim();
        // CustomerType is read-only on self-service profile updates; preserve existing DB classification.
        var existingCustomerType = string.IsNullOrWhiteSpace(customer.CustomerType)
            ? null
            : OperationsService.TryCanonicalizeCustomerType(customer.CustomerType) ?? customer.CustomerType.Trim();
        await OperationsService.EnsureIndividualPhoneUniqueAsync(operations, phone, existingCustomerType, excludeCustomerId: customer.Id);

        customer.Name = name;
        customer.SearchName = name.ToUpperInvariant();
        customer.Phone = phone;
        customer.Address = address;
        customer.CityCode = input.CityCode;
        customer.TaxId = TrimOptional(input.TaxId);
        customer.Email = TrimOptional(input.Email);
        customer.ContactPerson = TrimOptional(input.ContactPerson);
        if (existingCustomerType != customer.CustomerType)
            customer.CustomerType = existingCustomerType;
        employee.DisplayName = name.Length > 100 ? name[..100] : name;

        try
        {
            await portal.SaveChangesAsync();
        }
        catch (StoreWriteException error) when (!error.ConcurrentChange)
        {
            if (string.Equals(existingCustomerType, "Individual", StringComparison.OrdinalIgnoreCase) &&
                await operations.IndividualPhoneExistsAsync(phone, excludeCustomerId: customer.Id))
            {
                throw OperationsService.DuplicateIndividualPhoneException(phone);
            }
            throw;
        }
        return ToProfileView(customer, employee);
    }

    public async Task<IReadOnlyList<OrderView>> OrdersAsync(int actorId)
    {
        var (_, customer) = await RequireCustomerActorAsync(actorId, allowSuspendedForRead: true);
        return (await portal.ListCustomerOrdersAsync(customer.Id)).Select(OperationsService.ToView).ToArray();
    }

    public async Task<OrderDetailView> OrderDetailAsync(int actorId, string code)
    {
        var (_, customer) = await RequireCustomerActorAsync(actorId, allowSuspendedForRead: true);
        var number = OrderNumber.Parse(code) ?? throw new UseCaseException(UseCaseFailure.NotFound);
        var order = await portal.FindCustomerOrderAsync(customer.Id, number)
            ?? throw new UseCaseException(UseCaseFailure.NotFound);

        var history = await operations.ReadHistoryAsync(order.Id);
        var feedback = await operations.ReadFeedbackAsync(order.Id);
        return new OrderDetailView(
            OperationsService.ToView(order),
            history.Select(entry => new OrderHistoryView(
                entry.Status.ToString(),
                OperationsService.AsUtc(entry.At),
                entry.Actor.Username,
                entry.Note,
                entry.DistanceOk,
                entry.ServerAvailable,
                entry.LandlineFeasible)).ToArray(),
            feedback.Select(entry => new FeedbackView(
                entry.Rating,
                entry.Comment,
                OperationsService.AsUtc(entry.CreatedAt))).ToArray());
    }

    public async Task<CreatedFeedback> RecordFeedbackAsync(int actorId, string code, FeedbackInput input)
    {
        var (employee, customer) = await RequireCustomerActorAsync(actorId, allowSuspendedForRead: false);
        if (string.IsNullOrWhiteSpace(input.Comment))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Feedback comment is required.");

        var number = OrderNumber.Parse(code) ?? throw new UseCaseException(UseCaseFailure.NotFound);
        var order = await portal.FindCustomerOrderAsync(customer.Id, number)
            ?? throw new UseCaseException(UseCaseFailure.NotFound);

        var feedback = order.RecordFeedback(input.Rating, input.Comment, employee.Id);
        if ((await operations.ReadFeedbackAsync(order.Id)).Count > 0)
            throw new UseCaseException(UseCaseFailure.Conflict, "Feedback has already been submitted for this order.");

        portal.Add(feedback);
        await portal.SaveChangesAsync();
        return new CreatedFeedback(feedback.Id, feedback.Rating, feedback.Comment, OperationsService.AsUtc(feedback.CreatedAt));
    }

    public async Task<IReadOnlyList<ConnectionLifecycleView>> ConnectionsAsync(int actorId)
    {
        var (_, customer) = await RequireCustomerActorAsync(actorId, allowSuspendedForRead: true);
        return (await portal.ListCustomerConnectionsAsync(customer.Id))
            .Select(OperationsService.ToLifecycleView)
            .ToArray();
    }

    public async Task<IReadOnlyList<BillingView>> BillingAsync(int actorId)
    {
        var (_, customer) = await RequireCustomerActorAsync(actorId, allowSuspendedForRead: true);
        var orders = await portal.ListCustomerBillingOrdersAsync(customer.Id);
        return orders.Select(order =>
        {
            var invoicesDesc = order.Connection?.Invoices.OrderByDescending(i => i.Id).ToList();
            var latest = invoicesDesc?.FirstOrDefault();
            return BillingService.ToView(order, latest, invoicesDesc);
        }).ToArray();
    }

    public async Task<BillingView> PayOnlineAsync(int actorId, string accountId, CustomerPaymentInput? input)
    {
        if (payPalGateway is { IsConfigured: true })
            throw new UseCaseException(
                UseCaseFailure.Conflict,
                "Direct online settlement is disabled while PayPal checkout is configured. Complete payment through PayPal.");

        var (employee, customer) = await RequireCustomerActorAsync(actorId, allowSuspendedForRead: false);
        var order = await operations.FindOrderByAccountIdAsync(accountId);
        if (order is null || order.Request.CustomerId != customer.Id || order.Connection is null)
            throw new UseCaseException(UseCaseFailure.NotFound);

        var reference = !string.IsNullOrWhiteSpace(input?.Reference)
            ? input.Reference.Trim()
            : DerivePayPalReference(input?.OperationId);

        return await billing.PayAsync(
            accountId,
            new RecordPaymentInput(input?.Amount, input?.Note, input?.OperationId, input?.InvoiceId, "PayPal", reference),
            employee.Id,
            "CustomerPortal");
    }

    public async Task<PayPalOrderView> CreatePayPalOrderAsync(
        int actorId,
        string accountId,
        CreatePayPalOrderInput? input,
        string? requestOrigin,
        CancellationToken cancellationToken = default)
    {
        var (_, customer) = await RequireCustomerActorAsync(actorId, allowSuspendedForRead: false);
        var order = await operations.FindOrderByAccountIdAsync(accountId);
        if (order is null || order.Request.CustomerId != customer.Id || order.Connection is null)
            throw new UseCaseException(UseCaseFailure.NotFound);

        if (payPalGateway is not { IsConfigured: true })
            throw new UseCaseException(
                UseCaseFailure.ServiceUnavailable,
                "Online PayPal checkout is temporarily unavailable. Please contact Billing or retry later.");

        var connectionId = order.Connection.Id;
        if (input?.InvoiceId is { } requestedInvoiceId &&
            !(await Bills.ListInvoicesAsync(connectionId)).Any(i => i.Id == requestedInvoiceId))
            throw new UseCaseException(UseCaseFailure.NotFound, "Invoice not found.");

        var invoice = await Bills.ReadLatestInvoiceAsync(connectionId)
            ?? throw new UseCaseException(UseCaseFailure.Conflict, "No active invoice is available for payment.");

        if (input?.InvoiceId is { } invId && invoice.Id != invId)
            throw new UseCaseException(UseCaseFailure.Conflict, "Only the current active invoice can be paid.");
        if (invoice.Status == "Paid" || invoice.DueAmount <= 0m)
            throw new UseCaseException(UseCaseFailure.Conflict, "This invoice is already paid.");
        if (invoice.Status == "RolledOver")
            throw new UseCaseException(UseCaseFailure.Conflict, "Cannot pay a rolled-over invoice.");

        var frontendOrigin = ResolveFrontendOrigin(requestOrigin, payPalGateway.DefaultFrontendBaseUrl);
        var encodedAccount = Uri.EscapeDataString(order.Connection.AccountId);
        var returnUrl = $"{frontendOrigin}/customer/billing?paypalAccount={encodedAccount}&paypalInvoice={invoice.Id}";
        var cancelUrl = $"{frontendOrigin}/customer/billing?paypalCancelled=1&paypalAccount={encodedAccount}";
        var customId = $"{order.Connection.AccountId}|{invoice.Id}";

        var created = await payPalGateway.CreateOrderAsync(
            new PayPalCreateOrderRequest(
                order.Connection.AccountId,
                invoice.Id,
                invoice.InvoiceNumber,
                invoice.DueAmount,
                "USD",
                customId,
                returnUrl,
                cancelUrl),
            cancellationToken);

        return new PayPalOrderView(
            created.PayPalOrderId,
            created.ApproveUrl,
            order.Connection.AccountId,
            invoice.Id,
            invoice.InvoiceNumber,
            invoice.DueAmount,
            "USD");
    }

    public async Task<PayPalCaptureView> CapturePayPalOrderAsync(
        int actorId,
        string accountId,
        CapturePayPalOrderInput input,
        CancellationToken cancellationToken = default)
    {
        var (employee, customer) = await RequireCustomerActorAsync(actorId, allowSuspendedForRead: false);
        var order = await operations.FindOrderByAccountIdAsync(accountId);
        if (order is null || order.Request.CustomerId != customer.Id || order.Connection is null)
            throw new UseCaseException(UseCaseFailure.NotFound);

        if (payPalGateway is not { IsConfigured: true })
            throw new UseCaseException(
                UseCaseFailure.ServiceUnavailable,
                "Online PayPal checkout is temporarily unavailable. Please contact Billing or retry later.");

        var paypalOrderId = input.PayPalOrderId?.Trim() ?? "";
        if (!PayPalOrderIdPattern.IsMatch(paypalOrderId))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Invalid PayPal order ID format.");

        var operationId = $"paypal-{paypalOrderId}";

        // Scoped idempotent replay: verify ownership, connection/invoice binding, and non-reversed status.
        var existingPayment = await Bills.FindPaymentByOperationIdAsync(operationId);
        if (existingPayment is not null)
        {
            if (existingPayment.PaidById != employee.Id ||
                existingPayment.Invoice is null ||
                existingPayment.Invoice.ConnectionId != order.Connection.Id ||
                (input.InvoiceId is { } replayInvId && existingPayment.InvoiceId != replayInvId))
            {
                throw new UseCaseException(
                    UseCaseFailure.Conflict,
                    "This PayPal order was already recorded for a different invoice or account.");
            }
            if (existingPayment.ReversedAt is not null)
            {
                throw new UseCaseException(
                    UseCaseFailure.Conflict,
                    "The previous PayPal payment for this order was reversed. Start a new PayPal checkout.");
            }

            var existingBilling = await billing.FindAsync(order.Connection.AccountId);
            return new PayPalCaptureView(
                paypalOrderId,
                existingPayment.Reference ?? paypalOrderId,
                null,
                existingPayment.Amount,
                "USD",
                existingBilling);
        }

        var connectionId = order.Connection.Id;
        var invoice = await Bills.ReadLatestInvoiceAsync(connectionId)
            ?? throw new UseCaseException(UseCaseFailure.Conflict, "No active invoice is available for payment.");

        if (input.InvoiceId is { } requestedInvoiceId && invoice.Id != requestedInvoiceId)
            throw new UseCaseException(UseCaseFailure.Conflict, "Only the current active invoice can be paid.");
        if (invoice.Status == "Paid" || invoice.DueAmount <= 0m)
            throw new UseCaseException(UseCaseFailure.Conflict, "This invoice is already paid.");
        if (invoice.Status == "RolledOver")
            throw new UseCaseException(UseCaseFailure.Conflict, "Cannot pay a rolled-over invoice.");

        var expectedCustomId = $"{order.Connection.AccountId}|{invoice.Id}";
        var captured = await payPalGateway.CaptureOrderAsync(
            paypalOrderId,
            expectedCustomId,
            invoice.DueAmount,
            cancellationToken);

        var note = string.IsNullOrWhiteSpace(captured.PayerEmail)
            ? $"PayPal Sandbox order {paypalOrderId}"
            : $"PayPal Sandbox ({captured.PayerEmail}) · order {paypalOrderId}";
        if (note.Length > 250) note = note[..250];

        BillingView updatedBilling;
        try
        {
            updatedBilling = await billing.PayAsync(
                order.Connection.AccountId,
                new RecordPaymentInput(
                    captured.Amount,
                    note,
                    operationId,
                    invoice.Id,
                    "PayPal",
                    captured.CaptureId),
                employee.Id,
                "CustomerPortal");
        }
        catch (Exception ex)
        {
            payPalGateway.ReportSettlementFailure(
                paypalOrderId,
                captured.CaptureId,
                order.Connection.AccountId,
                invoice.Id,
                captured.Amount,
                ex);
            throw;
        }

        return new PayPalCaptureView(
            paypalOrderId,
            captured.CaptureId,
            captured.PayerEmail,
            captured.Amount,
            captured.Currency,
            updatedBilling);
    }

    private static string ResolveFrontendOrigin(string? requestOrigin, string fallbackBaseUrl)
    {
        if (!string.IsNullOrWhiteSpace(requestOrigin) &&
            Uri.TryCreate(requestOrigin.Trim(), UriKind.Absolute, out var uri) &&
            string.IsNullOrEmpty(uri.UserInfo) &&
            (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps) &&
            (uri.IsLoopback || string.Equals(uri.Host, "localhost", StringComparison.OrdinalIgnoreCase)))
        {
            return uri.GetLeftPart(UriPartial.Authority).TrimEnd('/');
        }
        return fallbackBaseUrl.TrimEnd('/');
    }

    private static string? DerivePayPalReference(string? operationId)
    {
        if (string.IsNullOrWhiteSpace(operationId))
            return null;

        var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(operationId.Trim())));
        return $"PP-{hash[..8]}";
    }

    public async Task<IReadOnlyList<PlanChangeRequestView>> PlanChangesAsync(int actorId)
    {
        var (_, customer) = await RequireCustomerActorAsync(actorId, allowSuspendedForRead: true);
        var list = await portal.ListCustomerPlanChangesAsync(customer.Id);
        if (list.Count == 0)
            return [];

        var connectionIds = list.Select(r => r.ConnectionId).Distinct().ToArray();
        var orders = await operations.ListOrdersByConnectionIdsAsync(connectionIds);
        var ordersByConnectionId = orders
            .Where(o => o.Connection != null)
            .ToDictionary(o => o.Connection!.Id);

        return list.Select(r => OperationsService.ToPlanChangeView(r, ordersByConnectionId.GetValueOrDefault(r.ConnectionId))).ToArray();
    }

    public async Task<PlanChangeRequestView> SubmitPlanChangeAsync(int actorId, PlanChangeRequestInput input)
    {
        var (employee, customer) = await RequireCustomerActorAsync(actorId, allowSuspendedForRead: false);
        var order = await operations.FindOrderWithConnectionByIdAsync(input.ConnectionId);
        if (order is null || order.Request.CustomerId != customer.Id)
            throw new UseCaseException(UseCaseFailure.NotFound, "Connection does not exist.");

        return await operationsService.SubmitPlanChangeAsync(input, employee.Id);
    }

    public async Task<IReadOnlyList<CustomerQueryView>> QueriesAsync(int actorId)
    {
        var (_, customer) = await RequireCustomerActorAsync(actorId, allowSuspendedForRead: true);
        return await operationsService.QueriesAsync(null, null, customer.Id);
    }

    public async Task<CustomerQueryView> CreateQueryAsync(int actorId, CustomerSelfQueryInput input)
    {
        var (employee, customer) = await RequireCustomerActorAsync(actorId, allowSuspendedForRead: false);
        return await operationsService.CreateQueryAsync(
            new CustomerQueryInput(customer.Id, input.Subject, input.Category, input.Question),
            employee.Id);
    }

    private async Task<(Employee Employee, Customer Customer)> RequireCustomerActorAsync(
        int employeeId,
        bool allowSuspendedForRead,
        bool tracking = false)
    {
        var employee = await portal.FindEmployeeWithCustomerAsync(employeeId, tracking);
        if (employee is null || employee.Role != Roles.Customer || !employee.CustomerId.HasValue || employee.Customer is null)
            throw new UseCaseException(UseCaseFailure.Unauthorized, "Authenticated customer session required.");

        if (!employee.Active)
            throw new UseCaseException(UseCaseFailure.Forbidden, "Customer login is deactivated.");

        if (!allowSuspendedForRead && employee.Customer.IsSuspended)
            throw new UseCaseException(UseCaseFailure.Forbidden, "Customer account is suspended.");

        return (employee, employee.Customer);
    }

    private static CustomerProfileView ToProfileView(Customer customer, Employee employee) =>
        new(
            customer.Id,
            customer.Code,
            customer.Name,
            customer.Phone,
            customer.Address,
            customer.CityCode,
            customer.TaxId,
            customer.Email,
            customer.ContactPerson,
            customer.CustomerType,
            customer.Status ?? "ACTIVE",
            employee.Username,
            employee.Active);

    private static string? TrimOptional(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
