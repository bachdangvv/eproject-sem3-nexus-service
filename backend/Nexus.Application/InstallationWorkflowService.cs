using System.ComponentModel.DataAnnotations;
using Nexus.Domain;

namespace Nexus.Application;

public sealed record UpfrontPaymentInput(
    [property: Required, RegularExpression("^(Cash|BankTransfer|Cheque|Card|Online)$")] string Method = "Cash",
    [property: StringLength(100)] string? Reference = null,
    [property: StringLength(250)] string? Note = null);

public sealed record ReviewSurveyInput(
    bool Approved,
    [property: StringLength(30)] string? ConfirmedCableTier = null,
    [property: Range(typeof(decimal), "0", "999999.99")] decimal AdditionalMaterialFee = 0m,
    [property: Range(1, int.MaxValue)] int? ProductId = null,
    [property: StringLength(80)] string? SerialNumber = null,
    [property: StringLength(1000)] string? ReviewNotes = null);

public sealed record SurchargePaymentInput(
    [property: Required, RegularExpression("^(Cash|BankTransfer|Cheque|Card|Online)$")] string Method = "Cash",
    [property: StringLength(100)] string? Reference = null,
    [property: StringLength(250)] string? Note = null);

public sealed record SubmitSurveyRequest(
    bool DistanceOk,
    bool ServerAvailable,
    bool? LandlineFeasible,
    bool IsSiteSuitable,
    bool NeedsExtraCable,
    string CableDistanceTier,
    int EstimatedCableMeters,
    string SurveyNotes,
    Stream? FileStream,
    string? FileName,
    string? ContentType);

public sealed record SubmitInstallationRequest(
    int ActualCableMeters,
    string SignalTestResult,
    string CustomerHandoverName,
    string InstallationNotes,
    Stream? FileStream,
    string? FileName,
    string? ContentType);

public sealed record OrderSurveyView(
    long Id,
    string ReportCode,
    string SurveyedBy,
    DateTime SurveyedAt,
    bool DistanceOk,
    bool ServerAvailable,
    bool? LandlineFeasible,
    bool IsSiteSuitable,
    bool NeedsExtraCable,
    string CableDistanceTier,
    int EstimatedCableMeters,
    decimal ProposedCableFee,
    bool HasEvidenceImage,
    string? EvidenceFileName,
    string SurveyNotes,
    string ReviewStatus,
    string? ReviewedBy,
    DateTime? ReviewedAt,
    string? ReviewNotes,
    string? ConfirmedCableTier,
    decimal ConfirmedCableFee,
    decimal AdditionalMaterialFee,
    decimal SurchargeTaxAmount,
    decimal SurchargeTotalAmount,
    int? AllocatedProductId,
    string? AllocatedProductName,
    string? AllocatedSerialNumber,
    DateTime? EquipmentIssuedAt);

public sealed record OrderInstallationView(
    long Id,
    string ReportCode,
    string InstalledBy,
    DateTime InstalledAt,
    int ActualCableMeters,
    int? AllocatedProductId,
    string? AllocatedProductName,
    string? AllocatedSerialNumber,
    string SignalTestResult,
    string CustomerHandoverName,
    string InstallationNotes,
    bool HasEvidenceImage,
    string? EvidenceFileName);

public sealed record OrderWorkflowView(
    string Code,
    string Status,
    int CustomerId,
    string CustomerCode,
    string CustomerName,
    string CustomerPhone,
    string CityCode,
    string Address,
    string ServiceType,
    string PlanName,
    int ConnectionCount,
    bool HasNexusLandline,
    DateTime CreatedAt,
    string? AccountId,
    DateTime? ActivatedAt,
    decimal UpfrontRentalAmount,
    decimal UpfrontTaxAmount,
    decimal UpfrontDepositAmount,
    decimal UpfrontTotalAmount,
    bool UpfrontPaid,
    DateTime? UpfrontPaidAt,
    string? UpfrontPaymentMethod,
    string? UpfrontPaymentReference,
    decimal SurchargeSubtotal,
    decimal SurchargeTaxAmount,
    decimal SurchargeTotalAmount,
    bool SurchargePaid,
    DateTime? SurchargePaidAt,
    string? SurchargePaymentMethod,
    string? SurchargePaymentReference,
    OrderSurveyView? Survey,
    OrderInstallationView? Installation);

