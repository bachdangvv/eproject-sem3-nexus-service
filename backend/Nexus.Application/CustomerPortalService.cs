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
    PayPalOptions? payPalOptions = null)
{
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
        var (employee, customer) = await RequireCustomerActorAsync(actorId, allowSuspendedForRead: false);
        if (payPalOptions?.Enabled == true)
            throw new UseCaseException(UseCaseFailure.Conflict, "Direct online payments are disabled. Complete payment through PayPal checkout.");
        var order = await operations.FindOrderByAccountIdAsync(accountId);
        if (order is null || order.Request.CustomerId != customer.Id || order.Connection is null)
            throw new UseCaseException(UseCaseFailure.NotFound);

        return await billing.PayAsync(
            accountId,
            new RecordPaymentInput(input?.Amount, input?.Note, input?.OperationId, input?.InvoiceId),
            employee.Id,
            "CustomerPortal");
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
