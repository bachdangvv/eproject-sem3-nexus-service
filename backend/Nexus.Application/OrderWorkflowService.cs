using System.ComponentModel.DataAnnotations;
using System.Text.RegularExpressions;
using Nexus.Domain;

namespace Nexus.Application;

/// <summary>Uploaded file stream metadata attached to a SurveyReport or InstallationReport.</summary>
public sealed record WorkflowAttachmentUpload(
    Stream Content,
    string FileName,
    string ContentType,
    long SizeBytes);

/// <summary>DTO representing a Stage 1 (Deposit) or Stage 2 (Post-Survey Adjustment) payment submission and confirmation.</summary>
public sealed record OrderStagePaymentView(
    long Id,
    string Stage,
    string Status,
    string OperationId,
    decimal Amount,
    string Method,
    string Reference,
    string Note,
    string SubmittedBy,
    DateTime SubmittedAt,
    int? RetailShopId,
    string? ConfirmedBy,
    DateTime? ConfirmedAt,
    string? RejectionReason,
    decimal RefundedAmount,
    DateTime? RefundedAt,
    string? RefundedBy,
    string? RefundReference,
    string? RefundNote);

/// <summary>DTO for a material/hardware item proposed in a SurveyReport and approved by Tech Lead.</summary>
public sealed record SurveyMaterialItemView(
    long Id,
    string ItemName,
    string Unit,
    decimal Quantity,
    decimal UnitPrice,
    decimal ApprovedQuantity,
    decimal ApprovedUnitPrice,
    string? Note);

/// <summary>DTO for a versioned SurveyReport including field metrics, materials, attachment, and Tech Lead repricing.</summary>
public sealed record SurveyReportView(
    long Id,
    int Version,
    decimal? DistanceMeters,
    bool DistanceOk,
    bool ServerAvailable,
    bool? LandlineFeasible,
    int? RecommendedProductId,
    string? RecommendedProductName,
    decimal ProposedEquipmentFee,
    decimal ProposedInstallationFee,
    string SiteNotes,
    int? AttachmentDocumentId,
    string? AttachmentFileName,
    string SurveyedBy,
    DateTime SurveyedAt,
    string Decision,
    string? ReviewedBy,
    DateTime? ReviewedAt,
    string? ReviewNote,
    decimal ApprovedEquipmentFee,
    decimal ApprovedMaterialFee,
    decimal ApprovedInstallationFee,
    decimal ApprovedSubtotal,
    decimal TaxRate,
    decimal TaxAmount,
    decimal ApprovedAdditionalTotal,
    IReadOnlyList<SurveyMaterialItemView> Materials);

/// <summary>DTO for a material item delivered to the customer during installation.</summary>
public sealed record InstallationMaterialItemView(
    long Id,
    string ItemName,
    string Unit,
    decimal Quantity,
    string? Note);

/// <summary>DTO for a versioned InstallationReport including equipment serial, test metrics, materials, and Tech Lead review.</summary>
public sealed record InstallationReportView(
    long Id,
    int Version,
    int? AssignedProductId,
    string? AssignedProductName,
    string? SerialNumber,
    int EquipmentQuantity,
    string? PortOrLineCode,
    bool SignalTestPassed,
    int? MeasuredSpeedKbps,
    string SignalNote,
    string CustomerRepresentative,
    bool CustomerAccepted,
    string HandoverNote,
    int? AttachmentDocumentId,
    string? AttachmentFileName,
    string InstalledBy,
    DateTime InstalledAt,
    string Decision,
    string? ReviewedBy,
    DateTime? ReviewedAt,
    string? ReviewNote,
    IReadOnlyList<InstallationMaterialItemView> Materials);

/// <summary>Composite 8-step workflow projection for a ServiceOrder.</summary>
public sealed record OrderWorkflowView(
    OrderView Order,
    decimal DepositRequired,
    decimal DepositCollected,
    decimal DepositRefunded,
    string DepositStatus,
    decimal AdditionalChargeSubtotal,
    decimal AdditionalChargeTax,
    decimal AdditionalChargeTotal,
    decimal AdditionalChargePaid,
    decimal AdditionalChargeRefunded,
    decimal AdditionalChargeRemaining,
    int? RequestedProductId,
    string? RequestedProductName,
    IReadOnlyList<OrderStagePaymentView> StagePayments,
    IReadOnlyList<SurveyReportView> SurveyReports,
    IReadOnlyList<InstallationReportView> InstallationReports);

/// <summary>Input for submitting Stage 1 (initial deposit) or Stage 2 (post-survey adjustment) payment.</summary>
public sealed record StagePaymentSubmitInput(
    [property: Range(typeof(decimal), "0", "9999999999.99")] decimal Amount,
    [property: Required, StringLength(70, MinimumLength = 8), RegularExpression("^[a-zA-Z0-9_-]{8,70}$")] string OperationId,
    [property: StringLength(30), RegularExpression("^(Cash|BankTransfer|Cheque|Card|Online|Waiver|NoCharge)?$")] string Method,
    [property: Required, StringLength(100)] string Reference,
    [property: StringLength(500)] string? Note);

/// <summary>Input for Billing confirmation of a Stage 1 or Stage 2 payment.</summary>
public sealed record BillingConfirmInput([property: StringLength(500)] string? Note = null);

/// <summary>Input for Billing rejection of a submitted Stage 1 or Stage 2 payment.</summary>
public sealed record BillingRejectInput([property: Required, StringLength(500)] string Reason);

/// <summary>Input for Billing refund of a confirmed Stage 2 payment after order cancellation.</summary>
public sealed record StagePaymentRefundInput(
    [property: Range(typeof(decimal), "0.01", "9999999999.99")] decimal Amount,
    [property: Required, StringLength(70, MinimumLength = 8), RegularExpression("^[a-zA-Z0-9_-]{8,70}$")] string OperationId,
    [property: Required, StringLength(30), RegularExpression("^(Cash|BankTransfer|Cheque|Card|Online)$")] string Method,
    [property: Required, StringLength(100)] string Reference,
    [property: Required, StringLength(500)] string Note);

/// <summary>Material line item proposed by Technical during field survey.</summary>
public sealed record SurveyMaterialInput(
    [property: Required, StringLength(160)] string ItemName,
    [property: StringLength(30)] string? Unit,
    [property: Range(typeof(decimal), "0.01", "99999999.99")] decimal Quantity,
    [property: Range(typeof(decimal), "0", "9999999999.99")] decimal UnitPrice,
    [property: StringLength(300)] string? Note = null);

/// <summary>Input for Technical submission of a structured SurveyReport (Step 4).</summary>
public sealed record SubmitSurveyReportInput(
    [property: Range(typeof(decimal), "0", "99999999.99")] decimal? DistanceMeters,
    bool DistanceOk,
    bool ServerAvailable,
    bool? LandlineFeasible,
    [property: Range(1, int.MaxValue)] int? RecommendedProductId,
    [property: Range(typeof(decimal), "0", "9999999999.99")] decimal ProposedEquipmentFee,
    [property: Range(typeof(decimal), "0", "9999999999.99")] decimal ProposedInstallationFee,
    [property: StringLength(1000)] string? SiteNotes,
    IReadOnlyList<SurveyMaterialInput>? Materials = null);

/// <summary>Tech Lead approved quantity/price override for a survey material item.</summary>
public sealed record ReviewSurveyMaterialInput(
    [property: Range(1, long.MaxValue)] long Id,
    [property: Range(typeof(decimal), "0", "99999999.99")] decimal ApprovedQuantity,
    [property: Range(typeof(decimal), "0", "9999999999.99")] decimal ApprovedUnitPrice);

/// <summary>Input for Tech Lead review and repricing of a SurveyReport (Step 5).</summary>
public sealed record ReviewSurveyReportInput(
    [property: Required, RegularExpression("^(Approved|RejectedForResurvey|NotFeasible)$")] string Decision,
    [property: Range(typeof(decimal), "0", "9999999999.99")] decimal ApprovedEquipmentFee,
    [property: Range(typeof(decimal), "0", "9999999999.99")] decimal ApprovedInstallationFee,
    [property: StringLength(1000)] string? ReviewNote = null,
    IReadOnlyList<ReviewSurveyMaterialInput>? Materials = null);

/// <summary>Material line item delivered to customer during installation.</summary>
public sealed record InstallationMaterialInput(
    [property: Required, StringLength(160)] string ItemName,
    [property: StringLength(30)] string? Unit,
    [property: Range(typeof(decimal), "0.01", "99999999.99")] decimal Quantity,
    [property: StringLength(300)] string? Note = null);