public interface IWorkflowStore
{
    Task<IReadOnlyList<ServiceOrder>> ListWorkflowOrdersAsync(string? status, string? q);
    Task<IReadOnlyList<ServiceOrder>> ListSurchargeOrdersAsync(bool? paid);
    Task<ServiceOrder?> FindWorkflowOrderAsync(OrderNumber number);
    Task<Employee?> FindEmployeeByIdAsync(int id);
    Task<bool> HasInvoicesForConnectionAsync(long connectionId);
    void Add(OrderSurvey survey);
    void Add(OrderInstallation installation);
    void Add(EquipmentAssignment assignment);
    void Add(StockMovement movement);
    void Add(Invoice invoice);
    Task SaveChangesAsync();
}

/// <summary>Orchestrates upfront payment, site survey with photo evidence, Tech-Lead confirmation, billing surcharge, installation report, and network activation.</summary>
public sealed class InstallationWorkflowService(
    IWorkflowStore workflow,
    ICatalogStore catalog,
    IInventoryStore inventory,
    IDocumentStorage storage)
{
    private static readonly HashSet<string> AllowedImageExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".png", ".jpg", ".jpeg", ".webp"
    };

    public async Task<IReadOnlyList<OrderWorkflowView>> ListOrdersAsync(string? status, string? q) =>
        (await workflow.ListWorkflowOrdersAsync(status, q)).Select(ToWorkflowView).ToArray();

    public async Task<OrderWorkflowView> GetOrderAsync(string code) =>
        ToWorkflowView(await FindOrderAsync(code));

    public async Task<IReadOnlyList<OrderWorkflowView>> ListSurchargesAsync(bool? paid) =>
        (await workflow.ListSurchargeOrdersAsync(paid)).Select(ToWorkflowView).ToArray();

    public async Task<OrderWorkflowView> CollectUpfrontPaymentAsync(string code, UpfrontPaymentInput input, int actorId)
    {
        var order = await FindOrderAsync(code);
        if (order.Status != OrderStatus.Pending)
            throw new UseCaseException(UseCaseFailure.Conflict, "Upfront payment can only be collected on Pending orders.");
        if (order.UpfrontPaid)
            throw new UseCaseException(UseCaseFailure.Conflict, "Upfront payment has already been collected for this order.");

        var actor = await workflow.FindEmployeeByIdAsync(actorId)
            ?? throw new UseCaseException(UseCaseFailure.Unauthorized);

        EnsureUpfrontTotalsInitialized(order);
        var now = DateTime.UtcNow;
        var method = string.IsNullOrWhiteSpace(input.Method) ? "Cash" : input.Method.Trim();
        var reference = string.IsNullOrWhiteSpace(input.Reference) ? $"UPFRONT-{order.Code}" : input.Reference.Trim();

        order.UpfrontPaid = true;
        order.UpfrontPaidAt = now;
        order.UpfrontPaidById = actorId;
        order.UpfrontPaymentMethod = method;
        order.UpfrontPaymentReference = reference;

        if (order.Deposit is not null && !order.Deposit.NeedsReconciliation && order.Deposit.RequiredAmount > order.Deposit.CollectedAmount)
        {
            var remainingDeposit = order.Deposit.RequiredAmount - order.Deposit.CollectedAmount;
            order.Deposit.CollectedAmount = order.Deposit.RequiredAmount;
            order.Deposit.Version++;
            order.Deposit.Transactions.Add(new DepositTransaction
            {
                OperationId = $"UPF-{order.Code}-{Guid.NewGuid():N}"[..32],
                Kind = "Collection",
                Amount = remainingDeposit,
                Method = method,
                Reference = reference,
                Note = string.IsNullOrWhiteSpace(input.Note)
                    ? "Collected together with upfront order payment (Deposit + Rental + Tax)."
                    : input.Note.Trim(),
                ActorId = actorId,
                RetailShopId = actor.RetailShopId,
                CollectedAfter = order.Deposit.CollectedAmount,
                RefundedAfter = order.Deposit.RefundedAmount
            });
        }

        order.History.Add(new OrderEvent
        {
            Status = OrderStatus.Pending,
            ActorId = actorId,
            Note = $"Retail collected upfront payment (${order.UpfrontTotalAmount:F2}: Deposit ${order.UpfrontDepositAmount:F2} + Rental ${order.UpfrontRentalAmount:F2} + Tax ${order.UpfrontTaxAmount:F2}). Ref: {reference}."
        });

        await SaveWithConcurrencyGuardAsync("Order changed concurrently. Refresh and retry.");
        return ToWorkflowView(await FindOrderAsync(code));
    }

    public async Task<OrderWorkflowView> SubmitSiteSurveyAsync(string code, SubmitSurveyRequest req, int actorId, CancellationToken ct)
    {
        var order = await FindOrderAsync(code);
        if (order.Status != OrderStatus.Pending)
            throw new UseCaseException(UseCaseFailure.Conflict, "Only Pending orders can undergo site survey.");
        if (!order.UpfrontPaid)
            throw new UseCaseException(UseCaseFailure.Conflict, "Upfront payment (Deposit + Rental + Tax) must be collected at Retail before site survey.");
        if (order.Survey is not null)
            throw new UseCaseException(UseCaseFailure.Conflict, "A site survey has already been submitted for this order.");

        var needsLandline = order.Request.Type == "D" && !order.Request.HasNexusLandline;
        if (needsLandline && req.LandlineFeasible is null)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Check landline feasibility for this Dial-Up order.");
        if (string.IsNullOrWhiteSpace(req.SurveyNotes))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Enter site survey observations and notes.");

        var normalizedTier = req.NeedsExtraCable ? CableDistanceTiers.Normalize(req.CableDistanceTier) : CableDistanceTiers.None;
        if (!CableDistanceTiers.TryGetFee(normalizedTier, out var proposedFee))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Select a valid cable distance tier.");
        if (req.NeedsExtraCable && (normalizedTier == CableDistanceTiers.None || req.EstimatedCableMeters <= 0))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Select a non-zero cable distance tier and estimated meters when extra cable is needed.");

        if (req.FileStream is null || string.IsNullOrWhiteSpace(req.FileName))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Upload a site survey evidence photo (.png, .jpg, .jpeg, .webp).");

        var ext = Path.GetExtension(req.FileName.Trim());
        if (string.IsNullOrEmpty(ext) || !AllowedImageExtensions.Contains(ext))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Survey evidence must be an image file (.png, .jpg, .jpeg, .webp).");

        var stored = await storage.SaveAsync(req.FileStream, req.FileName, req.ContentType, DateTime.UtcNow.Year, order.Request.CityCode, ct);

        var survey = new OrderSurvey
        {
            OrderId = order.Id,
            ReportCode = $"SRV-{order.Code}",
            SurveyedById = actorId,
            SurveyedAt = DateTime.UtcNow,
            DistanceOk = req.DistanceOk,
            ServerAvailable = req.ServerAvailable,
            LandlineFeasible = needsLandline ? req.LandlineFeasible : null,
            IsSiteSuitable = req.IsSiteSuitable,
            NeedsExtraCable = req.NeedsExtraCable,
            CableDistanceTier = normalizedTier,
            EstimatedCableMeters = req.NeedsExtraCable ? Math.Max(1, req.EstimatedCableMeters) : 0,
            ProposedCableFee = proposedFee,
            EvidenceImagePath = stored.RelativePath,
            EvidenceFileName = stored.OriginalFileName,
            EvidenceContentType = stored.ContentType,
            SurveyNotes = req.SurveyNotes.Trim(),
            ReviewStatus = "PendingReview"
        };

        workflow.Add(survey);
        order.SetStatusFromWorkflow(OrderStatus.SurveySubmitted);
        order.History.Add(new OrderEvent
        {
            Status = OrderStatus.SurveySubmitted,
            ActorId = actorId,
            DistanceOk = req.DistanceOk,
            ServerAvailable = req.ServerAvailable,
            LandlineFeasible = needsLandline ? req.LandlineFeasible : null,
            Note = $"Technical submitted site survey {survey.ReportCode} (Suitable: {req.IsSiteSuitable}, Extra cable: {normalizedTier} / ${proposedFee:F2})."
        });

        try
        {
            await SaveWithConcurrencyGuardAsync("Order changed during survey submission.");
        }
        catch
        {
            await storage.DeleteAsync(stored.RelativePath, CancellationToken.None);
            throw;
        }

        return ToWorkflowView(await FindOrderAsync(code));
    }

    public async Task<OrderWorkflowView> ReviewSurveyAsync(string code, ReviewSurveyInput input, int actorId)
    {
        var order = await FindOrderAsync(code);
        if (order.Status != OrderStatus.SurveySubmitted || order.Survey is null)
            throw new UseCaseException(UseCaseFailure.Conflict, "Only SurveySubmitted orders can be reviewed by Tech-Lead.");

        var survey = order.Survey;
        var now = DateTime.UtcNow;

        if (!input.Approved)
        {
            if (string.IsNullOrWhiteSpace(input.ReviewNotes))
                throw new UseCaseException(UseCaseFailure.InvalidInput, "Enter a reason when rejecting a site survey.");

            survey.ReviewStatus = "Rejected";
            survey.ReviewedById = actorId;
            survey.ReviewedAt = now;
            survey.ReviewNotes = input.ReviewNotes.Trim();
            order.SetStatusFromWorkflow(OrderStatus.NotFeasible);
            order.History.Add(new OrderEvent
            {
                Status = OrderStatus.NotFeasible,
                ActorId = actorId,
                Note = $"Tech-Lead rejected survey {survey.ReportCode}: {survey.ReviewNotes}"
            });

            await SaveWithConcurrencyGuardAsync("Order changed during survey review.");
            return ToWorkflowView(await FindOrderAsync(code));
        }

        var confirmedTier = CableDistanceTiers.Normalize(input.ConfirmedCableTier ?? survey.CableDistanceTier);
        if (!CableDistanceTiers.TryGetFee(confirmedTier, out var confirmedCableFee))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Select a valid confirmed cable distance tier.");
        if (input.AdditionalMaterialFee < 0m || decimal.Round(input.AdditionalMaterialFee, 2) != input.AdditionalMaterialFee)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Additional material fee must be non-negative with up to two decimal places.");

        if (input.ProductId is int productId)
        {
            var product = await catalog.FindProductAsync(productId);
            if (product is null || !product.Active)
                throw new UseCaseException(UseCaseFailure.NotFound, "Equipment product not found or inactive.");

            var requiredQty = Math.Max(1, order.Request.ConnectionCount);
            if (product.QuantityInStock < requiredQty)
                throw new UseCaseException(UseCaseFailure.InvalidInput, $"Insufficient equipment stock (required {requiredQty}, available {product.QuantityInStock}).");

            var serial = string.IsNullOrWhiteSpace(input.SerialNumber) ? null : input.SerialNumber.Trim();
            if (serial is not null && await inventory.ActiveSerialExistsAsync(serial))
                throw new UseCaseException(UseCaseFailure.Conflict, $"Equipment serial '{serial}' is already assigned to an active connection.");

            product.QuantityInStock -= requiredQty;
            workflow.Add(new StockMovement
            {
                ProductId = product.Id,
                MovementType = "Issue",
                QuantityDelta = -requiredQty,
                QuantityAfter = product.QuantityInStock,
                ReferenceType = "Order",
                ReferenceId = order.Code,
                SerialNumber = serial,
                Note = $"Tech-Lead issued {requiredQty} unit(s) for installation of {order.Code}.",
                ActorId = actorId,
                CreatedAt = now
            });

            survey.AllocatedProductId = product.Id;
            survey.AllocatedSerialNumber = serial;
            survey.EquipmentIssuedAt = now;
        }

        var subtotal = Math.Round(confirmedCableFee + input.AdditionalMaterialFee, 2);
        var tax = Math.Round(subtotal * FinancialConstants.ServiceTaxRate, 2);
        var total = subtotal + tax;

        survey.ReviewStatus = "Approved";
        survey.ReviewedById = actorId;
        survey.ReviewedAt = now;
        survey.ReviewNotes = input.ReviewNotes?.Trim();
        survey.ConfirmedCableTier = confirmedTier;
        survey.ConfirmedCableFee = confirmedCableFee;
        survey.AdditionalMaterialFee = input.AdditionalMaterialFee;
        survey.SurchargeTaxAmount = tax;
        survey.SurchargeTotalAmount = total;

        order.SurchargeSubtotal = subtotal;
        order.SurchargeTaxAmount = tax;
        order.SurchargeTotalAmount = total;
        order.SurchargePaid = total == 0m;
        order.SetStatusFromWorkflow(OrderStatus.ApprovedForInstall);
        order.History.Add(new OrderEvent
        {
            Status = OrderStatus.ApprovedForInstall,
            ActorId = actorId,
            Note = $"Tech-Lead confirmed survey {survey.ReportCode} (Tier: {confirmedTier}, Surcharge: ${total:F2} incl. tax{(survey.AllocatedProductId.HasValue ? $", Equipment #{survey.AllocatedProductId}" : "")})."
        });

        await SaveWithConcurrencyGuardAsync("Order or equipment stock changed concurrently during Tech-Lead review.");
        return ToWorkflowView(await FindOrderAsync(code));
    }

    public async Task<OrderWorkflowView> CollectSurchargePaymentAsync(string code, SurchargePaymentInput input, int actorId)
    {
        var order = await FindOrderAsync(code);
        if (order.SurchargeTotalAmount <= 0m)
            throw new UseCaseException(UseCaseFailure.Conflict, "This order has no post-survey surcharge to collect.");
        if (order.SurchargePaid)
            throw new UseCaseException(UseCaseFailure.Conflict, "Post-survey surcharge has already been collected.");
        if (order.Status is not (OrderStatus.ApprovedForInstall or OrderStatus.Installed))
            throw new UseCaseException(UseCaseFailure.Conflict, "Surcharge can only be collected after Tech-Lead approves the survey.");

        var method = string.IsNullOrWhiteSpace(input.Method) ? "Cash" : input.Method.Trim();
        var reference = string.IsNullOrWhiteSpace(input.Reference) ? $"SUR-{order.Code}" : input.Reference.Trim();

        order.SurchargePaid = true;
        order.SurchargePaidAt = DateTime.UtcNow;
        order.SurchargePaidById = actorId;
        order.SurchargePaymentMethod = method;
        order.SurchargePaymentReference = reference;
        order.History.Add(new OrderEvent
        {
            Status = order.Status,
            ActorId = actorId,
            Note = $"Billing collected post-survey surcharge (${order.SurchargeTotalAmount:F2}) via {method}. Ref: {reference}."
        });

        await SaveWithConcurrencyGuardAsync("Order changed during surcharge collection.");
        return ToWorkflowView(await FindOrderAsync(code));
    }

    public async Task<OrderWorkflowView> SubmitInstallationReportAsync(string code, SubmitInstallationRequest req, int actorId, CancellationToken ct)
    {
        var order = await FindOrderAsync(code);
        if (order.Status != OrderStatus.ApprovedForInstall)
            throw new UseCaseException(UseCaseFailure.Conflict, "Order must be ApprovedForInstall by Tech-Lead before recording installation.");
        if (order.Installation is not null)
            throw new UseCaseException(UseCaseFailure.Conflict, "Installation report has already been recorded for this order.");
        if (req.ActualCableMeters < 0)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Actual cable meters cannot be negative.");
        if (string.IsNullOrWhiteSpace(req.SignalTestResult))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Enter signal / line test result.");
        if (string.IsNullOrWhiteSpace(req.CustomerHandoverName))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Enter customer handover recipient name.");

        StoredDocumentFile? stored = null;
        if (req.FileStream is not null && !string.IsNullOrWhiteSpace(req.FileName))
        {
            var ext = Path.GetExtension(req.FileName.Trim());
            if (string.IsNullOrEmpty(ext) || !AllowedImageExtensions.Contains(ext))
                throw new UseCaseException(UseCaseFailure.InvalidInput, "Installation evidence must be an image file (.png, .jpg, .jpeg, .webp).");
            stored = await storage.SaveAsync(req.FileStream, req.FileName, req.ContentType, DateTime.UtcNow.Year, order.Request.CityCode, ct);
        }

        var installation = new OrderInstallation
        {
            OrderId = order.Id,
            ReportCode = $"INS-{order.Code}",
            InstalledById = actorId,
            InstalledAt = DateTime.UtcNow,
            ActualCableMeters = req.ActualCableMeters,
            AllocatedProductId = order.Survey?.AllocatedProductId,
            AllocatedSerialNumber = order.Survey?.AllocatedSerialNumber,
            SignalTestResult = req.SignalTestResult.Trim(),
            CustomerHandoverName = req.CustomerHandoverName.Trim(),
            InstallationNotes = req.InstallationNotes?.Trim() ?? "",
            EvidenceImagePath = stored?.RelativePath,
            EvidenceFileName = stored?.OriginalFileName,
            EvidenceContentType = stored?.ContentType
        };

        workflow.Add(installation);
        order.SetStatusFromWorkflow(OrderStatus.Installed);
        order.History.Add(new OrderEvent
        {
            Status = OrderStatus.Installed,
            ActorId = actorId,
            Note = $"Technical completed installation {installation.ReportCode} ({req.ActualCableMeters}m cable, signal: {installation.SignalTestResult}, handover: {installation.CustomerHandoverName})."
        });

        try
        {
            await SaveWithConcurrencyGuardAsync("Order changed during installation submission.");
        }
        catch
        {
            if (stored is not null) await storage.DeleteAsync(stored.RelativePath, CancellationToken.None);
            throw;
        }

        return ToWorkflowView(await FindOrderAsync(code));
    }

    public async Task<OrderWorkflowView> ActivateInstalledOrderAsync(string code, int actorId)
    {
        var order = await FindOrderAsync(code);
        if (order.Connection is not null)
        {
            await EnsureInitialWorkflowInvoiceAsync(order, actorId);
            return ToWorkflowView(await FindOrderAsync(code));
        }

        order.ActivateFromInstallation(actorId, order.Survey?.AllocatedProductId);

        if (order.Survey?.AllocatedProductId is int productId && order.Connection is not null)
        {
            workflow.Add(new EquipmentAssignment
            {
                Connection = order.Connection,
                ProductId = productId,
                SerialNumber = order.Survey.AllocatedSerialNumber,
                Quantity = Math.Max(1, order.Request.ConnectionCount),
                Status = "Assigned",
                AssignedAt = DateTime.UtcNow,
                AssignedById = actorId,
                Note = $"Equipment issued by Tech-Lead ({order.Survey.ReportCode}) and installed ({order.Installation?.ReportCode ?? order.Code})."
            });
        }

        await SaveWithConcurrencyGuardAsync("Order changed concurrently during network activation.");
        await EnsureInitialWorkflowInvoiceAsync(order, actorId);
        return ToWorkflowView(await FindOrderAsync(code));
    }

    private async Task EnsureInitialWorkflowInvoiceAsync(ServiceOrder order, int actorId)
    {
        if (order.Connection is null) return;
        if (await workflow.HasInvoicesForConnectionAsync(order.Connection.Id)) return;

        var rentalAmount = order.UpfrontPaid ? order.UpfrontRentalAmount : 0m;
        var equipmentFee = (order.SurchargeTotalAmount > 0m && order.SurchargePaid) ? order.SurchargeSubtotal : 0m;
        var subtotal = Math.Round(rentalAmount + equipmentFee, 2);
        var upfrontTax = order.UpfrontPaid ? order.UpfrontTaxAmount : 0m;
        var surchargeTax = (order.SurchargeTotalAmount > 0m && order.SurchargePaid) ? order.SurchargeTaxAmount : 0m;
        var taxAmount = Math.Round(upfrontTax + surchargeTax, 2);
        var totalAmount = Math.Round(subtotal + taxAmount, 2);
        if (totalAmount <= 0m) return;

        var now = DateTime.UtcNow;
        var start = AsUtc(order.Connection.ActivatedAt);
        var validityMonths = order.Request.SnapshotValidityMonths > 0
            ? order.Request.SnapshotValidityMonths
            : Math.Max(1, order.Request.Plan?.ValidityMonths ?? 1);
        var end = start.AddMonths(validityMonths);
        var dueDate = end.AddDays(15);

        var paidAt = order.SurchargePaidAt ?? order.UpfrontPaidAt ?? now;
        var paidById = order.SurchargePaidById ?? order.UpfrontPaidById ?? actorId;

        var invoice = new Invoice
        {
            ConnectionId = order.Connection.Id,
            InvoiceNumber = $"INV-{order.Connection.AccountId}-{now:yyyyMMddHHmmssfff}-INIT",
            BillingPeriodStart = start,
            BillingPeriodEnd = end,
            DueDate = dueDate,
            RentalAmount = rentalAmount,
            LocalMinutes = 0m,
            StdMinutes = 0m,
            MobileMinutes = 0m,
            CallUsageAmount = 0m,
            EquipmentFee = equipmentFee,
            Subtotal = subtotal,
            DiscountAmount = 0m,
            DiscountPercent = 0,
            TaxRate = FinancialConstants.ServiceTaxRate,
            TaxAmount = taxAmount,
            DepositAmount = 0m,
            PreviousDueBalance = 0m,
            TotalAmount = totalAmount,
            PaidAmount = totalAmount,
            DueAmount = 0m,
            Status = "Paid",
            CreatedAt = now,
            CreatedById = actorId,
            PaidAt = paidAt,
            PaidById = paidById
        };

        var upfrontGross = Math.Round(order.UpfrontRentalAmount + order.UpfrontTaxAmount, 2);
        if (order.UpfrontPaid && upfrontGross > 0m)
        {
            var upfrontActorId = order.UpfrontPaidById ?? actorId;
            var upfrontActor = await workflow.FindEmployeeByIdAsync(upfrontActorId);
            invoice.Payments.Add(new PaymentTransaction
            {
                Amount = upfrontGross,
                PaidAt = order.UpfrontPaidAt ?? now,
                PaidById = upfrontActorId,
                RetailShopId = upfrontActor?.RetailShopId,
                Channel = "RetailOutlet",
                Method = string.IsNullOrWhiteSpace(order.UpfrontPaymentMethod) ? "Cash" : order.UpfrontPaymentMethod,
                Reference = string.IsNullOrWhiteSpace(order.UpfrontPaymentReference) ? $"UPFRONT-{order.Code}" : order.UpfrontPaymentReference,
                OperationId = $"WF-UPF-{order.Code}",
                Note = $"Upfront plan rental (${order.UpfrontRentalAmount:F2}) + 12.24% tax (${order.UpfrontTaxAmount:F2}) collected at Retail."
            });
        }

        if (order.SurchargeTotalAmount > 0m && order.SurchargePaid)
        {
            var surchargeActorId = order.SurchargePaidById ?? actorId;
            var surchargeActor = await workflow.FindEmployeeByIdAsync(surchargeActorId);
            invoice.Payments.Add(new PaymentTransaction
            {
                Amount = order.SurchargeTotalAmount,
                PaidAt = order.SurchargePaidAt ?? now,
                PaidById = surchargeActorId,
                RetailShopId = surchargeActor?.RetailShopId,
                Channel = "CityOffice",
                Method = string.IsNullOrWhiteSpace(order.SurchargePaymentMethod) ? "Cash" : order.SurchargePaymentMethod,
                Reference = string.IsNullOrWhiteSpace(order.SurchargePaymentReference) ? $"SUR-{order.Code}" : order.SurchargePaymentReference,
                OperationId = $"WF-SUR-{order.Code}",
                Note = $"Post-survey cable/material surcharge (${order.SurchargeSubtotal:F2}) + 12.24% tax (${order.SurchargeTaxAmount:F2}) collected at Billing."
            });
        }

        order.Connection.BillingVersion++;
        workflow.Add(invoice);
        await SaveWithConcurrencyGuardAsync("Order changed while creating initial settled invoice.");
    }

    public async Task<(Stream Stream, string ContentType, string FileName)> OpenEvidenceAsync(string code, bool installation)
    {
        var order = await FindOrderAsync(code);
        var (path, contentType, fileName) = installation
            ? (order.Installation?.EvidenceImagePath, order.Installation?.EvidenceContentType, order.Installation?.EvidenceFileName)
            : (order.Survey?.EvidenceImagePath, order.Survey?.EvidenceContentType, order.Survey?.EvidenceFileName);

        if (string.IsNullOrWhiteSpace(path))
            throw new UseCaseException(UseCaseFailure.NotFound, "Evidence image not found.");

        var stream = storage.OpenRead(path)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Evidence file is missing from storage.");
        return (stream, contentType ?? "image/png", fileName ?? "evidence.png");
    }

    private async Task<ServiceOrder> FindOrderAsync(string code)
    {
        var number = OrderNumber.Parse(code)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Invalid Order ID.");
        return await workflow.FindWorkflowOrderAsync(number)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Order not found.");
    }

    private async Task SaveWithConcurrencyGuardAsync(string message)
    {
        try { await workflow.SaveChangesAsync(); }
        catch (StoreWriteException error) when (error.ConcurrentChange)
        {
            throw new UseCaseException(UseCaseFailure.Conflict, message);
        }
    }

    private static void EnsureUpfrontTotalsInitialized(ServiceOrder order)
    {
        if (order.UpfrontTotalAmount > 0m) return;
        var count = Math.Max(1, order.Request.ConnectionCount);
        var basePrice = order.Request.SnapshotPrice > 0 ? order.Request.SnapshotPrice : (order.Request.Plan?.Price ?? 0m);
        var rental = Math.Round(basePrice * count, 2);
        var tax = Math.Round(rental * FinancialConstants.ServiceTaxRate, 2);
        var deposit = order.Deposit?.RequiredAmount ?? Math.Round(FinancialConstants.GetSecurityDeposit(order.Request.Type) * count, 2);
        order.UpfrontRentalAmount = rental;
        order.UpfrontTaxAmount = tax;
        order.UpfrontDepositAmount = deposit;
        order.UpfrontTotalAmount = rental + tax + deposit;
    }

    internal static OrderWorkflowView ToWorkflowView(ServiceOrder order)
    {
        var count = Math.Max(1, order.Request.ConnectionCount);
        var basePrice = order.Request.SnapshotPrice > 0 ? order.Request.SnapshotPrice : (order.Request.Plan?.Price ?? 0m);
        var fallbackRental = Math.Round(basePrice * count, 2);
        var fallbackTax = Math.Round(fallbackRental * FinancialConstants.ServiceTaxRate, 2);
        var fallbackDeposit = order.Deposit?.RequiredAmount ?? Math.Round(FinancialConstants.GetSecurityDeposit(order.Request.Type) * count, 2);

        var upfrontRental = order.UpfrontTotalAmount > 0m ? order.UpfrontRentalAmount : fallbackRental;
        var upfrontTax = order.UpfrontTotalAmount > 0m ? order.UpfrontTaxAmount : fallbackTax;
        var upfrontDeposit = order.UpfrontTotalAmount > 0m ? order.UpfrontDepositAmount : fallbackDeposit;
        var upfrontTotal = order.UpfrontTotalAmount > 0m ? order.UpfrontTotalAmount : upfrontRental + upfrontTax + upfrontDeposit;

        var surveyView = order.Survey is { } s
            ? new OrderSurveyView(
                s.Id,
                s.ReportCode,
                s.SurveyedBy?.DisplayName ?? s.SurveyedBy?.Username ?? $"Emp #{s.SurveyedById}",
                AsUtc(s.SurveyedAt),
                s.DistanceOk,
                s.ServerAvailable,
                s.LandlineFeasible,
                s.IsSiteSuitable,
                s.NeedsExtraCable,
                s.CableDistanceTier,
                s.EstimatedCableMeters,
                s.ProposedCableFee,
                !string.IsNullOrWhiteSpace(s.EvidenceImagePath),
                s.EvidenceFileName,
                s.SurveyNotes,
                s.ReviewStatus,
                s.ReviewedBy?.DisplayName ?? s.ReviewedBy?.Username,
                s.ReviewedAt.HasValue ? AsUtc(s.ReviewedAt.Value) : null,
                s.ReviewNotes,
                s.ConfirmedCableTier,
                s.ConfirmedCableFee,
                s.AdditionalMaterialFee,
                s.SurchargeTaxAmount,
                s.SurchargeTotalAmount,
                s.AllocatedProductId,
                s.AllocatedProduct?.Name,
                s.AllocatedSerialNumber,
                s.EquipmentIssuedAt.HasValue ? AsUtc(s.EquipmentIssuedAt.Value) : null)
            : null;

        var installView = order.Installation is { } ins
            ? new OrderInstallationView(
                ins.Id,
                ins.ReportCode,
                ins.InstalledBy?.DisplayName ?? ins.InstalledBy?.Username ?? $"Emp #{ins.InstalledById}",
                AsUtc(ins.InstalledAt),
                ins.ActualCableMeters,
                ins.AllocatedProductId,
                ins.AllocatedProduct?.Name,
                ins.AllocatedSerialNumber,
                ins.SignalTestResult,
                ins.CustomerHandoverName,
                ins.InstallationNotes,
                !string.IsNullOrWhiteSpace(ins.EvidenceImagePath),
                ins.EvidenceFileName)
            : null;

        return new OrderWorkflowView(
            order.Code,
            order.Status.ToString(),
            order.Request.CustomerId,
            order.Request.Customer?.Code ?? $"CUS-{order.Request.CustomerId:D6}",
            order.Request.Customer?.Name ?? "",
            order.Request.Customer?.Phone ?? "",
            order.Request.CityCode,
            order.Request.Address,
            order.Request.Type,
            order.Request.PlanName,
            count,
            order.Request.HasNexusLandline,
            AsUtc(order.CreatedAt),
            order.Connection?.AccountId,
            order.Connection is null ? null : AsUtc(order.Connection.ActivatedAt),
            upfrontRental,
            upfrontTax,
            upfrontDeposit,
            upfrontTotal,
            order.UpfrontPaid,
            order.UpfrontPaidAt.HasValue ? AsUtc(order.UpfrontPaidAt.Value) : null,
            order.UpfrontPaymentMethod,
            order.UpfrontPaymentReference,
            order.SurchargeSubtotal,
            order.SurchargeTaxAmount,
            order.SurchargeTotalAmount,
            order.SurchargePaid,
            order.SurchargePaidAt.HasValue ? AsUtc(order.SurchargePaidAt.Value) : null,
            order.SurchargePaymentMethod,
            order.SurchargePaymentReference,
            surveyView,
            installView);
    }

    private static DateTime AsUtc(DateTime value) => DateTime.SpecifyKind(value, DateTimeKind.Utc);
}
