namespace Nexus.Domain;

/// <summary>Order-level payment submission and Billing confirmation record for Stage 1 (Deposit) and Stage 2 (Post-Survey Adjustments).</summary>
public sealed class OrderStagePayment
{
    public long Id { get; set; }
    public long OrderId { get; set; }
    public ServiceOrder Order { get; set; } = null!;

    /// <summary>Payment stage: "InitialDeposit" (Step 2-3) or "InstallationAdjustment" (Step 6).</summary>
    public required string Stage { get; set; }

    /// <summary>Confirmation status: "PendingBilling", "Confirmed", "Rejected", or "Refunded".</summary>
    public string Status { get; set; } = "PendingBilling";

    /// <summary>Idempotency token preventing duplicate submissions or double confirmations.</summary>
    public required string OperationId { get; set; }

    public decimal Amount { get; set; }
    public string Method { get; set; } = "Cash";
    public required string Reference { get; set; }
    public string Note { get; set; } = "";

    public int SubmittedById { get; set; }
    public Employee SubmittedBy { get; set; } = null!;
    public DateTime SubmittedAt { get; set; } = DateTime.UtcNow;
    public int? RetailShopId { get; set; }
    public RetailShop? RetailShop { get; set; }

    public int? ConfirmedById { get; set; }
    public Employee? ConfirmedBy { get; set; }
    public DateTime? ConfirmedAt { get; set; }
    public string? RejectionReason { get; set; }

    public decimal RefundedAmount { get; set; }
    public DateTime? RefundedAt { get; set; }
    public int? RefundedById { get; set; }
    public Employee? RefundedBy { get; set; }
    public string? RefundReference { get; set; }
    public string? RefundNote { get; set; }
    public List<OrderStagePaymentRefund> Refunds { get; set; } = [];
}

/// <summary>Append-only Stage 2 refund ledger entry enforcing idempotency via globally unique OperationId.</summary>
public sealed class OrderStagePaymentRefund
{
    public long Id { get; set; }
    public long OrderId { get; set; }
    public ServiceOrder Order { get; set; } = null!;
    public long StagePaymentId { get; set; }
    public OrderStagePayment StagePayment { get; set; } = null!;
    public required string OperationId { get; set; }
    public decimal Amount { get; set; }
    public required string Method { get; set; }
    public required string Reference { get; set; }
    public required string Note { get; set; }
    public DateTime RefundedAt { get; set; } = DateTime.UtcNow;
    public int RefundedById { get; set; }
    public Employee RefundedBy { get; set; } = null!;
    public decimal RefundedAfter { get; set; }
}

/// <summary>Structured field survey report submitted by Technical (Step 4) and reviewed/repriced by Tech Lead (Step 5).</summary>
public sealed class SurveyReport
{
    public long Id { get; set; }
    public long OrderId { get; set; }
    public ServiceOrder Order { get; set; } = null!;
    public int Version { get; set; } = 1;

    // Field survey findings captured by Technical
    public decimal? DistanceMeters { get; set; }
    public bool DistanceOk { get; set; }
    public bool ServerAvailable { get; set; }
    public bool? LandlineFeasible { get; set; }
    public int? RecommendedProductId { get; set; }
    public Product? RecommendedProduct { get; set; }
    public decimal ProposedEquipmentFee { get; set; }
    public decimal ProposedInstallationFee { get; set; }
    public string SiteNotes { get; set; } = "";
    public int? AttachmentDocumentId { get; set; }
    public CustomerDocument? AttachmentDocument { get; set; }

    public int SurveyedById { get; set; }
    public Employee SurveyedBy { get; set; } = null!;
    public DateTime SurveyedAt { get; set; } = DateTime.UtcNow;

    // Tech Lead review and repricing decision (Step 5)
    /// <summary>Review outcome: "Pending", "Approved", "RejectedForResurvey", or "NotFeasible".</summary>
    public string Decision { get; set; } = "Pending";
    public int? ReviewedById { get; set; }
    public Employee? ReviewedBy { get; set; }
    public DateTime? ReviewedAt { get; set; }
    public string? ReviewNote { get; set; }

    // Approved post-survey additional charges (with 12.24% service tax)
    public decimal ApprovedEquipmentFee { get; set; }
    public decimal ApprovedMaterialFee { get; set; }
    public decimal ApprovedInstallationFee { get; set; }
    public decimal ApprovedSubtotal { get; set; }
    public decimal TaxRate { get; set; } = FinancialConstants.ServiceTaxRate;
    public decimal TaxAmount { get; set; }
    public decimal ApprovedAdditionalTotal { get; set; }

    public List<SurveyMaterialItem> Materials { get; set; } = [];
}

/// <summary>Material or extra hardware line item proposed in a SurveyReport and approved/adjusted by Tech Lead.</summary>
public sealed class SurveyMaterialItem
{
    public long Id { get; set; }
    public long SurveyReportId { get; set; }
    public SurveyReport SurveyReport { get; set; } = null!;
    public required string ItemName { get; set; }
    public string Unit { get; set; } = "unit";
    public decimal Quantity { get; set; }
    public decimal UnitPrice { get; set; }
    public decimal ApprovedQuantity { get; set; }
    public decimal ApprovedUnitPrice { get; set; }
    public string? Note { get; set; }
}

/// <summary>Structured installation and handover report submitted by Technical (Step 7) and accepted/activated by Tech Lead (Step 8).</summary>
public sealed class InstallationReport
{
    public long Id { get; set; }
    public long OrderId { get; set; }
    public ServiceOrder Order { get; set; } = null!;
    public int Version { get; set; } = 1;

    // Installation execution details captured by Technical
    public int? AssignedProductId { get; set; }
    public Product? AssignedProduct { get; set; }
    public string? SerialNumber { get; set; }
    public int EquipmentQuantity { get; set; } = 1;
    public string? PortOrLineCode { get; set; }
    public bool SignalTestPassed { get; set; }
    public int? MeasuredSpeedKbps { get; set; }
    public string SignalNote { get; set; } = "";
    public string CustomerRepresentative { get; set; } = "";
    public bool CustomerAccepted { get; set; }
    public string HandoverNote { get; set; } = "";
    public int? AttachmentDocumentId { get; set; }
    public CustomerDocument? AttachmentDocument { get; set; }

    public int InstalledById { get; set; }
    public Employee InstalledBy { get; set; } = null!;
    public DateTime InstalledAt { get; set; } = DateTime.UtcNow;

    // Tech Lead acceptance & activation decision (Step 8)
    /// <summary>Review outcome: "Pending", "Approved", or "RejectedForRework".</summary>
    public string Decision { get; set; } = "Pending";
    public int? ReviewedById { get; set; }
    public Employee? ReviewedBy { get; set; }
    public DateTime? ReviewedAt { get; set; }
    public string? ReviewNote { get; set; }

    public List<InstallationMaterialItem> Materials { get; set; } = [];
}

/// <summary>Actual material delivered to the customer during installation (fulfills spec "Details of materials provided with customer").</summary>
public sealed class InstallationMaterialItem
{
    public long Id { get; set; }
    public long InstallationReportId { get; set; }
    public InstallationReport InstallationReport { get; set; } = null!;
    public required string ItemName { get; set; }
    public string Unit { get; set; } = "unit";
    public decimal Quantity { get; set; }
    public string? Note { get; set; }
}
