using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Nexus.Application;
using Nexus.Domain;
using Nexus.Infrastructure.Persistence;
using Xunit;

namespace Nexus.DepositChecks;

/// <summary>VSTest/xUnit test suite running legacy migrations, deposit/advance/billing concurrency, TechLead workflow, and security/audit regressions.</summary>
public sealed class BackendVerificationTests
{
    private static (string DirectoryPath, Func<NexusDb> CreateContext, int ActorId, int CustomerId) CreateMigratedFixture()
    {
        var directory = Path.Combine(Path.GetTempPath(), $"nexus-checks-{Guid.NewGuid():N}");
        Directory.CreateDirectory(directory);
        var path = Path.Combine(directory, "suite.db");
        NexusDb CreateContext() => new DemoDb(
            new DbContextOptionsBuilder<DemoDb>().UseSqlite($"Data Source={path};Foreign Keys=True").Options);

        using var db = CreateContext();
        db.Database.Migrate();
        var actor = new Employee { Username = "suite.actor", DisplayName = "Suite Actor", Role = Roles.Billing, PasswordHash = "fixture" };
        var city = new City { Code = "101", Name = "Suite City" };
        var customer = new Customer { Name = "Suite Customer", SearchName = "SUITE CUSTOMER", Phone = "0900000091", Address = "Fixture", CityCode = "101", City = city, Status = "ACTIVE" };
        db.AddRange(actor, city, customer);
        db.SaveChanges();
        return (directory, CreateContext, actor.Id, customer.Id);
    }

    private static void CleanupDirectory(string directory)
    {
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        if (Directory.Exists(directory))
        {
            try { Directory.Delete(directory, recursive: true); }
            catch { /* best-effort temp cleanup */ }
        }
    }

