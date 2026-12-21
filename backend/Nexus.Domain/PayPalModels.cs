namespace Nexus.Domain;

/// <summary>Lifecycle states for server-tracked PayPal Sandbox checkout orders.</summary>
public static class PayPalCheckoutStatuses
{
    public const string Created = "Created";
    public const string Captured = "Captured";
    public const string Cancelled = "Cancelled";
    public const string Failed = "Failed";
    public const string ReconciliationRequired = "ReconciliationRequired";
}

/// <summary>Server-side ledger record binding a PayPal checkout order to a specific customer invoice and amount.</summary>
public sealed class PayPalCheckoutOrder
{
    public long Id { get; set; }
    public string PayPalOrderId { get; set; } = "";
    public int CustomerId { get; set; }
    public Customer Customer { get; set; } = null!;
    public int ActorId { get; set; }
    public Employee Actor { get; set; } = null!;
    public long ConnectionId { get; set; }
    public Connection Connection { get; set; } = null!;
    public string AccountId { get; set; } = "";
    public long InvoiceId { get; set; }
    public Invoice Invoice { get; set; } = null!;
    public decimal Amount { get; set; }
    public string Currency { get; set; } = "USD";
    public string? Note { get; set; }
    public string Status { get; set; } = PayPalCheckoutStatuses.Created;
    public string? CaptureId { get; set; }
    public string? PayerEmail { get; set; }
    public long? PaymentId { get; set; }
    public PaymentTransaction? Payment { get; set; }
    public string? FailureReason { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? CapturedAt { get; set; }
}
