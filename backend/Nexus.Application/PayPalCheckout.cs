using System.Globalization;
using System.Text.RegularExpressions;
using Nexus.Domain;

namespace Nexus.Application;

/// <summary>Configuration options for PayPal REST v2 checkout integration.</summary>
public sealed class PayPalOptions
{
    public const string SectionName = "PayPal";

    public bool Enabled { get; set; }
    public string Environment { get; set; } = "Sandbox";
    public string ClientId { get; set; } = "";
    public string ClientSecret { get; set; } = "";
    public string? BaseUrl { get; set; }

    public bool IsConfigured =>
        Enabled &&
        !string.IsNullOrWhiteSpace(ClientId) &&
        !string.IsNullOrWhiteSpace(ClientSecret);

    public string NormalizedEnvironment =>
        string.Equals(Environment?.Trim(), "Live", StringComparison.OrdinalIgnoreCase)
            ? "Live"
            : "Sandbox";

    public string ResolvedBaseUrl =>
        !string.IsNullOrWhiteSpace(BaseUrl)
            ? BaseUrl.Trim().TrimEnd('/')
            : NormalizedEnvironment == "Live"
                ? "https://api-m.paypal.com"
                : "https://api-m.sandbox.paypal.com";
}

public sealed record PayPalConfigView(
    bool Enabled,
    string? ClientId,
    string Environment,
    string Currency);

public sealed record CreatePayPalBillingOrderInput(
    long? InvoiceId = null,
    decimal? Amount = null,
    string? Note = null);

public sealed record PayPalCreatedOrderView(
    string PayPalOrderId,
    string AccountId,
    long InvoiceId,
    string InvoiceNumber,
    decimal Amount,
    string Currency,
    string Status);

public sealed record PayPalGatewayCreateRequest(
    decimal Amount,
    string Currency,
    string AccountId,
    long InvoiceId,
    string InvoiceNumber,
    string Description);

public sealed record PayPalGatewayCreateResult(
    string PayPalOrderId,
    string Status);

public sealed record PayPalGatewayCaptureResult(
    string PayPalOrderId,
    string Status,
    string CaptureId,
    decimal Amount,
    string Currency,
    string? PayerEmail);

/// <summary>External payment gateway port for PayPal Orders API v2.</summary>
public interface IPayPalGateway
{
    Task<PayPalGatewayCreateResult> CreateOrderAsync(
        PayPalGatewayCreateRequest request,
        CancellationToken cancellationToken = default);

    Task<PayPalGatewayCaptureResult> CaptureOrderAsync(
        string payPalOrderId,
        CancellationToken cancellationToken = default);
}

/// <summary>No-op gateway used when PayPal checkout is disabled.</summary>
public sealed class NullPayPalGateway : IPayPalGateway
{
    public static readonly NullPayPalGateway Instance = new();

    public Task<PayPalGatewayCreateResult> CreateOrderAsync(
        PayPalGatewayCreateRequest request,
        CancellationToken cancellationToken = default) =>
        throw new UseCaseException(UseCaseFailure.Conflict, "PayPal Sandbox checkout is not configured on this server.");

    public Task<PayPalGatewayCaptureResult> CaptureOrderAsync(
        string payPalOrderId,
        CancellationToken cancellationToken = default) =>
        throw new UseCaseException(UseCaseFailure.Conflict, "PayPal Sandbox checkout is not configured on this server.");
}

/// <summary>Persistence port for server-tracked PayPal checkout orders.</summary>
public interface IPayPalCheckoutStore
{
    Task<PayPalCheckoutOrder?> FindByPayPalOrderIdAsync(
        string payPalOrderId,
        bool tracking = false,
        CancellationToken cancellationToken = default);

    void Add(PayPalCheckoutOrder checkoutOrder);
    Task SaveChangesAsync(CancellationToken cancellationToken = default);
}