/// <summary>Input for Technical submission of a structured InstallationReport (Step 7).</summary>
public sealed record SubmitInstallationReportInput(
    [property: Range(1, int.MaxValue)] int? AssignedProductId,
    [property: StringLength(80)] string? SerialNumber,
    [property: Range(1, 10000)] int? EquipmentQuantity,
    [property: StringLength(80)] string? PortOrLineCode,
    bool SignalTestPassed,
    [property: Range(0, 100000000)] int? MeasuredSpeedKbps,
    [property: StringLength(500)] string? SignalNote,
    [property: Required, StringLength(120)] string CustomerRepresentative,
    bool CustomerAccepted,
    [property: StringLength(1000)] string? HandoverNote,
    IReadOnlyList<InstallationMaterialInput>? Materials = null);

/// <summary>Input for Tech Lead acceptance/activation or rework rejection of an InstallationReport (Step 8).</summary>
public sealed record ReviewInstallationReportInput(
    [property: Required, RegularExpression("^(Approved|RejectedForRework)$")] string Decision,
    [property: StringLength(1000)] string? ReviewNote = null);

/// <summary>Persistence port for the 8-step TechLead order workflow, stage payments, survey reports, and installation reports.</summary>
public interface IOrderWorkflowStore
{
    Task<ServiceOrder?> FindWorkflowOrderAsync(OrderNumber number, bool tracking = true);
    Task<IReadOnlyList<ServiceOrder>> ListOrdersByStatusesAsync(OrderStatus[] statuses, string? q = null);
    Task<OrderStagePayment?> FindStagePaymentByOperationIdAsync(string operationId);
    Task<OrderStagePaymentRefund?> FindStagePaymentRefundByOperationIdAsync(string operationId);
    Task SaveWorkflowAsync(ServiceOrder order);
}