    [Fact]
    public async Task LegacyBillingAndDepositMigrations_PreserveAllBalances()
    {
        var directory = Path.Combine(Path.GetTempPath(), $"nexus-legacy-{Guid.NewGuid():N}");
        Directory.CreateDirectory(directory);
        try
        {
            await BillingSafetyChecks.CheckLegacyAsync(sqlServer: false, directory);

            var path = Path.Combine(directory, "legacy.db");
            NexusDb CreateContext() => new DemoDb(
                new DbContextOptionsBuilder<DemoDb>().UseSqlite($"Data Source={path};Foreign Keys=True").Options);

            using var db = CreateContext();
            db.GetService<IMigrator>().Migrate("20261121083859_AddEmployeeCustomerLink");
            var actor = new Employee { Username = "deposit.check", DisplayName = "Deposit Check", Role = Roles.Billing, PasswordHash = "fixture" };
            var city = new City { Code = "101", Name = "Check City" };
            var customer = new Customer { Name = "Legacy Check", SearchName = "LEGACY CHECK", Phone = "0900000091", Address = "Fixture", CityCode = "101", City = city, Status = "ACTIVE" };
            var plan = new ServicePlan { Name = "BB Check", Type = "B", Description = "Legacy billing fixture", Price = 225 };
            db.AddRange(city, customer);
            db.SaveChanges();
            db.Database.ExecuteSqlInterpolated($"INSERT INTO Employees (Username, DisplayName, Role, PasswordHash, Active) VALUES ({actor.Username}, {actor.DisplayName}, {actor.Role}, {actor.PasswordHash}, {true})");
            actor.Id = db.Database.SqlQuery<int>($"SELECT Id AS Value FROM Employees WHERE Username = {actor.Username}").Single();
            db.Database.ExecuteSqlInterpolated($"INSERT INTO Plans (Name, Type, Description, Price, Active, LocalCallRate, StdCallRate, MobileMsgRate, ValidityMonths) VALUES ({plan.Name}, {plan.Type}, {plan.Description}, {plan.Price}, {true}, {0m}, {0m}, {0m}, {1})");
            plan.Id = db.Database.SqlQuery<int>($"SELECT Id AS Value FROM Plans WHERE Name = {plan.Name}").Single();
            db.Attach(plan);

            ServiceOrder Order()
            {
                var request = new ServiceRequest
                {
                    Customer = customer, Plan = plan, PlanName = plan.Name, Type = "B", CityCode = "101", Address = $"Fixture {Guid.NewGuid():N}",
                    SnapshotPrice = 225, ConnectionCount = 1, CreatedById = actor.Id
                };
                var order = request.Confirm(actor.Id);
                order.Assess(true, true, null, "Old feasibility", actor.Id);
                order.Deposit!.CollectedAmount = 500;
                order.Activate(actor.Id);
                order.Deposit = null;
                order.Advance = null;
                db.Database.ExecuteSqlInterpolated($"INSERT INTO Requests (CustomerId, PlanId, PlanName, Type, CityCode, Address, HasNexusLandline, CreatedAt, CreatedById, Confirmed, ConnectionCount, SnapshotPrice) VALUES ({customer.Id}, {plan.Id}, {plan.Name}, {"B"}, {"101"}, {request.Address}, {false}, {request.CreatedAt}, {actor.Id}, {true}, {1}, {225m})");
                request.Id = db.Database.SqlQuery<int>($"SELECT Id AS Value FROM Requests WHERE Address = {request.Address}").Single();
                order.RequestId = request.Id;
                db.Database.ExecuteSqlInterpolated($"INSERT INTO Orders (RequestId, Status, CreatedAt) VALUES ({request.Id}, {3}, {order.CreatedAt})");
                order.Id = db.Database.SqlQuery<long>($"SELECT Id AS Value FROM Orders WHERE RequestId = {request.Id}").Single();
                order.Connection!.OrderId = order.Id;
                db.Database.ExecuteSqlInterpolated($"INSERT INTO Connections (OrderId, Type, CityCode, ActivatedAt, Status) VALUES ({order.Id}, {"B"}, {"101"}, {order.Connection.ActivatedAt}, {"Active"})");
                order.Connection.Id = db.Database.SqlQuery<long>($"SELECT Id AS Value FROM Connections WHERE OrderId = {order.Id}").Single();
                return order;
            }

            Invoice Bill(ServiceOrder order, string suffix, string status, decimal paid)
            {
                var invoice = new Invoice
                {
                    ConnectionId = order.Connection!.Id, InvoiceNumber = $"LEGACY-{suffix}", RentalAmount = 225,
                    Subtotal = 225, TaxAmount = 27.54m, DepositAmount = 500, TotalAmount = 752.54m,
                    PaidAmount = paid, DueAmount = status == "RolledOver" ? 0 : 752.54m - paid, Status = status,
                    PaidAt = status == "Paid" ? DateTime.UtcNow.AddDays(-2) : null,
                    PaidById = status == "Paid" ? actor.Id : null
                };
                db.Database.ExecuteSqlInterpolated($"INSERT INTO Invoices (ConnectionId, InvoiceNumber, BillingPeriodStart, BillingPeriodEnd, RentalAmount, LocalMinutes, StdMinutes, MobileMinutes, CallUsageAmount, EquipmentFee, Subtotal, DiscountAmount, DiscountPercent, TaxRate, TaxAmount, DepositAmount, PreviousDueBalance, TotalAmount, PaidAmount, DueAmount, Status, CreatedAt, PaidAt, PaidById) VALUES ({invoice.ConnectionId}, {invoice.InvoiceNumber}, {invoice.BillingPeriodStart}, {invoice.BillingPeriodEnd}, {225m}, {0m}, {0m}, {0m}, {0m}, {0m}, {225m}, {0m}, {0}, {invoice.TaxRate}, {27.54m}, {500m}, {0m}, {752.54m}, {paid}, {invoice.DueAmount}, {status}, {invoice.CreatedAt}, {invoice.PaidAt}, {invoice.PaidById})");
                invoice.Id = db.Database.SqlQuery<long>($"SELECT Id AS Value FROM Invoices WHERE InvoiceNumber = {invoice.InvoiceNumber}").Single();
                if (paid > 0)
                    db.Database.ExecuteSqlInterpolated($"INSERT INTO Payments (InvoiceId, Amount, PaidById, Channel, PaidAt) VALUES ({invoice.Id}, {paid}, {actor.Id}, {"CityOffice"}, {DateTime.UtcNow.AddDays(-2)})");
                return invoice;
            }

            var paidOrder = Order(); Bill(paidOrder, "PAID", "Paid", 752.54m);
            var partialOrder = Order(); Bill(partialOrder, "PARTIAL", "PartiallyPaid", 300);
            var unknownOrder = Order();
            db.Database.ExecuteSqlInterpolated($"UPDATE Connections SET RefundAmount = {500m}, RefundStatus = {"Pending"} WHERE Id = {unknownOrder.Connection!.Id}");
            var refundedOrder = Order(); Bill(refundedOrder, "REFUNDED", "Paid", 752.54m);
            db.Database.ExecuteSqlInterpolated($"UPDATE Connections SET Status = {"PermanentlyInactive"}, RefundStatus = {"Refunded"}, RefundAmount = {500m}, RefundedAt = {DateTime.UtcNow.AddDays(-1)}, RefundedById = {actor.Id} WHERE Id = {refundedOrder.Connection!.Id}");
            var rolledOrder = Order(); Bill(rolledOrder, "ROLLED", "RolledOver", 300);
            var multipleOrder = Order(); Bill(multipleOrder, "MULTIPLE-1", "Paid", 752.54m); Bill(multipleOrder, "MULTIPLE-2", "Paid", 752.54m);
            db.SaveChanges();
            var snapshots = db.Invoices.AsNoTracking()
                .Select(i => new
                {
                    i.Id, i.RentalAmount, i.Subtotal, i.TaxAmount, i.DepositAmount, i.DiscountAmount,
                    i.DiscountPercent, i.TotalAmount, i.PaidAmount, i.DueAmount, i.Status, i.PaidAt
                })
                .AsEnumerable()
                .ToDictionary(i => i.Id, i => JsonSerializer.Serialize(new
                {
                    i.RentalAmount, i.Subtotal, i.TaxAmount, i.DepositAmount, i.DiscountAmount,
                    i.DiscountPercent, i.TotalAmount, i.PaidAmount, i.DueAmount, i.Status, i.PaidAt
                }));
            db.ChangeTracker.Clear();
            db.Database.Migrate();
            db.InitializeLegacyDeposits();
            db.InitializeLegacyDeposits();
            db.InitializeLegacyAdvances();
            db.InitializeLegacyAdvances();
            db.ChangeTracker.Clear();
            var store = new EfNexusStore(db);
            var deposits = new DepositService(store, store);

            var paid = await deposits.FindAsync(paidOrder.Code);
            Assert.True(paid.CollectedAmount == 500 && paid.Transactions.Count == 1 && !paid.NeedsReconciliation && paid.Transactions[0].SourceInvoiceId.HasValue);

            foreach (var order in new[] { partialOrder, unknownOrder, rolledOrder, multipleOrder })
            {
                var view = await deposits.FindAsync(order.Code);
                Assert.True(view.NeedsReconciliation && view.CollectedAmount == 0 && view.RefundableAmount == 0);
            }

            var returned = await deposits.FindAsync(refundedOrder.Code);
            Assert.True(!returned.NeedsReconciliation && returned.CollectedAmount == 500 && returned.RefundedAmount == 500 && returned.Balance == 0 && returned.Transactions.Count == 2);

            await Assert.ThrowsAsync<UseCaseException>(() =>
                deposits.PostAsync(unknownOrder.Code, new DepositMoneyInput(500, Guid.NewGuid().ToString(), "Cash", "NO-EVIDENCE", "Attempt without receipt"), actor.Id, true));

            var reconcile = new ReconcileDepositInput(200, 0, Guid.NewGuid().ToString(), "ARCHIVE-RECEIPT-200", "Verified archived allocation");
            var reconciled = await deposits.ReconcileAsync(partialOrder.Code, reconcile, actor.Id);
            var retry = await deposits.ReconcileAsync(partialOrder.Code, reconcile, actor.Id);
            Assert.True(reconciled.CollectedAmount == 200 && !reconciled.NeedsReconciliation && retry.Transactions.Count == 1 && retry.Transactions[0].Kind == "Reconciliation");
            await Assert.ThrowsAsync<UseCaseException>(() => deposits.ReconcileAsync(partialOrder.Code, reconcile with { CollectedAmount = 300 }, actor.Id));

            var closed = await store.FindDepositOrderAsync(OrderNumber.Parse(partialOrder.Code)!.Value);
            closed!.Connection!.Status = "PermanentlyInactive";
            closed.Deposit!.Version++;
            await store.SaveChangesAsync();
            var refund = await deposits.PostAsync(partialOrder.Code, new DepositMoneyInput(200, Guid.NewGuid().ToString(), "BankTransfer", "REFUND-ARCHIVE-200", "Return verified held deposit"), actor.Id, true);
            Assert.True(refund.RefundedAmount == 200 && refund.Balance == 0);
            Assert.True(db.Invoices.AsNoTracking().AsEnumerable().All(i => snapshots[i.Id] == Snapshot(i)));
            Assert.Equal(6, db.SecurityDeposits.Count());
            Assert.Equal(3, db.DepositTransactions.Count(t => t.OperationId.StartsWith("legacy-")));

            long raceId;
            using (var setup = CreateContext())
            {
                var request = new ServiceRequest
                {
                    Customer = setup.Customers.Single(), Plan = setup.Plans.Single(), PlanName = "BB Check", Type = "B",
                    CityCode = "101", Address = "Race fixture", SnapshotPrice = 225, CreatedById = actor.Id
                };
                var order = request.Confirm(actor.Id);
                order.Assess(true, true, null, "Race feasibility", actor.Id);
                setup.Add(order); setup.SaveChanges(); raceId = order.Id;
            }
            using (var stale = CreateContext())
            {
                var staleStore = new EfNexusStore(stale);
                var number = new OrderNumber("B", raceId);
                var staleOrder = (await staleStore.FindDepositOrderAsync(number))!;
                using (var writer = CreateContext())
                {
                    var writerStore = new EfNexusStore(writer);
                    var order = (await writerStore.FindDepositOrderAsync(number))!;
                    order.Cancel("Concurrent cancellation", actor.Id);
                    await writerStore.SaveChangesAsync();
                }
                await stale.Entry(staleOrder.Deposit!).ReloadAsync();
                await Assert.ThrowsAsync<UseCaseException>(() =>
                    new DepositService(staleStore, staleStore).PostAsync(number.ToString(),
                        new DepositMoneyInput(500, Guid.NewGuid().ToString(), "Cash", "STALE-LIFECYCLE", "Stale feasibility read"), actor.Id, false));
            }
            using (var verify = CreateContext())
                Assert.Equal(0m, verify.SecurityDeposits.Single(d => d.OrderId == raceId).CollectedAmount);

            var multiple = await deposits.ReconcileAsync(multipleOrder.Code,
                new ReconcileDepositInput(1000, 0, Guid.NewGuid().ToString(), "TWO-OLD-RECEIPTS", "Two verified historical receipts"), actor.Id);
            Assert.True(multiple.Balance == 1000 && multiple.RequiredAmount == 500 && !multiple.NeedsReconciliation);
            var multipleClosed = (await store.FindDepositOrderAsync(OrderNumber.Parse(multipleOrder.Code)!.Value))!;
            multipleClosed.Connection!.Status = "PermanentlyInactive"; multipleClosed.Deposit!.Version++;
            await store.SaveChangesAsync();
            var excessRefund = await deposits.PostAsync(multipleOrder.Code,
                new DepositMoneyInput(1000, Guid.NewGuid().ToString(), "Cheque", "RETURN-TWO-RECEIPTS", "Return all held deposit"), actor.Id, true);
            Assert.True(excessRefund.Balance == 0 && excessRefund.RefundedAmount == 1000);

            await AdvanceChecks.RunAsync(CreateContext, actor.Id, customer.Id);
            await BillingSafetyChecks.RunAsync(CreateContext, actor.Id, customer.Id);
        }
        finally
        {
            CleanupDirectory(directory);
        }
    }

