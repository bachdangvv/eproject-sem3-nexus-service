using Microsoft.EntityFrameworkCore;
using Nexus.Application;
using Nexus.Domain;
using Nexus.Infrastructure.Persistence;

/// <summary>Automated EF & service checks for the 8-step TechLead workflow, repricing (+12.24% tax), equipment demand, and overdue detection.</summary>
static class TechLeadWorkflowChecks
{
    public static async Task RunAsync(Func<NexusDb> createContext, int actorId, int customerId)
    {
        static void Check(bool ok, string label)
        {
            if (!ok) throw new InvalidOperationException($"FAIL {label}");
            Console.WriteLine($"PASS {label}");
        }
        static async Task Reject(Func<Task> action, string label)
        {
            try { await action(); }
            catch (Exception ex) when (ex is UseCaseException or DomainRuleException) { Console.WriteLine($"PASS {label}"); return; }
            throw new InvalidOperationException($"FAIL {label}: succeeded unexpectedly");
        }

        int productId, planId;
        using (var setup = createContext())
        {
            var prod = new Product { Name = "Workflow Test ONT", Description = "Optical terminal", Active = true, QuantityInStock = 2, ReplacementPrice = 70m };
            var plan = new ServicePlan { Name = "Workflow BB 100", Type = "B", Description = "Broadband", Price = 225m, Active = true, ValidityMonths = 1 };
            setup.Products.Add(prod);
            setup.Plans.Add(plan);
            await setup.SaveChangesAsync();
            productId = prod.Id;
            planId = plan.Id;
        }

        async Task<string> PlaceOrder(int lines = 1, int? requestedProductId = null)
        {
            using var db = createContext(); var s = new EfNexusStore(db);
            var ops = new OperationsService(s, s, new MemoryDocuments(), s);
            var req = await ops.CreateRequestAsync(new(customerId, planId, false, lines, requestedProductId), actorId);
            return (await ops.ConfirmAsync(req.Id, actorId)).Value.Code;
        }

        OrderWorkflowService MakeWorkflow(EfNexusStore s) => new(s, s, s, s, new MemoryDocuments());

        // W01: Full 8-step workflow with materials, Tech Lead repricing (+12.24% tax), Stage 2 payment, and stock deduction on Activate
        var code = await PlaceOrder(1, productId);
        using (var db = createContext())
        {
            var s = new EfNexusStore(db);
            var demandBefore = (await new InventoryService(s, s, s).EquipmentDemandAsync()).Single(d => d.ProductId == productId);
            Check(demandBefore.CommittedQuantity == 1 && demandBefore.Shortage == 0, "W01a equipment demand tracks pre-activation order");

            var wf = MakeWorkflow(s);
            var s2 = await wf.SubmitInitialPaymentAsync(code, new(500m, Guid.NewGuid().ToString(), "Cash", "WF-DEP-01", "Stage 1 deposit"), actorId);
            Check(s2.Order.Status == "PendingInitialBilling", "W01b Step 2 Retail deposit moves order to PendingInitialBilling");

            // Reject Stage 1 then resubmit
            var rej1 = await wf.RejectInitialPaymentAsync(code, new("Receipt photo blurry"), actorId);
            Check(rej1.Order.Status == "Pending", "W01c Billing reject returns order to Pending");
            await wf.SubmitInitialPaymentAsync(code, new(500m, Guid.NewGuid().ToString(), "Cash", "WF-DEP-02", "Resubmitted receipt"), actorId);

            var s3 = await wf.ConfirmInitialPaymentAsync(code, new("Verified in bank"), actorId);
            Check(s3.Order.Status == "SurveyPending" && s3.DepositCollected == 500m, "W01d Step 3 Billing confirm posts SecurityDeposit & opens SurveyPending");

            var s4 = await wf.SubmitSurveyReportAsync(code, new(150m, true, true, null, productId, 20m, 30m, "Fiber drop ok",
                [new SurveyMaterialInput("Drop Fiber Cable", "m", 50m, 1.00m, "Standard drop")]), actorId);
            Check(s4.Order.Status == "SurveySubmitted" && s4.SurveyReports.Count == 1, "W01e Step 4 Technical submits structured SurveyReport v1");

            // Tech Lead returns for re-survey, then Technical submits v2
            var resurv = await wf.ReviewSurveyReportAsync(code, new("RejectedForResurvey", 0m, 0m, "Measure exact splice distance"), actorId);
            Check(resurv.Order.Status == "SurveyPending", "W01f Tech Lead can return SurveyReport for re-survey");

            var s4v2 = await wf.SubmitSurveyReportAsync(code, new(165m, true, true, null, productId, 20m, 30m, "Re-measured 165m",
                [new SurveyMaterialInput("Drop Fiber Cable", "m", 50m, 1.00m, "Exact 50m")]), actorId);
            var matId = s4v2.SurveyReports.Single(r => r.Version == 2).Materials[0].Id;

            // Step 5: Tech Lead adjusts equipment=25, install=25, material=50*1=50 => subtotal 100, tax 12.24, total 112.24
            var s5 = await wf.ReviewSurveyReportAsync(code, new("Approved", 25m, 25m, "Approved repricing",
                [new ReviewSurveyMaterialInput(matId, 50m, 1.00m)]), actorId);
            Check(s5.Order.Status == "PendingFinalBilling" && s5.AdditionalChargeSubtotal == 100m &&
                  s5.AdditionalChargeTax == 12.24m && s5.AdditionalChargeTotal == 112.24m,
                "W01g Step 5 Tech Lead reprices surcharges with 12.24% service tax ($112.24)");

            await Reject(async () => await wf.ConfirmFinalPaymentAsync(code, null, actorId),
                "W01h Billing cannot confirm non-zero Stage 2 without submitted payment");

            await wf.SubmitFinalPaymentAsync(code, new(112.24m, Guid.NewGuid().ToString(), "BankTransfer", "WF-STG2-01", "Stage 2 settled"), actorId);
            var s6 = await wf.ConfirmFinalPaymentAsync(code, new("Stage 2 verified"), actorId);
            Check(s6.Order.Status == "ReadyForInstallation" && s6.AdditionalChargePaid == 112.24m,
                "W01i Step 6 Billing confirms Stage 2 payment and opens ReadyForInstallation");

            var s7 = await wf.SubmitInstallationReportAsync(code, new(productId, "SN-WF-0001", 1, "OLT-101-P01", true, 128, "Good optical level", "Customer Rep", true, "Installed cleanly",
                [new InstallationMaterialInput("Drop Fiber Cable", "m", 50m, "Installed")]), actorId);
            Check(s7.Order.Status == "InstallationSubmitted" && s7.InstallationReports.Count == 1,
                "W01j Step 7 Technical submits InstallationReport v1");

            // Step 8 rework then approve & activate
            var rework = await wf.ReviewInstallationReportAsync(code, new("RejectedForRework", "Label patch cord"), actorId);
            Check(rework.Order.Status == "ReadyForInstallation", "W01k Tech Lead can return installation for rework");

            await wf.SubmitInstallationReportAsync(code, new(productId, "SN-WF-0001", 1, "OLT-101-P01", true, 128, "Labeled and retested", "Customer Rep", true, "Handed over",
                [new InstallationMaterialInput("Drop Fiber Cable", "m", 50m, "Labeled")]), actorId);

            var s8 = await wf.ReviewInstallationReportAsync(code, new("Approved", "Accepted & activated"), actorId);
            Check(s8.Order.Status == "Connected" && !string.IsNullOrWhiteSpace(s8.Order.AccountId) && s8.Order.AccountId!.Length == 16,
                "W01l Step 8 Tech Lead activates connection and issues 16-char Account ID");

            var stockAfter = db.Products.Single(p => p.Id == productId).QuantityInStock;
            var assignCount = db.EquipmentAssignments.Count(a => a.SerialNumber == "SN-WF-0001");
            var moveCount = db.StockMovements.Count(m => m.ReferenceId == code && m.MovementType == "Issue");
            Check(stockAfter == 1 && assignCount == 1 && moveCount == 1,
                "W01m Tech Lead activation deducts stock and records EquipmentAssignment + StockMovement");

            // W06: Overdue detection on activated account
            var overdueBill = await new BillingService(s, s).CreateAsync(s8.Order.AccountId!,
                new CreateInvoiceInput(PeriodStart: DateTime.UtcNow.AddDays(-40), PeriodEnd: DateTime.UtcNow.AddDays(-10), DueDate: DateTime.UtcNow.AddDays(-2)), actorId);
            var ops = new OperationsService(s, s, new MemoryDocuments(), s);
            var overdueConns = await ops.ConnectionsAsync(code: s8.Order.AccountId, overdueOnly: true);
            Check(overdueConns.Count == 1 && overdueConns[0].IsOverdue && overdueConns[0].OverdueAmount == overdueBill.DueAmount,
                "W06 overdue filter accurately flags past-due subscriber accounts");

            var pagedByQuery = await ops.ConnectionsPagedAsync(q: "Workflow BB 100", overdueOnly: true, page: 1, pageSize: 1);
            var pagedEmpty = await ops.ConnectionsPagedAsync(q: "Workflow BB 100", overdueOnly: true, page: 2, pageSize: 1);
            Check(pagedByQuery.TotalCount == 1 && pagedByQuery.Items.Count == 1 && pagedEmpty.Items.Count == 0,
                "W06b connections server paging and q plan-name search return accurate slice and total count");
        }

        // W02: 51+ Bulk Waiver ($0 Stage 1 & $0 Stage 2 1-click confirm)
        var bulkCode = await PlaceOrder(51, null);
        using (var db = createContext())
        {
            var s = new EfNexusStore(db); var wf = MakeWorkflow(s);
            await wf.SubmitInitialPaymentAsync(bulkCode, new(0m, Guid.NewGuid().ToString(), "Waiver", "BULK-51-WAIVE", "100% deposit waiver"), actorId);
            await wf.ConfirmInitialPaymentAsync(bulkCode, null, actorId);
            await wf.SubmitSurveyReportAsync(bulkCode, new(80m, true, true, null, null, 0m, 0m, "Bulk fiber feasible"), actorId);
            var approvedBulk = await wf.ReviewSurveyReportAsync(bulkCode, new("Approved", 0m, 0m, "No extra fees"), actorId);
            Check(approvedBulk.AdditionalChargeTotal == 0m, "W02a 51+ order approves $0 Stage 2 charge");
            var confirmedZero = await wf.ConfirmFinalPaymentAsync(bulkCode, null, actorId);
            Check(confirmedZero.Order.Status == "ReadyForInstallation", "W02b Billing confirms $0 Stage 2 in 1 click");
        }

        // W04: NotFeasible at Step 5 opens Stage 1 deposit refund
        var nfCode = await PlaceOrder(1, null);
        using (var db = createContext())
        {
            var s = new EfNexusStore(db); var wf = MakeWorkflow(s);
            await wf.SubmitInitialPaymentAsync(nfCode, new(500m, Guid.NewGuid().ToString(), "Cash", "NF-DEP-01", "Deposit before survey"), actorId);
            await wf.ConfirmInitialPaymentAsync(nfCode, null, actorId);
            await wf.SubmitSurveyReportAsync(nfCode, new(9500m, false, false, null, null, 0m, 0m, "Out of range"), actorId);
            var nf = await wf.ReviewSurveyReportAsync(nfCode, new("NotFeasible", 0m, 0m, "Exceeds maximum distance"), actorId);
            Check(nf.Order.Status == "NotFeasible", "W04a Tech Lead marks order NotFeasible at Step 5");
            var refund = await new DepositService(s, s).PostAsync(nfCode,
                new DepositMoneyInput(500m, Guid.NewGuid().ToString(), "BankTransfer", "NF-REF-01", "Refund deposit after NotFeasible"), actorId, true);
            Check(refund.RefundedAmount == 500m && refund.Balance == 0m, "W04b Billing refunds full Stage 1 deposit after NotFeasible");
        }
    }

    private sealed class MemoryDocuments : IDocumentStorage
    {
        public Task<StoredDocumentFile> SaveAsync(Stream content, string fileName, string? contentType, int year, string cityCode, CancellationToken cancellationToken = default) =>
            Task.FromResult(new StoredDocumentFile($"{year}/{cityCode}/{fileName}", fileName, contentType ?? "application/pdf", content.Length));
        public bool Exists(string? path) => true;
        public Stream? OpenRead(string? path) => Stream.Null;
        public Task DeleteAsync(string? path, CancellationToken cancellationToken = default) => Task.CompletedTask;
    }
}
