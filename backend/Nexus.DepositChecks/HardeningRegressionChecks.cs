using System.Diagnostics;
using System.Text;
using FirebaseAdmin.Messaging;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Nexus.Application;
using Nexus.Domain;
using Nexus.Infrastructure;
using Nexus.Infrastructure.Persistence;
using Xunit;

namespace Nexus.DepositChecks;

/// <summary>Regression tests covering Stage 2 refund idempotency/post-termination guards, plan-change snapshots, billing reversals, truncation, and inventory ledger integrity.</summary>
internal static class HardeningRegressionChecks
{
    public static async Task RunAsync(Func<NexusDb> createContext, int actorId, int customerId)
    {
        int productId, landlineMonthlyId, landlineYearlyId, broadbandId;
        using (var setup = createContext())
        {
            var prod = new Product { Name = "Hardening ONT", Description = "Test", Active = true, QuantityInStock = 10, ReplacementPrice = 60m };
            var bb = new ServicePlan { Name = "Hardening BB", Type = "B", Description = "BB", Price = 200m, Active = true, ValidityMonths = 1 };
            var llMonthly = new ServicePlan { Name = "Hardening LL Monthly", Type = "T", Description = "Monthly", Price = 35m, Active = true, ValidityMonths = 1, LocalCallRate = 0.75m, StdCallRate = 0m, MobileMsgRate = 0m };
            var llYearly = new ServicePlan { Name = "Hardening LL STD Yearly", Type = "T", Description = "Yearly", Price = 780m, Active = true, ValidityMonths = 12, LocalCallRate = 0.60m, StdCallRate = 1.75m, MobileMsgRate = 1.25m };
            setup.Products.Add(prod);
            setup.Plans.AddRange(bb, llMonthly, llYearly);
            await setup.SaveChangesAsync();
            productId = prod.Id;
            broadbandId = bb.Id;
            landlineMonthlyId = llMonthly.Id;
            landlineYearlyId = llYearly.Id;
        }

        async Task<string> PlaceOrder(int planId)
        {
            using var db = createContext();
            var s = new EfNexusStore(db);
            var ops = new OperationsService(s, s, new TrackingDocuments(), s);
            var req = await ops.CreateRequestAsync(new(customerId, planId, false, 1, productId), actorId);
            return (await ops.ConfirmAsync(req.Id, actorId)).Value.Code;
        }

        // R01: DepositService rejects PendingInitialBilling (no deadlock with Step 3 Billing confirmation)
        var depCode = await PlaceOrder(broadbandId);
        using (var db = createContext())
        {
            var s = new EfNexusStore(db);
            var wf = new OrderWorkflowService(s, s, s, s, new TrackingDocuments());
            var opWithSpaces = $"  stage1-op-{Guid.NewGuid():N}  ";
            await wf.SubmitInitialPaymentAsync(depCode, new(500m, opWithSpaces, "Cash", "R01-DEP", "Initial"), actorId);
            // Untrimmed OperationId retry replays idempotently
            var replay = await wf.SubmitInitialPaymentAsync(depCode, new(500m, opWithSpaces, "Cash", "R01-DEP", "Initial"), actorId);
            Assert.Equal("PendingInitialBilling", replay.Order.Status);
            Assert.Single(replay.StagePayments);

            // DepositService.PostAsync must reject PendingInitialBilling
            var depEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                new DepositService(s, s).PostAsync(depCode, new DepositMoneyInput(500m, Guid.NewGuid().ToString(), "Cash", "DIRECT-BLOCK", "Must fail"), actorId, false));
            Assert.Equal(UseCaseFailure.Conflict, depEx.Failure);

            // Overlong OperationId (>70 chars) rejected before saving so stage1- prefix never overflows nvarchar(80)
            var overlongEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                wf.SubmitInitialPaymentAsync(depCode, new(500m, new string('a', 75), "Cash", "R01-LONG", "Too long"), actorId));
            Assert.Equal(UseCaseFailure.InvalidInput, overlongEx.Failure);