    [Fact]
    public async Task TechLeadEightStepWorkflow_PassesAllChecks()
    {
        var (directory, createContext, actorId, customerId) = CreateMigratedFixture();
        try
        {
            await TechLeadWorkflowChecks.RunAsync(createContext, actorId, customerId);
        }
        finally
        {
            CleanupDirectory(directory);
        }
    }

    [Fact]
    public async Task SecurityAndAuditHardeningRegressions_PassAllChecks()
    {
        var (directory, createContext, actorId, customerId) = CreateMigratedFixture();
        try
        {
            await HardeningRegressionChecks.RunAsync(createContext, actorId, customerId);
        }
        finally
        {
            CleanupDirectory(directory);
        }
    }

    [Fact]
    public async Task RoleScopedNotifications_PassIsolationAndWorkflowChecks()
    {
        var (directory, createContext, actorId, customerId) = CreateMigratedFixture();
        try
        {
            await NotificationChecks.RunAsync(createContext, actorId, customerId);
        }
        finally
        {
            CleanupDirectory(directory);
        }
    }

    [Fact]
    public async Task PushTokensAndCustomerUnicastFcm_PassSecurityAndDeliveryChecks()
    {
        var (directory, createContext, actorId, customerId) = CreateMigratedFixture();
        try
        {
            await PushTokenChecks.RunAsync(createContext, actorId, customerId);
        }
        finally
        {
            CleanupDirectory(directory);
        }
    }

    [Fact]
    public async Task SecurityStampAndSessionRevocation_EnforcedAcrossHttpAndConcurrencyChecks()
    {
        await SecurityStampHttpChecks.RunAsync();
    }

    [Fact]
    public async Task PayPalSandboxCheckout_EnforcesCaptureIdempotencyIdorAndStaleInvoiceSafety()
    {
        var (directory, createContext, actorId, customerId) = CreateMigratedFixture();
        try
        {
            await PayPalCheckoutChecks.RunAsync(createContext, actorId, customerId);
        }
        finally
        {
            CleanupDirectory(directory);
        }
    }

    private static string Snapshot(Invoice invoice) => JsonSerializer.Serialize(new
    {
        invoice.RentalAmount, invoice.Subtotal, invoice.TaxAmount, invoice.DepositAmount, invoice.DiscountAmount,
        invoice.DiscountPercent, invoice.TotalAmount, invoice.PaidAmount, invoice.DueAmount, invoice.Status, invoice.PaidAt
    });
}
