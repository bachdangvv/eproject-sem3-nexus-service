namespace Nexus.Domain;

/// <summary>Canonical authorization role constants.</summary>
public static class Roles
{
    public const string Admin = "Admin";
    public const string Retail = "Retail";
    public const string Technical = "Technical";
    public const string TechLead = "TechLead";
    public const string Billing = "Billing";
    public const string Customer = "Customer";
    public static readonly string[] Staff = [Admin, Retail, Technical, TechLead, Billing];
    public static readonly string[] All = [Admin, Retail, Technical, TechLead, Billing, Customer];
}

/// <summary>Canonical customer classification values.</summary>
public static class CustomerTypes
{
    public const string Individual = "Individual";
    public const string Corporate = "Corporate";
    public const string Enterprise = "Enterprise";
    public const string Government = "Government";

    public static string? TryCanonicalize(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
            return null;

        return value.Trim().ToUpperInvariant() switch
        {
            "INDIVIDUAL" => Individual,
            "CORPORATE" => Corporate,
            "ENTERPRISE" => Enterprise,
            "GOVERNMENT" => Government,
            _ => null
        };
    }
}

/// <summary>User account with role assignment and optional retail shop or customer affiliation.</summary>
public sealed class Employee
{
    public int Id { get; set; }
    public required string Username { get; set; }
    public required string DisplayName { get; set; }
    public required string Role { get; set; }
    public required string PasswordHash { get; set; }
    public bool Active { get; set; } = true;
    public bool PasswordChangedByUser { get; set; }
    public string SecurityStamp { get; set; } = Guid.NewGuid().ToString("N");
    public int? RetailShopId { get; set; }
    public RetailShop? RetailShop { get; set; }
    public int? CustomerId { get; set; }
    public Customer? Customer { get; set; }
}

public sealed class City
{
    public required string Code { get; set; }
    public required string Name { get; set; }
}

public sealed class Customer
{
    public int Id { get; set; }
    public string Code => $"CUS-{Id:D6}";
    public required string Name { get; set; }
    public required string SearchName { get; set; }
    public required string Phone { get; set; }
    public required string Address { get; set; }
    public required string CityCode { get; set; }
    public string? TaxId { get; set; }
    public string? Email { get; set; }
    public string? ContactPerson { get; set; }
    public string? CustomerType { get; set; }
    public string? Status { get; set; }
    public City City { get; set; } = null!;
    public bool IsSuspended => string.Equals(Status, "SUSPENDED", StringComparison.OrdinalIgnoreCase);
}

public sealed class ServicePlan
{
    public int Id { get; set; }
    public required string Name { get; set; }
    public required string Type { get; set; }
    public required string Description { get; set; }
    public decimal Price { get; set; }
    public bool Active { get; set; } = true;
    public decimal LocalCallRate { get; set; }
    public decimal StdCallRate { get; set; }
    public decimal MobileMsgRate { get; set; }
    public int ValidityMonths { get; set; } = 1; // 1, 3, 6, or 12
    public int? HoursAllowance { get; set; }
    public int? SpeedKbps { get; set; }
}

public sealed class Product
{
    public int Id { get; set; }
    public required string Name { get; set; }
    public required string Description { get; set; }
    public bool Active { get; set; } = true;
    public int QuantityInStock { get; set; } = 0;
    public decimal ReplacementPrice { get; set; } = 0m;
}