/// <summary>
/// Orchestrates the mandatory 8-step order provisioning workflow:
/// Retail order -> Stage 1 Deposit -> Billing Confirm -> Technical Survey Report ->
/// Tech Lead Review & Reprice (+12.24% tax) -> Billing Confirm Stage 2 ->
/// Technical Installation Report -> Tech Lead Acceptance & Activation.
/// </summary>
public sealed class OrderWorkflowService(
    IOrderWorkflowStore store,
    IOperationsStore operations,
    ICatalogStore catalog,
    IInventoryStore inventory,
    IDocumentStorage documentStorage,
    IPushNotificationPublisher? push = null,
    NotificationService? notifications = null)
{
    private readonly IPushNotificationPublisher _push = push ?? NullPushNotificationPublisher.Instance;

    private Task NotifyAsync(params NotificationDraft[] drafts) =>
        notifications is null ? Task.CompletedTask : notifications.NotifyManyAsync(drafts);

    private Task PushAsync(string topic, string title, string body, string route, string orderCode) =>
        _push.NotifyTopicAsync(
            topic,
            title,
            body,
            new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["route"] = route,
                ["orderCode"] = orderCode
            });
    private static readonly Regex OperationIdPattern = new("^[a-zA-Z0-9_-]{8,70}$", RegexOptions.Compiled);
    private static readonly HashSet<string> AllowedPaymentMethods = new(StringComparer.Ordinal)
    {
        "Cash", "BankTransfer", "Cheque", "Card", "Online"
    };
    private static readonly HashSet<string> AllowedAttachmentTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        "application/pdf", "image/jpeg", "image/png", "image/webp"
    };
    private static readonly HashSet<string> AllowedAttachmentExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".pdf", ".jpg", ".jpeg", ".png", ".webp"
    };

    /// <summary>Returns the full 8-step workflow details for an order (optionally verifying customer ownership).</summary>
    public async Task<OrderWorkflowView> GetWorkflowAsync(string code, int? ownerCustomerId = null)
    {
        var order = await FindOrderAsync(code, tracking: false);
        if (ownerCustomerId.HasValue && order.Request.CustomerId != ownerCustomerId.Value)
            throw new UseCaseException(UseCaseFailure.NotFound);
        return ToView(order);
    }

    /// <summary>Lists orders currently awaiting Billing confirmation (Stage 1 deposit or Stage 2 post-survey adjustment).</summary>
    public async Task<IReadOnlyList<OrderWorkflowView>> ListPendingBillingAsync(string? stage = null, string? q = null)
    {
        var statuses = stage?.Trim().ToLowerInvariant() switch
        {
            "initial" or "stage1" => new[] { OrderStatus.PendingInitialBilling },
            "final" or "stage2" => new[] { OrderStatus.PendingFinalBilling },
            _ => new[] { OrderStatus.PendingInitialBilling, OrderStatus.PendingFinalBilling }
        };
        var orders = await store.ListOrdersByStatusesAsync(statuses, q?.Trim());
        return orders.Select(ToView).ToArray();
    }

    /// <summary>Lists orders in specified workflow statuses for Technical or Tech Lead queues.</summary>
    public async Task<IReadOnlyList<OrderWorkflowView>> ListQueueAsync(OrderStatus[] statuses, string? q = null)
    {
        var orders = await store.ListOrdersByStatusesAsync(statuses, q?.Trim());
        return orders.Select(ToView).ToArray();
    }

    /// <summary>Step 2 (Retail): Submits Stage 1 security deposit payment receipt (or $0 bulk waiver) for Billing confirmation.</summary>
    public async Task<OrderWorkflowView> SubmitInitialPaymentAsync(string code, StagePaymentSubmitInput input, int actorId)
    {
        var operationId = ValidateOperationId(input.OperationId);
        ValidateMoney(input.Amount);
        var reference = ValidateRequiredText(input.Reference, 100, "A payment receipt reference is required (max 100 characters).");
        var note = ValidateOptionalText(input.Note, 500, "Note cannot exceed 500 characters.");

        var order = await FindOrderAsync(code);
        var existing = await store.FindStagePaymentByOperationIdAsync(operationId);
        if (existing is not null)
        {
            EnsureSameStagePayment(existing, order.Id, "InitialDeposit", input, actorId);
            return ToView(await FindOrderAsync(code, tracking: false));
        }

        if (order.Deposit is null)
            throw new UseCaseException(UseCaseFailure.Conflict, "Order security deposit ledger is not initialized.");

        var requiredRemaining = Math.Max(0m, order.Deposit.RequiredAmount - order.Deposit.CollectedAmount);
        if (input.Amount != requiredRemaining)
            throw new UseCaseException(UseCaseFailure.InvalidInput,
                $"Stage 1 deposit submission must equal the required security deposit (${requiredRemaining:0.00}).");

        if (order.StagePayments.Any(p => p.Stage == "InitialDeposit" && p.Status == "PendingBilling"))
            throw new UseCaseException(UseCaseFailure.Conflict, "An initial deposit submission is already awaiting Billing confirmation.");

        var actor = await operations.FindEmployeeByIdAsync(actorId)
            ?? throw new UseCaseException(UseCaseFailure.Unauthorized);

        var method = requiredRemaining == 0m
            ? "Waiver"
            : NormalizePaymentMethod(input.Method);

        order.StagePayments.Add(new OrderStagePayment
        {
            Stage = "InitialDeposit",
            Status = "PendingBilling",
            OperationId = operationId,
            Amount = input.Amount,
            Method = method,
            Reference = reference,
            Note = note,
            SubmittedById = actorId,
            SubmittedAt = DateTime.UtcNow,
            RetailShopId = actor.RetailShopId
        });

        order.SubmitInitialPayment(actorId,
            requiredRemaining == 0m
                ? $"Retail submitted 100% bulk deposit waiver declaration (Ref: {reference})."
                : $"Retail submitted Stage 1 deposit receipt (${input.Amount:0.00}, {method}, Ref: {reference}).");

        var created = await SaveWithConflictHandlingAsync(order, operationId, "InitialDeposit", input, actorId);
        if (created)
        {
            await PushAsync(
                PushTopics.Billing,
                "New Deposit to Confirm",
                requiredRemaining == 0m
                    ? $"Order {order.Code} bulk waiver submitted by Retail."
                    : $"Order {order.Code} Stage 1 deposit awaiting Billing confirmation.",
                "/billing/confirmations",
                order.Code);

            await NotifyAsync(
                new NotificationDraft(
                    Roles.Billing,
                    null,
                    "New Deposit to Confirm",
                    requiredRemaining == 0m
                        ? $"Order {order.Code} bulk waiver submitted by Retail."
                        : $"Order {order.Code} Stage 1 deposit awaiting Billing confirmation.",
                    "/billing/confirmations",
                    order.Code),
                new NotificationDraft(
                    Roles.Customer,
                    order.Request.CustomerId,
                    "Initial Deposit Submitted",
                    $"Stage 1 deposit for order {order.Code} was submitted and is awaiting Billing confirmation.",
                    "/customer/orders",
                    order.Code));
        }
        return ToView(await FindOrderAsync(code, tracking: false));
    }

    /// <summary>Step 3 (Billing Approve): Confirms Stage 1 deposit, posts to SecurityDeposits ledger, and dispatches to Technical survey.</summary>
    public async Task<OrderWorkflowView> ConfirmInitialPaymentAsync(string code, BillingConfirmInput? input, int actorId)
    {
        var confirmNote = ValidateOptionalText(input?.Note, 500, "Confirmation note cannot exceed 500 characters.");
        var order = await FindOrderAsync(code);
        var pending = order.StagePayments
            .Where(p => p.Stage == "InitialDeposit" && p.Status == "PendingBilling")
            .OrderByDescending(p => p.Id)
            .FirstOrDefault()
            ?? throw new UseCaseException(UseCaseFailure.Conflict, "No pending Stage 1 deposit submission found to confirm.");

        if (order.Deposit is null)
            throw new UseCaseException(UseCaseFailure.Conflict, "Order security deposit ledger is not initialized.");

        var now = DateTime.UtcNow;
        pending.Status = "Confirmed";
        pending.ConfirmedById = actorId;
        pending.ConfirmedAt = now;

        // Post confirmed Stage 1 funds into the canonical SecurityDeposits ledger so refunds & activation checks stay unified.
        if (pending.Amount > 0m)
        {
            if (order.Deposit.CollectedAmount + pending.Amount > order.Deposit.RequiredAmount)
                throw new UseCaseException(UseCaseFailure.Conflict, "Confirmed deposit would exceed required deposit.");

            order.Deposit.CollectedAmount += pending.Amount;
            order.Deposit.Transactions.Add(new DepositTransaction
            {
                OperationId = $"stage1-{pending.OperationId}",
                Kind = "Collection",
                Amount = pending.Amount,
                Method = pending.Method,
                Reference = pending.Reference,
                Note = TextGuard.Truncate(string.IsNullOrWhiteSpace(confirmNote)
                    ? $"Billing confirmed Retail Stage 1 deposit receipt (Ref: {pending.Reference})."
                    : confirmNote, 500),
                At = now,
                ActorId = actorId,
                RetailShopId = pending.RetailShopId,
                CollectedAfter = order.Deposit.CollectedAmount,
                RefundedAfter = order.Deposit.RefundedAmount
            });
        }

        order.ConfirmInitialPayment(actorId,
            string.IsNullOrWhiteSpace(confirmNote)
                ? $"Billing confirmed Stage 1 deposit (${pending.Amount:0.00}, Ref: {pending.Reference}). Dispatched to Technical for field survey."
                : confirmNote);

        try { await store.SaveWorkflowAsync(order); }
        catch (StoreWriteException)
        {
            throw new UseCaseException(UseCaseFailure.Conflict, "Order or deposit changed concurrently. Refresh and try again.");
        }

        await PushAsync(
            PushTopics.Technical,
            "New Site Survey Ready",
            $"Order {order.Code} deposit confirmed — ready for field survey.",
            "/technical/survey",
            order.Code);

        await NotifyAsync(
            new NotificationDraft(
                Roles.Technical,
                null,
                "New Site Survey Ready",
                $"Order {order.Code} deposit confirmed — ready for field survey.",
                $"/technical/assessments/{order.Code}",
                order.Code),
            new NotificationDraft(
                Roles.Retail,
                null,
                "Stage 1 Deposit Confirmed",
                $"Billing confirmed Stage 1 deposit for order {order.Code}. Dispatched for field survey.",
                "/retail/orders",
                order.Code),
            new NotificationDraft(
                Roles.Customer,
                order.Request.CustomerId,
                "Deposit Confirmed — Survey Scheduled",
                $"Billing confirmed your Stage 1 deposit for order {order.Code}. Technical team will perform the site survey.",
                "/customer/orders",
                order.Code));

        return ToView(await FindOrderAsync(code, tracking: false));
    }

    /// <summary>Step 3 (Billing Reject): Rejects Stage 1 deposit submission and returns order to Retail (Pending).</summary>
    public async Task<OrderWorkflowView> RejectInitialPaymentAsync(string code, BillingRejectInput input, int actorId)
    {
        var reason = ValidateRequiredText(input.Reason, 500, "Enter a rejection reason (max 500 characters).");

        var order = await FindOrderAsync(code);
        var pending = order.StagePayments
            .Where(p => p.Stage == "InitialDeposit" && p.Status == "PendingBilling")
            .OrderByDescending(p => p.Id)
            .FirstOrDefault()
            ?? throw new UseCaseException(UseCaseFailure.Conflict, "No pending Stage 1 deposit submission found to reject.");

        pending.Status = "Rejected";
        pending.ConfirmedById = actorId;
        pending.ConfirmedAt = DateTime.UtcNow;
        pending.RejectionReason = reason;

        order.RejectInitialPayment(actorId, reason);

        try { await store.SaveWorkflowAsync(order); }
        catch (StoreWriteException)
        {
            throw new UseCaseException(UseCaseFailure.Conflict, "Order changed concurrently. Refresh and try again.");
        }

        await PushAsync(
            PushTopics.Retail,
            "Deposit Rejected by Billing",
            $"Order {order.Code} Stage 1 deposit was rejected — open order to review details.",
            "/retail/orders",
            order.Code);

        await NotifyAsync(
            new NotificationDraft(
                Roles.Retail,
                null,
                "Deposit Rejected by Billing",
                $"Order {order.Code} Stage 1 deposit was rejected: {reason}",
                "/retail/orders",
                order.Code));

        return ToView(await FindOrderAsync(code, tracking: false));
    }

    /// <summary>Step 4 (Technical): Submits a structured SurveyReport with optional materials and site attachment archived in CustomerDocuments.</summary>
    public async Task<OrderWorkflowView> SubmitSurveyReportAsync(
        string code,
        SubmitSurveyReportInput input,
        int actorId,
        WorkflowAttachmentUpload? attachment = null,
        CancellationToken cancellationToken = default)
    {
        if (input.DistanceMeters is < 0 or > 99999999.99m || (input.DistanceMeters is { } dm && decimal.Round(dm, 2) != dm))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Distance meters must be between 0 and 99,999,999.99 with at most two decimal places.");
        ValidateMoney(input.ProposedEquipmentFee);
        ValidateMoney(input.ProposedInstallationFee);
        var siteNotes = ValidateOptionalText(input.SiteNotes, 1000, "Site notes cannot exceed 1000 characters.");

        var order = await FindOrderAsync(code);
        if (order.Status != OrderStatus.SurveyPending)
            throw new UseCaseException(UseCaseFailure.Conflict, "Survey reports can only be submitted while the order is in SurveyPending.");

        var needsLandline = order.Request.Type == "D" && !order.Request.HasNexusLandline;
        if (needsLandline && input.LandlineFeasible is null)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Check landline feasibility for this Dial-Up order.");

        int? productId;
        if (order.Request.RequestedProductId.HasValue)
        {
            if (input.RecommendedProductId.HasValue && input.RecommendedProductId != order.Request.RequestedProductId)
                throw new UseCaseException(UseCaseFailure.InvalidInput, "Equipment is locked to the router selected when the service order was created.");
            productId = order.Request.RequestedProductId;
        }
        else
        {
            productId = input.RecommendedProductId;
        }
        if (productId.HasValue)
        {
            var prod = await catalog.FindProductAsync(productId.Value);
            if (prod is null || !prod.Active)
                throw new UseCaseException(UseCaseFailure.InvalidInput, "Selected recommended equipment was not found or is inactive.");
        }

        var validatedMaterials = new List<SurveyMaterialItem>();
        if (input.Materials is not null)
        {
            foreach (var item in input.Materials)
            {
                var itemName = ValidateRequiredText(item.ItemName, 160, "Each survey material item requires a name (max 160 characters).");
                var unit = string.IsNullOrWhiteSpace(item.Unit) ? "unit" : ValidateRequiredText(item.Unit, 30, "Material unit cannot exceed 30 characters.");
                var matNote = string.IsNullOrWhiteSpace(item.Note) ? null : ValidateRequiredText(item.Note, 300, "Material note cannot exceed 300 characters.");
                ValidateQuantity(item.Quantity);
                ValidateMoney(item.UnitPrice);

                validatedMaterials.Add(new SurveyMaterialItem
                {
                    ItemName = itemName,
                    Unit = unit,
                    Quantity = item.Quantity,
                    UnitPrice = item.UnitPrice,
                    ApprovedQuantity = item.Quantity,
                    ApprovedUnitPrice = item.UnitPrice,
                    Note = matNote
                });
            }
        }

        var nextVersion = (order.SurveyReports.Count > 0 ? order.SurveyReports.Max(r => r.Version) : 0) + 1;
        var attachmentDoc = await SaveAttachmentDocumentAsync(order, "SurveyReport",
            $"Survey Report v{nextVersion} - {order.Code}", actorId, attachment, cancellationToken);

        try
        {
            var report = new SurveyReport
            {
                Version = nextVersion,
                DistanceMeters = input.DistanceMeters,
                DistanceOk = input.DistanceOk,
                ServerAvailable = input.ServerAvailable,
                LandlineFeasible = needsLandline ? input.LandlineFeasible : null,
                RecommendedProductId = productId,
                ProposedEquipmentFee = decimal.Round(input.ProposedEquipmentFee, 2),
                ProposedInstallationFee = decimal.Round(input.ProposedInstallationFee, 2),
                SiteNotes = siteNotes,
                AttachmentDocument = attachmentDoc,
                SurveyedById = actorId,
                SurveyedAt = DateTime.UtcNow,
                Decision = "Pending",
                Materials = validatedMaterials
            };

            order.SubmitSurveyReport(report, actorId);
            await store.SaveWorkflowAsync(order);
        }
        catch (StoreWriteException)
        {
            if (attachmentDoc is not null) await documentStorage.DeleteAsync(attachmentDoc.FilePathOrUrl, CancellationToken.None);
            throw new UseCaseException(UseCaseFailure.Conflict, "Order changed concurrently. Refresh and try again.");
        }
        catch
        {
            if (attachmentDoc is not null) await documentStorage.DeleteAsync(attachmentDoc.FilePathOrUrl, CancellationToken.None);
            throw;
        }

        await PushAsync(
            PushTopics.TechLead,
            "Survey Ready for Review",
            $"Order {order.Code} survey v{nextVersion} awaiting technical approval.",
            "/techlead/review",
            order.Code);

        await NotifyAsync(
            new NotificationDraft(
                Roles.TechLead,
                null,
                "Survey Ready for Review",
                $"Order {order.Code} survey v{nextVersion} awaiting technical approval.",
                "/tech-lead/surveys",
                order.Code));

        return ToView(await FindOrderAsync(code, tracking: false));
    }

    /// <summary>Step 5 (Tech Lead): Reviews latest SurveyReport, decides feasibility, and reprices equipment/material/installation charges (+12.24% tax).</summary>
    public async Task<OrderWorkflowView> ReviewSurveyReportAsync(string code, ReviewSurveyReportInput input, int actorId)
    {
        ValidateMoney(input.ApprovedEquipmentFee);
        ValidateMoney(input.ApprovedInstallationFee);
        var reviewNote = string.IsNullOrWhiteSpace(input.ReviewNote)
            ? null
            : ValidateRequiredText(input.ReviewNote, 1000, "Review note cannot exceed 1000 characters.");

        var order = await FindOrderAsync(code);
        var report = order.SurveyReports
            .Where(r => r.Decision == "Pending")
            .OrderByDescending(r => r.Version)
            .FirstOrDefault()
            ?? throw new UseCaseException(UseCaseFailure.Conflict, "No pending Survey Report found for Tech Lead review.");

        decimal approvedMaterialTotal = 0m;
        if (input.Decision == "Approved")
        {
            var overrides = new Dictionary<long, ReviewSurveyMaterialInput>();
            foreach (var ov in input.Materials ?? [])
            {
                if (!overrides.TryAdd(ov.Id, ov))
                    throw new UseCaseException(UseCaseFailure.InvalidInput, $"Duplicate material override ID {ov.Id}.");
            }

            var knownIds = report.Materials.Select(m => m.Id).ToHashSet();
            foreach (var unknownId in overrides.Keys)
            {
                if (!knownIds.Contains(unknownId))
                    throw new UseCaseException(UseCaseFailure.InvalidInput, $"Unknown survey material item ID {unknownId}.");
            }

            foreach (var mat in report.Materials)
            {
                if (overrides.TryGetValue(mat.Id, out var ov))
                {
                    if (ov.ApprovedQuantity < 0m || ov.ApprovedQuantity > 99999999.99m || decimal.Round(ov.ApprovedQuantity, 2) != ov.ApprovedQuantity)
                        throw new UseCaseException(UseCaseFailure.InvalidInput, "Approved material quantity must be non-negative (max 2 decimals).");
                    ValidateMoney(ov.ApprovedUnitPrice);
                    mat.ApprovedQuantity = ov.ApprovedQuantity;
                    mat.ApprovedUnitPrice = ov.ApprovedUnitPrice;
                }
                approvedMaterialTotal += decimal.Round(mat.ApprovedQuantity * mat.ApprovedUnitPrice, 2);
            }
        }

        order.ReviewSurveyReport(
            report,
            input.Decision,
            input.ApprovedEquipmentFee,
            approvedMaterialTotal,
            input.ApprovedInstallationFee,
            reviewNote,
            actorId);

        try { await store.SaveWorkflowAsync(order); }
        catch (StoreWriteException)
        {
            throw new UseCaseException(UseCaseFailure.Conflict, "Order changed concurrently. Refresh and try again.");
        }

        if (input.Decision == "Approved")
        {
            if (order.AdditionalChargeTotal > 0m)
            {
                await PushAsync(
                    PushTopics.Retail,
                    "Extra Charge Approved",
                    $"Order {order.Code} post-survey charge ready for Stage 2 collection.",
                    "/retail/orders",
                    order.Code);

                await NotifyAsync(
                    new NotificationDraft(
                        Roles.Retail,
                        null,
                        "Extra Charge Approved",
                        $"Order {order.Code} post-survey charge (${order.AdditionalChargeTotal:0.00}) ready for Stage 2 collection.",
                        "/retail/orders",
                        order.Code),
                    new NotificationDraft(
                        Roles.Customer,
                        order.Request.CustomerId,
                        "Site Survey Approved",
                        $"Order {order.Code} passed survey. Post-survey charge of ${order.AdditionalChargeTotal:0.00} is ready for Stage 2 payment.",
                        "/customer/orders",
                        order.Code));
            }
            else
            {
                await PushAsync(
                    PushTopics.Billing,
                    "Stage 2 Ready to Dispatch",
                    $"Order {order.Code} approved with no extra charge — confirm to dispatch install.",
                    "/billing/confirmations",
                    order.Code);

                await NotifyAsync(
                    new NotificationDraft(
                        Roles.Billing,
                        null,
                        "Stage 2 Ready to Dispatch",
                        $"Order {order.Code} approved with no extra charge — confirm to dispatch installation.",
                        "/billing/confirmations",
                        order.Code),
                    new NotificationDraft(
                        Roles.Customer,
                        order.Request.CustomerId,
                        "Site Survey Approved",
                        $"Order {order.Code} passed survey with no additional charges and is awaiting installation dispatch.",
                        "/customer/orders",
                        order.Code));
            }
        }
        else if (input.Decision == "RejectedForResurvey")
        {
            await PushAsync(
                PushTopics.Technical,
                "Re-Survey Requested",
                $"Order {order.Code} requires a revised field survey — open order for Tech Lead notes.",
                "/technical/survey",
                order.Code);

            await NotifyAsync(
                new NotificationDraft(
                    Roles.Technical,
                    null,
                    "Re-Survey Requested",
                    $"Order {order.Code} requires a revised field survey — check Tech Lead notes.",
                    $"/technical/assessments/{order.Code}",
                    order.Code));
        }
        else if (input.Decision == "NotFeasible")
        {
            await PushAsync(
                PushTopics.Retail,
                "Order Marked Not Feasible",
                $"Order {order.Code} cannot be provisioned.",
                "/retail/orders",
                order.Code);
            var drafts = new List<NotificationDraft>
            {
                new(
                    Roles.Retail,
                    null,
                    "Order Marked Not Feasible",
                    $"Order {order.Code} cannot be provisioned.",
                    "/retail/orders",
                    order.Code),
                new(
                    Roles.Customer,
                    order.Request.CustomerId,
                    "Order Not Feasible",
                    $"Order {order.Code} cannot be provisioned at the installation address. Any paid deposit will be refunded.",
                    "/customer/orders",
                    order.Code)
            };
            if (order.Deposit is { CollectedAmount: > 0m } deposit && deposit.CollectedAmount > deposit.RefundedAmount)
            {
                await PushAsync(
                    PushTopics.Billing,
                    "Deposit Refund Pending",
                    $"Order {order.Code} marked not feasible — review deposit refund.",
                    "/billing/deposits",
                    order.Code);
                drafts.Add(new NotificationDraft(
                    Roles.Billing,
                    null,
                    "Deposit Refund Pending",
                    $"Order {order.Code} marked not feasible — review deposit refund.",
                    "/billing/deposits",
                    order.Code));
            }
            await NotifyAsync([.. drafts]);
        }

        return ToView(await FindOrderAsync(code, tracking: false));
    }

    /// <summary>Step 6a (Retail or Billing): Submits Stage 2 payment for Tech Lead-approved post-survey equipment/material/installation charges.</summary>
    public async Task<OrderWorkflowView> SubmitFinalPaymentAsync(string code, StagePaymentSubmitInput input, int actorId)
    {
        var operationId = ValidateOperationId(input.OperationId);
        ValidateMoney(input.Amount);
        var reference = ValidateRequiredText(input.Reference, 100, "A payment reference is required (max 100 characters).");
        var note = ValidateOptionalText(input.Note, 500, "Note cannot exceed 500 characters.");

        var order = await FindOrderAsync(code);
        var existing = await store.FindStagePaymentByOperationIdAsync(operationId);
        if (existing is not null)
        {
            EnsureSameStagePayment(existing, order.Id, "InstallationAdjustment", input, actorId);
            return ToView(await FindOrderAsync(code, tracking: false));
        }

        if (order.Status != OrderStatus.PendingFinalBilling)
            throw new UseCaseException(UseCaseFailure.Conflict, "Stage 2 payment can only be submitted while the order is in PendingFinalBilling.");

        var remaining = Math.Max(0m, order.AdditionalChargeTotal - order.AdditionalChargePaid);
        if (input.Amount != remaining)
            throw new UseCaseException(UseCaseFailure.InvalidInput,
                $"Stage 2 payment must match the remaining post-survey charge (${remaining:0.00}).");

        if (order.StagePayments.Any(p => p.Stage == "InstallationAdjustment" && p.Status == "PendingBilling"))
            throw new UseCaseException(UseCaseFailure.Conflict, "A Stage 2 payment is already awaiting Billing confirmation.");

        var actor = await operations.FindEmployeeByIdAsync(actorId)
            ?? throw new UseCaseException(UseCaseFailure.Unauthorized);

        var method = remaining == 0m
            ? "NoCharge"
            : NormalizePaymentMethod(input.Method);

        order.StagePayments.Add(new OrderStagePayment
        {
            Stage = "InstallationAdjustment",
            Status = "PendingBilling",
            OperationId = operationId,
            Amount = input.Amount,
            Method = method,
            Reference = reference,
            Note = note,
            SubmittedById = actorId,
            SubmittedAt = DateTime.UtcNow,
            RetailShopId = actor.RetailShopId
        });

        var created = await SaveWithConflictHandlingAsync(order, operationId, "InstallationAdjustment", input, actorId);
        if (created)
        {
            await PushAsync(
                PushTopics.Billing,
                "Extra Fee to Confirm",
                $"Order {order.Code} Stage 2 payment awaiting Billing confirmation.",
                "/billing/confirmations",
                order.Code);

            await NotifyAsync(
                new NotificationDraft(
                    Roles.Billing,
                    null,
                    "Extra Fee to Confirm",
                    $"Order {order.Code} Stage 2 payment awaiting Billing confirmation.",
                    "/billing/confirmations",
                    order.Code));
        }
        return ToView(await FindOrderAsync(code, tracking: false));
    }

    /// <summary>Step 6b (Billing Approve): Confirms Stage 2 payment (or 1-click $0 confirmation) and dispatches Technical to install.</summary>
    public async Task<OrderWorkflowView> ConfirmFinalPaymentAsync(string code, BillingConfirmInput? input, int actorId)
    {
        var confirmNote = ValidateOptionalText(input?.Note, 500, "Confirmation note cannot exceed 500 characters.");
        var order = await FindOrderAsync(code);
        if (order.Status != OrderStatus.PendingFinalBilling)
            throw new UseCaseException(UseCaseFailure.Conflict, "Final payment confirmation is only allowed in PendingFinalBilling.");

        var pending = order.StagePayments
            .Where(p => p.Stage == "InstallationAdjustment" && p.Status == "PendingBilling")
            .OrderByDescending(p => p.Id)
            .FirstOrDefault();

        var remaining = Math.Max(0m, order.AdditionalChargeTotal - order.AdditionalChargePaid);
        var now = DateTime.UtcNow;

        if (pending is null)
        {
            if (remaining > 0m)
                throw new UseCaseException(UseCaseFailure.Conflict,
                    $"Submit Stage 2 payment (${remaining:0.00}) before Billing confirmation.");

            // Allow 1-click $0 confirmation when no post-survey charges were added.
            pending = new OrderStagePayment
            {
                Stage = "InstallationAdjustment",
                Status = "Confirmed",
                OperationId = $"zero-stage2-{order.Id}-{Guid.NewGuid():N}",
                Amount = 0m,
                Method = "NoCharge",
                Reference = $"ZERO-{order.Code}",
                Note = string.IsNullOrWhiteSpace(confirmNote) ? "No additional post-survey charges required." : confirmNote,
                SubmittedById = actorId,
                SubmittedAt = now,
                ConfirmedById = actorId,
                ConfirmedAt = now
            };
            order.StagePayments.Add(pending);
        }
        else
        {
            pending.Status = "Confirmed";
            pending.ConfirmedById = actorId;
            pending.ConfirmedAt = now;
        }

        order.ConfirmFinalPayment(actorId, pending.Amount,
            string.IsNullOrWhiteSpace(confirmNote)
                ? $"Billing confirmed Stage 2 payment (${pending.Amount:0.00}, Ref: {pending.Reference}). Dispatched to Technical for installation."
                : confirmNote);

        try { await store.SaveWorkflowAsync(order); }
        catch (StoreWriteException)
        {
            throw new UseCaseException(UseCaseFailure.Conflict, "Order changed concurrently. Refresh and try again.");
        }

        await PushAsync(
            PushTopics.Technical,
            "Ready for Installation",
            $"Order {order.Code} Stage 2 cleared by Billing — dispatched for installation.",
            "/technical/install",
            order.Code);

        await NotifyAsync(
            new NotificationDraft(
                Roles.Technical,
                null,
                "Ready for Installation",
                $"Order {order.Code} Stage 2 cleared by Billing — dispatched for installation.",
                "/technical/connections",
                order.Code),
            new NotificationDraft(
                Roles.Retail,
                null,
                "Stage 2 Payment Confirmed",
                $"Billing cleared Stage 2 for order {order.Code}. Technical team dispatched for installation.",
                "/retail/orders",
                order.Code),
            new NotificationDraft(
                Roles.Customer,
                order.Request.CustomerId,
                "Ready for Installation",
                $"Order {order.Code} payment confirmed. Technical team is dispatched for installation.",
                "/customer/orders",
                order.Code));

        return ToView(await FindOrderAsync(code, tracking: false));
    }

    /// <summary>Step 6b (Billing Reject): Rejects Stage 2 payment submission so Retail/Billing can re-enter valid receipt details.</summary>
    public async Task<OrderWorkflowView> RejectFinalPaymentAsync(string code, BillingRejectInput input, int actorId)
    {
        var reason = ValidateRequiredText(input.Reason, 500, "Enter a rejection reason (max 500 characters).");

        var order = await FindOrderAsync(code);
        if (order.Status != OrderStatus.PendingFinalBilling)
            throw new UseCaseException(UseCaseFailure.Conflict, "Stage 2 payments can only be rejected while the order is in PendingFinalBilling.");

        var pending = order.StagePayments
            .Where(p => p.Stage == "InstallationAdjustment" && p.Status == "PendingBilling")
            .OrderByDescending(p => p.Id)
            .FirstOrDefault()
            ?? throw new UseCaseException(UseCaseFailure.Conflict, "No pending Stage 2 payment submission found to reject.");

        pending.Status = "Rejected";
        pending.ConfirmedById = actorId;
        pending.ConfirmedAt = DateTime.UtcNow;
        pending.RejectionReason = reason;
        order.History.Add(new OrderEvent
        {
            Status = order.Status,
            ActorId = actorId,
            Note = TextGuard.Truncate($"Billing rejected Stage 2 payment (Ref: {pending.Reference}): {reason}", 500)
        });

        try { await store.SaveWorkflowAsync(order); }
        catch (StoreWriteException)
        {
            throw new UseCaseException(UseCaseFailure.Conflict, "Order changed concurrently. Refresh and try again.");
        }

        await PushAsync(
            PushTopics.Retail,
            "Extra Fee Rejected by Billing",
            $"Order {order.Code} Stage 2 payment was rejected — open order to review details.",
            "/retail/orders",
            order.Code);

        await NotifyAsync(
            new NotificationDraft(
                Roles.Retail,
                null,
                "Extra Fee Rejected by Billing",
                $"Order {order.Code} Stage 2 payment was rejected: {reason}",
                "/retail/orders",
                order.Code));

        return ToView(await FindOrderAsync(code, tracking: false));
    }

    /// <summary>Refunds confirmed Stage 2 additional charges when an order is cancelled or marked NotFeasible before activation.</summary>
    public async Task<OrderWorkflowView> RefundAdditionalChargeAsync(string code, StagePaymentRefundInput input, int actorId)
    {
        var operationId = ValidateOperationId(input.OperationId);
        ValidateMoney(input.Amount);
        if (input.Amount <= 0m)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "A positive refund amount is required.");
        var method = NormalizePaymentMethod(input.Method, required: true);
        var reference = ValidateRequiredText(input.Reference, 100, "A refund reference is required (max 100 characters).");
        var note = ValidateRequiredText(input.Note, 500, "A refund reason is required (max 500 characters).");

        var order = await FindOrderAsync(code);
        var existingRefund = await store.FindStagePaymentRefundByOperationIdAsync(operationId);
        if (existingRefund is not null)
        {
            EnsureSameStageRefund(existingRefund, order.Id, input.Amount, method, reference, note, actorId);
            return ToView(await FindOrderAsync(code, tracking: false));
        }

        if (order.Status is not (OrderStatus.Cancelled or OrderStatus.NotFeasible) || order.Connection is not null)
            throw new UseCaseException(UseCaseFailure.Conflict, "Refund Stage 2 charges only after cancellation or non-feasibility before activation.");

        var refundable = order.AdditionalChargePaid - order.AdditionalChargeRefunded;
        if (input.Amount > refundable)
            throw new UseCaseException(UseCaseFailure.Conflict, $"Refund exceeds refundable Stage 2 balance (${refundable:0.00}).");

        var confirmed = order.StagePayments
            .Where(p => p.Stage == "InstallationAdjustment" && p.Status == "Confirmed")
            .OrderByDescending(p => p.Id)
            .FirstOrDefault()
            ?? throw new UseCaseException(UseCaseFailure.Conflict, "No confirmed Stage 2 payment found to refund.");

        if (confirmed.RefundedAmount + input.Amount > confirmed.Amount)
            throw new UseCaseException(UseCaseFailure.Conflict, "Refund exceeds confirmed Stage 2 payment amount.");

        var now = DateTime.UtcNow;
        order.AdditionalChargeRefunded = decimal.Round(order.AdditionalChargeRefunded + input.Amount, 2);
        confirmed.RefundedAmount = decimal.Round(confirmed.RefundedAmount + input.Amount, 2);
        confirmed.RefundedAt = now;
        confirmed.RefundedById = actorId;
        confirmed.RefundReference = reference;
        confirmed.RefundNote = note;
        if (confirmed.RefundedAmount >= confirmed.Amount) confirmed.Status = "Refunded";

        var refundEntry = new OrderStagePaymentRefund
        {
            OrderId = order.Id,
            StagePayment = confirmed,
            OperationId = operationId,
            Amount = input.Amount,
            Method = method,
            Reference = reference,
            Note = note,
            RefundedAt = now,
            RefundedById = actorId,
            RefundedAfter = order.AdditionalChargeRefunded
        };
        order.StagePaymentRefunds.Add(refundEntry);
        confirmed.Refunds.Add(refundEntry);

        order.History.Add(new OrderEvent
        {
            Status = order.Status,
            ActorId = actorId,
            Note = TextGuard.Truncate($"Billing refunded Stage 2 charge (${input.Amount:0.00}, {method}, Ref: {reference}): {note}", 500)
        });

        var refundCreated = true;
        try { await store.SaveWorkflowAsync(order); }
        catch (StoreWriteException)
        {
            var retry = await store.FindStagePaymentRefundByOperationIdAsync(operationId);
            if (retry is null)
                throw new UseCaseException(UseCaseFailure.Conflict, "Order changed concurrently. Refresh and retry with the same operation ID.");
            EnsureSameStageRefund(retry, order.Id, input.Amount, method, reference, note, actorId);
            refundCreated = false;
        }

        if (refundCreated)
        {
            await NotifyAsync(
                new NotificationDraft(
                    Roles.Customer,
                    order.Request.CustomerId,
                    "Additional Charge Refunded",
                    $"Billing refunded ${input.Amount:0.00} of Stage 2 charges for order {order.Code}.",
                    "/customer/orders",
                    order.Code));
        }

        return ToView(await FindOrderAsync(code, tracking: false));
    }

    /// <summary>Step 7 (Technical): Submits a structured InstallationReport with equipment serial, delivered materials, test metrics, and optional handover attachment.</summary>
    public async Task<OrderWorkflowView> SubmitInstallationReportAsync(
        string code,
        SubmitInstallationReportInput input,
        int actorId,
        WorkflowAttachmentUpload? attachment = null,
        CancellationToken cancellationToken = default)
    {
        var customerRep = ValidateRequiredText(input.CustomerRepresentative, 120, "Enter the customer representative name who signed handover (max 120 characters).");
        var portOrLine = string.IsNullOrWhiteSpace(input.PortOrLineCode) ? null : ValidateRequiredText(input.PortOrLineCode, 80, "Port or line code cannot exceed 80 characters.");
        var signalNote = ValidateOptionalText(input.SignalNote, 500, "Signal note cannot exceed 500 characters.");
        var handoverNote = ValidateOptionalText(input.HandoverNote, 1000, "Handover note cannot exceed 1000 characters.");
        if (input.EquipmentQuantity is <= 0 or > 10000)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Equipment quantity must be between 1 and 10,000.");
        if (input.MeasuredSpeedKbps is < 0 or > 100000000)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Measured speed cannot be negative.");
        if (!input.SignalTestPassed)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Signal test must pass before submitting the installation report.");
        if (!input.CustomerAccepted)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Customer handover acceptance is required before submitting the installation report.");

        var order = await FindOrderAsync(code);
        if (order.Status != OrderStatus.ReadyForInstallation)
            throw new UseCaseException(UseCaseFailure.Conflict, "Installation reports can only be submitted when the order is ReadyForInstallation.");

        var approvedSurvey = order.SurveyReports
            .Where(r => r.Decision == "Approved")
            .OrderByDescending(r => r.Version)
            .FirstOrDefault();

        int? productId;
        if (order.Request.RequestedProductId.HasValue)
        {
            if (input.AssignedProductId.HasValue && input.AssignedProductId != order.Request.RequestedProductId)
                throw new UseCaseException(UseCaseFailure.InvalidInput, "Installed equipment must match the router locked on the service order.");
            productId = order.Request.RequestedProductId;
        }
        else
        {
            productId = input.AssignedProductId ?? (approvedSurvey is not null ? approvedSurvey.RecommendedProductId : null);
        }
        var orderQty = Math.Max(1, order.Request.ConnectionCount);
        int qty;
        if (order.Request.RequestedProductId.HasValue)
        {
            if (input.EquipmentQuantity.HasValue && input.EquipmentQuantity.Value != orderQty)
                throw new UseCaseException(UseCaseFailure.InvalidInput,
                    $"Installed equipment quantity must match the order's {orderQty} connection line(s).");
            qty = orderQty;
        }
        else
        {
            qty = input.EquipmentQuantity ?? orderQty;
        }
        var normalizedSerial = string.IsNullOrWhiteSpace(input.SerialNumber)
            ? null
            : ValidateRequiredText(input.SerialNumber, 80, "Serial number cannot exceed 80 characters.").ToUpperInvariant();

        if (productId.HasValue)
        {
            var product = await catalog.FindProductAsync(productId.Value);
            if (product is null || !product.Active)
                throw new UseCaseException(UseCaseFailure.InvalidInput, "Assigned equipment product was not found or is inactive.");
            if (product.QuantityInStock < qty)
                throw new UseCaseException(UseCaseFailure.InvalidInput,
                    $"Insufficient equipment stock for '{product.Name}' (required {qty}, available {product.QuantityInStock}).");
            if (normalizedSerial is not null && await inventory.ActiveSerialExistsAsync(normalizedSerial))
                throw new UseCaseException(UseCaseFailure.Conflict,
                    $"Equipment serial '{normalizedSerial}' is already assigned to an active connection.");
        }

        var validatedMaterials = new List<InstallationMaterialItem>();
        if (input.Materials is not null)
        {
            foreach (var item in input.Materials)
            {
                var itemName = ValidateRequiredText(item.ItemName, 160, "Each delivered material item requires a name (max 160 characters).");
                var unit = string.IsNullOrWhiteSpace(item.Unit) ? "unit" : ValidateRequiredText(item.Unit, 30, "Material unit cannot exceed 30 characters.");
                var matNote = string.IsNullOrWhiteSpace(item.Note) ? null : ValidateRequiredText(item.Note, 300, "Material note cannot exceed 300 characters.");
                ValidateQuantity(item.Quantity);

                validatedMaterials.Add(new InstallationMaterialItem
                {
                    ItemName = itemName,
                    Unit = unit,
                    Quantity = item.Quantity,
                    Note = matNote
                });
            }
        }

        var nextVersion = (order.InstallationReports.Count > 0 ? order.InstallationReports.Max(r => r.Version) : 0) + 1;
        var attachmentDoc = await SaveAttachmentDocumentAsync(order, "InstallationReport",
            $"Installation Report v{nextVersion} - {order.Code}", actorId, attachment, cancellationToken);

        try
        {
            var report = new InstallationReport
            {
                Version = nextVersion,
                AssignedProductId = productId,
                SerialNumber = normalizedSerial,
                EquipmentQuantity = qty,
                PortOrLineCode = portOrLine,
                SignalTestPassed = input.SignalTestPassed,
                MeasuredSpeedKbps = input.MeasuredSpeedKbps,
                SignalNote = signalNote,
                CustomerRepresentative = customerRep,
                CustomerAccepted = input.CustomerAccepted,
                HandoverNote = handoverNote,
                AttachmentDocument = attachmentDoc,
                InstalledById = actorId,
                InstalledAt = DateTime.UtcNow,
                Decision = "Pending",
                Materials = validatedMaterials
            };

            order.SubmitInstallationReport(report, actorId);
            await store.SaveWorkflowAsync(order);
        }
        catch (StoreWriteException)
        {
            if (attachmentDoc is not null) await documentStorage.DeleteAsync(attachmentDoc.FilePathOrUrl, CancellationToken.None);
            throw new UseCaseException(UseCaseFailure.Conflict, "Order changed concurrently. Refresh and try again.");
        }
        catch
        {
            if (attachmentDoc is not null) await documentStorage.DeleteAsync(attachmentDoc.FilePathOrUrl, CancellationToken.None);
            throw;
        }

        await PushAsync(
            PushTopics.TechLead,
            "Installation Ready to Activate",
            $"Order {order.Code} handover v{nextVersion} awaiting final approval.",
            "/techlead/activate",
            order.Code);

        await NotifyAsync(
            new NotificationDraft(
                Roles.TechLead,
                null,
                "Installation Ready to Activate",
                $"Order {order.Code} handover v{nextVersion} awaiting final approval.",
                "/tech-lead/activations",
                order.Code));

        return ToView(await FindOrderAsync(code, tracking: false));
    }

    /// <summary>Step 8 (Tech Lead): Approves InstallationReport to activate the Connection (generating 16-char Account ID & deducting stock), or returns for rework.</summary>
    public async Task<OrderWorkflowView> ReviewInstallationReportAsync(string code, ReviewInstallationReportInput input, int actorId)
    {
        var reviewNote = string.IsNullOrWhiteSpace(input.ReviewNote)
            ? null
            : ValidateRequiredText(input.ReviewNote, 1000, "Review note cannot exceed 1000 characters.");

        var order = await FindOrderAsync(code);
        var report = order.InstallationReports
            .Where(r => r.Decision == "Pending")
            .OrderByDescending(r => r.Version)
            .FirstOrDefault()
            ?? throw new UseCaseException(UseCaseFailure.Conflict, "No pending Installation Report found for Tech Lead acceptance.");

        if (input.Decision == "RejectedForRework")
        {
            order.RejectInstallationReport(report, reviewNote ?? "", actorId);
            try { await store.SaveWorkflowAsync(order); }
            catch (StoreWriteException)
            {
                throw new UseCaseException(UseCaseFailure.Conflict, "Order changed concurrently. Refresh and try again.");
            }
            await PushAsync(
                PushTopics.Technical,
                "Installation Rework Required",
                $"Order {order.Code} handover requires rework — open order for Tech Lead notes.",
                "/technical/install",
                order.Code);
            await NotifyAsync(
                new NotificationDraft(
                    Roles.Technical,
                    null,
                    "Installation Rework Required",
                    $"Order {order.Code} handover requires rework — check Tech Lead notes.",
                    "/technical/connections",
                    order.Code));
            return ToView(await FindOrderAsync(code, tracking: false));
        }

        if (input.Decision != "Approved")
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Decision must be Approved or RejectedForRework.");

        Product? product = null;
        var qty = Math.Max(1, report.EquipmentQuantity);
        var normalizedSerial = string.IsNullOrWhiteSpace(report.SerialNumber) ? null : report.SerialNumber.Trim().ToUpperInvariant();
        if (report.AssignedProductId.HasValue)
        {
            product = await catalog.FindProductAsync(report.AssignedProductId.Value);
            if (product is null || !product.Active)
                throw new UseCaseException(UseCaseFailure.Conflict, "Equipment referenced in installation report is no longer active.");
            if (product.QuantityInStock < qty)
                throw new UseCaseException(UseCaseFailure.Conflict,
                    $"Insufficient stock for '{product.Name}' (required {qty}, available {product.QuantityInStock}). Replenish stock before activation.");
            if (normalizedSerial is not null && await inventory.ActiveSerialExistsAsync(normalizedSerial))
                throw new UseCaseException(UseCaseFailure.Conflict,
                    $"Equipment serial '{normalizedSerial}' is already assigned to an active connection.");
        }

        // Validate domain invariants and create Connection before mutating tracked stock.
        order.ApproveInstallationAndActivate(report, reviewNote, actorId);

        if (product is not null && order.Connection is not null)
        {
            product.QuantityInStock -= qty;
            inventory.Add(new EquipmentAssignment
            {
                Connection = order.Connection,
                ProductId = product.Id,
                SerialNumber = normalizedSerial,
                Quantity = qty,
                Status = "Assigned",
                AssignedAt = DateTime.UtcNow,
                AssignedById = actorId,
                Note = TextGuard.Truncate($"Issued upon Tech Lead activation of order {order.Code} (Installation Report v{report.Version}).", 500)
            });
            inventory.Add(new StockMovement
            {
                ProductId = product.Id,
                MovementType = "Issue",
                QuantityDelta = -qty,
                QuantityAfter = product.QuantityInStock,
                ReferenceType = "Order",
                ReferenceId = order.Code,
                SerialNumber = normalizedSerial,
                Note = TextGuard.Truncate($"Issued {qty} unit(s) for order {order.Code} (Installation Report v{report.Version}).", 500),
                ActorId = actorId,
                CreatedAt = DateTime.UtcNow
            });
        }

        try { await store.SaveWorkflowAsync(order); }
        catch (StoreWriteException)
        {
            throw new UseCaseException(UseCaseFailure.Conflict, "Order or equipment stock changed concurrently. Refresh and try again.");
        }

        // Customer activation notifications must target authenticated per-device tokens, never a shared customer topic.
        var activatedAccountId = order.Connection!.AccountId;
        var activationNotifications = new List<NotificationDraft>
        {
            new(
                Roles.Customer,
                order.Request.CustomerId,
                "Service Activated",
                $"Order {order.Code} is now Connected. Account ID: {activatedAccountId}.",
                "/customer/billing",
                order.Code),
            new(
                Roles.Retail,
                null,
                "Connection Activated",
                $"Order {order.Code} activated by Tech Lead (Account {activatedAccountId}).",
                "/retail/lifecycle",
                order.Code),
            new(
                Roles.Billing,
                null,
                "New Active Account Ready to Bill",
                $"Order {order.Code} activated as Account {activatedAccountId}.",
                "/billing/accounts",
                order.Code)
        };
        if (product is not null && product.QuantityInStock <= 2)
        {
            activationNotifications.Add(new NotificationDraft(
                Roles.Admin,
                null,
                "Low Equipment Stock",
                $"'{product.Name}' has only {product.QuantityInStock} unit(s) remaining after activating {order.Code}.",
                "/admin/purchases",
                order.Code));
        }
        await NotifyAsync([.. activationNotifications]);

        return ToView(await FindOrderAsync(code, tracking: false));
    }

    /// <summary>Saves an optional uploaded attachment into LocalDocumentStorage and indexes it in CustomerDocuments by Year & CityCode.</summary>
    private async Task<CustomerDocument?> SaveAttachmentDocumentAsync(
        ServiceOrder order,
        string documentType,
        string title,
        int actorId,
        WorkflowAttachmentUpload? attachment,
        CancellationToken cancellationToken)
    {
        if (attachment is null || attachment.SizeBytes <= 0) return null;
        if (attachment.SizeBytes > 10 * 1024 * 1024)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Attachment size cannot exceed 10 MB.");
        if (string.IsNullOrWhiteSpace(attachment.ContentType) || !AllowedAttachmentTypes.Contains(attachment.ContentType))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Attachment must be a PDF, JPEG, PNG, or WEBP file.");
        var fileName = attachment.FileName?.Trim() ?? "";
        var ext = Path.GetExtension(fileName);
        if (string.IsNullOrEmpty(ext) || !AllowedAttachmentExtensions.Contains(ext))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Attachment file extension must be .pdf, .jpg, .jpeg, .png, or .webp.");

        var now = DateTime.UtcNow;
        var stored = await documentStorage.SaveAsync(
            attachment.Content,
            fileName,
            attachment.ContentType,
            now.Year,
            order.Request.CityCode,
            cancellationToken);

        var doc = new CustomerDocument
        {
            CustomerId = order.Request.CustomerId,
            DocumentType = documentType,
            Title = TextGuard.Truncate(title, 200),
            FilePathOrUrl = stored.RelativePath,
            OriginalFileName = stored.OriginalFileName,
            ContentType = stored.ContentType,
            FileSizeBytes = stored.FileSizeBytes,
            Year = now.Year,
            CityCode = order.Request.CityCode,
            UploadedAt = now,
            UploadedById = actorId
        };
        operations.Add(doc);
        return doc;
    }

    private async Task<bool> SaveWithConflictHandlingAsync(
        ServiceOrder order,
        string operationId,
        string stage,
        StagePaymentSubmitInput input,
        int actorId)
    {
        try
        {
            await store.SaveWorkflowAsync(order);
            return true;
        }
        catch (StoreWriteException)
        {
            var retry = await store.FindStagePaymentByOperationIdAsync(operationId);
            if (retry is null)
                throw new UseCaseException(UseCaseFailure.Conflict, "Order changed concurrently. Refresh and retry with the same operation ID.");
            EnsureSameStagePayment(retry, order.Id, stage, input, actorId);
            return false;
        }
    }

    private static void EnsureSameStagePayment(
        OrderStagePayment existing,
        long orderId,
        string stage,
        StagePaymentSubmitInput input,
        int actorId)
    {
        if (existing.OrderId != orderId || existing.Stage != stage || existing.SubmittedById != actorId ||
            existing.Amount != input.Amount || existing.Reference != input.Reference.Trim())
            throw new UseCaseException(UseCaseFailure.Conflict, "Operation ID was already used with different payment details.");
    }

    private static void EnsureSameStageRefund(
        OrderStagePaymentRefund existing,
        long orderId,
        decimal amount,
        string method,
        string reference,
        string note,
        int actorId)
    {
        if (existing.OrderId != orderId || existing.RefundedById != actorId || existing.Amount != amount ||
            existing.Method != method || existing.Reference != reference || existing.Note != note)
            throw new UseCaseException(UseCaseFailure.Conflict, "Operation ID was already used with different refund details.");
    }

    private static string ValidateOperationId(string? operationId)
    {
        var trimmed = operationId?.Trim() ?? "";
        if (string.IsNullOrWhiteSpace(trimmed) || !OperationIdPattern.IsMatch(trimmed))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "A stable operationId (8-70 alphanumeric/hyphen/underscore chars) is required.");
        return trimmed;
    }

    private static void ValidateMoney(decimal amount)
    {
        if (amount < 0m || amount > 9999999999.99m || decimal.Round(amount, 2) != amount)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Amounts must be non-negative (max 9,999,999,999.99) with at most two decimal places.");
    }

    private static void ValidateQuantity(decimal quantity)
    {
        if (quantity <= 0m || quantity > 99999999.99m || decimal.Round(quantity, 2) != quantity)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Material quantity must be positive (max 99,999,999.99) with at most two decimal places.");
    }

    private static string NormalizePaymentMethod(string? method, bool required = false)
    {
        var trimmed = method?.Trim() ?? "";
        if (string.IsNullOrEmpty(trimmed))
        {
            if (required)
                throw new UseCaseException(UseCaseFailure.InvalidInput, "Select a valid payment method (Cash, BankTransfer, Cheque, Card, Online).");
            return "Cash";
        }
        if (!AllowedPaymentMethods.Contains(trimmed))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Payment method must be Cash, BankTransfer, Cheque, Card, or Online.");
        return trimmed;
    }

    private static string ValidateRequiredText(string? value, int maxLength, string errorMessage)
    {
        var trimmed = value?.Trim() ?? "";
        if (string.IsNullOrWhiteSpace(trimmed) || trimmed.Length > maxLength)
            throw new UseCaseException(UseCaseFailure.InvalidInput, errorMessage);
        return trimmed;
    }

    private static string ValidateOptionalText(string? value, int maxLength, string errorMessage)
    {
        var trimmed = value?.Trim() ?? "";
        if (trimmed.Length > maxLength)
            throw new UseCaseException(UseCaseFailure.InvalidInput, errorMessage);
        return trimmed;
    }

    private async Task<ServiceOrder> FindOrderAsync(string code, bool tracking = true)
    {
        var number = OrderNumber.Parse(code) ?? throw new UseCaseException(UseCaseFailure.NotFound);
        return await store.FindWorkflowOrderAsync(number, tracking) ?? throw new UseCaseException(UseCaseFailure.NotFound);
    }

    private static DateTime AsUtc(DateTime value) => DateTime.SpecifyKind(value, DateTimeKind.Utc);

    public static OrderWorkflowView ToView(ServiceOrder order)
    {
        var depositView = order.Deposit is not null ? DepositService.ToView(order) : null;
        var additionalRemaining = Math.Max(0m, order.AdditionalChargeTotal - order.AdditionalChargePaid);

        return new OrderWorkflowView(
            OperationsService.ToView(order),
            depositView?.RequiredAmount ?? 0m,
            depositView?.CollectedAmount ?? 0m,
            depositView?.RefundedAmount ?? 0m,
            depositView?.Status ?? "Uncollected",
            order.AdditionalChargeSubtotal,
            order.AdditionalChargeTax,
            order.AdditionalChargeTotal,
            order.AdditionalChargePaid,
            order.AdditionalChargeRefunded,
            additionalRemaining,
            order.Request.RequestedProductId,
            order.Request.RequestedProduct?.Name,
            order.StagePayments.OrderBy(p => p.Id).Select(p => new OrderStagePaymentView(
                p.Id, p.Stage, p.Status, p.OperationId, p.Amount, p.Method, p.Reference, p.Note,
                p.SubmittedBy?.Username ?? "", AsUtc(p.SubmittedAt), p.RetailShopId,
                p.ConfirmedBy?.Username, p.ConfirmedAt is { } ca ? AsUtc(ca) : null,
                p.RejectionReason, p.RefundedAmount, p.RefundedAt is { } ra ? AsUtc(ra) : null,
                p.RefundedBy?.Username, p.RefundReference, p.RefundNote)).ToArray(),
            order.SurveyReports.OrderBy(r => r.Version).Select(r => new SurveyReportView(
                r.Id, r.Version, r.DistanceMeters, r.DistanceOk, r.ServerAvailable, r.LandlineFeasible,
                r.RecommendedProductId, r.RecommendedProduct?.Name, r.ProposedEquipmentFee,
                r.ProposedInstallationFee, r.SiteNotes, r.AttachmentDocumentId,
                r.AttachmentDocument?.OriginalFileName, r.SurveyedBy?.Username ?? "", AsUtc(r.SurveyedAt),
                r.Decision, r.ReviewedBy?.Username, r.ReviewedAt is { } revAt ? AsUtc(revAt) : null,
                r.ReviewNote, r.ApprovedEquipmentFee, r.ApprovedMaterialFee, r.ApprovedInstallationFee,
                r.ApprovedSubtotal, r.TaxRate, r.TaxAmount, r.ApprovedAdditionalTotal,
                r.Materials.OrderBy(m => m.Id).Select(m => new SurveyMaterialItemView(
                    m.Id, m.ItemName, m.Unit, m.Quantity, m.UnitPrice,
                    m.ApprovedQuantity, m.ApprovedUnitPrice, m.Note)).ToArray())).ToArray(),
            order.InstallationReports.OrderBy(r => r.Version).Select(r => new InstallationReportView(
                r.Id, r.Version, r.AssignedProductId, r.AssignedProduct?.Name, r.SerialNumber,
                r.EquipmentQuantity, r.PortOrLineCode, r.SignalTestPassed, r.MeasuredSpeedKbps,
                r.SignalNote, r.CustomerRepresentative, r.CustomerAccepted, r.HandoverNote,
                r.AttachmentDocumentId, r.AttachmentDocument?.OriginalFileName,
                r.InstalledBy?.Username ?? "", AsUtc(r.InstalledAt), r.Decision,
                r.ReviewedBy?.Username, r.ReviewedAt is { } revAt ? AsUtc(revAt) : null, r.ReviewNote,
                r.Materials.OrderBy(m => m.Id).Select(m => new InstallationMaterialItemView(
                    m.Id, m.ItemName, m.Unit, m.Quantity, m.Note)).ToArray())).ToArray());
    }
}
