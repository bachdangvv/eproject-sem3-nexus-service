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
    decimal Amount,
    string OperationId,
    string Method,
    string Reference,
    string? Note);

/// <summary>Input for Billing confirmation of a Stage 1 or Stage 2 payment.</summary>
public sealed record BillingConfirmInput(string? Note = null);

/// <summary>Input for Billing rejection of a submitted Stage 1 or Stage 2 payment.</summary>
public sealed record BillingRejectInput(string Reason);

/// <summary>Input for Billing refund of a confirmed Stage 2 payment after order cancellation.</summary>
public sealed record StagePaymentRefundInput(
    decimal Amount,
    string OperationId,
    string Method,
    string Reference,
    string Note);

/// <summary>Material line item proposed by Technical during field survey.</summary>
public sealed record SurveyMaterialInput(
    string ItemName,
    string? Unit,
    decimal Quantity,
    decimal UnitPrice,
    string? Note = null);

/// <summary>Input for Technical submission of a structured SurveyReport (Step 4).</summary>
public sealed record SubmitSurveyReportInput(
    decimal? DistanceMeters,
    bool DistanceOk,
    bool ServerAvailable,
    bool? LandlineFeasible,
    int? RecommendedProductId,
    decimal ProposedEquipmentFee,
    decimal ProposedInstallationFee,
    string? SiteNotes,
    IReadOnlyList<SurveyMaterialInput>? Materials = null);

/// <summary>Tech Lead approved quantity/price override for a survey material item.</summary>
public sealed record ReviewSurveyMaterialInput(
    long Id,
    decimal ApprovedQuantity,
    decimal ApprovedUnitPrice);

/// <summary>Input for Tech Lead review and repricing of a SurveyReport (Step 5).</summary>
public sealed record ReviewSurveyReportInput(
    string Decision,
    decimal ApprovedEquipmentFee,
    decimal ApprovedInstallationFee,
    string? ReviewNote = null,
    IReadOnlyList<ReviewSurveyMaterialInput>? Materials = null);

/// <summary>Material line item delivered to customer during installation.</summary>
public sealed record InstallationMaterialInput(
    string ItemName,
    string? Unit,
    decimal Quantity,
    string? Note = null);

/// <summary>Input for Technical submission of a structured InstallationReport (Step 7).</summary>
public sealed record SubmitInstallationReportInput(
    int? AssignedProductId,
    string? SerialNumber,
    int? EquipmentQuantity,
    string? PortOrLineCode,
    bool SignalTestPassed,
    int? MeasuredSpeedKbps,
    string? SignalNote,
    string CustomerRepresentative,
    bool CustomerAccepted,
    string? HandoverNote,
    IReadOnlyList<InstallationMaterialInput>? Materials = null);

/// <summary>Input for Tech Lead acceptance/activation or rework rejection of an InstallationReport (Step 8).</summary>
public sealed record ReviewInstallationReportInput(
    string Decision,
    string? ReviewNote = null);