/// <summary>Customer Portal PayPal Sandbox checkout orchestration (create, capture, cancel).</summary>
public sealed class PayPalCheckoutService(
    PayPalOptions options,
    IPayPalGateway gateway,
    IPayPalCheckoutStore payPalStore,
    ICustomerPortalStore portal,
    IOperationsStore operations,
    IBillingStore bills,
    BillingService billing,
    NotificationService? notifications = null)
{
    private const string DefaultCurrency = "USD";

    public async Task<PayPalConfigView> GetConfigAsync(int actorId)
    {
        _ = await RequireCustomerActorAsync(actorId, allowSuspendedForRead: true);
        return new PayPalConfigView(
            options.IsConfigured,
            options.IsConfigured ? options.ClientId.Trim() : null,
            options.NormalizedEnvironment,
            DefaultCurrency);
    }

    public async Task<PayPalCreatedOrderView> CreateBillingOrderAsync(
        int actorId,
        string accountId,
        CreatePayPalBillingOrderInput? input,
        CancellationToken cancellationToken = default)
    {
        EnsurePayPalConfigured();
        var (employee, customer) = await RequireCustomerActorAsync(actorId);

        var normalizedAccountId = accountId.Trim().ToUpperInvariant();
        var order = await operations.FindOrderByAccountIdAsync(normalizedAccountId);
        if (order is null || order.Request.CustomerId != customer.Id || order.Connection is null)
            throw new UseCaseException(UseCaseFailure.NotFound, "Billing account not found.");

        var latest = await bills.FindLatestInvoiceAsync(order.Connection.Id);
        if (latest is null)
            throw new UseCaseException(UseCaseFailure.Conflict, "No invoice has been generated for this account yet.");
        if (latest.Status is not ("Unpaid" or "PartiallyPaid") || latest.DueAmount <= 0m)
            throw new UseCaseException(UseCaseFailure.Conflict, "This invoice is already paid or closed.");

        if (input?.InvoiceId is { } requestedInvoiceId)
        {
            var requestedInvoice = await portal.FindInvoiceForConnectionAsync(order.Connection.Id, requestedInvoiceId);
            if (requestedInvoice is null)
                throw new UseCaseException(UseCaseFailure.NotFound, "Invoice not found for this account.");
            if (requestedInvoice.Id != latest.Id)
                throw new UseCaseException(UseCaseFailure.Conflict, "Only the latest open invoice can be paid online.");
        }

        var amount = input?.Amount ?? latest.DueAmount;
        if (amount <= 0m)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Payment amount must be greater than zero.");
        if (decimal.Round(amount, 2) != amount)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Enter a payment amount with up to two decimal places.");
        if (amount > latest.DueAmount)
            throw new UseCaseException(UseCaseFailure.Conflict, $"Payment amount (${amount:0.00}) exceeds the current balance due (${latest.DueAmount:0.00}).");

        var note = string.IsNullOrWhiteSpace(input?.Note) ? null : input!.Note!.Trim();
        if (note is not null && note.Length > 250)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Payment note must be 250 characters or fewer.");

        var created = await gateway.CreateOrderAsync(
            new PayPalGatewayCreateRequest(
                amount,
                DefaultCurrency,
                order.Connection.AccountId,
                latest.Id,
                latest.InvoiceNumber,
                $"Nexus Service Invoice {latest.InvoiceNumber} ({order.Connection.AccountId})"),
            cancellationToken);

        var payPalOrderId = created.PayPalOrderId.Trim();
        if (string.IsNullOrWhiteSpace(payPalOrderId) || payPalOrderId.Length > 64)
            throw new UseCaseException(UseCaseFailure.Conflict, "PayPal returned an invalid order identifier.");

        var checkoutOrder = new PayPalCheckoutOrder
        {
            PayPalOrderId = payPalOrderId,
            CustomerId = customer.Id,
            ActorId = employee.Id,
            ConnectionId = order.Connection.Id,
            AccountId = order.Connection.AccountId,
            InvoiceId = latest.Id,
            Amount = amount,
            Currency = DefaultCurrency,
            Note = note,
            Status = PayPalCheckoutStatuses.Created,
            CreatedAt = DateTime.UtcNow
        };
        payPalStore.Add(checkoutOrder);
        await payPalStore.SaveChangesAsync(cancellationToken);

        return new PayPalCreatedOrderView(
            checkoutOrder.PayPalOrderId,
            checkoutOrder.AccountId,
            checkoutOrder.InvoiceId,
            latest.InvoiceNumber,
            checkoutOrder.Amount,
            checkoutOrder.Currency,
            checkoutOrder.Status);
    }

    public async Task<BillingView> CaptureBillingOrderAsync(
        int actorId,
        string accountId,
        string payPalOrderId,
        CancellationToken cancellationToken = default)
    {
        EnsurePayPalConfigured();
        var (employee, customer) = await RequireCustomerActorAsync(actorId);

        var trimmedOrderId = payPalOrderId.Trim();
        if (string.IsNullOrWhiteSpace(trimmedOrderId))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "PayPal order ID is required.");

        var checkoutOrder = await payPalStore.FindByPayPalOrderIdAsync(trimmedOrderId, tracking: true, cancellationToken);
        if (checkoutOrder is null ||
            checkoutOrder.CustomerId != customer.Id ||
            !string.Equals(checkoutOrder.AccountId, accountId.Trim(), StringComparison.OrdinalIgnoreCase))
        {
            throw new UseCaseException(UseCaseFailure.NotFound, "PayPal checkout order not found.");
        }

        if (checkoutOrder.Status == PayPalCheckoutStatuses.Captured)
            return await billing.FindAsync(checkoutOrder.AccountId);

        if (checkoutOrder.Status == PayPalCheckoutStatuses.ReconciliationRequired)
            throw new UseCaseException(
                UseCaseFailure.Conflict,
                "This PayPal payment was already captured and is pending billing reconciliation. Please contact Billing support.");

        if (checkoutOrder.Status != PayPalCheckoutStatuses.Created)
            throw new UseCaseException(
                UseCaseFailure.Conflict,
                $"PayPal checkout order is in state '{checkoutOrder.Status}' and cannot be captured.");

        // Re-verify the invoice is still open and due >= locked amount BEFORE charging PayPal.
        var latest = await bills.FindLatestInvoiceAsync(checkoutOrder.ConnectionId);
        if (latest is null ||
            latest.Id != checkoutOrder.InvoiceId ||
            latest.Status is not ("Unpaid" or "PartiallyPaid") ||
            checkoutOrder.Amount > latest.DueAmount)
        {
            checkoutOrder.Status = PayPalCheckoutStatuses.Failed;
            checkoutOrder.FailureReason = "Invoice status or balance due changed before PayPal capture.";
            await TrySaveCheckoutStateAsync(cancellationToken);
            throw new UseCaseException(
                UseCaseFailure.Conflict,
                "Invoice status or balance due changed before capture. Your PayPal account was not charged. Refresh and try again.");
        }

        PayPalGatewayCaptureResult capture;
        try
        {
            capture = await gateway.CaptureOrderAsync(checkoutOrder.PayPalOrderId, cancellationToken);
        }
        catch (UseCaseException ex)
        {
            checkoutOrder.Status = PayPalCheckoutStatuses.Failed;
            checkoutOrder.FailureReason = TextGuard.Truncate(ex.Message, 500);
            await TrySaveCheckoutStateAsync(cancellationToken);
            throw;
        }

        if (!string.Equals(capture.Status, "COMPLETED", StringComparison.OrdinalIgnoreCase) ||
            !string.Equals(capture.Currency, checkoutOrder.Currency, StringComparison.OrdinalIgnoreCase) ||
            decimal.Round(capture.Amount, 2) != checkoutOrder.Amount ||
            string.IsNullOrWhiteSpace(capture.CaptureId))
        {
            checkoutOrder.Status = PayPalCheckoutStatuses.Failed;
            checkoutOrder.CaptureId = string.IsNullOrWhiteSpace(capture.CaptureId) ? null : TextGuard.Truncate(capture.CaptureId.Trim(), 64);
            checkoutOrder.FailureReason = TextGuard.Truncate(
                $"PayPal capture returned status '{capture.Status}' ({capture.Amount.ToString("0.00", CultureInfo.InvariantCulture)} {capture.Currency}).",
                500);
            await TrySaveCheckoutStateAsync(cancellationToken);
            throw new UseCaseException(
                UseCaseFailure.Conflict,
                "PayPal capture did not complete with the expected USD amount.");
        }

        var captureId = TextGuard.Truncate(capture.CaptureId.Trim(), 64);
        var payerEmail = string.IsNullOrWhiteSpace(capture.PayerEmail) ? null : TextGuard.Truncate(capture.PayerEmail.Trim(), 160);
        var operationId = BuildOperationId(checkoutOrder.PayPalOrderId);

        BillingView result;
        try
        {
            result = await billing.PayAsync(
                checkoutOrder.AccountId,
                new RecordPaymentInput(
                    checkoutOrder.Amount,
                    checkoutOrder.Note,
                    operationId,
                    checkoutOrder.InvoiceId,
                    "PayPal",
                    captureId),
                employee.Id,
                "CustomerPortal");
        }
        catch (Exception ex) when (ex is UseCaseException or StoreWriteException)
        {
            checkoutOrder.Status = PayPalCheckoutStatuses.ReconciliationRequired;
            checkoutOrder.CaptureId = captureId;
            checkoutOrder.PayerEmail = payerEmail;
            checkoutOrder.CapturedAt = DateTime.UtcNow;
            checkoutOrder.FailureReason = TextGuard.Truncate(ex.Message, 500);
            await TrySaveCheckoutStateAsync(cancellationToken);

            if (notifications is not null)
            {
                await notifications.NotifyRoleAsync(
                    Roles.Billing,
                    "PayPal Capture Needs Reconciliation",
                    $"PayPal capture {captureId} (${checkoutOrder.Amount:0.00}) for Account {checkoutOrder.AccountId} could not be applied automatically: {ex.Message}",
                    "/billing/accounts",
                    null);
            }

            throw new UseCaseException(
                UseCaseFailure.Conflict,
                $"PayPal payment (Capture {captureId}) was captured, but the invoice changed concurrently. Billing has been notified to reconcile your payment.");
        }

        var recordedPayment = await bills.FindPaymentByOperationIdAsync(operationId);
        checkoutOrder.Status = PayPalCheckoutStatuses.Captured;
        checkoutOrder.CaptureId = captureId;
        checkoutOrder.PayerEmail = payerEmail;
        checkoutOrder.PaymentId = recordedPayment?.Id;
        checkoutOrder.CapturedAt = DateTime.UtcNow;
        checkoutOrder.FailureReason = null;
        await TrySaveCheckoutStateAsync(cancellationToken);

        return result;
    }

    public async Task CancelBillingOrderAsync(
        int actorId,
        string accountId,
        string payPalOrderId,
        CancellationToken cancellationToken = default)
    {
        var (_, customer) = await RequireCustomerActorAsync(actorId);
        var trimmedOrderId = payPalOrderId.Trim();
        if (string.IsNullOrWhiteSpace(trimmedOrderId))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "PayPal order ID is required.");

        var checkoutOrder = await payPalStore.FindByPayPalOrderIdAsync(trimmedOrderId, tracking: true, cancellationToken);
        if (checkoutOrder is null ||
            checkoutOrder.CustomerId != customer.Id ||
            !string.Equals(checkoutOrder.AccountId, accountId.Trim(), StringComparison.OrdinalIgnoreCase))
        {
            throw new UseCaseException(UseCaseFailure.NotFound, "PayPal checkout order not found.");
        }

        if (checkoutOrder.Status == PayPalCheckoutStatuses.Captured)
            throw new UseCaseException(UseCaseFailure.Conflict, "This PayPal checkout order has already been captured.");

        if (checkoutOrder.Status == PayPalCheckoutStatuses.Created)
        {
            checkoutOrder.Status = PayPalCheckoutStatuses.Cancelled;
            await TrySaveCheckoutStateAsync(cancellationToken);
        }
    }

    internal static string BuildOperationId(string payPalOrderId)
    {
        var clean = Regex.Replace(payPalOrderId.Trim(), "[^a-zA-Z0-9-]", "");
        var candidate = $"paypal-{clean}";
        if (candidate.Length < 16)
            candidate = candidate.PadRight(16, '0');
        return candidate.Length > 64 ? candidate[..64] : candidate;
    }

    private void EnsurePayPalConfigured()
    {
        if (!options.IsConfigured)
            throw new UseCaseException(UseCaseFailure.Conflict, "PayPal Sandbox checkout is not configured on this server.");
    }

    private async Task<(Employee Employee, Customer Customer)> RequireCustomerActorAsync(
        int employeeId,
        bool allowSuspendedForRead = false)
    {
        var employee = await portal.FindEmployeeWithCustomerAsync(employeeId, tracking: false);
        if (employee is null || employee.Role != Roles.Customer || !employee.CustomerId.HasValue || employee.Customer is null)
            throw new UseCaseException(UseCaseFailure.Unauthorized, "Authenticated customer session required.");

        if (!employee.Active)
            throw new UseCaseException(UseCaseFailure.Forbidden, "Customer login is deactivated.");

        if (!allowSuspendedForRead && employee.Customer.IsSuspended)
            throw new UseCaseException(UseCaseFailure.Forbidden, "Customer account is suspended.");

        return (employee, employee.Customer);
    }

    private async Task TrySaveCheckoutStateAsync(CancellationToken cancellationToken)
    {
        try
        {
            await payPalStore.SaveChangesAsync(cancellationToken);
        }
        catch (StoreWriteException)
        {
            // Ignore secondary state update race; caller receives the primary outcome.
        }
    }
}