public sealed class ServiceRequest
{
    public int Id { get; set; }
    public int CustomerId { get; set; }
    public Customer Customer { get; set; } = null!;
    public int PlanId { get; set; }
    public ServicePlan Plan { get; set; } = null!;
    // Snapshot the selected plan and installation address when the request is filed.
    public required string PlanName { get; set; }
    public required string Type { get; set; }
    public required string CityCode { get; set; }
    public required string Address { get; set; }
    public bool HasNexusLandline { get; set; }
    public decimal SnapshotPrice { get; set; }
    public int SnapshotValidityMonths { get; set; } = 1;
    public decimal SnapshotLocalCallRate { get; set; }
    public decimal SnapshotStdCallRate { get; set; }
    public decimal SnapshotMobileMsgRate { get; set; }
    public int ConnectionCount { get; set; } = 1;
    /// <summary>Optional modem/router selected when the request is placed (Broadband / Dial-Up).</summary>
    public int? RequestedProductId { get; set; }
    public Product? RequestedProduct { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public int CreatedById { get; set; }
    public int? RetailShopId { get; set; }
    public RetailShop? RetailShop { get; set; }
    public bool Confirmed { get; private set; }
    public ServiceOrder? Order { get; set; }

    /// <summary>Confirms the request and creates an initial Pending service order with audit history.</summary>
    public ServiceOrder Confirm(int actorId)
    {
        Confirmed = true;
        var order = new ServiceOrder
        {
            Request = this, Deposit = SecurityDeposit.Create(Type, ConnectionCount)
        };
        order.History.Add(new OrderEvent
        {
            Status = OrderStatus.Pending, ActorId = actorId, Note = "Retail confirmed the request. Awaiting initial security deposit submission."
        });
        return order;
    }
}

/// <summary>
/// 8-step service order workflow states. Numeric values 0..4 are preserved for backward compatibility
/// with existing database rows; new workflow states start at 5.
/// </summary>
public enum OrderStatus
{
    Pending = 0,
    Feasible = 1,
    NotFeasible = 2,
    Connected = 3,
    Cancelled = 4,
    PendingInitialBilling = 5,
    SurveyPending = 6,
    SurveySubmitted = 7,
    PendingFinalBilling = 8,
    ReadyForInstallation = 9,
    InstallationSubmitted = 10
}

public sealed class ServiceOrder
{
    public long Id { get; set; }
    public int RequestId { get; set; }
    public ServiceRequest Request { get; set; } = null!;
    public string Code => new OrderNumber(Request.Type, Id).ToString();
    public OrderStatus Status { get; private set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    // Post-survey additional charge summary approved by Tech Lead (Step 5) and settled in Step 6.
    public decimal AdditionalChargeSubtotal { get; set; }
    public decimal AdditionalChargeTax { get; set; }
    public decimal AdditionalChargeTotal { get; set; }
    public decimal AdditionalChargePaid { get; set; }
    public decimal AdditionalChargeRefunded { get; set; }

    public Connection? Connection { get; set; }
    public SecurityDeposit? Deposit { get; set; }
    public List<OrderEvent> History { get; set; } = [];
    public List<ServiceFeedback> Feedback { get; set; } = [];
    public List<OrderStagePayment> StagePayments { get; set; } = [];
    public List<OrderStagePaymentRefund> StagePaymentRefunds { get; set; } = [];
    public List<SurveyReport> SurveyReports { get; set; } = [];
    public List<InstallationReport> InstallationReports { get; set; } = [];

    /// <summary>Step 2: Retail submits initial deposit receipt (or 0 USD waiver declaration) for Billing confirmation.</summary>
    public void SubmitInitialPayment(int actorId, string note)
    {
        if (Status != OrderStatus.Pending)
            throw new DomainRuleException(DomainRuleFailure.InvalidState, "Initial payment can only be submitted while the order is Pending.");

        Status = OrderStatus.PendingInitialBilling;
        if (Deposit is not null) Deposit.Version++;
        History.Add(new OrderEvent
        {
            Status = Status, ActorId = actorId, Note = TextGuard.Truncate(string.IsNullOrWhiteSpace(note)
                ? "Retail submitted initial security deposit payment for Billing confirmation."
                : note.Trim(), 500)
        });
    }

    /// <summary>Step 3 (Approve): Billing confirms initial deposit and dispatches order to Technical for field survey.</summary>
    public void ConfirmInitialPayment(int actorId, string note)
    {
        if (Status != OrderStatus.PendingInitialBilling)
            throw new DomainRuleException(DomainRuleFailure.InvalidState, "Only orders in PendingInitialBilling can be confirmed by Billing.");

        Status = OrderStatus.SurveyPending;
        if (Deposit is not null) Deposit.Version++;
        History.Add(new OrderEvent
        {
            Status = Status, ActorId = actorId, Note = TextGuard.Truncate(string.IsNullOrWhiteSpace(note)
                ? "Billing confirmed initial deposit payment. Dispatched to Technical for field survey."
                : note.Trim(), 500)
        });
    }

    /// <summary>Step 3 (Reject): Billing rejects the submitted Stage 1 receipt and returns the order to Retail.</summary>
    public void RejectInitialPayment(int actorId, string reason)
    {
        if (Status != OrderStatus.PendingInitialBilling)
            throw new DomainRuleException(DomainRuleFailure.InvalidState, "Only orders in PendingInitialBilling can be rejected.");
        if (string.IsNullOrWhiteSpace(reason))
            throw new DomainRuleException(DomainRuleFailure.InvalidInput, "Enter the rejection reason.");

        Status = OrderStatus.Pending;
        if (Deposit is not null) Deposit.Version++;
        History.Add(new OrderEvent
        {
            Status = Status, ActorId = actorId, Note = TextGuard.Truncate($"Billing rejected initial payment: {reason.Trim()}", 500)
        });
    }

    /// <summary>Step 4: Technical submits a structured field survey report for Tech Lead review.</summary>
    public void SubmitSurveyReport(SurveyReport report, int actorId)
    {
        if (Status != OrderStatus.SurveyPending)
            throw new DomainRuleException(DomainRuleFailure.InvalidState, "A survey report can only be submitted when the order is in SurveyPending.");

        var needsLandline = Request.Type == "D" && !Request.HasNexusLandline;
        if (needsLandline && report.LandlineFeasible is null)
            throw new DomainRuleException(DomainRuleFailure.InvalidInput, "Check landline feasibility for this Dial-Up order.");

        SurveyReports.Add(report);
        Status = OrderStatus.SurveySubmitted;
        History.Add(new OrderEvent
        {
            Status = Status,
            ActorId = actorId,
            Note = TextGuard.Truncate(string.IsNullOrWhiteSpace(report.SiteNotes)
                ? $"Technical submitted Survey Report v{report.Version}."
                : $"Technical submitted Survey Report v{report.Version}: {report.SiteNotes.Trim()}", 500),
            DistanceOk = report.DistanceOk,
            ServerAvailable = report.ServerAvailable,
            LandlineFeasible = needsLandline ? report.LandlineFeasible : null
        });
    }

    /// <summary>Step 5: Tech Lead reviews the latest SurveyReport, decides feasibility, and locks post-survey additional charges (with 12.24% tax).</summary>
    public void ReviewSurveyReport(
        SurveyReport report,
        string decision,
        decimal approvedEquipmentFee,
        decimal approvedMaterialFee,
        decimal approvedInstallationFee,
        string? reviewNote,
        int actorId)
    {
        if (Status != OrderStatus.SurveySubmitted)
            throw new DomainRuleException(DomainRuleFailure.InvalidState, "Only orders in SurveySubmitted can be reviewed by Tech Lead.");

        if (decision == "RejectedForResurvey")
        {
            if (string.IsNullOrWhiteSpace(reviewNote))
                throw new DomainRuleException(DomainRuleFailure.InvalidInput, "Enter instructions explaining why a re-survey is required.");

            report.Decision = "RejectedForResurvey";
            report.ReviewedById = actorId;
            report.ReviewedAt = DateTime.UtcNow;
            report.ReviewNote = reviewNote.Trim();
            Status = OrderStatus.SurveyPending;
            History.Add(new OrderEvent
            {
                Status = Status, ActorId = actorId, Note = TextGuard.Truncate($"Tech Lead requested re-survey (v{report.Version}): {reviewNote.Trim()}", 500)
            });
            return;
        }

        if (decision == "NotFeasible")
        {
            if (string.IsNullOrWhiteSpace(reviewNote))
                throw new DomainRuleException(DomainRuleFailure.InvalidInput, "Enter the reason the order is not feasible.");

            report.Decision = "NotFeasible";
            report.ReviewedById = actorId;
            report.ReviewedAt = DateTime.UtcNow;
            report.ReviewNote = reviewNote.Trim();
            Status = OrderStatus.NotFeasible;
            if (Deposit is not null) Deposit.Version++;
            History.Add(new OrderEvent
            {
                Status = Status,
                ActorId = actorId,
                Note = TextGuard.Truncate($"Tech Lead marked Not Feasible (Survey v{report.Version}): {reviewNote.Trim()}", 500),
                DistanceOk = report.DistanceOk,
                ServerAvailable = report.ServerAvailable,
                LandlineFeasible = report.LandlineFeasible
            });
            return;
        }

        if (decision != "Approved")
            throw new DomainRuleException(DomainRuleFailure.InvalidInput, "Decision must be Approved, RejectedForResurvey, or NotFeasible.");

        var needsLandline = Request.Type == "D" && !Request.HasNexusLandline;
        if (!report.DistanceOk || !report.ServerAvailable || (needsLandline && report.LandlineFeasible != true))
            throw new DomainRuleException(DomainRuleFailure.InvalidState, "Cannot approve feasibility when distance, server, or required Dial-Up landline check failed.");

        if (approvedEquipmentFee < 0 || approvedMaterialFee < 0 || approvedInstallationFee < 0)
            throw new DomainRuleException(DomainRuleFailure.InvalidInput, "Approved fees cannot be negative.");

        var subtotal = decimal.Round(approvedEquipmentFee + approvedMaterialFee + approvedInstallationFee, 2);
        var taxAmount = decimal.Round(subtotal * FinancialConstants.ServiceTaxRate, 2);
        var total = subtotal + taxAmount;

        report.Decision = "Approved";
        report.ReviewedById = actorId;
        report.ReviewedAt = DateTime.UtcNow;
        report.ReviewNote = reviewNote?.Trim();
        report.ApprovedEquipmentFee = decimal.Round(approvedEquipmentFee, 2);
        report.ApprovedMaterialFee = decimal.Round(approvedMaterialFee, 2);
        report.ApprovedInstallationFee = decimal.Round(approvedInstallationFee, 2);
        report.ApprovedSubtotal = subtotal;
        report.TaxRate = FinancialConstants.ServiceTaxRate;
        report.TaxAmount = taxAmount;
        report.ApprovedAdditionalTotal = total;

        AdditionalChargeSubtotal = subtotal;
        AdditionalChargeTax = taxAmount;
        AdditionalChargeTotal = total;

        Status = OrderStatus.PendingFinalBilling;
        History.Add(new OrderEvent
        {
            Status = Status,
            ActorId = actorId,
            Note = TextGuard.Truncate($"Tech Lead approved Survey v{report.Version} and locked post-survey charges (${total:0.00} incl. 12.24% tax)." +
                   (string.IsNullOrWhiteSpace(reviewNote) ? "" : $" {reviewNote.Trim()}"), 500),
            DistanceOk = report.DistanceOk,
            ServerAvailable = report.ServerAvailable,
            LandlineFeasible = needsLandline ? report.LandlineFeasible : null
        });
    }

    /// <summary>Step 6: Billing confirms final post-survey payment (or $0 confirmation) and dispatches Technical to install.</summary>
    public void ConfirmFinalPayment(int actorId, decimal confirmedAmount, string note)
    {
        if (Status != OrderStatus.PendingFinalBilling)
            throw new DomainRuleException(DomainRuleFailure.InvalidState, "Final payment can only be confirmed when the order is in PendingFinalBilling.");

        if (AdditionalChargePaid + confirmedAmount < AdditionalChargeTotal)
            throw new DomainRuleException(DomainRuleFailure.InvalidState, "Confirmed final payment does not cover the approved post-survey total.");

        AdditionalChargePaid = decimal.Round(AdditionalChargePaid + confirmedAmount, 2);
        Status = OrderStatus.ReadyForInstallation;
        History.Add(new OrderEvent
        {
            Status = Status,
            ActorId = actorId,
            Note = TextGuard.Truncate(string.IsNullOrWhiteSpace(note)
                ? $"Billing confirmed Stage 2 payment (${confirmedAmount:0.00}). Dispatched to Technical for installation."
                : note.Trim(), 500)
        });
    }

    /// <summary>Step 7: Technical submits a structured installation and handover report for Tech Lead acceptance.</summary>
    public void SubmitInstallationReport(InstallationReport report, int actorId)
    {
        if (Status != OrderStatus.ReadyForInstallation)
            throw new DomainRuleException(DomainRuleFailure.InvalidState, "An installation report can only be submitted when the order is ReadyForInstallation.");
        if (!report.SignalTestPassed)
            throw new DomainRuleException(DomainRuleFailure.InvalidInput, "Signal test must pass before submitting the installation report.");
        if (!report.CustomerAccepted)
            throw new DomainRuleException(DomainRuleFailure.InvalidInput, "Customer handover acceptance is required before submitting the installation report.");

        InstallationReports.Add(report);
        Status = OrderStatus.InstallationSubmitted;
        History.Add(new OrderEvent
        {
            Status = Status,
            ActorId = actorId,
            Note = TextGuard.Truncate(string.IsNullOrWhiteSpace(report.HandoverNote)
                ? $"Technical submitted Installation Report v{report.Version}."
                : $"Technical submitted Installation Report v{report.Version}: {report.HandoverNote.Trim()}", 500)
        });
    }

    /// <summary>Step 8 (Reject): Tech Lead rejects the installation report and sends it back to Technical for rework.</summary>
    public void RejectInstallationReport(InstallationReport report, string reason, int actorId)
    {
        if (Status != OrderStatus.InstallationSubmitted)
            throw new DomainRuleException(DomainRuleFailure.InvalidState, "Only orders in InstallationSubmitted can be rejected for rework.");
        if (string.IsNullOrWhiteSpace(reason))
            throw new DomainRuleException(DomainRuleFailure.InvalidInput, "Enter the rework reason.");

        report.Decision = "RejectedForRework";
        report.ReviewedById = actorId;
        report.ReviewedAt = DateTime.UtcNow;
        report.ReviewNote = reason.Trim();
        Status = OrderStatus.ReadyForInstallation;
        History.Add(new OrderEvent
        {
            Status = Status, ActorId = actorId, Note = TextGuard.Truncate($"Tech Lead returned installation v{report.Version} for rework: {reason.Trim()}", 500)
        });
    }

    /// <summary>Step 8 (Approve & Activate): Tech Lead accepts the installation report and activates the Connection (generating the 16-char Account ID).</summary>
    public void ApproveInstallationAndActivate(InstallationReport report, string? reviewNote, int actorId)
    {
        if (Status != OrderStatus.InstallationSubmitted)
            throw new DomainRuleException(DomainRuleFailure.InvalidState, "Only orders in InstallationSubmitted can be activated by Tech Lead.");

        if (Deposit is null || Deposit.CollectedAmount < Deposit.RequiredAmount || Deposit.RefundedAmount > 0)
            throw new DomainRuleException(DomainRuleFailure.InvalidState, "Full security deposit must be confirmed by Billing before activation.");
        if (AdditionalChargePaid < AdditionalChargeTotal)
            throw new DomainRuleException(DomainRuleFailure.InvalidState, "Approved post-survey charges must be confirmed by Billing before activation.");

        Deposit.Version++;

        report.Decision = "Approved";
        report.ReviewedById = actorId;
        report.ReviewedAt = DateTime.UtcNow;
        report.ReviewNote = reviewNote?.Trim();

        Connection = new Connection
        {
            Type = Request.Type,
            CityCode = Request.CityCode,
            AssignedProductId = report.AssignedProductId
        };
        Status = OrderStatus.Connected;
        History.Add(new OrderEvent
        {
            Status = Status,
            ActorId = actorId,
            Note = TextGuard.Truncate(report.AssignedProductId.HasValue
                ? $"Tech Lead approved Installation Report v{report.Version} and activated the connection with equipment #{report.AssignedProductId.Value}."
                : $"Tech Lead approved Installation Report v{report.Version} and activated the connection.", 500)
        });
    }

    /// <summary>Legacy assessment transition kept only for migration/unit verification of historical Feasible orders.</summary>
    public void Assess(bool? distanceOk, bool? serverAvailable, bool? landlineFeasible, string? note, int actorId)
    {
        if (Status != OrderStatus.Pending)
            throw new DomainRuleException(DomainRuleFailure.InvalidState, "Only Pending orders can be assessed.");

        var needsLandline = Request.Type == "D" && !Request.HasNexusLandline;
        if (needsLandline && landlineFeasible is null)
            throw new DomainRuleException(DomainRuleFailure.InvalidInput, "Check landline feasibility for this Dial-up order.");

        var feasible = distanceOk == true && serverAvailable == true && (!needsLandline || landlineFeasible == true);
        if (!feasible && string.IsNullOrWhiteSpace(note))
            throw new DomainRuleException(DomainRuleFailure.InvalidInput, "Enter the reason the order is not feasible.");

        Status = feasible ? OrderStatus.Feasible : OrderStatus.NotFeasible;
        History.Add(new OrderEvent
        {
            Status = Status, ActorId = actorId, Note = TextGuard.Truncate(note?.Trim() ?? "", 500),
            DistanceOk = distanceOk, ServerAvailable = serverAvailable,
            LandlineFeasible = needsLandline ? landlineFeasible : null
        });
    }

    /// <summary>Legacy activation transition kept for historical Feasible orders migrated from prior releases.</summary>
    public void Activate(int actorId, int? productId = null)
    {
        if (Status != OrderStatus.Feasible)
            throw new DomainRuleException(DomainRuleFailure.InvalidState, "Use Tech Lead installation approval to activate orders in the 8-step workflow.");

        if (Deposit is null || Deposit.CollectedAmount < Deposit.RequiredAmount || Deposit.RefundedAmount > 0)
            throw new DomainRuleException(DomainRuleFailure.InvalidState, "Collect the full security deposit before activation.");
        Deposit.Version++;

        Connection = new Connection
        {
            Type = Request.Type,
            CityCode = Request.CityCode,
            AssignedProductId = productId
        };
        Status = OrderStatus.Connected;
        History.Add(new OrderEvent
        {
            Status = Status, ActorId = actorId, Note = TextGuard.Truncate(productId.HasValue
                ? $"Tech Lead activated the connection with equipment #{productId.Value}."
                : "Tech Lead activated the connection.", 500)
        });
    }

    /// <summary>Closes an unconnected order; collected deposit and Stage 2 charges remain refundable by Billing.</summary>
    public void Cancel(string reason, int actorId)
    {
        if (Connection is not null || Status == OrderStatus.Connected)
            throw new DomainRuleException(DomainRuleFailure.InvalidState, "Terminate the connection instead of cancelling a connected order.");
        if (string.IsNullOrWhiteSpace(reason))
            throw new DomainRuleException(DomainRuleFailure.InvalidInput, "Enter the cancellation reason.");
        if (Status == OrderStatus.Cancelled) return;
        Status = OrderStatus.Cancelled;
        if (Deposit is not null) Deposit.Version++;
        History.Add(new OrderEvent { Status = Status, ActorId = actorId, Note = TextGuard.Truncate($"Retail cancelled order: {reason.Trim()}", 500) });
    }

    public ServiceFeedback RecordFeedback(int rating, string comment, int actorId)
    {
        if (Status != OrderStatus.Connected)
            throw new DomainRuleException(DomainRuleFailure.InvalidState, "Feedback is available after the connection is active.");

        return new ServiceFeedback
        {
            OrderId = Id, RecordedById = actorId, Rating = rating, Comment = comment.Trim()
        };
    }
}

public sealed class OrderEvent
{
    public long Id { get; set; }
    public long OrderId { get; set; }
    public OrderStatus Status { get; set; }
    public DateTime At { get; set; } = DateTime.UtcNow;
    public int ActorId { get; set; }
    public Employee Actor { get; set; } = null!;
    public required string Note { get; set; }
    public bool? DistanceOk { get; set; }
    public bool? ServerAvailable { get; set; }
    public bool? LandlineFeasible { get; set; }
}

public sealed class Connection
{
    public long Id { get; set; }
    public long OrderId { get; set; }
    public required string Type { get; set; }
    public required string CityCode { get; set; }
    public string AccountId => $"{Type}{CityCode}{Id:D12}";
    public DateTime ActivatedAt { get; set; } = DateTime.UtcNow;
    // Serialize invoice issuance even when the account has no existing open invoice.
    public long BillingVersion { get; set; }
    public string Status { get; set; } = "Active"; // Active, TemporarilyInactive, PermanentlyInactive
    public string? SuspendReason { get; set; }
    public DateTime? SuspendedAt { get; set; }
    public DateTime? TerminatedAt { get; set; }
    public string? RefundStatus { get; set; }
    public decimal? RefundAmount { get; set; }
    public DateTime? RefundedAt { get; set; }
    public int? RefundedById { get; set; }
    public Employee? RefundedBy { get; set; }
    public string? RefundNote { get; set; }
    public int? AssignedProductId { get; set; }
    public Product? AssignedProduct { get; set; }
    public List<Invoice> Invoices { get; set; } = [];
    public List<EquipmentIncident> Incidents { get; set; } = [];
}

public sealed class RetailShop
{
    public int Id { get; set; }
    public required string Code { get; set; }
    public required string Name { get; set; }
    public required string CityCode { get; set; }
    public City City { get; set; } = null!;
    public required string Address { get; set; }
    public required string Phone { get; set; }
    public bool Active { get; set; } = true;
}

public sealed class Vendor
{
    public int Id { get; set; }
    public required string Code { get; set; }
    public required string Name { get; set; }
    public required string ContactPerson { get; set; }
    public required string Phone { get; set; }
    public required string Email { get; set; }
    public required string Address { get; set; }
    public bool Active { get; set; } = true;
}

public sealed class PurchaseOrder
{
    public int Id { get; set; }
    public string OrderNumber { get; set; } = "";
    public int VendorId { get; set; }
    public Vendor Vendor { get; set; } = null!;
    public int ProductId { get; set; }
    public Product Product { get; set; } = null!;
    public int Quantity { get; set; }
    public decimal UnitPrice { get; set; }
    public decimal TotalAmount { get; set; }
    public string Status { get; set; } = "Ordered"; // Ordered, Received, Cancelled
    public DateTime OrderedAt { get; set; } = DateTime.UtcNow;
    public DateTime? ReceivedAt { get; set; }
    public string? Note { get; set; }
    public long Version { get; set; }
    public List<VendorPayment> Payments { get; set; } = [];