            await wf.ConfirmInitialPaymentAsync(depCode, new("Verified"), actorId);
        }

        // R02: Duplicate material override ID returns InvalidInput (400), not ArgumentException (500); long notes truncate cleanly
        using (var db = createContext())
        {
            var s = new EfNexusStore(db);
            var docs = new TrackingDocuments();
            var wf = new OrderWorkflowService(s, s, s, s, docs);
            var longNote = new string('S', 950);

            // Invalid attachment extension with spoofed MIME rejected without persisting file
            using var badStream = new MemoryStream(Encoding.UTF8.GetBytes("spoofed"));
            var extEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                wf.SubmitSurveyReportAsync(depCode, new(100m, true, true, null, productId, 10m, 20m, "Test"), actorId,
                    new WorkflowAttachmentUpload(badStream, "spoof.txt", "application/pdf", 7)));
            Assert.Equal(UseCaseFailure.InvalidInput, extEx.Failure);
            Assert.Empty(docs.SavedPaths);

            var survey = await wf.SubmitSurveyReportAsync(depCode, new(100m, true, true, null, productId, 10m, 20m, longNote,
                [new SurveyMaterialInput("Fiber Cable", "m", 20m, 2m, "Drop")]), actorId);
            var matId = survey.SurveyReports[0].Materials[0].Id;

            // Verify OrderEvent.Note truncated <= 500
            var evNote = db.OrderEvents.Where(e => e.OrderId == OrderNumber.Parse(depCode)!.Value.Serial).OrderByDescending(e => e.Id).First().Note;
            Assert.True(evNote.Length <= 500);

            var dupEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                wf.ReviewSurveyReportAsync(depCode, new("Approved", 10m, 20m, "Dup check",
                    [new ReviewSurveyMaterialInput(matId, 10m, 2m), new ReviewSurveyMaterialInput(matId, 20m, 2m)]), actorId));
            Assert.Equal(UseCaseFailure.InvalidInput, dupEx.Failure);

            var unknownEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                wf.ReviewSurveyReportAsync(depCode, new("Approved", 10m, 20m, "Unknown check",
                    [new ReviewSurveyMaterialInput(999999, 10m, 2m)]), actorId));
            Assert.Equal(UseCaseFailure.InvalidInput, unknownEx.Failure);

            await wf.ReviewSurveyReportAsync(depCode, new("Approved", 30m, 30m, new string('R', 950),
                [new ReviewSurveyMaterialInput(matId, 20m, 2m)]), actorId); // Subtotal 100 + tax 12.24 = 112.24

            // Stage 2 submit sets HasPendingStage2Payment = true
            var s2Op = $"stage2-op-{Guid.NewGuid():N}";
            var submitted = await wf.SubmitFinalPaymentAsync(depCode, new(112.24m, s2Op, "BankTransfer", "R02-S2", "Stage 2"), actorId);
            Assert.True(submitted.Order.HasPendingStage2Payment);
            await wf.ConfirmFinalPaymentAsync(depCode, new("Confirmed"), actorId);
            var afterConfirm = await wf.GetWorkflowAsync(depCode);
            Assert.False(afterConfirm.Order.HasPendingStage2Payment);

            // RejectFinalPaymentAsync must reject when order is no longer PendingFinalBilling
            var rejEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                wf.RejectFinalPaymentAsync(depCode, new("Too late"), actorId));
            Assert.Equal(UseCaseFailure.Conflict, rejEx.Failure);

            // Cancel before activation -> Stage 2 partial refund with idempotent OperationId replay
            await new OperationsService(s, s, docs, s).CancelOrderAsync(depCode, new("Cancelled before install"), actorId);
            var refundOp1 = $"s2-ref-{Guid.NewGuid():N}";
            var ref1 = await wf.RefundAdditionalChargeAsync(depCode, new(50m, refundOp1, "BankTransfer", "REF-50", "Partial Stage 2 refund"), actorId);
            var ref1Replay = await wf.RefundAdditionalChargeAsync(depCode, new(50m, refundOp1, "BankTransfer", "REF-50", "Partial Stage 2 refund"), actorId);
            Assert.Equal(50m, ref1.AdditionalChargeRefunded);
            Assert.Equal(50m, ref1Replay.AdditionalChargeRefunded);
            Assert.Equal(1, db.OrderStagePaymentRefunds.Count(r => r.OperationId == refundOp1));

            // Altered replay with same OperationId rejected with 409
            var refConflict = await Assert.ThrowsAsync<UseCaseException>(() =>
                wf.RefundAdditionalChargeAsync(depCode, new(60m, refundOp1, "BankTransfer", "REF-50", "Partial Stage 2 refund"), actorId));
            Assert.Equal(UseCaseFailure.Conflict, refConflict.Failure);

            // Remaining $62.24 refund succeeds
            var ref2 = await wf.RefundAdditionalChargeAsync(depCode, new(62.24m, $"s2-ref-{Guid.NewGuid():N}", "Cash", "REF-62", "Final Stage 2 refund"), actorId);
            Assert.Equal(112.24m, ref2.AdditionalChargeRefunded);
        }

        // R03: Terminated active connection blocks Stage 2 refund AND blocks new invoice generation;
        //      Plan change copies SnapshotValidityMonths & call rates; ReversePayment rejects historical invoice;
        //      PayAsync fingerprint includes Method/Reference; Product update logs Adjustment; ReturnEquipment clears AssignedProductId.
        var llCode = await PlaceOrder(landlineMonthlyId);
        string accountId;
        long connectionId;
        using (var db = createContext())
        {
            var s = new EfNexusStore(db);
            var docs = new TrackingDocuments();
            var wf = new OrderWorkflowService(s, s, s, s, docs);
            await wf.SubmitInitialPaymentAsync(llCode, new(250m, $"ll-s1-{Guid.NewGuid():N}", "Cash", "LL-DEP", "Deposit"), actorId);
            await wf.ConfirmInitialPaymentAsync(llCode, null, actorId);
            await wf.SubmitSurveyReportAsync(llCode, new(50m, true, true, null, productId, 10m, 10m, "OK"), actorId);
            await wf.ReviewSurveyReportAsync(llCode, new("Approved", 10m, 10m, "OK"), actorId); // 20 + 2.45 = 22.45
            await wf.SubmitFinalPaymentAsync(llCode, new(22.45m, $"ll-s2-{Guid.NewGuid():N}", "Cash", "LL-S2", "Stage 2"), actorId);
            await wf.ConfirmFinalPaymentAsync(llCode, null, actorId);

            // Validation failure before disk write in SubmitInstallationReportAsync leaves 0 saved files
            using var validPdf = new MemoryStream(Encoding.UTF8.GetBytes("%PDF-1.4"));
            await Assert.ThrowsAsync<UseCaseException>(() =>
                wf.SubmitInstallationReportAsync(llCode, new(productId, "SN-ORPHAN-01", 1, "P1", false, 100, "", "Rep", true, "Fail signal"), actorId,
                    new WorkflowAttachmentUpload(validPdf, "handover.pdf", "application/pdf", 8)));
            Assert.Empty(docs.SavedPaths);

            await wf.SubmitInstallationReportAsync(llCode, new(productId, "sn-hardening-01", 1, "P1", true, 100, "", "Rep", true, "OK"), actorId);
            var activated = await wf.ReviewInstallationReportAsync(llCode, new("Approved", "Active"), actorId);
            accountId = activated.Order.AccountId!;
            connectionId = db.Connections.Single(c => c.OrderId == OrderNumber.Parse(llCode)!.Value.Serial).Id;

            // Plan change from 1-month ($35, 0.75/0/0) to 12-month STD Yearly ($780, 0.60/1.75/1.25)
            var ops = new OperationsService(s, s, docs, s);
            var pc = await ops.SubmitPlanChangeAsync(new(connectionId, landlineYearlyId, "Upgrade to STD Yearly"), actorId);
            await ops.ApprovePlanChangeAsync(pc.Id, actorId);

            var billing = new BillingService(s, s);
            var inv1Start = new DateTime(2032, 1, 1, 0, 0, 0, DateTimeKind.Utc);
            var inv1 = await billing.CreateAsync(accountId, new CreateInvoiceInput(LocalMinutes: 10m, StdMinutes: 10m, MobileMinutes: 10m, PeriodStart: inv1Start), actorId);
            // Validity must be 12 months and call usage = 10*(0.60 + 1.75 + 1.25) = 36.00
            Assert.Equal(inv1Start.AddMonths(12), inv1.BillingPeriodEnd);
            Assert.Equal(780m, inv1.RentalAmount);
            Assert.Equal(36.00m, inv1.CallUsageAmount);

            // PayAsync fingerprint rejects altered Method/Reference with same OperationId
            var payOp = Guid.NewGuid().ToString();
            var paid1 = await billing.PayAsync(accountId, new RecordPaymentInput(inv1.TotalAmount, "Full", payOp, inv1.InvoiceId, "BankTransfer", "REF-A"), actorId);
            var methodConflict = await Assert.ThrowsAsync<UseCaseException>(() =>
                billing.PayAsync(accountId, new RecordPaymentInput(inv1.TotalAmount, "Full", payOp, inv1.InvoiceId, "Cash", "REF-A"), actorId));
            Assert.Equal(UseCaseFailure.Conflict, methodConflict.Failure);
            var refConflict = await Assert.ThrowsAsync<UseCaseException>(() =>
                billing.PayAsync(accountId, new RecordPaymentInput(inv1.TotalAmount, "Full", payOp, inv1.InvoiceId, "BankTransfer", "REF-B"), actorId));
            Assert.Equal(UseCaseFailure.Conflict, refConflict.Failure);

            // Issue second invoice -> reversing payment on historical Invoice #1 must be rejected with 409
            var inv2 = await billing.CreateAsync(accountId, new CreateInvoiceInput(PeriodStart: inv1Start.AddMonths(12)), actorId);
            Assert.NotEqual(inv1.InvoiceId, inv2.InvoiceId);
            var histRevEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                billing.ReversePaymentAsync(paid1.Payments![0].Id, new ReversePaymentInput("Historical reversal attempt"), actorId));
            Assert.Equal(UseCaseFailure.Conflict, histRevEx.Failure);

            // Product stock update logs an Adjustment StockMovement
            var cat = new CatalogService(s, s);
            await cat.UpdateProductAsync(productId, new ProductInput("Hardening ONT", "Test", true, 15, 60m), actorId);
            Assert.True(db.StockMovements.Any(m => m.ProductId == productId && m.MovementType == "Adjustment" && m.QuantityDelta == 6));

            // ReturnEquipment clears Connection.AssignedProductId and updates allocated count
            var invSvc = new InventoryService(s, s, s);
            var assignment = db.EquipmentAssignments.Single(a => a.ConnectionId == connectionId && a.Status == "Assigned");
            Assert.Equal("SN-HARDENING-01", assignment.SerialNumber);
            await invSvc.ReturnEquipmentAsync(assignment.Id, new ReturnEquipmentInput(true, new string('N', 490)), actorId);
            Assert.Null(db.Connections.AsNoTracking().Single(c => c.Id == connectionId).AssignedProductId);
            Assert.Equal(0, (await s.GetProductAllocatedCountsAsync()).GetValueOrDefault(productId, 0));

            // PurchaseOrder with payment cannot be cancelled
            var vendor = new Vendor { Code = "VND-HARD", Name = "Hardening Vendor", ContactPerson = "A", Phone = "0900000111", Email = "v@test.local", Address = "Addr", Active = true };
            db.Vendors.Add(vendor);
            await db.SaveChangesAsync();
            var po = await invSvc.CreatePurchaseOrderAsync(new(vendor.Id, productId, 5, 40m, "Test PO"));
            await invSvc.CreateVendorPaymentAsync(new(po.Id, 100m, "Cash", "VP-1", "Advance"));
            await Assert.ThrowsAsync<DomainRuleException>(() => invSvc.CancelPurchaseOrderAsync(po.Id));

            // Terminate connection -> blocks BOTH new invoice issuance AND Stage 2 installation fee refund
            await ops.TerminateConnectionAsync(accountId, new TerminateConnectionInput(new string('T', 490)), actorId);
            var termInvEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                billing.CreateAsync(accountId, new CreateInvoiceInput(PeriodStart: inv1Start.AddMonths(24)), actorId));
            Assert.Equal(UseCaseFailure.Conflict, termInvEx.Failure);

            var termStage2RefundEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                wf.RefundAdditionalChargeAsync(llCode, new(22.45m, $"term-ref-{Guid.NewGuid():N}", "Cash", "BAD-REF", "Should fail after activation"), actorId));
            Assert.Equal(UseCaseFailure.Conflict, termStage2RefundEx.Failure);
        }

        // R04: Explicit RecommendedProductId = null clears requested equipment on SurveyReport (and stays cleared through Installation & Demand), while rejecting inactive/nonexistent IDs
        var clearEquipCode = await PlaceOrder(broadbandId);
        int inactiveProductId;
        using (var db = createContext())
        {
            var inactive = new Product { Name = "Archived ONT", Description = "Inactive", Active = false, QuantityInStock = 5, ReplacementPrice = 50m };
            db.Products.Add(inactive);
            await db.SaveChangesAsync();
            inactiveProductId = inactive.Id;
        }
        using (var db = createContext())
        {
            var s = new EfNexusStore(db);
            var wf = new OrderWorkflowService(s, s, s, s, new TrackingDocuments());
            await wf.SubmitInitialPaymentAsync(clearEquipCode, new(500m, $"clr-s1-{Guid.NewGuid():N}", "Cash", "CLR-DEP", "Deposit"), actorId);
            await wf.ConfirmInitialPaymentAsync(clearEquipCode, null, actorId);

            // Nonexistent and inactive product IDs still rejected
            var missingEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                wf.SubmitSurveyReportAsync(clearEquipCode, new(80m, true, true, null, 999999, 0m, 0m, "Bad ID"), actorId));
            Assert.Equal(UseCaseFailure.InvalidInput, missingEx.Failure);
            var inactiveEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                wf.SubmitSurveyReportAsync(clearEquipCode, new(80m, true, true, null, inactiveProductId, 0m, 0m, "Inactive ID"), actorId));
            Assert.Equal(UseCaseFailure.InvalidInput, inactiveEx.Failure);

            // Explicit null clears RequestedProductId instead of reverting to order.Request.RequestedProductId
            var clearedSurvey = await wf.SubmitSurveyReportAsync(clearEquipCode, new(80m, true, true, null, null, 0m, 0m, "Customer already owns ONT"), actorId);
            Assert.Equal(productId, clearedSurvey.RequestedProductId);
            Assert.Null(clearedSurvey.SurveyReports[0].RecommendedProductId);
            Assert.Null(clearedSurvey.SurveyReports[0].RecommendedProductName);

            await wf.ReviewSurveyReportAsync(clearEquipCode, new("Approved", 0m, 0m, "Approved without Nexus hardware"), actorId);

            // EquipmentDemandAsync must no longer count this cleared order against productId
            var demand = (await new InventoryService(s, s, s).EquipmentDemandAsync()).Single(d => d.ProductId == productId);
            Assert.Equal(0, demand.CommittedQuantity);

            // Installation report with null AssignedProductId must preserve cleared equipment (not resurrect RequestedProductId)
            await wf.ConfirmFinalPaymentAsync(clearEquipCode, null, actorId);
            var clearedInstall = await wf.SubmitInstallationReportAsync(clearEquipCode, new(null, null, 1, "P2", true, 100, "", "Rep", true, "No Nexus hardware issued"), actorId);
            Assert.Null(clearedInstall.InstallationReports[0].AssignedProductId);
        }

        // R05: Connections partial Account ID / Order Code / numeric OrderId search, overdueOnly paging, SQL Server translation, and pagination int-overflow protection
        var activeCode = await PlaceOrder(broadbandId);
        string activeAccountId;
        long activeOrderId;
        using (var db = createContext())
        {
            var s = new EfNexusStore(db);
            var recordingPush = new RecordingPushPublisher();
            var wf = new OrderWorkflowService(s, s, s, s, new TrackingDocuments(), recordingPush);

            var stage1Op = $"r05-s1-{Guid.NewGuid():N}";
            await wf.SubmitInitialPaymentAsync(activeCode, new(500m, stage1Op, "Cash", "R05-DEP-1", "Deposit"), actorId);
            // Idempotent replay must not emit a duplicate push
            await wf.SubmitInitialPaymentAsync(activeCode, new(500m, stage1Op, "Cash", "R05-DEP-1", "Deposit"), actorId);
            Assert.Single(recordingPush.Messages);
            Assert.Equal(PushTopics.Billing, recordingPush.Messages[0].Topic);
            Assert.DoesNotContain("500", recordingPush.Messages[0].Body);

            // Rejection push must strip sensitive free-text reason
            await wf.RejectInitialPaymentAsync(activeCode, new("Confidential bank slip 889911"), actorId);
            var rejectPush = recordingPush.Messages[^1];
            Assert.Equal(PushTopics.Retail, rejectPush.Topic);
            Assert.DoesNotContain("Confidential", rejectPush.Body);
            Assert.DoesNotContain("889911", rejectPush.Body);

            await wf.SubmitInitialPaymentAsync(activeCode, new(500m, $"r05-s1b-{Guid.NewGuid():N}", "Cash", "R05-DEP-2", "Deposit"), actorId);
            await wf.ConfirmInitialPaymentAsync(activeCode, null, actorId);
            await wf.SubmitSurveyReportAsync(activeCode, new(80m, true, true, null, null, 0m, 0m, "OK"), actorId);
            await wf.ReviewSurveyReportAsync(activeCode, new("Approved", 0m, 0m, "Approved $0"), actorId);
            await wf.ConfirmFinalPaymentAsync(activeCode, null, actorId);
            await wf.SubmitInstallationReportAsync(activeCode, new(null, null, 1, "P3", true, 100, "", "Rep", true, "OK"), actorId);

            var pushesBeforeActivate = recordingPush.Messages.Count;
            var activeView = await wf.ReviewInstallationReportAsync(activeCode, new("Approved", "Live"), actorId);
            activeAccountId = activeView.Order.AccountId!;
            activeOrderId = OrderNumber.Parse(activeCode)!.Value.Serial;

            // Step 8 activation must NOT broadcast to any global customer topic or leak AccountId
            Assert.Equal(pushesBeforeActivate, recordingPush.Messages.Count);
            Assert.DoesNotContain(recordingPush.Messages, m => m.Topic == "nexus_role_customer" || m.Body.Contains(activeAccountId));

            // Create an overdue invoice on the active connection and verify overdueOnly + partial ID searches + overflow paging
            await new BillingService(s, s).CreateAsync(activeAccountId,
                new CreateInvoiceInput(PeriodStart: DateTime.UtcNow.AddDays(-40), PeriodEnd: DateTime.UtcNow.AddDays(-10), DueDate: DateTime.UtcNow.AddDays(-3)), actorId);

            var ops = new OperationsService(s, s, new TrackingDocuments(), s);
            var partialAcct = await ops.ConnectionsPagedAsync(q: activeAccountId[..6].ToLowerInvariant(), page: 1, pageSize: 10);
            Assert.Contains(partialAcct.Items, c => c.AccountId == activeAccountId);

            var suffixAcct = await ops.ConnectionsPagedAsync(q: activeAccountId[^5..], page: 1, pageSize: 10);
            Assert.Contains(suffixAcct.Items, c => c.AccountId == activeAccountId);

            var partialOrder = await ops.ConnectionsPagedAsync(q: activeCode[..6].ToLowerInvariant(), page: 1, pageSize: 10);
            Assert.Contains(partialOrder.Items, c => c.AccountId == activeAccountId);

            var exactOrder = await ops.ConnectionsPagedAsync(q: activeCode, page: 1, pageSize: 10);
            Assert.Single(exactOrder.Items);
            Assert.Equal(activeAccountId, exactOrder.Items[0].AccountId);

            var numericOrder = await ops.ConnectionsPagedAsync(q: activeOrderId.ToString(), page: 1, pageSize: 10);
            Assert.Contains(numericOrder.Items, c => c.AccountId == activeAccountId);

            var overduePage1 = await ops.ConnectionsPagedAsync(q: activeAccountId[..6], overdueOnly: true, page: 1, pageSize: 1);
            var overduePage2 = await ops.ConnectionsPagedAsync(q: activeAccountId[..6], overdueOnly: true, page: 2, pageSize: 1);
            Assert.Equal(1, overduePage1.TotalCount);
            Assert.Single(overduePage1.Items);
            Assert.True(overduePage1.Items[0].IsOverdue);
            Assert.Equal(1, overduePage2.TotalCount);
            Assert.Empty(overduePage2.Items);

            // Huge page numbers that overflow int32 ((page - 1) * pageSize < 0) must short-circuit to empty slice without throwing or wrapping to Page 1
            var overflowConns = await ops.ConnectionsPagedAsync(page: 5_000_000, pageSize: 500);
            Assert.True(overflowConns.TotalCount >= 2);
            Assert.Empty(overflowConns.Items);

            var overflowMax = await ops.ConnectionsPagedAsync(page: int.MaxValue, pageSize: 500);
            Assert.Equal(overflowConns.TotalCount, overflowMax.TotalCount);
            Assert.Empty(overflowMax.Items);

            var overflowCustomers = await s.SearchCustomersPagedAsync(null, "", page: 5_000_000, pageSize: 500);
            Assert.True(overflowCustomers.TotalCount >= 1);
            Assert.Empty(overflowCustomers.Items);

            var overflowOrders = await s.ListOrdersPagedAsync(null, null, page: 5_000_000, pageSize: 500);
            Assert.True(overflowOrders.TotalCount >= 1);
            Assert.Empty(overflowOrders.Items);

            var overflowStock = await s.ListStockMovementsAsync(null, null, page: 5_000_000, pageSize: 500);
            Assert.Empty(overflowStock);

            // Verify $0 bulk waiver NotFeasible skips Billing deposit refund push
            var bulkOps = new OperationsService(s, s, new TrackingDocuments(), s);
            var bulkReq = await bulkOps.CreateRequestAsync(new(customerId, broadbandId, false, 51, null), actorId);
            var bulkCode = (await bulkOps.ConfirmAsync(bulkReq.Id, actorId)).Value.Code;
            await wf.SubmitInitialPaymentAsync(bulkCode, new(0m, $"r05-bulk-{Guid.NewGuid():N}", "Waiver", "BULK-NF", "Waiver"), actorId);
            await wf.ConfirmInitialPaymentAsync(bulkCode, null, actorId);
            await wf.SubmitSurveyReportAsync(bulkCode, new(9000m, false, false, null, null, 0m, 0m, "Out of range"), actorId);
            recordingPush.Messages.Clear();
            await wf.ReviewSurveyReportAsync(bulkCode, new("NotFeasible", 0m, 0m, "Too far from POP"), actorId);
            Assert.Single(recordingPush.Messages);
            Assert.Equal(PushTopics.Retail, recordingPush.Messages[0].Topic);
        }

        // Verify SQL Server provider can translate the partial AccountId / OrderCode / overdueOnly LINQ expression cleanly
        using (var sqlDb = new SqlServerDb(new DbContextOptionsBuilder<SqlServerDb>().UseSqlServer("Server=.;Database=NexusCheck;").Options))
        {
            var termUpper = "B101";
            var nowUtc = DateTime.UtcNow;
            var sql = sqlDb.Orders.AsNoTracking()
                .Where(o => o.Connection != null)
                .Where(o => o.Connection!.Invoices.Any(i =>
                    (i.Status == "Unpaid" || i.Status == "PartiallyPaid") &&
                    i.DueAmount > 0m &&
                    i.DueDate != null &&
                    i.DueDate < nowUtc))
                .Where(o =>
                    (o.Connection!.Type + o.Connection.CityCode + (o.Connection.Id + 1000000000000L).ToString().Substring(1, 12)).Contains(termUpper) ||
                    (o.Request.Type + (o.Id + 10000000000L).ToString().Substring(1, 10)).Contains(termUpper))
                .ToQueryString();
            Assert.Contains("SUBSTRING", sql);
        }

        // R06: FirebasePushNotificationPublisher disabled-by-default, explicit-path no-fallback, non-blocking channel, UTF-8 byte caps, and timeout/exception isolation
        {
            var env = new TestHostEnvironment(AppContext.BaseDirectory);

            // Disabled by default when Firebase:Enabled is unset
            var disabledConfig = new ConfigurationBuilder().AddInMemoryCollection([]).Build();
            var disabledCalls = 0;
            using var disabledPub = new FirebasePushNotificationPublisher(
                disabledConfig, env, NullLogger<FirebasePushNotificationPublisher>.Instance,
                TimeSpan.FromMilliseconds(100),
                (_, _) => { Interlocked.Increment(ref disabledCalls); return Task.FromResult("never"); });
            Assert.False(disabledPub.IsEnabled);
            await disabledPub.StartAsync(CancellationToken.None);
            await disabledPub.NotifyTopicAsync(PushTopics.Billing, "Title", "Body");
            await Task.Delay(50);
            await disabledPub.StopAsync(CancellationToken.None);
            Assert.Equal(0, disabledCalls);

            // Explicit missing FIREBASE_CREDENTIALS_PATH must return null without falling back to repo secrets/
            var missingPathConfig = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Firebase:Enabled"] = "true",
                ["FIREBASE_CREDENTIALS_PATH"] = Path.Combine(Path.GetTempPath(), $"missing-fb-{Guid.NewGuid():N}.json")
            }).Build();
            var repoApiDir = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "..", "Nexus.Api"));
            using var missingPathPub = new FirebasePushNotificationPublisher(
                missingPathConfig, new TestHostEnvironment(repoApiDir), NullLogger<FirebasePushNotificationPublisher>.Instance);
            Assert.True(missingPathPub.IsEnabled);
            Assert.Null(missingPathPub.ResolveCredentialsPath());

            // Non-blocking enqueue + timeout/exception isolation + UTF-8 truncation + invalid topic rejection
            var enabledConfig = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Firebase:Enabled"] = "true"
            }).Build();

            var delivered = new List<Message>();
            var allDone = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
            var attempt = 0;
            using var isolatedPub = new FirebasePushNotificationPublisher(
                enabledConfig, env, NullLogger<FirebasePushNotificationPublisher>.Instance,
                TimeSpan.FromMilliseconds(120),
                async (msg, ct) =>
                {
                    var idx = Interlocked.Increment(ref attempt);
                    if (idx == 1)
                    {
                        // Simulate hanging FCM endpoint -> must be canceled by 120ms per-send timeout without killing worker
                        await Task.Delay(TimeSpan.FromSeconds(10), ct);
                        return "unreachable";
                    }
                    if (idx == 2)
                    {
                        throw new InvalidOperationException("Simulated transient FCM failure");
                    }
                    lock (delivered)
                    {
                        delivered.Add(msg);
                        if (delivered.Count == 1) allDone.TrySetResult(true);
                    }
                    return $"ok-{idx}";
                });

            await isolatedPub.StartAsync(CancellationToken.None);
            var sw = Stopwatch.StartNew();
            await isolatedPub.NotifyTopicAsync("invalid topic with spaces!", "Skip", "Skip");
            await isolatedPub.NotifyTopicAsync(PushTopics.Billing, "Will Timeout", "Timeout body");
            await isolatedPub.NotifyTopicAsync(PushTopics.Retail, "Will Throw", "Throw body");
            var longVietnamese = string.Concat(Enumerable.Repeat("Thông báo cài đặt ", 25)); // > 400 UTF-8 bytes
            await isolatedPub.NotifyTopicAsync(PushTopics.Technical, longVietnamese, longVietnamese,
                new Dictionary<string, string> { ["route"] = "/technical/survey", ["orderCode"] = "B0000000001", ["from"] = "reserved" });
            sw.Stop();

            // Enqueue must be strictly non-blocking
            Assert.True(sw.ElapsedMilliseconds < 250, $"NotifyTopicAsync blocked for {sw.ElapsedMilliseconds}ms");

            // Worker must survive both timeout (OperationCanceledException) and exception and deliver message #3
            var completed = await Task.WhenAny(allDone.Task, Task.Delay(TimeSpan.FromSeconds(5)));
            Assert.Same(allDone.Task, completed);

            await isolatedPub.StopAsync(CancellationToken.None);

            Assert.Single(delivered);
            var msg = delivered[0];
            Assert.Equal(PushTopics.Technical, msg.Topic);
            Assert.True(Encoding.UTF8.GetByteCount(msg.Notification.Title) <= 100);
            Assert.True(Encoding.UTF8.GetByteCount(msg.Notification.Body) <= 200);
            Assert.True(msg.Notification.Title.Length <= 100);
            Assert.True(msg.Notification.Body.Length <= 200);
            Assert.Equal("/technical/survey", msg.Data["route"]);
            Assert.False(msg.Data.ContainsKey("from"));
        }
    }

    private sealed class RecordingPushPublisher : IPushNotificationPublisher
    {
        public List<(string Topic, string Title, string Body, IReadOnlyDictionary<string, string>? Data)> Messages { get; } = [];
        public List<(int CustomerId, string Title, string Body, IReadOnlyDictionary<string, string>? Data)> CustomerMessages { get; } = [];
        public Task NotifyTopicAsync(string topic, string title, string body, IReadOnlyDictionary<string, string>? data = null, CancellationToken cancellationToken = default)
        {
            Messages.Add((topic, title, body, data));
            return Task.CompletedTask;
        }
        public Task NotifyCustomerAsync(int customerId, string title, string body, IReadOnlyDictionary<string, string>? data = null, CancellationToken cancellationToken = default)
        {
            CustomerMessages.Add((customerId, title, body, data));
            return Task.CompletedTask;
        }
    }

    private sealed class TestHostEnvironment(string contentRootPath) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = Environments.Development;
        public string ApplicationName { get; set; } = "Nexus.DepositChecks";
        public string ContentRootPath { get; set; } = contentRootPath;
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }

    private sealed class TrackingDocuments : IDocumentStorage
    {
        public List<string> SavedPaths { get; } = [];
        public Task<StoredDocumentFile> SaveAsync(Stream content, string fileName, string? contentType, int year, string cityCode, CancellationToken cancellationToken = default)
        {
            var path = $"{year}/{cityCode}/{Guid.NewGuid():N}_{fileName}";
            SavedPaths.Add(path);
            return Task.FromResult(new StoredDocumentFile(path, fileName, contentType ?? "application/pdf", content.Length));
        }
        public bool Exists(string? path) => path is not null && SavedPaths.Contains(path);
        public Stream? OpenRead(string? path) => Stream.Null;
        public Task DeleteAsync(string? path, CancellationToken cancellationToken = default)
        {
            if (path is not null) SavedPaths.Remove(path);
            return Task.CompletedTask;
        }
    }
}
