using Microsoft.EntityFrameworkCore;
using Nexus.Application;
using Nexus.Domain;
using Nexus.Infrastructure.Persistence;
using Xunit;

namespace Nexus.DepositChecks;

/// <summary>VSTest/xUnit test suite running deposit ledger, billing concurrency, TechLead workflow, and security/audit regressions.</summary>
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
    public async Task DepositLedgerAndBillingSafety_PreserveAllBalances()
    {
        var directory = Path.Combine(Path.GetTempPath(), $"nexus-deposit-{Guid.NewGuid():N}");
        Directory.CreateDirectory(directory);
        try
        {
            var path = Path.Combine(directory, "deposit.db");
            NexusDb CreateContext() => new DemoDb(
                new DbContextOptionsBuilder<DemoDb>().UseSqlite($"Data Source={path};Foreign Keys=True").Options);

            using var db = CreateContext();
            db.Database.Migrate();
            var actor = new Employee { Username = "deposit.check", DisplayName = "Deposit Check", Role = Roles.Billing, PasswordHash = "fixture" };
            var city = new City { Code = "101", Name = "Check City" };
            var customer = new Customer { Name = "Deposit Check", SearchName = "DEPOSIT CHECK", Phone = "0900000091", Address = "Fixture", CityCode = "101", City = city, Status = "ACTIVE" };
            var plan = new ServicePlan { Name = "BB Check", Type = "B", Description = "Deposit check fixture", Price = 225 };
            db.AddRange(actor, city, customer, plan);
            db.SaveChanges();

            // 1. Collect deposit with idempotency replay, reject mismatched operationId, and refund after permanent termination.
            var request = new ServiceRequest
            {
                Customer = customer, Plan = plan, PlanName = plan.Name, Type = "B", CityCode = "101", Address = "Deposit lifecycle fixture",
                SnapshotPrice = 225, ConnectionCount = 1, CreatedById = actor.Id
            };
            var lifecycleOrder = request.Confirm(actor.Id);
            lifecycleOrder.Assess(true, true, null, "Feasible for deposit check", actor.Id);
            db.Add(lifecycleOrder);
            db.SaveChanges();

            var store = new EfNexusStore(db);
            var deposits = new DepositService(store, store);
            var collectInput = new DepositMoneyInput(500m, Guid.NewGuid().ToString(), "Cash", "DEP-CHECK-01", "Initial broadband security deposit");
            var collected = await deposits.PostAsync(lifecycleOrder.Code, collectInput, actor.Id, false);
            var replay = await deposits.PostAsync(lifecycleOrder.Code, collectInput, actor.Id, false);
            Assert.True(collected.Status == "Collected" && collected.CollectedAmount == 500m && collected.Balance == 500m && replay.Transactions.Count == 1);
            await Assert.ThrowsAsync<UseCaseException>(() =>
                deposits.PostAsync(lifecycleOrder.Code, collectInput with { Amount = 250m }, actor.Id, false));

            // Refund blocked before termination
            await Assert.ThrowsAsync<UseCaseException>(() =>
                deposits.PostAsync(lifecycleOrder.Code, new DepositMoneyInput(500m, Guid.NewGuid().ToString(), "Cheque", "REF-EARLY", "Early refund blocked"), actor.Id, true));

            var tracked = (await store.FindDepositOrderAsync(OrderNumber.Parse(lifecycleOrder.Code)!.Value))!;
            tracked.Activate(actor.Id);
            tracked.Connection!.Status = "PermanentlyInactive";
            tracked.Deposit!.Version++;
            await store.SaveChangesAsync();

            var refund = await deposits.PostAsync(lifecycleOrder.Code, new DepositMoneyInput(500m, Guid.NewGuid().ToString(), "BankTransfer", "REF-CHECK-01", "Return verified held deposit"), actor.Id, true);
            Assert.True(refund.Status == "Refunded" && refund.RefundedAmount == 500m && refund.Balance == 0m && refund.Transactions.Count == 2);
            await Assert.ThrowsAsync<UseCaseException>(() =>
                deposits.PostAsync(lifecycleOrder.Code, new DepositMoneyInput(1m, Guid.NewGuid().ToString(), "BankTransfer", "REF-OVER", "Over-refund blocked"), actor.Id, true));

            // 2. Concurrent cancellation must invalidate a stale deposit collection read.
            long raceId;
            using (var setup = CreateContext())
            {
                var raceRequest = new ServiceRequest
                {
                    Customer = setup.Customers.Single(), Plan = setup.Plans.Single(), PlanName = "BB Check", Type = "B",
                    CityCode = "101", Address = "Race fixture", SnapshotPrice = 225, CreatedById = actor.Id
                };
                var order = raceRequest.Confirm(actor.Id);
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
}
