using System.Diagnostics;
using System.Text;
using System.Text.RegularExpressions;
using FirebaseAdmin.Messaging;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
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
            var partialPoEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                invSvc.CreateVendorPaymentAsync(new(po.Id, 100m, "Cash", "VP-PART", "Partial rejected")));
            Assert.Equal(UseCaseFailure.InvalidInput, partialPoEx.Failure);
            await invSvc.CreateVendorPaymentAsync(new(po.Id, 200m, "Cash", "VP-1", "Full payment"));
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

        // R04: Router locked from Retail order creation cannot be swapped or cleared in Survey or Installation; legacy orders without RequestedProductId still validate inactive/nonexistent IDs
        var lockedEquipCode = await PlaceOrder(broadbandId);
        int inactiveProductId, alternateProductId;
        using (var db = createContext())
        {
            var inactive = new Product { Name = "Archived ONT", Description = "Inactive", Active = false, QuantityInStock = 5, ReplacementPrice = 50m };
            var alternate = new Product { Name = "Alternate Router", Description = "Second active router", Active = true, QuantityInStock = 5, ReplacementPrice = 95m };
            db.Products.AddRange(inactive, alternate);
            await db.SaveChangesAsync();
            inactiveProductId = inactive.Id;
            alternateProductId = alternate.Id;
        }
        using (var db = createContext())
        {
            var s = new EfNexusStore(db);
            var wf = new OrderWorkflowService(s, s, s, s, new TrackingDocuments());
            await wf.SubmitInitialPaymentAsync(lockedEquipCode, new(500m, $"lck-s1-{Guid.NewGuid():N}", "Cash", "LCK-DEP", "Deposit"), actorId);
            await wf.ConfirmInitialPaymentAsync(lockedEquipCode, null, actorId);

            // Swapping to nonexistent, inactive, or another active router is rejected while RequestedProductId is locked
            var missingEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                wf.SubmitSurveyReportAsync(lockedEquipCode, new(80m, true, true, null, 999999, 0m, 0m, "Bad ID"), actorId));
            Assert.Equal(UseCaseFailure.InvalidInput, missingEx.Failure);
            var inactiveEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                wf.SubmitSurveyReportAsync(lockedEquipCode, new(80m, true, true, null, inactiveProductId, 0m, 0m, "Inactive ID"), actorId));
            Assert.Equal(UseCaseFailure.InvalidInput, inactiveEx.Failure);
            var swapEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                wf.SubmitSurveyReportAsync(lockedEquipCode, new(80m, true, true, null, alternateProductId, 0m, 0m, "Swap router"), actorId));
            Assert.Equal(UseCaseFailure.InvalidInput, swapEx.Failure);

            // Omitting RecommendedProductId preserves the Retail-locked router instead of clearing it
            var lockedSurvey = await wf.SubmitSurveyReportAsync(lockedEquipCode, new(80m, true, true, null, null, 0m, 0m, "Locked router preserved"), actorId);
            Assert.Equal(productId, lockedSurvey.RequestedProductId);
            Assert.Equal(productId, lockedSurvey.SurveyReports[0].RecommendedProductId);

            await wf.ReviewSurveyReportAsync(lockedEquipCode, new("Approved", 0m, 0m, "Approved with locked router"), actorId);

            // EquipmentDemandAsync continues tracking the locked router
            var demand = (await new InventoryService(s, s, s).EquipmentDemandAsync()).Single(d => d.ProductId == productId);
            Assert.Equal(1, demand.CommittedQuantity);

            // Installation rejects swapping to another router or changing locked quantity, and preserves locked router & quantity when omitted
            await wf.ConfirmFinalPaymentAsync(lockedEquipCode, null, actorId);
            var installSwapEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                wf.SubmitInstallationReportAsync(lockedEquipCode, new(alternateProductId, null, 1, "P2", true, 100, "", "Rep", true, "Swap on install"), actorId));
            Assert.Equal(UseCaseFailure.InvalidInput, installSwapEx.Failure);

            var installQtyEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                wf.SubmitInstallationReportAsync(lockedEquipCode, new(productId, null, 2, "P2", true, 100, "", "Rep", true, "Mismatch qty"), actorId));
            Assert.Equal(UseCaseFailure.InvalidInput, installQtyEx.Failure);

            var lockedInstall = await wf.SubmitInstallationReportAsync(lockedEquipCode, new(null, null, null, "P2", true, 100, "", "Rep", true, "Installed locked router"), actorId);
            Assert.Equal(productId, lockedInstall.InstallationReports[0].AssignedProductId);
            Assert.Equal(1, lockedInstall.InstallationReports[0].EquipmentQuantity);
        }

        // R04b: Available = Stock - Committed blocks overselling at Retail (both unconfirmed requests and in-flight orders), and cancellation releases stock immediately
        int scarceProductId;
        using (var db = createContext())
        {
            var scarce = new Product { Name = "Single Unit Router", Description = "Limited SKU", Active = true, QuantityInStock = 1, ReplacementPrice = 110m };
            db.Products.Add(scarce);
            await db.SaveChangesAsync();
            scarceProductId = scarce.Id;
        }
        using (var db = createContext())
        {
            var s = new EfNexusStore(db);
            var inv = new InventoryService(s, s, s);
            var ops = new OperationsService(s, s, new TrackingDocuments(), s);

            Assert.True((await inv.PublicEquipmentAsync()).Single(e => e.Id == scarceProductId).InStock);

            // Exceeding available stock on a bulk request is rejected with Conflict
            var bulkOversellEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                ops.CreateRequestAsync(new(customerId, broadbandId, false, 2, scarceProductId), actorId));
            Assert.Equal(UseCaseFailure.Conflict, bulkOversellEx.Failure);

            // First request reserves the sole unit immediately (even before confirmation)
            var firstReq = await ops.CreateRequestAsync(new(customerId, broadbandId, false, 1, scarceProductId), actorId);
            Assert.False((await inv.PublicEquipmentAsync()).Single(e => e.Id == scarceProductId).InStock);

            var secondBeforeConfirmEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                ops.CreateRequestAsync(new(customerId, broadbandId, false, 1, scarceProductId), actorId));
            Assert.Equal(UseCaseFailure.Conflict, secondBeforeConfirmEx.Failure);

            // Confirming into an active in-flight order keeps the unit reserved (no double-count, still out of stock)
            var scarceOrder = (await ops.ConfirmAsync(firstReq.Id, actorId)).Value;
            Assert.False((await inv.PublicEquipmentAsync()).Single(e => e.Id == scarceProductId).InStock);

            var secondWhileActiveEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                ops.CreateRequestAsync(new(customerId, broadbandId, false, 1, scarceProductId), actorId));
            Assert.Equal(UseCaseFailure.Conflict, secondWhileActiveEx.Failure);

            // Cancelling the in-flight order immediately frees availability back to InStock = true
            await ops.CancelOrderAsync(scarceOrder.Code, new("Customer withdrew"), actorId);
            Assert.True((await inv.PublicEquipmentAsync()).Single(e => e.Id == scarceProductId).InStock);

            var replacementReq = await ops.CreateRequestAsync(new(customerId, broadbandId, false, 1, scarceProductId), actorId);
            var replacementOrder = (await ops.ConfirmAsync(replacementReq.Id, actorId)).Value;
            await ops.CancelOrderAsync(replacementOrder.Code, new("Cleanup scarce test"), actorId);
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

        // R07: Auto-generated Customer Portal logins, username normalization/dedup, dedicated provisioning, and self-service password change
        {
            // R07a: Credential generator invariants
            Assert.Equal("dang.thi.dao", CustomerCredentialGenerator.BuildBaseUsername("Đặng Thị Đào", "0900001234"));
            Assert.Equal("le.1234", CustomerCredentialGenerator.BuildBaseUsername("Lê", "0900001234"));
            Assert.Equal("member.5678", CustomerCredentialGenerator.BuildBaseUsername("!!!", "+84-900-005-678"));
            var reservedAvoided = CustomerCredentialGenerator.BuildBaseUsername("CUS-123456", "0900009999");
            Assert.DoesNotMatch("^cus-[0-9]+$", reservedAvoided);
            Assert.Matches("^[a-z0-9._-]{3,40}$", reservedAvoided);

            var veryLongBase = CustomerCredentialGenerator.BuildBaseUsername(new string('A', 60) + " " + new string('B', 60), "0900001111");
            Assert.True(veryLongBase.Length is >= 3 and <= 32);
            for (var attempt = 0; attempt <= 12; attempt++)
            {
                var cand = CustomerCredentialGenerator.BuildCandidateUsername(veryLongBase, attempt);
                Assert.Matches("^[a-z0-9._-]{3,40}$", cand);
                Assert.DoesNotMatch("^cus-[0-9]+$", cand);
            }

            for (var i = 0; i < 20; i++)
            {
                var pwd = CustomerCredentialGenerator.GenerateTemporaryPassword();
                Assert.Equal(14, pwd.Length);
                Assert.Contains(pwd, char.IsUpper);
                Assert.Contains(pwd, char.IsLower);
                Assert.Contains(pwd, char.IsDigit);
                Assert.Contains(pwd, c => "!@#$%&*".Contains(c));
            }
        }

        using (var db = createContext())
        {
            var s = new EfNexusStore(db);
            var passwords = new IdentityPasswordService(new PasswordHasher<Employee>());
            var ops = new OperationsService(s, s, new TrackingDocuments(), s, null, s, passwords);
            var staffSvc = new StaffService(s, passwords);
            var billingSvc = new BillingService(s, s);
            var portalSvc = new CustomerPortalService(s, s, s, billingSvc, ops, passwords);

            // R07b: CreateCustomerAsync with CreatePortalLogin=true (Vietnamese diacritics + collision dedup + suspended guard)
            var created1 = await ops.CreateCustomerAsync(new(
                "Nguyễn Văn Đạt", "0900007701", "701 Counter Ave", "101",
                CustomerType: "Individual", CreatePortalLogin: true));
            Assert.Equal("nguyen.van.dat", created1.PortalUsername);
            Assert.NotNull(created1.TemporaryPassword);
            Assert.Equal(14, created1.TemporaryPassword!.Length);

            var auth1 = await staffSvc.AuthenticateAsync(new(created1.PortalUsername!, created1.TemporaryPassword!));
            Assert.Equal(Roles.Customer, auth1.Role);
            Assert.Equal(created1.Id, auth1.CustomerId);

            // Second customer with identical name gets deduplicated username
            var created2 = await ops.CreateCustomerAsync(new(
                "Nguyễn Văn Đạt", "0900007702", "702 Counter Ave", "101",
                CustomerType: "Individual", CreatePortalLogin: true));
            Assert.Equal("nguyen.van.dat.2", created2.PortalUsername);
            Assert.NotNull(created2.TemporaryPassword);

            // Duplicate phone for Individual customers is rejected across create, staff edit, type conversion, and self-service profile edit (Corporate can still share hotlines)
            var dupIndivCreateEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                ops.CreateCustomerAsync(new(
                    "Trùng SĐT Cá Nhân", "0900007701", "701 Dup Ave", "101",
                    CustomerType: "Individual", CreatePortalLogin: false)));
            Assert.Equal(UseCaseFailure.Conflict, dupIndivCreateEx.Failure);

            var dupIndivEditEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                ops.UpdateCustomerAsync(created2.Id, new(
                    "Nguyễn Văn Đạt", "0900007701", "702 Counter Ave", "101",
                    CustomerType: "Individual", Status: "ACTIVE")));
            Assert.Equal(UseCaseFailure.Conflict, dupIndivEditEx.Failure);

            var corpBranch1 = await ops.CreateCustomerAsync(new(
                "Corp Hotline Branch 1", "0900007701", "710 Corp Ave", "101",
                CustomerType: "Corporate", CreatePortalLogin: false));
            var corpBranch2 = await ops.CreateCustomerAsync(new(
                "Corp Hotline Branch 2", "0900007701", "711 Corp Ave", "101",
                CustomerType: "Corporate", CreatePortalLogin: false));
            Assert.NotEqual(corpBranch1.Id, corpBranch2.Id);

            // Switching a Corporate customer to Individual with an already-taken Individual phone is rejected
            var corpToIndivEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                ops.UpdateCustomerAsync(corpBranch1.Id, new(
                    "Corp To Indiv", "0900007701", "710 Corp Ave", "101",
                    CustomerType: "Individual", Status: "ACTIVE")));
            Assert.Equal(UseCaseFailure.Conflict, corpToIndivEx.Failure);

            // Customer self-service profile edit cannot steal another Individual customer's phone
            var selfDupPhoneEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                portalSvc.UpdateProfileAsync(auth1.Id, new(
                    "Nguyễn Văn Đạt", "0900007702", "701 Counter Ave", "101", CustomerType: "Individual")));
            Assert.Equal(UseCaseFailure.Conflict, selfDupPhoneEx.Failure);

            // Suspended customer cannot auto-create active portal login
            var suspCreateEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                ops.CreateCustomerAsync(new(
                    "Suspended Walkin", "0900007703", "703 Counter Ave", "101",
                    Status: "SUSPENDED", CreatePortalLogin: true)));
            Assert.Equal(UseCaseFailure.Conflict, suspCreateEx.Failure);

            // GET /customers and PUT /customers populate PortalUsername and NEVER return TemporaryPassword
            var listed = await ops.CustomersPagedAsync(created1.Code, 1, 20);
            var listedItem = Assert.Single(listed.Items);
            Assert.Equal("nguyen.van.dat", listedItem.PortalUsername);
            Assert.Null(listedItem.TemporaryPassword);

            var updated = await ops.UpdateCustomerAsync(created1.Id, new(
                "Nguyễn Văn Đạt", "0900007701", "701B Counter Ave", "101",
                CustomerType: "Individual", Status: "ACTIVE"));
            Assert.Equal("nguyen.van.dat", updated.PortalUsername);
            Assert.Null(updated.TemporaryPassword);

            // R07c: Dedicated ProvisionCustomerPortalLoginAsync (404, suspended 409, 201, duplicate 409)
            var missingEx = await Assert.ThrowsAsync<UseCaseException>(() => ops.ProvisionCustomerPortalLoginAsync(999999));
            Assert.Equal(UseCaseFailure.NotFound, missingEx.Failure);

            var suspendedPlain = await ops.CreateCustomerAsync(new(
                "Suspended Plain", "0900007704", "704 Counter Ave", "101",
                Status: "SUSPENDED", CreatePortalLogin: false));
            Assert.Null(suspendedPlain.PortalUsername);
            var suspProvEx = await Assert.ThrowsAsync<UseCaseException>(() => ops.ProvisionCustomerPortalLoginAsync(suspendedPlain.Id));
            Assert.Equal(UseCaseFailure.Conflict, suspProvEx.Failure);

            var plainActive = await ops.CreateCustomerAsync(new(
                "Trần Thị Hoa", "0900007705", "705 Counter Ave", "101",
                CustomerType: "Individual", CreatePortalLogin: false));
            Assert.Null(plainActive.PortalUsername);
            Assert.Null(plainActive.TemporaryPassword);

            var provisioned = await ops.ProvisionCustomerPortalLoginAsync(plainActive.Id);
            Assert.Equal(plainActive.Id, provisioned.CustomerId);
            Assert.Equal(plainActive.Code, provisioned.CustomerCode);
            Assert.Equal("tran.thi.hoa", provisioned.Username);
            Assert.Equal(14, provisioned.TemporaryPassword.Length);

            var authProvisioned = await staffSvc.AuthenticateAsync(new(provisioned.Username, provisioned.TemporaryPassword));
            Assert.Equal(plainActive.Id, authProvisioned.CustomerId);

            var dupProvEx = await Assert.ThrowsAsync<UseCaseException>(() => ops.ProvisionCustomerPortalLoginAsync(plainActive.Id));
            Assert.Equal(UseCaseFailure.Conflict, dupProvEx.Failure);

            // R07d: Customer self-service ChangePasswordAsync (wrong current -> 400, same -> 400, success + re-login, suspended -> 403)
            var wrongCurEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                portalSvc.ChangePasswordAsync(auth1.Id, new("WrongCurrent123!", "BrandNewPass!2026")));
            Assert.Equal(UseCaseFailure.InvalidInput, wrongCurEx.Failure);

            var samePwdEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                portalSvc.ChangePasswordAsync(auth1.Id, new(created1.TemporaryPassword!, created1.TemporaryPassword!)));
            Assert.Equal(UseCaseFailure.InvalidInput, samePwdEx.Failure);

            const string newPassword = "CustomerNewPass!2026";
            await portalSvc.ChangePasswordAsync(auth1.Id, new(created1.TemporaryPassword!, newPassword));

            var oldPwdEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                staffSvc.AuthenticateAsync(new(created1.PortalUsername!, created1.TemporaryPassword!)));
            Assert.Equal(UseCaseFailure.Unauthorized, oldPwdEx.Failure);

            var authAfterChange = await staffSvc.AuthenticateAsync(new(created1.PortalUsername!, newPassword));
            Assert.Equal(auth1.Id, authAfterChange.Id);

            // Suspended customer cannot change password -> 403 Forbidden
            await ops.UpdateCustomerAsync(created1.Id, new(
                "Nguyễn Văn Đạt", "0900007701", "701B Counter Ave", "101",
                CustomerType: "Individual", Status: "SUSPENDED"));
            var suspPwdEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                portalSvc.ChangePasswordAsync(auth1.Id, new(newPassword, "BlockedWhileSusp!2026")));
            Assert.Equal(UseCaseFailure.Forbidden, suspPwdEx.Failure);

            // R07e: Guarded ResetCustomerPortalPasswordAsync (Retail allowed only before customer changes password; Admin always allowed)
            var missingResetEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                ops.ResetCustomerPortalPasswordAsync(999999, Roles.Admin));
            Assert.Equal(UseCaseFailure.NotFound, missingResetEx.Failure);

            var suspResetEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                ops.ResetCustomerPortalPasswordAsync(created1.Id, Roles.Admin));
            Assert.Equal(UseCaseFailure.Conflict, suspResetEx.Failure);

            var noLoginActive = await ops.CreateCustomerAsync(new(
                "Lê Văn Không Login", "0900007706", "706 Counter Ave", "101",
                CustomerType: "Individual", CreatePortalLogin: false));
            var noLoginResetEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                ops.ResetCustomerPortalPasswordAsync(noLoginActive.Id, Roles.Retail));
            Assert.Equal(UseCaseFailure.NotFound, noLoginResetEx.Failure);

            // Newly provisioned customer still uses a temporary password -> Retail reset succeeds
            var beforeChangeListed = Assert.Single((await ops.CustomersPagedAsync(plainActive.Code, 1, 20)).Items);
            Assert.False(beforeChangeListed.PortalPasswordChangedByUser);

            var retailReset = await ops.ResetCustomerPortalPasswordAsync(plainActive.Id, Roles.Retail);
            Assert.Equal(authProvisioned.Id, retailReset.EmployeeId);
            Assert.Equal(provisioned.Username, retailReset.Login.Username);
            Assert.Equal(14, retailReset.Login.TemporaryPassword.Length);
            Assert.NotEqual(provisioned.TemporaryPassword, retailReset.Login.TemporaryPassword);

            var staleTempEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                staffSvc.AuthenticateAsync(new(provisioned.Username, provisioned.TemporaryPassword)));
            Assert.Equal(UseCaseFailure.Unauthorized, staleTempEx.Failure);

            var authAfterRetailReset = await staffSvc.AuthenticateAsync(new(provisioned.Username, retailReset.Login.TemporaryPassword));
            Assert.Equal(authProvisioned.Id, authAfterRetailReset.Id);

            // Customer sets their own custom password -> Retail reset is now blocked (403 Forbidden), Admin reset still succeeds
            const string customerCustomPass = "CustomCustomerPass!2026";
            await portalSvc.ChangePasswordAsync(authProvisioned.Id, new(retailReset.Login.TemporaryPassword, customerCustomPass));

            var afterChangeListed = Assert.Single((await ops.CustomersPagedAsync(plainActive.Code, 1, 20)).Items);
            Assert.True(afterChangeListed.PortalPasswordChangedByUser);

            var retailBlockedEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                ops.ResetCustomerPortalPasswordAsync(plainActive.Id, Roles.Retail));
            Assert.Equal(UseCaseFailure.Forbidden, retailBlockedEx.Failure);

            var adminReset = await ops.ResetCustomerPortalPasswordAsync(plainActive.Id, Roles.Admin);
            Assert.Equal(authProvisioned.Id, adminReset.EmployeeId);
            Assert.Equal(14, adminReset.Login.TemporaryPassword.Length);
            Assert.NotEqual(customerCustomPass, adminReset.Login.TemporaryPassword);

            var customInvalidatedEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                staffSvc.AuthenticateAsync(new(provisioned.Username, customerCustomPass)));
            Assert.Equal(UseCaseFailure.Unauthorized, customInvalidatedEx.Failure);

            var authAfterAdminReset = await staffSvc.AuthenticateAsync(new(provisioned.Username, adminReset.Login.TemporaryPassword));
            Assert.Equal(authProvisioned.Id, authAfterAdminReset.Id);

            var afterAdminResetListed = Assert.Single((await ops.CustomersPagedAsync(plainActive.Code, 1, 20)).Items);
            Assert.False(afterAdminResetListed.PortalPasswordChangedByUser);

            // Deactivated customer portal login cannot be reset until reactivated -> 409 Conflict
            await staffSvc.DeactivateAsync(authProvisioned.Id, actorId: 1);
            var deactResetEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                ops.ResetCustomerPortalPasswordAsync(plainActive.Id, Roles.Admin));
            Assert.Equal(UseCaseFailure.Conflict, deactResetEx.Failure);

            // R07f: UpdateCustomerAsync syncs linked Employee.DisplayName (truncated to 100 chars),
            // FindCustomerLoginAsync filters Roles.Customer, and Employee.SecurityStamp enforces optimistic concurrency (409)
            var longUpdatedName = "CÔNG TY CỔ PHẦN VIỄN THÔNG " + new string('X', 90);
            var syncedCustomer = await ops.UpdateCustomerAsync(plainActive.Id, new(
                longUpdatedName, "0900007705", "705B Counter Ave", "101",
                CustomerType: "Corporate", Status: "ACTIVE"));
            var syncedEmp = await s.FindCustomerLoginAsync(syncedCustomer.Id);
            Assert.NotNull(syncedEmp);
            Assert.Equal(100, syncedEmp!.DisplayName.Length);
            Assert.Equal(longUpdatedName[..100], syncedEmp.DisplayName);

            // Reactivate customer login and verify concurrent SecurityStamp conflict throws StoreWriteException(ConcurrentChange=true)
            await staffSvc.UpdateAsync(authProvisioned.Id, new(syncedEmp.DisplayName, Roles.Customer, Active: true), actorId: 1);
            var stampBeforeRace = (await s.FindCustomerLoginAsync(plainActive.Id))!.SecurityStamp;

            using var raceDbA = createContext();
            using var raceDbB = createContext();
            var raceStoreA = new EfNexusStore(raceDbA);
            var raceStoreB = new EfNexusStore(raceDbB);

            var empA = await raceStoreA.FindTrackedCustomerLoginAsync(plainActive.Id);
            var empB = await raceStoreB.FindTrackedCustomerLoginAsync(plainActive.Id);
            Assert.NotNull(empA);
            Assert.NotNull(empB);
            Assert.Equal(stampBeforeRace, empA!.SecurityStamp);

            // Simulate concurrent password change committed via context A (rotates SecurityStamp)
            var racePortalA = new CustomerPortalService(raceStoreA, raceStoreA, raceStoreA, new BillingService(raceStoreA, raceStoreA),
                new OperationsService(raceStoreA, raceStoreA, new TrackingDocuments(), raceStoreA, null, raceStoreA, passwords), passwords);
            await racePortalA.ChangePasswordAsync(empA.Id, new(adminReset.Login.TemporaryPassword, "RaceWinnerPass!2026"));

            // Context B still holds stale SecurityStamp and tries to mutate credentials -> DbUpdateConcurrencyException -> StoreWriteException(ConcurrentChange=true)
            empB!.PasswordHash = passwords.Hash(empB, "StaleOverwrite!2026");
            empB.PasswordChangedByUser = false;
            empB.SecurityStamp = Guid.NewGuid().ToString("N");
            var concEx = await Assert.ThrowsAsync<StoreWriteException>(() => raceStoreB.SaveChangesAsync());
            Assert.True(concEx.ConcurrentChange);
        }

        // R08: Atomic POST /api/orders (CreateAndConfirmOrderAsync), DELETE /api/requests/{id}, ConfirmAsync stock re-check,
        //      concurrent reservation serialization, product archive guard, ReplaceEquipment uncommitted stock check,
        //      unified CustomerType allowlist + read-only profile + DB filtered unique index + startup backfill + TechLead push route.
        {
            // R08a: Atomic CreateAndConfirmOrderAsync, DeletePendingRequestAsync, ConfirmAsync re-check, and single-query SQL translation
            int atomicSkuId;
            using (var setup = createContext())
            {
                var p = new Product { Name = "Atomic Router 1U", Description = "1-unit stock", Active = true, QuantityInStock = 1, ReplacementPrice = 120m };
                setup.Products.Add(p);
                await setup.SaveChangesAsync();
                atomicSkuId = p.Id;
            }

            using (var db = createContext())
            {
                var s = new EfNexusStore(db);
                var inv = new InventoryService(s, s, s);
                var cat = new CatalogService(s, s);
                var ops = new OperationsService(s, s, new TrackingDocuments(), s);

                var order1 = await ops.CreateAndConfirmOrderAsync(new(customerId, broadbandId, false, 1, atomicSkuId), actorId);
                Assert.Equal("Pending", order1.Status);
                Assert.Equal(atomicSkuId, order1.Request.RequestedProductId);
                Assert.False((await inv.PublicEquipmentAsync()).Single(e => e.Id == atomicSkuId).InStock);

                // Second atomic order fails with 409 Conflict and leaves zero orphaned unconfirmed requests
                var reqCountBefore = await db.Requests.CountAsync(r => r.RequestedProductId == atomicSkuId);
                var oversellAtomicEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                    ops.CreateAndConfirmOrderAsync(new(customerId, broadbandId, false, 1, atomicSkuId), actorId));
                Assert.Equal(UseCaseFailure.Conflict, oversellAtomicEx.Failure);
                Assert.Equal(reqCountBefore, await db.Requests.CountAsync(r => r.RequestedProductId == atomicSkuId));

                // Deleting an already-confirmed request is rejected with 409; missing request returns 404
                var delConfirmedEx = await Assert.ThrowsAsync<UseCaseException>(() => ops.DeletePendingRequestAsync(order1.RequestId));
                Assert.Equal(UseCaseFailure.Conflict, delConfirmedEx.Failure);
                var delMissingEx = await Assert.ThrowsAsync<UseCaseException>(() => ops.DeletePendingRequestAsync(999999));
                Assert.Equal(UseCaseFailure.NotFound, delMissingEx.Failure);

                // Cancelling releases stock; pending request reserves stock and DeletePendingRequestAsync releases it again
                await ops.CancelOrderAsync(order1.Code, new("Release atomic test"), actorId);
                Assert.True((await inv.PublicEquipmentAsync()).Single(e => e.Id == atomicSkuId).InStock);

                var pendingReq = await ops.CreateRequestAsync(new(customerId, broadbandId, false, 1, atomicSkuId), actorId);
                Assert.False((await inv.PublicEquipmentAsync()).Single(e => e.Id == atomicSkuId).InStock);
                await ops.DeletePendingRequestAsync(pendingReq.Id);
                Assert.True((await inv.PublicEquipmentAsync()).Single(e => e.Id == atomicSkuId).InStock);
                Assert.Null(await db.Requests.AsNoTracking().SingleOrDefaultAsync(r => r.Id == pendingReq.Id));

                // ConfirmAsync re-checks available stock without double-counting the request itself
                var recheckReq = await ops.CreateRequestAsync(new(customerId, broadbandId, false, 1, atomicSkuId), actorId);
                await cat.UpdateProductAsync(atomicSkuId, new ProductInput("Atomic Router 1U", "1-unit stock", true, 0, 120m), actorId);
                var confirmNoStockEx = await Assert.ThrowsAsync<UseCaseException>(() => ops.ConfirmAsync(recheckReq.Id, actorId));
                Assert.Equal(UseCaseFailure.Conflict, confirmNoStockEx.Failure);

                await cat.UpdateProductAsync(atomicSkuId, new ProductInput("Atomic Router 1U", "1-unit stock", true, 1, 120m), actorId);
                var confirmedRecheck = await ops.ConfirmAsync(recheckReq.Id, actorId);
                Assert.True(confirmedRecheck.Created);
                await ops.CancelOrderAsync(confirmedRecheck.Value.Code, new("Cleanup recheck"), actorId);
            }

            // Verify single-statement committed-equipment snapshot LINQ translates cleanly on SQL Server
            using (var sqlDb = new SqlServerDb(new DbContextOptionsBuilder<SqlServerDb>().UseSqlServer("Server=.;Database=NexusCheck;").Options))
            {
                var sql = sqlDb.Requests.AsNoTracking()
                    .Where(r =>
                        (!r.Confirmed && r.Order == null && r.RequestedProductId != null) ||
                        (r.Order != null &&
                         r.Order.Connection == null &&
                         r.Order.Status != OrderStatus.Connected &&
                         r.Order.Status != OrderStatus.NotFeasible &&
                         r.Order.Status != OrderStatus.Cancelled))
                    .Select(r => new CommittedEquipmentRow(
                        r.Id,
                        r.ConnectionCount,
                        r.RequestedProductId,
                        r.Order != null
                            ? r.Order.SurveyReports
                                .Where(s => s.Decision == "Approved")
                                .OrderByDescending(s => s.Version)
                                .Select(s => s.RecommendedProductId)
                                .FirstOrDefault()
                            : null,
                        r.Order != null && r.Order.SurveyReports.Any(s => s.Decision == "Approved")))
                    .ToQueryString();
                Assert.Contains("FROM [Requests]", sql);
                Assert.Contains("SurveyReports", sql);
            }

            // R08b: Concurrent reservation race across 6 parallel DbContexts against a 1-unit product allows EXACTLY 1 winner
            int raceSkuId;
            using (var setup = createContext())
            {
                var p = new Product { Name = "Race Guard Router", Description = "1-unit race test", Active = true, QuantityInStock = 1, ReplacementPrice = 130m };
                setup.Products.Add(p);
                await setup.SaveChangesAsync();
                raceSkuId = p.Id;
            }

            var raceTasks = Enumerable.Range(0, 6).Select(_ => Task.Run(async () =>
            {
                using var raceDb = createContext();
                var raceStore = new EfNexusStore(raceDb);
                var raceOps = new OperationsService(raceStore, raceStore, new TrackingDocuments(), raceStore);
                try
                {
                    var createdOrder = await raceOps.CreateAndConfirmOrderAsync(new(customerId, broadbandId, false, 1, raceSkuId), actorId);
                    return (Succeeded: true, OrderCode: (string?)createdOrder.Code, Failure: (UseCaseFailure?)null);
                }
                catch (UseCaseException ex)
                {
                    return (Succeeded: false, OrderCode: (string?)null, Failure: ex.Failure);
                }
            })).ToArray();

            var raceResults = await Task.WhenAll(raceTasks);
            var winner = Assert.Single(raceResults, r => r.Succeeded);
            Assert.Equal(5, raceResults.Count(r => !r.Succeeded && r.Failure == UseCaseFailure.Conflict));
            using (var verifyDb = createContext())
            {
                Assert.Equal(1, await verifyDb.Requests.CountAsync(r => r.RequestedProductId == raceSkuId));
                Assert.Equal(1, await verifyDb.Orders.CountAsync(o => o.Request.RequestedProductId == raceSkuId));
            }

            // R08c: Product archive/deactivate blocked with 409 while committed; inactive committed product stays visible in EquipmentDemandAsync
            using (var db = createContext())
            {
                var s = new EfNexusStore(db);
                var cat = new CatalogService(s, s);
                var inv = new InventoryService(s, s, s);
                var ops = new OperationsService(s, s, new TrackingDocuments(), s);

                var archEx = await Assert.ThrowsAsync<UseCaseException>(() => cat.ArchiveProductAsync(raceSkuId));
                Assert.Equal(UseCaseFailure.Conflict, archEx.Failure);

                var deactEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                    cat.UpdateProductAsync(raceSkuId, new ProductInput("Race Guard Router", "1-unit race test", false, 1, 130m), actorId));
                Assert.Equal(UseCaseFailure.Conflict, deactEx.Failure);

                // Even if a legacy inactive product still has committed orders, EquipmentDemandAsync must still surface it
                var trackedRaceProd = await db.Products.SingleAsync(p => p.Id == raceSkuId);
                trackedRaceProd.Active = false;
                await db.SaveChangesAsync();
                var inactiveDemand = await inv.EquipmentDemandAsync();
                Assert.Contains(inactiveDemand, d => d.ProductId == raceSkuId && d.CommittedQuantity == 1);
                trackedRaceProd.Active = true;
                await db.SaveChangesAsync();

                // Cancelling the committed order unblocks archiving
                await ops.CancelOrderAsync(winner.OrderCode!, new("Release race winner"), actorId);
                await cat.ArchiveProductAsync(raceSkuId);
                Assert.False((await db.Products.AsNoTracking().SingleAsync(p => p.Id == raceSkuId)).Active);
            }

            // R08d: ReplaceEquipmentAsync validates uncommitted stock (QuantityInStock - Committed >= Quantity)
            int replSourceSkuId, replTargetSkuId;
            using (var setup = createContext())
            {
                var src = new Product { Name = "Repl Source Router", Description = "Original", Active = true, QuantityInStock = 2, ReplacementPrice = 80m };
                var dst = new Product { Name = "Repl Target Router", Description = "Replacement", Active = true, QuantityInStock = 1, ReplacementPrice = 90m };
                setup.Products.AddRange(src, dst);
                await setup.SaveChangesAsync();
                replSourceSkuId = src.Id;
                replTargetSkuId = dst.Id;
            }
            using (var db = createContext())
            {
                var s = new EfNexusStore(db);
                var recordingPush = new RecordingPushPublisher();
                var ops = new OperationsService(s, s, new TrackingDocuments(), s);
                var wf = new OrderWorkflowService(s, s, s, s, new TrackingDocuments(), recordingPush);
                var inv = new InventoryService(s, s, s);

                var activeOrder = await ops.CreateAndConfirmOrderAsync(new(customerId, broadbandId, false, 1, replSourceSkuId), actorId);
                await wf.SubmitInitialPaymentAsync(activeOrder.Code, new(500m, $"r08d-s1-{Guid.NewGuid():N}", "Cash", "R08D-DEP", "Deposit"), actorId);
                await wf.ConfirmInitialPaymentAsync(activeOrder.Code, null, actorId);
                await wf.SubmitSurveyReportAsync(activeOrder.Code, new(80m, true, true, null, replSourceSkuId, 0m, 0m, "Survey ok"), actorId);

                // R08f: Tech Lead survey PushAsync route aligns to /techlead/review
                var surveyPush = recordingPush.Messages.Last(m => m.Topic == PushTopics.TechLead);
                Assert.Equal("/techlead/review", surveyPush.Data?["route"]);

                await wf.ReviewSurveyReportAsync(activeOrder.Code, new("Approved", 0m, 0m, "Approved"), actorId);
                await wf.ConfirmFinalPaymentAsync(activeOrder.Code, null, actorId);
                await wf.SubmitInstallationReportAsync(activeOrder.Code, new(replSourceSkuId, "SN-R08D-SRC", 1, "P8", true, 100, "", "Rep", true, "Installed"), actorId);
                var connOrder = await wf.ReviewInstallationReportAsync(activeOrder.Code, new("Approved", "Live"), actorId);
                var connId = db.Connections.Single(c => c.OrderId == OrderNumber.Parse(connOrder.Order.Code)!.Value.Serial).Id;
                var assignment = db.EquipmentAssignments.Single(a => a.ConnectionId == connId && a.Status == "Assigned");

                // Commit the sole unit of replTargetSkuId to a pre-connection order -> ReplaceEquipmentAsync must reject with 409 Conflict
                var holdingOrder = await ops.CreateAndConfirmOrderAsync(new(customerId, broadbandId, false, 1, replTargetSkuId), actorId);
                var replBlockedEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                    inv.ReplaceEquipmentAsync(assignment.Id, new(replTargetSkuId, "SN-R08D-DST", 0m, false, "Swap attempt"), actorId));
                Assert.Equal(UseCaseFailure.Conflict, replBlockedEx.Failure);

                // Cancel holding order -> uncommitted stock is now 1 -> replacement succeeds
                await ops.CancelOrderAsync(holdingOrder.Code, new("Free target SKU"), actorId);
                var replaced = await inv.ReplaceEquipmentAsync(assignment.Id, new(replTargetSkuId, "SN-R08D-DST", 0m, false, "Swap succeeded"), actorId);
                Assert.Equal(replTargetSkuId, replaced.ProductId);
                Assert.Equal(0, (await db.Products.AsNoTracking().SingleAsync(p => p.Id == replTargetSkuId)).QuantityInStock);
            }

            // R08e: Unified CustomerType allowlist, whitespace handling, read-only profile CustomerType, DB filtered unique index, and startup backfill
            using (var db = createContext())
            {
                var s = new EfNexusStore(db);
                var passwords = new IdentityPasswordService(new PasswordHasher<Employee>());
                var ops = new OperationsService(s, s, new TrackingDocuments(), s, null, s, passwords);
                var portalSvc = new CustomerPortalService(s, s, s, new BillingService(s, s), ops, passwords);

                // Whitespace defaults to Corporate; case-insensitive canonicalizes all 4 allowed types; invalid returns 400
                var wsCust = await ops.CreateCustomerAsync(new("Whitespace Type Co", "0900881001", "10 WS Rd", "101", CustomerType: "   "));
                Assert.Equal("Corporate", wsCust.CustomerType);

                var entCust = await ops.CreateCustomerAsync(new("Enterprise Co", "0900881001", "11 Ent Rd", "101", CustomerType: " enterprise "));
                Assert.Equal("Enterprise", entCust.CustomerType);

                var govCust = await ops.CreateCustomerAsync(new("Government Dept", "0900881001", "12 Gov Rd", "101", CustomerType: "GOVERNMENT"));
                Assert.Equal("Government", govCust.CustomerType);

                var badCreateEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                    ops.CreateCustomerAsync(new("Invalid Type", "0900881002", "13 Bad Rd", "101", CustomerType: "Residential")));
                Assert.Equal(UseCaseFailure.InvalidInput, badCreateEx.Failure);

                var badUpdateEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                    ops.UpdateCustomerAsync(wsCust.Id, new("Whitespace Type Co", "0900881001", "10 WS Rd", "101", CustomerType: "Residential")));
                Assert.Equal(UseCaseFailure.InvalidInput, badUpdateEx.Failure);

                var indA = await ops.CreateCustomerAsync(new("Indiv Alpha", "0900882001", "20 Ind Rd", "101", CustomerType: " individual ", CreatePortalLogin: true));
                var indB = await ops.CreateCustomerAsync(new("Indiv Beta", "0900882002", "21 Ind Rd", "101", CustomerType: "Individual", CreatePortalLogin: true));
                Assert.Equal("Individual", indA.CustomerType);

                // Staff update with whitespace CustomerType preserves existing "Individual"
                var indAPreserved = await ops.UpdateCustomerAsync(indA.Id, new("Indiv Alpha", "0900882001", "20B Ind Rd", "101", CustomerType: "   "));
                Assert.Equal("Individual", indAPreserved.CustomerType);

                // Customer self-service profile edit ignores attempts to switch away from Individual AND still blocks duplicate Individual phone
                var indALogin = await s.FindCustomerLoginAsync(indA.Id);
                Assert.NotNull(indALogin);
                var selfSwitchDupEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                    portalSvc.UpdateProfileAsync(indALogin!.Id, new("Indiv Alpha", "0900882002", "20B Ind Rd", "101", CustomerType: "Corporate")));
                Assert.Equal(UseCaseFailure.Conflict, selfSwitchDupEx.Failure);
                Assert.Contains("phone number", selfSwitchDupEx.Message, StringComparison.OrdinalIgnoreCase);

                var selfSwitchSamePhone = await portalSvc.UpdateProfileAsync(indALogin!.Id, new("Indiv Alpha", "0900882001", "20C Ind Rd", "101", CustomerType: "Corporate"));
                Assert.Equal("Individual", selfSwitchSamePhone.CustomerType);

                // Direct DB insert violating IX_Customers_Phone_Individual throws DbUpdateException
                using (var rawDb = createContext())
                {
                    rawDb.Customers.Add(new Customer
                    {
                        Name = "Raw Dup Indiv",
                        SearchName = "RAW DUP INDIV",
                        Phone = "0900882001",
                        Address = "Raw Addr",
                        CityCode = "101",
                        CustomerType = "Individual",
                        Status = "ACTIVE"
                    });
                    await Assert.ThrowsAsync<DbUpdateException>(() => rawDb.SaveChangesAsync());
                }

                // Direct DB insert of duplicate Corporate / Enterprise / Government / null CustomerType phones succeeds
                using (var rawDb = createContext())
                {
                    rawDb.Customers.AddRange(
                        new Customer { Name = "Raw Corp 1", SearchName = "RAW CORP 1", Phone = "0900882001", Address = "Raw", CityCode = "101", CustomerType = "Corporate", Status = "ACTIVE" },
                        new Customer { Name = "Raw Null 1", SearchName = "RAW NULL 1", Phone = "0900882001", Address = "Raw", CityCode = "101", CustomerType = null, Status = "ACTIVE" },
                        new Customer { Name = "Raw Null 2", SearchName = "RAW NULL 2", Phone = "0900882001", Address = "Raw", CityCode = "101", CustomerType = null, Status = "ACTIVE" });
                    await rawDb.SaveChangesAsync();
                }
            }

            // Verify InitializeNexusDatabase backfills legacy CUS-000001 (CustomerType=null) -> "Individual" and clears whitespace-only CustomerType -> null
            var backfillDir = Path.Combine(Path.GetTempPath(), $"nexus-backfill-{Guid.NewGuid():N}");
            Directory.CreateDirectory(backfillDir);
            try
            {
                var backfillPath = Path.Combine(backfillDir, "backfill.db");
                var connStr = $"Data Source={backfillPath};Foreign Keys=True";
                var backfillOpts = new DbContextOptionsBuilder<DemoDb>().UseSqlite(connStr).Options;
                using (var preDb = new DemoDb(backfillOpts))
                {
                    await preDb.Database.MigrateAsync();
                    var city = new City { Code = "101", Name = "Backfill City" };
                    preDb.Cities.Add(city);
                    preDb.Customers.AddRange(
                        new Customer { Name = "Legacy First", SearchName = "LEGACY FIRST", Phone = "0900999001", Address = "1 Legacy", CityCode = "101", City = city, CustomerType = null, Status = "ACTIVE" },
                        new Customer { Name = "Legacy Blank", SearchName = "LEGACY BLANK", Phone = "0900999002", Address = "2 Legacy", CityCode = "101", City = city, CustomerType = "   ", Status = "ACTIVE" },
                        new Customer { Name = "Legacy Lower", SearchName = "LEGACY LOWER", Phone = "0900999003", Address = "3 Legacy", CityCode = "101", City = city, CustomerType = "individual", Status = "ACTIVE" });
                    await preDb.SaveChangesAsync();
                }

                var services = new ServiceCollection();
                services.AddNexusInfrastructure(demo: true, connStr);
                using var provider = services.BuildServiceProvider();
                provider.InitializeNexusDatabase(initialPassword: null, seedDemoData: false);

                using var postDb = new DemoDb(backfillOpts);
                var c1 = await postDb.Customers.AsNoTracking().SingleAsync(c => c.Phone == "0900999001");
                var c2 = await postDb.Customers.AsNoTracking().SingleAsync(c => c.Phone == "0900999002");
                var c3 = await postDb.Customers.AsNoTracking().SingleAsync(c => c.Phone == "0900999003");
                Assert.Equal("Individual", c1.CustomerType);
                Assert.Null(c2.CustomerType);
                Assert.Equal("Individual", c3.CustomerType);

                // R09: Real PayPal Sandbox Orders v2 service checks (unconfigured 503, create order + custom_id, capture + replay, custom_id mismatch 409)
                using (var ppDb = new DemoDb(backfillOpts))
                {
                    var s = new EfNexusStore(ppDb);
                    var passwords = new IdentityPasswordService(new PasswordHasher<Employee>());
                    var catalog = new CatalogService(s, s);
                    var ops = new OperationsService(s, s, new TrackingDocuments(), s, null, s, passwords);
                    var billing = new BillingService(s, s);
                    var wf = new OrderWorkflowService(s, s, s, s, new TrackingDocuments());

                    var adminEmp = new Employee { Username = "pp.admin", PasswordHash = "h", DisplayName = "Admin", Role = Roles.Admin, Active = true };
                    var retailEmp = new Employee { Username = "pp.retail", PasswordHash = "h", DisplayName = "Retail", Role = Roles.Retail, Active = true };
                    var techEmp = new Employee { Username = "pp.tech", PasswordHash = "h", DisplayName = "Tech", Role = Roles.Technical, Active = true };
                    var leadEmp = new Employee { Username = "pp.lead", PasswordHash = "h", DisplayName = "Lead", Role = Roles.TechLead, Active = true };
                    var billEmp = new Employee { Username = "pp.bill", PasswordHash = "h", DisplayName = "Bill", Role = Roles.Billing, Active = true };
                    ppDb.Employees.AddRange(adminEmp, retailEmp, techEmp, leadEmp, billEmp);
                    await ppDb.SaveChangesAsync();

                    var plan = await catalog.CreatePlanAsync(new("PP Broadband", "B", "Test", 100m, true, ValidityMonths: 1));
                    var router = await catalog.CreateProductAsync(new("PP Router", "Router", true, 5, 50m));
                    var cust = await ops.CreateCustomerAsync(new("PP Buyer", "0900777888", "88 PP St", "101", CustomerType: "Individual", CreatePortalLogin: true));
                    var custEmp = await ppDb.Employees.AsNoTracking().SingleAsync(e => e.CustomerId == cust.Id);

                    var ord = await ops.CreateAndConfirmOrderAsync(new(cust.Id, plan.Id, false, 1, router.Id), retailEmp.Id);
                    await wf.SubmitInitialPaymentAsync(ord.Code, new(500m, $"pp-s1-{Guid.NewGuid():N}", "Cash", "PP-DEP-1", "Deposit"), retailEmp.Id);
                    await wf.ConfirmInitialPaymentAsync(ord.Code, null, billEmp.Id);
                    await wf.SubmitSurveyReportAsync(ord.Code, new(50m, true, true, null, router.Id, 0m, 0m, "OK"), techEmp.Id);
                    await wf.ReviewSurveyReportAsync(ord.Code, new("Approved", 0m, 0m, "OK"), leadEmp.Id);
                    await wf.ConfirmFinalPaymentAsync(ord.Code, null, billEmp.Id);
                    await wf.SubmitInstallationReportAsync(ord.Code, new(router.Id, "SN-PP-01", 1, "P1", true, 100, "", "PP Buyer", true, "OK"), techEmp.Id);
                    await wf.ReviewInstallationReportAsync(ord.Code, new("Approved", "OK"), leadEmp.Id);
                    var ppAccountId = (await ppDb.Connections.AsNoTracking().SingleAsync()).AccountId;
                    var billView = await billing.CreateAsync(ppAccountId, null, billEmp.Id);

                    // Unconfigured gateway -> 503 ServiceUnavailable
                    var unconfiguredPortal = new CustomerPortalService(s, s, s, billing, ops, passwords, s, new StubPayPalGateway(configured: false));
                    var unconfEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                        unconfiguredPortal.CreatePayPalOrderAsync(custEmp.Id, ppAccountId, new(billView.InvoiceId), "http://localhost:5173"));
                    Assert.Equal(UseCaseFailure.ServiceUnavailable, unconfEx.Failure);

                    // Configured gateway -> create returns approveUrl bound to custom_id = AccountId|InvoiceId
                    var stubGateway = new StubPayPalGateway(configured: true);
                    var ppPortal = new CustomerPortalService(s, s, s, billing, ops, passwords, s, stubGateway);
                    var createdPp = await ppPortal.CreatePayPalOrderAsync(custEmp.Id, ppAccountId, new(billView.InvoiceId), "http://localhost:5173");
                    Assert.StartsWith("https://www.sandbox.paypal.com/checkoutnow?token=", createdPp.ApproveUrl);
                    Assert.Equal(billView.DueAmount, createdPp.Amount);
                    Assert.Equal($"{ppAccountId}|{billView.InvoiceId}", stubGateway.LastCustomId);

                    // Capture settles full balance with Method="PayPal" & Reference=CaptureId
                    var capResult = await ppPortal.CapturePayPalOrderAsync(custEmp.Id, ppAccountId, new(createdPp.PayPalOrderId, billView.InvoiceId));
                    Assert.Equal("Paid", capResult.Billing.Status);
                    Assert.Equal(0m, capResult.Billing.DueAmount);
                    Assert.Equal("CAP-SANDBOX-001", capResult.CaptureId);
                    Assert.Equal("PayPal", capResult.Billing.Payments!.Single().Method);
                    Assert.Equal("CAP-SANDBOX-001", capResult.Billing.Payments!.Single().Reference);

                    // Idempotent replay on refresh returns saved capture without calling gateway twice
                    var replayResult = await ppPortal.CapturePayPalOrderAsync(custEmp.Id, ppAccountId, new(createdPp.PayPalOrderId, billView.InvoiceId));
                    Assert.Equal(1, stubGateway.CaptureCalls);
                    Assert.Equal("CAP-SANDBOX-001", replayResult.CaptureId);
                    Assert.Equal("Paid", replayResult.Billing.Status);

                    // C1: Direct PayOnlineAsync bypass is blocked (409 Conflict) whenever PayPal gateway is configured
                    var bypassEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                        ppPortal.PayOnlineAsync(custEmp.Id, ppAccountId, new CustomerPaymentInput(InvoiceId: billView.InvoiceId, Amount: billView.TotalAmount, Note: "Bypass attempt", OperationId: Guid.NewGuid().ToString())));
                    Assert.Equal(UseCaseFailure.Conflict, bypassEx.Failure);

                    // H2: Invalid PayPalOrderId format (contains underscore or too short) rejected before calling gateway
                    var badIdEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                        ppPortal.CapturePayPalOrderAsync(custEmp.Id, ppAccountId, new("BAD_ID_WITH_UNDERSCORE", billView.InvoiceId)));
                    Assert.Equal(UseCaseFailure.InvalidInput, badIdEx.Failure);
                    Assert.Equal(1, stubGateway.CaptureCalls);

                    // H1: Cross-customer IDOR replay & wrong InvoiceId replay both rejected with 409 Conflict
                    var wrongInvoiceReplayEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                        ppPortal.CapturePayPalOrderAsync(custEmp.Id, ppAccountId, new(createdPp.PayPalOrderId, billView.InvoiceId + 999)));
                    Assert.Equal(UseCaseFailure.Conflict, wrongInvoiceReplayEx.Failure);
                    Assert.Equal(1, stubGateway.CaptureCalls);

                    var otherCust = await ops.CreateCustomerAsync(new("PP Other Buyer", "0900777889", "89 PP St", "101", CustomerType: "Individual", CreatePortalLogin: true));
                    var otherCustEmp = await ppDb.Employees.AsNoTracking().SingleAsync(e => e.CustomerId == otherCust.Id);
                    var otherOrd = await ops.CreateAndConfirmOrderAsync(new(otherCust.Id, plan.Id, false, 1, router.Id), retailEmp.Id);
                    await wf.SubmitInitialPaymentAsync(otherOrd.Code, new(500m, $"pp2-s1-{Guid.NewGuid():N}", "Cash", "PP-DEP-2", "Deposit"), retailEmp.Id);
                    await wf.ConfirmInitialPaymentAsync(otherOrd.Code, null, billEmp.Id);
                    await wf.SubmitSurveyReportAsync(otherOrd.Code, new(50m, true, true, null, router.Id, 0m, 0m, "OK"), techEmp.Id);
                    await wf.ReviewSurveyReportAsync(otherOrd.Code, new("Approved", 0m, 0m, "OK"), leadEmp.Id);
                    await wf.ConfirmFinalPaymentAsync(otherOrd.Code, null, billEmp.Id);
                    await wf.SubmitInstallationReportAsync(otherOrd.Code, new(router.Id, "SN-PP-02", 1, "P2", true, 100, "", "PP Other Buyer", true, "OK"), techEmp.Id);
                    await wf.ReviewInstallationReportAsync(otherOrd.Code, new("Approved", "OK"), leadEmp.Id);
                    var otherAccountId = (await ppDb.Connections.AsNoTracking().SingleAsync(c => c.OrderId == OrderNumber.Parse(otherOrd.Code)!.Value.Serial)).AccountId;
                    var otherBill = await billing.CreateAsync(otherAccountId, null, billEmp.Id);

                    var idorReplayEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                        ppPortal.CapturePayPalOrderAsync(otherCustEmp.Id, otherAccountId, new(createdPp.PayPalOrderId, otherBill.InvoiceId)));
                    Assert.Equal(UseCaseFailure.Conflict, idorReplayEx.Failure);
                    Assert.Equal(1, stubGateway.CaptureCalls);

                    // H1: Replay of a reversed PayPal payment is rejected with 409 Conflict
                    var settledPaymentId = capResult.Billing.Payments!.Single().Id;
                    await billing.ReversePaymentAsync(settledPaymentId, new ReversePaymentInput("Chargeback test"), billEmp.Id);
                    var reversedReplayEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                        ppPortal.CapturePayPalOrderAsync(custEmp.Id, ppAccountId, new(createdPp.PayPalOrderId, billView.InvoiceId)));
                    Assert.Equal(UseCaseFailure.Conflict, reversedReplayEx.Failure);
                    Assert.Equal(1, stubGateway.CaptureCalls);

                    // H4: Blank PAYPAL_BASE_URL / PAYPAL_FRONTEND_BASE_URL falls back cleanly without UriFormatException
                    var blankEnvConfig = new ConfigurationBuilder()
                        .AddInMemoryCollection(new Dictionary<string, string?>
                        {
                            ["PAYPAL_CLIENT_ID"] = "",
                            ["PAYPAL_CLIENT_SECRET"] = "",
                            ["PAYPAL_BASE_URL"] = "   ",
                            ["PAYPAL_FRONTEND_BASE_URL"] = ""
                        })
                        .Build();
                    using (var blankGateway = new PayPalSandboxGateway(blankEnvConfig, NullLogger<PayPalSandboxGateway>.Instance))
                    {
                        Assert.False(blankGateway.IsConfigured);
                        Assert.Equal("http://localhost:5173", blankGateway.DefaultFrontendBaseUrl);
                    }

                    // M1: UpdateSelfProfileAsync rejects DisplayName > 100 chars (matches DB nvarchar(100))
                    var staffSvc = new StaffService(s, passwords);
                    var longDisplayNameEx = await Assert.ThrowsAsync<UseCaseException>(() =>
                        staffSvc.UpdateSelfProfileAsync(retailEmp.Id, new UpdateStaffProfileInput(new string('A', 101))));
                    Assert.Equal(UseCaseFailure.InvalidInput, longDisplayNameEx.Failure);

                    // L1: WorkflowOrders includes Feedback so GetWorkflowAsync reports HasFeedback = true after submission
                    var beforeFbWorkflow = await wf.GetWorkflowAsync(ord.Code);
                    Assert.False(beforeFbWorkflow.Order.HasFeedback);
                    await ppPortal.RecordFeedbackAsync(custEmp.Id, ord.Code, new FeedbackInput(5, "Great fiber installation"));
                    var afterFbWorkflow = await wf.GetWorkflowAsync(ord.Code);
                    Assert.True(afterFbWorkflow.Order.HasFeedback);
                }
            }
            finally
            {
                Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
                if (Directory.Exists(backfillDir))
                {
                    try { Directory.Delete(backfillDir, recursive: true); }
                    catch { /* best-effort temp cleanup */ }
                }
            }
        }
    }

    private sealed class StubPayPalGateway(bool configured) : IPayPalGateway
    {
        public bool IsConfigured => configured;
        public string DefaultFrontendBaseUrl => "http://localhost:5173";
        public string? LastCustomId { get; private set; }
        public int CaptureCalls { get; private set; }

        public Task<PayPalCreatedOrder> CreateOrderAsync(PayPalCreateOrderRequest request, CancellationToken cancellationToken = default)
        {
            LastCustomId = request.CustomId;
            return Task.FromResult(new PayPalCreatedOrder("5O190127TN364715T", "https://www.sandbox.paypal.com/checkoutnow?token=5O190127TN364715T"));
        }

        public Task<PayPalCapturedOrder> CaptureOrderAsync(string paypalOrderId, string expectedCustomId, decimal expectedAmount, CancellationToken cancellationToken = default)
        {
            CaptureCalls++;
            if (!string.Equals(expectedCustomId, LastCustomId, StringComparison.Ordinal))
                throw new UseCaseException(UseCaseFailure.Conflict, "PayPal order does not belong to this account or current invoice.");
            return Task.FromResult(new PayPalCapturedOrder(paypalOrderId, "CAP-SANDBOX-001", "sb-buyer@personal.example.com", expectedAmount, "USD"));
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