    public void Receive()
    {
        if (Status == "Received") return;
        if (Status == "Cancelled")
            throw new DomainRuleException(DomainRuleFailure.InvalidState, "Cancelled orders cannot be received.");

        Status = "Received";
        ReceivedAt = DateTime.UtcNow;
        Version++;
        Product.QuantityInStock += Quantity;
    }

    public void Cancel()
    {
        if (Status == "Received")
            throw new DomainRuleException(DomainRuleFailure.InvalidState, "Received orders cannot be cancelled.");
        if (Payments.Count > 0)
            throw new DomainRuleException(DomainRuleFailure.InvalidState, "Purchase orders with recorded payments cannot be cancelled.");

        Status = "Cancelled";
        Version++;
    }
}

public sealed class VendorPayment
{
    public int Id { get; set; }
    public string PaymentNumber { get; set; } = "";
    public int PurchaseOrderId { get; set; }
    public PurchaseOrder PurchaseOrder { get; set; } = null!;
    public int VendorId { get; set; }
    public Vendor Vendor { get; set; } = null!;
    public decimal Amount { get; set; }
    public DateTime PaidAt { get; set; } = DateTime.UtcNow;
    public string Method { get; set; } = "BankTransfer"; // BankTransfer, Cheque, Cash
    public string? Reference { get; set; }
    public string? Note { get; set; }
}

public sealed class EquipmentIncident
{
    public int Id { get; set; }
    public long ConnectionId { get; set; }
    public Connection Connection { get; set; } = null!;
    public int ProductId { get; set; }
    public Product Product { get; set; } = null!;
    public DateTime IncidentDate { get; set; } = DateTime.UtcNow;
    public required string Description { get; set; }
    public decimal ReplacementFee { get; set; }
    public int RecordedById { get; set; }
    public Employee RecordedBy { get; set; } = null!;
    public bool Settled { get; set; } = false;
}

/// <summary>Statutory tax rate, per-service security deposits, and bulk corporate discount tiers.</summary>
public static class FinancialConstants
{
    public const decimal ServiceTaxRate = 0.1224m; // 12.24% government service tax