/// <summary>Persistence port for the 8-step TechLead order workflow, stage payments, survey reports, and installation reports.</summary>
public interface IOrderWorkflowStore
{
    Task<ServiceOrder?> FindWorkflowOrderAsync(OrderNumber number, bool tracking = true);
    Task<IReadOnlyList<ServiceOrder>> ListOrdersByStatusesAsync(OrderStatus[] statuses, string? q = null);
    Task<OrderStagePayment?> FindStagePaymentByOperationIdAsync(string operationId);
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
    IDocumentStorage documentStorage)
{
    private static readonly Regex OperationIdPattern = new("^[a-zA-Z0-9_-]{8,80}$", RegexOptions.Compiled);
    private static readonly HashSet<string> AllowedAttachmentTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        "application/pdf", "image/jpeg", "image/png", "image/webp"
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
        ValidateOperationId(input.OperationId);
        ValidateMoney(input.Amount);
        if (string.IsNullOrWhiteSpace(input.Reference))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "A payment receipt reference is required.");

        var order = await FindOrderAsync(code);
        var existing = await store.FindStagePaymentByOperationIdAsync(input.OperationId);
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
            : string.IsNullOrWhiteSpace(input.Method) ? "Cash" : input.Method.Trim();

        order.StagePayments.Add(new OrderStagePayment
        {
            Stage = "InitialDeposit",
            Status = "PendingBilling",
            OperationId = input.OperationId.Trim(),
            Amount = input.Amount,
            Method = method,
            Reference = input.Reference.Trim(),
            Note = input.Note?.Trim() ?? "",
            SubmittedById = actorId,
            SubmittedAt = DateTime.UtcNow,
            RetailShopId = actor.RetailShopId
        });

        order.SubmitInitialPayment(actorId,
            requiredRemaining == 0m
                ? $"Retail submitted 100% bulk deposit waiver declaration (Ref: {input.Reference.Trim()})."
                : $"Retail submitted Stage 1 deposit receipt (${input.Amount:0.00}, {method}, Ref: {input.Reference.Trim()}).");

        await SaveWithConflictHandlingAsync(order, input.OperationId, "InitialDeposit", input, actorId);
        return ToView(await FindOrderAsync(code, tracking: false));
    }

    /// <summary>Step 3 (Billing Approve): Confirms Stage 1 deposit, posts to SecurityDeposits ledger, and dispatches to Technical survey.</summary>
    public async Task<OrderWorkflowView> ConfirmInitialPaymentAsync(string code, BillingConfirmInput? input, int actorId)
    {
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
                Note = string.IsNullOrWhiteSpace(input?.Note)
                    ? $"Billing confirmed Retail Stage 1 deposit receipt (Ref: {pending.Reference})."
                    : input.Note.Trim(),
                At = now,
                ActorId = actorId,
                RetailShopId = pending.RetailShopId,
                CollectedAfter = order.Deposit.CollectedAmount,
                RefundedAfter = order.Deposit.RefundedAmount
            });
        }

        order.ConfirmInitialPayment(actorId,
            string.IsNullOrWhiteSpace(input?.Note)
                ? $"Billing confirmed Stage 1 deposit (${pending.Amount:0.00}, Ref: {pending.Reference}). Dispatched to Technical for field survey."
                : input.Note.Trim());

        try { await store.SaveWorkflowAsync(order); }
        catch (StoreWriteException)
        {
            throw new UseCaseException(UseCaseFailure.Conflict, "Order or deposit changed concurrently. Refresh and try again.");
        }

        return ToView(await FindOrderAsync(code, tracking: false));
    }

    /// <summary>Step 3 (Billing Reject): Rejects Stage 1 deposit submission and returns order to Retail (Pending).</summary>
    public async Task<OrderWorkflowView> RejectInitialPaymentAsync(string code, BillingRejectInput input, int actorId)
    {
        if (string.IsNullOrWhiteSpace(input.Reason))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Enter a rejection reason.");

        var order = await FindOrderAsync(code);
        var pending = order.StagePayments
            .Where(p => p.Stage == "InitialDeposit" && p.Status == "PendingBilling")
            .OrderByDescending(p => p.Id)
            .FirstOrDefault()
            ?? throw new UseCaseException(UseCaseFailure.Conflict, "No pending Stage 1 deposit submission found to reject.");

        pending.Status = "Rejected";
        pending.ConfirmedById = actorId;
        pending.ConfirmedAt = DateTime.UtcNow;
        pending.RejectionReason = input.Reason.Trim();

        order.RejectInitialPayment(actorId, input.Reason);

        try { await store.SaveWorkflowAsync(order); }
        catch (StoreWriteException)
        {
            throw new UseCaseException(UseCaseFailure.Conflict, "Order changed concurrently. Refresh and try again.");
        }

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
        if (input.DistanceMeters is < 0)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Distance meters cannot be negative.");
        ValidateMoney(input.ProposedEquipmentFee);
        ValidateMoney(input.ProposedInstallationFee);

        var order = await FindOrderAsync(code);
        if (order.Status != OrderStatus.SurveyPending)
            throw new UseCaseException(UseCaseFailure.Conflict, "Survey reports can only be submitted while the order is in SurveyPending.");

        int? productId = input.RecommendedProductId ?? order.Request.RequestedProductId;
        if (productId.HasValue)
        {
            var prod = await catalog.FindProductAsync(productId.Value);
            if (prod is null || !prod.Active)
                throw new UseCaseException(UseCaseFailure.InvalidInput, "Selected recommended equipment was not found or is inactive.");
        }

        var nextVersion = (order.SurveyReports.Count > 0 ? order.SurveyReports.Max(r => r.Version) : 0) + 1;
        var attachmentDoc = await SaveAttachmentDocumentAsync(order, "SurveyReport",
            $"Survey Report v{nextVersion} - {order.Code}", actorId, attachment, cancellationToken);

        var report = new SurveyReport
        {
            Version = nextVersion,
            DistanceMeters = input.DistanceMeters,
            DistanceOk = input.DistanceOk,
            ServerAvailable = input.ServerAvailable,
            LandlineFeasible = order.Request.Type == "D" && !order.Request.HasNexusLandline ? input.LandlineFeasible : null,
            RecommendedProductId = productId,
            ProposedEquipmentFee = decimal.Round(input.ProposedEquipmentFee, 2),
            ProposedInstallationFee = decimal.Round(input.ProposedInstallationFee, 2),
            SiteNotes = input.SiteNotes?.Trim() ?? "",
            AttachmentDocument = attachmentDoc,
            SurveyedById = actorId,
            SurveyedAt = DateTime.UtcNow,
            Decision = "Pending"
        };

        if (input.Materials is not null)
        {
            foreach (var item in input.Materials)
            {
                if (string.IsNullOrWhiteSpace(item.ItemName))
                    throw new UseCaseException(UseCaseFailure.InvalidInput, "Each survey material item requires a name.");
                if (item.Quantity <= 0 || item.UnitPrice < 0 || decimal.Round(item.UnitPrice, 2) != item.UnitPrice)
                    throw new UseCaseException(UseCaseFailure.InvalidInput, "Material quantity must be positive and unit price non-negative (max 2 decimals).");

                report.Materials.Add(new SurveyMaterialItem
                {
                    ItemName = item.ItemName.Trim(),
                    Unit = string.IsNullOrWhiteSpace(item.Unit) ? "unit" : item.Unit.Trim(),
                    Quantity = item.Quantity,
                    UnitPrice = item.UnitPrice,
                    ApprovedQuantity = item.Quantity,
                    ApprovedUnitPrice = item.UnitPrice,
                    Note = item.Note?.Trim()
                });
            }
        }

        order.SubmitSurveyReport(report, actorId);

        try { await store.SaveWorkflowAsync(order); }
        catch (StoreWriteException)
        {
            if (attachmentDoc is not null) await documentStorage.DeleteAsync(attachmentDoc.FilePathOrUrl, cancellationToken);
            throw new UseCaseException(UseCaseFailure.Conflict, "Order changed concurrently. Refresh and try again.");
        }

        return ToView(await FindOrderAsync(code, tracking: false));
    }

    /// <summary>Step 5 (Tech Lead): Reviews latest SurveyReport, decides feasibility, and reprices equipment/material/installation charges (+12.24% tax).</summary>
    public async Task<OrderWorkflowView> ReviewSurveyReportAsync(string code, ReviewSurveyReportInput input, int actorId)
    {
        ValidateMoney(input.ApprovedEquipmentFee);
        ValidateMoney(input.ApprovedInstallationFee);

        var order = await FindOrderAsync(code);
        var report = order.SurveyReports
            .Where(r => r.Decision == "Pending")
            .OrderByDescending(r => r.Version)
            .FirstOrDefault()
            ?? throw new UseCaseException(UseCaseFailure.Conflict, "No pending Survey Report found for Tech Lead review.");

        decimal approvedMaterialTotal = 0m;
        if (input.Decision == "Approved")
        {
            var overrides = (input.Materials ?? []).ToDictionary(m => m.Id);
            foreach (var mat in report.Materials)
            {
                if (overrides.TryGetValue(mat.Id, out var ov))
                {
                    if (ov.ApprovedQuantity < 0 || ov.ApprovedUnitPrice < 0 || decimal.Round(ov.ApprovedUnitPrice, 2) != ov.ApprovedUnitPrice)
                        throw new UseCaseException(UseCaseFailure.InvalidInput, "Approved material quantity and unit price cannot be negative.");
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
            input.ReviewNote,
            actorId);

        try { await store.SaveWorkflowAsync(order); }
        catch (StoreWriteException)
        {
            throw new UseCaseException(UseCaseFailure.Conflict, "Order changed concurrently. Refresh and try again.");
        }

        return ToView(await FindOrderAsync(code, tracking: false));
    }

    /// <summary>Step 6a (Retail or Billing): Submits Stage 2 payment for Tech Lead-approved post-survey equipment/material/installation charges.</summary>
    public async Task<OrderWorkflowView> SubmitFinalPaymentAsync(string code, StagePaymentSubmitInput input, int actorId)
    {
        ValidateOperationId(input.OperationId);
        ValidateMoney(input.Amount);
        if (string.IsNullOrWhiteSpace(input.Reference))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "A payment reference is required.");

        var order = await FindOrderAsync(code);
        var existing = await store.FindStagePaymentByOperationIdAsync(input.OperationId);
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
            : string.IsNullOrWhiteSpace(input.Method) ? "Cash" : input.Method.Trim();

        order.StagePayments.Add(new OrderStagePayment
        {
            Stage = "InstallationAdjustment",
            Status = "PendingBilling",
            OperationId = input.OperationId.Trim(),
            Amount = input.Amount,
            Method = method,
            Reference = input.Reference.Trim(),
            Note = input.Note?.Trim() ?? "",
            SubmittedById = actorId,
            SubmittedAt = DateTime.UtcNow,
            RetailShopId = actor.RetailShopId
        });

        await SaveWithConflictHandlingAsync(order, input.OperationId, "InstallationAdjustment", input, actorId);
        return ToView(await FindOrderAsync(code, tracking: false));
    }

    /// <summary>Step 6b (Billing Approve): Confirms Stage 2 payment (or 1-click $0 confirmation) and dispatches Technical to install.</summary>
    public async Task<OrderWorkflowView> ConfirmFinalPaymentAsync(string code, BillingConfirmInput? input, int actorId)
    {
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
                Note = input?.Note?.Trim() ?? "No additional post-survey charges required.",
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
            string.IsNullOrWhiteSpace(input?.Note)
                ? $"Billing confirmed Stage 2 payment (${pending.Amount:0.00}, Ref: {pending.Reference}). Dispatched to Technical for installation."
                : input.Note.Trim());

        try { await store.SaveWorkflowAsync(order); }
        catch (StoreWriteException)
        {
            throw new UseCaseException(UseCaseFailure.Conflict, "Order changed concurrently. Refresh and try again.");
        }

        return ToView(await FindOrderAsync(code, tracking: false));
    }

    /// <summary>Step 6b (Billing Reject): Rejects Stage 2 payment submission so Retail/Billing can re-enter valid receipt details.</summary>
    public async Task<OrderWorkflowView> RejectFinalPaymentAsync(string code, BillingRejectInput input, int actorId)
    {
        if (string.IsNullOrWhiteSpace(input.Reason))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Enter a rejection reason.");

        var order = await FindOrderAsync(code);
        var pending = order.StagePayments
            .Where(p => p.Stage == "InstallationAdjustment" && p.Status == "PendingBilling")
            .OrderByDescending(p => p.Id)
            .FirstOrDefault()
            ?? throw new UseCaseException(UseCaseFailure.Conflict, "No pending Stage 2 payment submission found to reject.");

        pending.Status = "Rejected";
        pending.ConfirmedById = actorId;
        pending.ConfirmedAt = DateTime.UtcNow;
        pending.RejectionReason = input.Reason.Trim();
        order.History.Add(new OrderEvent
        {
            Status = order.Status,
            ActorId = actorId,
            Note = $"Billing rejected Stage 2 payment (Ref: {pending.Reference}): {input.Reason.Trim()}"
        });

        try { await store.SaveWorkflowAsync(order); }
        catch (StoreWriteException)
        {
            throw new UseCaseException(UseCaseFailure.Conflict, "Order changed concurrently. Refresh and try again.");
        }

        return ToView(await FindOrderAsync(code, tracking: false));
    }

    /// <summary>Refunds confirmed Stage 2 additional charges when an order is cancelled before activation.</summary>
    public async Task<OrderWorkflowView> RefundAdditionalChargeAsync(string code, StagePaymentRefundInput input, int actorId)
    {
        ValidateOperationId(input.OperationId);
        ValidateMoney(input.Amount);
        if (input.Amount <= 0 || string.IsNullOrWhiteSpace(input.Reference) || string.IsNullOrWhiteSpace(input.Note))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "A positive amount, refund reference, and reason are required.");

        var order = await FindOrderAsync(code);
        if (!DepositService.IsClosed(order))
            throw new UseCaseException(UseCaseFailure.Conflict, "Refund Stage 2 charges only after cancellation or non-feasibility.");

        var refundable = order.AdditionalChargePaid - order.AdditionalChargeRefunded;
        if (input.Amount > refundable)
            throw new UseCaseException(UseCaseFailure.Conflict, $"Refund exceeds refundable Stage 2 balance (${refundable:0.00}).");

        var confirmed = order.StagePayments
            .Where(p => p.Stage == "InstallationAdjustment" && p.Status == "Confirmed")
            .OrderByDescending(p => p.Id)
            .FirstOrDefault()
            ?? throw new UseCaseException(UseCaseFailure.Conflict, "No confirmed Stage 2 payment found to refund.");

        order.AdditionalChargeRefunded = decimal.Round(order.AdditionalChargeRefunded + input.Amount, 2);
        confirmed.RefundedAmount = decimal.Round(confirmed.RefundedAmount + input.Amount, 2);
        confirmed.RefundedAt = DateTime.UtcNow;
        confirmed.RefundedById = actorId;
        confirmed.RefundReference = input.Reference.Trim();
        confirmed.RefundNote = input.Note.Trim();
        if (confirmed.RefundedAmount >= confirmed.Amount) confirmed.Status = "Refunded";

        order.History.Add(new OrderEvent
        {
            Status = order.Status,
            ActorId = actorId,
            Note = $"Billing refunded Stage 2 charge (${input.Amount:0.00}, Ref: {input.Reference.Trim()}): {input.Note.Trim()}"
        });

        try { await store.SaveWorkflowAsync(order); }
        catch (StoreWriteException)
        {
            throw new UseCaseException(UseCaseFailure.Conflict, "Order changed concurrently. Refresh and try again.");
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
        if (string.IsNullOrWhiteSpace(input.CustomerRepresentative))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Enter the customer representative name who signed handover.");

        var order = await FindOrderAsync(code);
        if (order.Status != OrderStatus.ReadyForInstallation)
            throw new UseCaseException(UseCaseFailure.Conflict, "Installation reports can only be submitted when the order is ReadyForInstallation.");

        var approvedSurvey = order.SurveyReports
            .Where(r => r.Decision == "Approved")
            .OrderByDescending(r => r.Version)
            .FirstOrDefault();

        int? productId = input.AssignedProductId ?? approvedSurvey?.RecommendedProductId ?? order.Request.RequestedProductId;
        var qty = Math.Max(1, input.EquipmentQuantity ?? order.Request.ConnectionCount);
        var normalizedSerial = string.IsNullOrWhiteSpace(input.SerialNumber) ? null : input.SerialNumber.Trim();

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

        var nextVersion = (order.InstallationReports.Count > 0 ? order.InstallationReports.Max(r => r.Version) : 0) + 1;
        var attachmentDoc = await SaveAttachmentDocumentAsync(order, "InstallationReport",
            $"Installation Report v{nextVersion} - {order.Code}", actorId, attachment, cancellationToken);

        var report = new InstallationReport
        {
            Version = nextVersion,
            AssignedProductId = productId,
            SerialNumber = normalizedSerial,
            EquipmentQuantity = qty,
            PortOrLineCode = input.PortOrLineCode?.Trim(),
            SignalTestPassed = input.SignalTestPassed,
            MeasuredSpeedKbps = input.MeasuredSpeedKbps,
            SignalNote = input.SignalNote?.Trim() ?? "",
            CustomerRepresentative = input.CustomerRepresentative.Trim(),
            CustomerAccepted = input.CustomerAccepted,
            HandoverNote = input.HandoverNote?.Trim() ?? "",
            AttachmentDocument = attachmentDoc,
            InstalledById = actorId,
            InstalledAt = DateTime.UtcNow,
            Decision = "Pending"
        };

        if (input.Materials is not null)
        {
            foreach (var item in input.Materials)
            {
                if (string.IsNullOrWhiteSpace(item.ItemName))
                    throw new UseCaseException(UseCaseFailure.InvalidInput, "Each delivered material item requires a name.");
                if (item.Quantity <= 0)
                    throw new UseCaseException(UseCaseFailure.InvalidInput, "Delivered material quantity must be positive.");

                report.Materials.Add(new InstallationMaterialItem
                {
                    ItemName = item.ItemName.Trim(),
                    Unit = string.IsNullOrWhiteSpace(item.Unit) ? "unit" : item.Unit.Trim(),
                    Quantity = item.Quantity,
                    Note = item.Note?.Trim()
                });
            }
        }

        order.SubmitInstallationReport(report, actorId);

        try { await store.SaveWorkflowAsync(order); }
        catch (StoreWriteException)
        {
            if (attachmentDoc is not null) await documentStorage.DeleteAsync(attachmentDoc.FilePathOrUrl, cancellationToken);
            throw new UseCaseException(UseCaseFailure.Conflict, "Order changed concurrently. Refresh and try again.");
        }

        return ToView(await FindOrderAsync(code, tracking: false));
    }

    /// <summary>Step 8 (Tech Lead): Approves InstallationReport to activate the Connection (generating 16-char Account ID & deducting stock), or returns for rework.</summary>
    public async Task<OrderWorkflowView> ReviewInstallationReportAsync(string code, ReviewInstallationReportInput input, int actorId)
    {
        var order = await FindOrderAsync(code);
        var report = order.InstallationReports
            .Where(r => r.Decision == "Pending")
            .OrderByDescending(r => r.Version)
            .FirstOrDefault()
            ?? throw new UseCaseException(UseCaseFailure.Conflict, "No pending Installation Report found for Tech Lead acceptance.");

        if (input.Decision == "RejectedForRework")
        {
            order.RejectInstallationReport(report, input.ReviewNote ?? "", actorId);
            try { await store.SaveWorkflowAsync(order); }
            catch (StoreWriteException)
            {
                throw new UseCaseException(UseCaseFailure.Conflict, "Order changed concurrently. Refresh and try again.");
            }
            return ToView(await FindOrderAsync(code, tracking: false));
        }

        if (input.Decision != "Approved")
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Decision must be Approved or RejectedForRework.");

        Product? product = null;
        var qty = Math.Max(1, report.EquipmentQuantity);
        if (report.AssignedProductId.HasValue)
        {
            product = await catalog.FindProductAsync(report.AssignedProductId.Value);
            if (product is null || !product.Active)
                throw new UseCaseException(UseCaseFailure.Conflict, "Equipment referenced in installation report is no longer active.");
            if (product.QuantityInStock < qty)
                throw new UseCaseException(UseCaseFailure.Conflict,
                    $"Insufficient stock for '{product.Name}' (required {qty}, available {product.QuantityInStock}). Replenish stock before activation.");
            if (!string.IsNullOrWhiteSpace(report.SerialNumber) && await inventory.ActiveSerialExistsAsync(report.SerialNumber))
                throw new UseCaseException(UseCaseFailure.Conflict,
                    $"Equipment serial '{report.SerialNumber}' is already assigned to an active connection.");
        }

        // Validate domain invariants and create Connection before mutating tracked stock.
        order.ApproveInstallationAndActivate(report, input.ReviewNote, actorId);

        if (product is not null && order.Connection is not null)
        {
            product.QuantityInStock -= qty;
            inventory.Add(new EquipmentAssignment
            {
                Connection = order.Connection,
                ProductId = product.Id,
                SerialNumber = report.SerialNumber,
                Quantity = qty,
                Status = "Assigned",
                AssignedAt = DateTime.UtcNow,
                AssignedById = actorId,
                Note = $"Issued upon Tech Lead activation of order {order.Code} (Installation Report v{report.Version})."
            });
            inventory.Add(new StockMovement
            {
                ProductId = product.Id,
                MovementType = "Issue",
                QuantityDelta = -qty,
                QuantityAfter = product.QuantityInStock,
                ReferenceType = "Order",
                ReferenceId = order.Code,
                SerialNumber = report.SerialNumber,
                Note = $"Issued {qty} unit(s) for order {order.Code} (Installation Report v{report.Version}).",
                ActorId = actorId,
                CreatedAt = DateTime.UtcNow
            });
        }

        try { await store.SaveWorkflowAsync(order); }
        catch (StoreWriteException)
        {
            throw new UseCaseException(UseCaseFailure.Conflict, "Order or equipment stock changed concurrently. Refresh and try again.");
        }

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

        var now = DateTime.UtcNow;
        var stored = await documentStorage.SaveAsync(
            attachment.Content,
            attachment.FileName,
            attachment.ContentType,
            now.Year,
            order.Request.CityCode,
            cancellationToken);

        var doc = new CustomerDocument
        {
            CustomerId = order.Request.CustomerId,
            DocumentType = documentType,
            Title = title,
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

    private async Task SaveWithConflictHandlingAsync(
        ServiceOrder order,
        string operationId,
        string stage,
        StagePaymentSubmitInput input,
        int actorId)
    {
        try { await store.SaveWorkflowAsync(order); }
        catch (StoreWriteException)
        {
            var retry = await store.FindStagePaymentByOperationIdAsync(operationId);
            if (retry is null)
                throw new UseCaseException(UseCaseFailure.Conflict, "Order changed concurrently. Refresh and retry with the same operation ID.");
            EnsureSameStagePayment(retry, order.Id, stage, input, actorId);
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

    private static void ValidateOperationId(string? operationId)
    {
        if (string.IsNullOrWhiteSpace(operationId) || !OperationIdPattern.IsMatch(operationId.Trim()))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "A stable operationId (8-80 alphanumeric/hyphen chars) is required.");
    }

    private static void ValidateMoney(decimal amount)
    {
        if (amount < 0m || decimal.Round(amount, 2) != amount)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Amounts must be non-negative with at most two decimal places.");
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