    /// <summary>Returns the base refundable security deposit in USD for a service type code.</summary>
    public static decimal GetSecurityDeposit(string type) => type switch
    {
        "D" => 325m, // Dial-up refundable security deposit
        "B" => 500m, // Broadband refundable security deposit
        "T" => 250m, // Landline refundable security deposit
        _ => 0m
    };

    /// <summary>Returns the bulk connection deposit discount percentage (25%–100%) for corporate tiers.</summary>
    public static int GetBulkDiscountPercent(int connectionCount)
    {
        var qty = Math.Max(1, connectionCount);
        if (qty > 50) return 100;
        if (qty >= 25) return 75;
        if (qty >= 15) return 50;
        if (qty >= 10) return 25;
        return 0;
    }
}

public sealed class Invoice
{
    public long Id { get; set; }
    public long ConnectionId { get; set; }
    public Connection Connection { get; set; } = null!;
    public string InvoiceNumber { get; set; } = "";
    public DateTime BillingPeriodStart { get; set; } = DateTime.UtcNow;
    public DateTime BillingPeriodEnd { get; set; } = DateTime.UtcNow.AddMonths(1);
    public DateTime? DueDate { get; set; }
    public decimal RentalAmount { get; set; }
    public decimal LocalMinutes { get; set; }
    public decimal StdMinutes { get; set; }
    public decimal MobileMinutes { get; set; }
    public decimal CallUsageAmount { get; set; }
    public decimal EquipmentFee { get; set; }
    public decimal Subtotal { get; set; }
    // Legacy breakdown stays readable; new service invoices keep deposit/discount fields zero.
    public decimal DiscountAmount { get; set; }
    public int DiscountPercent { get; set; }
    public decimal TaxRate { get; set; } = FinancialConstants.ServiceTaxRate;
    public decimal TaxAmount { get; set; }
    public decimal DepositAmount { get; set; }
    public decimal PreviousDueBalance { get; set; }
    public decimal TotalAmount { get; set; }
    public decimal PaidAmount { get; set; }
    public decimal DueAmount { get; set; }
    public string Status { get; set; } = "Unpaid"; // Unpaid, Paid, RolledOver
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public int? CreatedById { get; set; }
    public Employee? CreatedBy { get; set; }
    public DateTime? PaidAt { get; set; }
    public int? PaidById { get; set; }
    public Employee? PaidBy { get; set; }
    public List<PaymentTransaction> Payments { get; set; } = [];
}

public sealed class PaymentTransaction
{
    public long Id { get; set; }
    public long InvoiceId { get; set; }
    public Invoice Invoice { get; set; } = null!;
    public decimal Amount { get; set; }
    public DateTime PaidAt { get; set; } = DateTime.UtcNow;
    public int PaidById { get; set; }
    public Employee PaidBy { get; set; } = null!;
    public int? RetailShopId { get; set; }
    public RetailShop? RetailShop { get; set; }
    public string Channel { get; set; } = "CityOffice"; // CityOffice | RetailOutlet | CustomerPortal
    public string Method { get; set; } = "Cash"; // Cash | BankTransfer | Cheque | Card | Online | PayPal
    public string? Reference { get; set; }
    public string? Note { get; set; }
    // Idempotency key preventing duplicate payment receipts on client retry.
    public string? OperationId { get; set; }
    public string? RequestFingerprint { get; set; }
    public DateTime? ReversedAt { get; set; }
    public int? ReversedById { get; set; }
    public Employee? ReversedBy { get; set; }
    public string? ReversalReason { get; set; }
}

public sealed class StockMovement
{
    public long Id { get; set; }
    public int ProductId { get; set; }
    public Product Product { get; set; } = null!;
    public required string MovementType { get; set; } // Receipt | Issue | Return | ReplaceOut | Adjustment
    public int QuantityDelta { get; set; }
    public int QuantityAfter { get; set; }
    public required string ReferenceType { get; set; } // PurchaseOrder | Connection | Assignment | Manual
    public required string ReferenceId { get; set; }
    public string? SerialNumber { get; set; }
    public string? Note { get; set; }
    public int? ActorId { get; set; }
    public Employee? Actor { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public sealed class EquipmentAssignment
{
    public long Id { get; set; }
    public long ConnectionId { get; set; }
    public Connection Connection { get; set; } = null!;
    public int ProductId { get; set; }
    public Product Product { get; set; } = null!;
    public string? SerialNumber { get; set; }
    public int Quantity { get; set; } = 1;
    public string Status { get; set; } = "Assigned"; // Assigned | Returned | Replaced | Damaged
    public DateTime AssignedAt { get; set; } = DateTime.UtcNow;
    public int? AssignedById { get; set; }
    public Employee? AssignedBy { get; set; }
    public DateTime? ReturnedAt { get; set; }
    public int? ReturnedById { get; set; }
    public Employee? ReturnedBy { get; set; }
    public string? Note { get; set; }
}

public sealed class ServiceFeedback
{
    public long Id { get; set; }
    public long OrderId { get; set; }
    public int RecordedById { get; set; }
    public Employee RecordedBy { get; set; } = null!;
    public int Rating { get; set; }
    public required string Comment { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public sealed class CustomerDocument
{
    public int Id { get; set; }
    public int CustomerId { get; set; }
    public Customer Customer { get; set; } = null!;
    public required string DocumentType { get; set; } // 'AddressProof', 'RegistrationForm', 'PaymentReceipt', 'Other'
    public required string Title { get; set; }
    public required string FilePathOrUrl { get; set; }
    public string? OriginalFileName { get; set; }
    public string? ContentType { get; set; }
    public long? FileSizeBytes { get; set; }
    public int Year { get; set; }
    public required string CityCode { get; set; }
    public City? City { get; set; }
    public DateTime UploadedAt { get; set; } = DateTime.UtcNow;
    public int UploadedById { get; set; }
    public Employee UploadedBy { get; set; } = null!;
}

public sealed class PlanChangeRequest
{
    public int Id { get; set; }
    public long ConnectionId { get; set; }
    public Connection Connection { get; set; } = null!;
    public int TargetPlanId { get; set; }
    public ServicePlan TargetPlan { get; set; } = null!;
    public DateTime RequestedAt { get; set; } = DateTime.UtcNow;
    public int? RequestedById { get; set; }
    public Employee? RequestedBy { get; set; }
    public string Status { get; set; } = "Pending"; // 'Pending', 'Approved', 'Rejected'
    public string? Note { get; set; }
    public int? ReviewedById { get; set; }
    public Employee? ReviewedBy { get; set; }
    public DateTime? ReviewedAt { get; set; }
}

public sealed class ConnectionLifecycleRequest
{
    public int Id { get; set; }
    public long ConnectionId { get; set; }
    public Connection Connection { get; set; } = null!;
    public required string Action { get; set; } // 'Suspend', 'Reactivate', 'Terminate'
    public DateTime RequestedAt { get; set; } = DateTime.UtcNow;
    public int? RequestedById { get; set; }
    public Employee? RequestedBy { get; set; }
    public string Status { get; set; } = "Pending"; // 'Pending', 'Approved', 'Rejected'
    public string? Reason { get; set; }
    public string? ReviewNote { get; set; }
    public int? ReviewedById { get; set; }
    public Employee? ReviewedBy { get; set; }
    public DateTime? ReviewedAt { get; set; }
}

public sealed class CustomerQuery
{
    public int Id { get; set; }
    public int CustomerId { get; set; }
    public Customer Customer { get; set; } = null!;
    public required string Subject { get; set; }
    public required string Category { get; set; } // 'Billing', 'Technical', 'Plan', 'General'
    public required string Question { get; set; }
    public string? Answer { get; set; }
    public string Status { get; set; } = "Open"; // 'Open', 'Answered', 'Closed'
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public int? CreatedById { get; set; }
    public Employee? CreatedBy { get; set; }
    public DateTime? AnsweredAt { get; set; }
    public int? AnsweredById { get; set; }
    public Employee? AnsweredBy { get; set; }
    public DateTime? ClosedAt { get; set; }
    public int? ClosedById { get; set; }
    public Employee? ClosedBy { get; set; }
    public bool IsFaq { get; set; } = false;
}
