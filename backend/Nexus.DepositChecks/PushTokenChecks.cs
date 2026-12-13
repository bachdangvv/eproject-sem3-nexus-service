using System.Reflection;
using FirebaseAdmin;
using FirebaseAdmin.Messaging;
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

/// <summary>Automated checks covering per-user FCM device token persistence, shared-device reassignment, pruning, deactivation cleanup, and Customer unicast push dispatch.</summary>
internal static class PushTokenChecks
{
    public static async Task RunAsync(Func<NexusDb> createContext, int staffActorId, int customerAId)
    {
        int customerBId, custAEmpId, custBEmpId;
        using (var setup = createContext())
        {
            var customerA = setup.Customers.Single(c => c.Id == customerAId);
            var customerB = new Customer
            {
                Name = "Push Customer Bravo",
                SearchName = "PUSH CUSTOMER BRAVO",
                Phone = "0900000199",
                Address = "Bravo Push Lane",
                CityCode = "101",
                Status = "ACTIVE"
            };
            setup.Customers.Add(customerB);
            await setup.SaveChangesAsync();

            var custAEmp = new Employee
            {
                Username = "push.custA",
                DisplayName = customerA.Name,
                Role = Roles.Customer,
                PasswordHash = "fixture",
                Active = true,
                CustomerId = customerA.Id
            };
            var custBEmp = new Employee
            {
                Username = "push.custB",
                DisplayName = customerB.Name,
                Role = Roles.Customer,
                PasswordHash = "fixture",
                Active = true,
                CustomerId = customerB.Id
            };
            setup.Employees.AddRange(custAEmp, custBEmp);
            await setup.SaveChangesAsync();

            customerBId = customerB.Id;
            custAEmpId = custAEmp.Id;
            custBEmpId = custBEmp.Id;
        }

        const string sharedToken = "fcm_shared_device_token_0000000001";

        // 1. Upsert + platform normalization + shared-device reassignment (Customer A -> Customer B strips Customer A)
        using (var db = createContext())
        {
            var store = new EfNexusStore(db);
            await store.UpsertTokenAsync(custAEmpId, customerAId, $"  {sharedToken}  ", "ANDROID");

            var rowA = await db.UserDeviceTokens.AsNoTracking().SingleAsync(t => t.Token == sharedToken);
            Assert.Equal(custAEmpId, rowA.EmployeeId);
            Assert.Equal(customerAId, rowA.CustomerId);
            Assert.Equal("android", rowA.Platform);

            // Re-upserting same token for same user updates platform without duplicating
            await store.UpsertTokenAsync(custAEmpId, customerAId, sharedToken, "IOS");
            Assert.Equal(1, await db.UserDeviceTokens.CountAsync(t => t.Token == sharedToken));
            Assert.Equal("ios", (await db.UserDeviceTokens.AsNoTracking().SingleAsync(t => t.Token == sharedToken)).Platform);

            // Customer B signs into the same device -> token MUST be reassigned strictly to Customer B
            await store.UpsertTokenAsync(custBEmpId, customerBId, sharedToken, "android");
            Assert.Equal(1, await db.UserDeviceTokens.CountAsync(t => t.Token == sharedToken));

            var custATokens = await store.ListCustomerTokensAsync(customerAId);
            var custBTokens = await store.ListCustomerTokensAsync(customerBId);
            Assert.DoesNotContain(sharedToken, custATokens);
            Assert.Single(custBTokens);
            Assert.Equal(sharedToken, custBTokens[0]);

            // Staff token (CustomerId == null) must never appear in Customer token queries
            await store.UpsertTokenAsync(staffActorId, null, "fcm_staff_device_token_0000000001", "web");
            Assert.DoesNotContain("fcm_staff_device_token_0000000001", await store.ListCustomerTokensAsync(customerAId));
            Assert.DoesNotContain("fcm_staff_device_token_0000000001", await store.ListCustomerTokensAsync(customerBId));
        }

        // 2. Per-employee max 10 token cap prunes oldest tokens deterministically
        using (var db = createContext())
        {
            var store = new EfNexusStore(db);
            for (var i = 1; i <= 12; i++)
            {
                var tok = $"fcm_custA_cap_token_{i:D10}";
                await store.UpsertTokenAsync(custAEmpId, customerAId, tok, "android");
                var entity = await db.UserDeviceTokens.SingleAsync(t => t.Token == tok);
                entity.UpdatedAt = new DateTime(2026, 12, 13, 12, 0, i, DateTimeKind.Utc);
                await db.SaveChangesAsync();
            }

            // Trigger cap check with a 13th token (latest timestamp)
            const string newestToken = "fcm_custA_cap_token_0000000013";
            await store.UpsertTokenAsync(custAEmpId, customerAId, newestToken, "android");

            var remaining = await store.ListCustomerTokensAsync(customerAId);
            Assert.Equal(10, remaining.Count);
            Assert.Contains(newestToken, remaining);
            Assert.DoesNotContain("fcm_custA_cap_token_0000000001", remaining);
            Assert.DoesNotContain("fcm_custA_cap_token_0000000002", remaining);
            Assert.DoesNotContain("fcm_custA_cap_token_0000000003", remaining);
        }

        // 3. Unregister enforces ownership (Customer A cannot remove Customer B's token) and is idempotent
        using (var db = createContext())
        {
            var store = new EfNexusStore(db);
            await store.RemoveTokenAsync(custAEmpId, sharedToken);
            Assert.Contains(sharedToken, await store.ListCustomerTokensAsync(customerBId));

            await store.RemoveTokenAsync(custBEmpId, sharedToken);
            Assert.DoesNotContain(sharedToken, await store.ListCustomerTokensAsync(customerBId));

            // Idempotent repeat remove succeeds cleanly
            await store.RemoveTokenAsync(custBEmpId, sharedToken);
            Assert.Empty(await store.ListCustomerTokensAsync(customerBId));
        }

        // 4. Deactivated customer excluded immediately by ListCustomerTokensAsync + RemoveAllTokensForEmployeeAsync purges rows
        using (var db = createContext())
        {
            var store = new EfNexusStore(db);
            Assert.Equal(10, (await store.ListCustomerTokensAsync(customerAId)).Count);

            var empA = await db.Employees.SingleAsync(e => e.Id == custAEmpId);
            empA.Active = false;
            await db.SaveChangesAsync();

            Assert.Empty(await store.ListCustomerTokensAsync(customerAId));

            // Reactivate and verify explicit employee purge (used by StaffEndpoints on deactivate / role change)
            empA.Active = true;
            await db.SaveChangesAsync();
            Assert.Equal(10, (await store.ListCustomerTokensAsync(customerAId)).Count);

            await store.RemoveAllTokensForEmployeeAsync(custAEmpId);
            Assert.Empty(await store.ListCustomerTokensAsync(customerAId));
            Assert.Equal(0, await db.UserDeviceTokens.CountAsync(t => t.EmployeeId == custAEmpId));
        }

        // 5. NotificationService routes Customer notifications ONLY to NotifyCustomerAsync (never NotifyTopicAsync) with mobile route mapping
        using (var db = createContext())
        {
            var store = new EfNexusStore(db);
            var hub = new NotificationStreamHub();
            var recorder = new RecordingPushPublisher();
            var ns = new NotificationService(store, hub, recorder);

            await ns.NotifyManyAsync(
            [
                new NotificationDraft(Roles.Retail, null, "New Retail Request", "Customer submitted request.", "/retail/requests"),
                new NotificationDraft(Roles.Customer, customerAId, "Monthly Bill Ready", "Invoice INV-1 is available.", "/customer/billing", "B0000000042"),
                new NotificationDraft(Roles.Customer, customerAId, "Support Reply", "Your query was answered.", "/customer/support"),
                new NotificationDraft(Roles.Customer, customerAId, "Order Confirmed", "Order B0000000042 confirmed.", "/customer/orders", "B0000000042"),
                new NotificationDraft(Roles.Customer, customerBId, "General Update", "Status updated.", null)
            ]);

            Assert.Empty(recorder.TopicMessages);
            Assert.Equal(4, recorder.CustomerMessages.Count);

            var billPush = recorder.CustomerMessages[0];
            Assert.Equal(customerAId, billPush.CustomerId);
            Assert.NotNull(billPush.Data);
            Assert.Equal("/customer/bills", billPush.Data!["route"]);
            Assert.Equal("B0000000042", billPush.Data["orderCode"]);

            var supportPush = recorder.CustomerMessages[1];
            Assert.Equal(customerAId, supportPush.CustomerId);
            Assert.NotNull(supportPush.Data);
            Assert.Equal("/customer/overview", supportPush.Data!["route"]);
            Assert.False(supportPush.Data.ContainsKey("orderCode"));

            var orderPush = recorder.CustomerMessages[2];
            Assert.Equal(customerAId, orderPush.CustomerId);
            Assert.NotNull(orderPush.Data);
            Assert.Equal("/customer/orders", orderPush.Data!["route"]);
            Assert.Equal("B0000000042", orderPush.Data["orderCode"]);

            var defaultPush = recorder.CustomerMessages[3];
            Assert.Equal(customerBId, defaultPush.CustomerId);
            Assert.NotNull(defaultPush.Data);
            Assert.Equal("/customer/orders", defaultPush.Data!["route"]);
        }

        // 6. FirebasePushNotificationPublisher parallel unicast delivery & automatic pruning of Unregistered/InvalidArgument/SenderIdMismatch tokens
        const string validToken = "fcm_custB_unicast_valid_00000001";
        const string unregisteredToken = "fcm_custB_unicast_unreg_00000002";
        const string invalidToken = "fcm_custB_unicast_inval_00000003";
        const string mismatchToken = "fcm_custB_unicast_misma_00000005";
        const string transientToken = "fcm_custB_unicast_trans_00000004";

        using (var db = createContext())
        {
            var store = new EfNexusStore(db);
            await store.UpsertTokenAsync(custBEmpId, customerBId, validToken, "android");
            await store.UpsertTokenAsync(custBEmpId, customerBId, unregisteredToken, "android");
            await store.UpsertTokenAsync(custBEmpId, customerBId, invalidToken, "ios");
            await store.UpsertTokenAsync(custBEmpId, customerBId, mismatchToken, "android");
            await store.UpsertTokenAsync(custBEmpId, customerBId, transientToken, "web");
        }

        var scopeFactory = new ContextScopeFactory(createContext);
        var enabledConfig = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["Firebase:Enabled"] = "true" })
            .Build();
        var delivered = new List<Message>();
        var attempts = 0;
        var allAttempted = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);

        using (var publisher = new FirebasePushNotificationPublisher(
            enabledConfig,
            new TestHostEnvironment(AppContext.BaseDirectory),
            NullLogger<FirebasePushNotificationPublisher>.Instance,
            TimeSpan.FromMilliseconds(250),
            (msg, _) =>
            {
#pragma warning disable CS0618
                var tok = msg.Token;
#pragma warning restore CS0618
                if (Interlocked.Increment(ref attempts) == 5)
                    allAttempted.TrySetResult(true);

                if (tok == unregisteredToken)
                    throw CreateMessagingException(ErrorCode.NotFound, MessagingErrorCode.Unregistered, "Token unregistered");
                if (tok == invalidToken)
                    throw CreateMessagingException(ErrorCode.InvalidArgument, MessagingErrorCode.InvalidArgument, "Token malformed");
                if (tok == mismatchToken)
                    throw CreateMessagingException(ErrorCode.PermissionDenied, MessagingErrorCode.SenderIdMismatch, "Sender ID mismatch");
                if (tok == transientToken)
                    throw CreateMessagingException(ErrorCode.Unavailable, MessagingErrorCode.Unavailable, "Transient outage");

                lock (delivered)
                    delivered.Add(msg);
                return Task.FromResult("projects/nexus/messages/unicast-1");
            },
            scopeFactory))
        {
            await publisher.StartAsync(CancellationToken.None);
            await publisher.NotifyCustomerAsync(
                customerBId,
                "Bill Ready",
                "Your monthly invoice has been issued.",
                new Dictionary<string, string>
                {
                    ["route"] = "/customer/bills",
                    ["orderCode"] = "B0000000099",
                    ["from"] = "reserved-must-drop"
                });

            var completed = await Task.WhenAny(allAttempted.Task, Task.Delay(TimeSpan.FromSeconds(5)));
            Assert.Same(allAttempted.Task, completed);

            // Wait briefly for post-loop RemoveTokensAsync pruning to commit before stopping
            var deadline = DateTime.UtcNow.AddSeconds(3);
            while (DateTime.UtcNow < deadline)
            {
                using var checkDb = createContext();
                var count = await checkDb.UserDeviceTokens.CountAsync(t => t.CustomerId == customerBId);
                if (count == 2) break;
                await Task.Delay(25);
            }

            await publisher.StopAsync(CancellationToken.None);
        }

        Assert.Single(delivered);
        var sent = delivered[0];
#pragma warning disable CS0618
        Assert.Equal(validToken, sent.Token);
#pragma warning restore CS0618
        Assert.Null(sent.Topic);
        Assert.Equal("Bill Ready", sent.Notification.Title);
        Assert.Equal("/customer/bills", sent.Data["route"]);
        Assert.Equal("B0000000099", sent.Data["orderCode"]);
        Assert.False(sent.Data.ContainsKey("from"));

        using (var verifyDb = createContext())
        {
            var surviving = await new EfNexusStore(verifyDb).ListCustomerTokensAsync(customerBId);
            Assert.Equal(2, surviving.Count);
            Assert.Contains(validToken, surviving);
            Assert.Contains(transientToken, surviving);
            Assert.DoesNotContain(unregisteredToken, surviving);
            Assert.DoesNotContain(invalidToken, surviving);
            Assert.DoesNotContain(mismatchToken, surviving);
        }

        // 7. Verify SQL Server model builds and ListCustomerTokensAsync query translates cleanly
        using (var sqlDb = new SqlServerDb(
            new DbContextOptionsBuilder<SqlServerDb>().UseSqlServer("Server=.;Database=NexusCheck;").Options))
        {
            var sql = sqlDb.UserDeviceTokens.AsNoTracking()
                .Where(t =>
                    t.CustomerId == customerBId &&
                    t.Employee.Active &&
                    t.Employee.Role == Roles.Customer &&
                    t.Employee.CustomerId == customerBId)
                .OrderByDescending(t => t.UpdatedAt)
                .ThenByDescending(t => t.Id)
                .Select(t => t.Token)
                .ToQueryString();
            Assert.Contains("UserDeviceTokens", sql);
            Assert.Contains("ORDER BY", sql);
        }
    }

    private static FirebaseMessagingException CreateMessagingException(
        ErrorCode errorCode,
        MessagingErrorCode messagingErrorCode,
        string message)
    {
        var ctor = typeof(FirebaseMessagingException).GetConstructor(
            BindingFlags.Instance | BindingFlags.NonPublic,
            binder: null,
            types: [typeof(ErrorCode), typeof(string), typeof(MessagingErrorCode?), typeof(Exception), typeof(HttpResponseMessage)],
            modifiers: null)
            ?? throw new InvalidOperationException("FirebaseMessagingException internal constructor not found.");

        return (FirebaseMessagingException)ctor.Invoke([errorCode, message, (MessagingErrorCode?)messagingErrorCode, null, null]);
    }

    private sealed class RecordingPushPublisher : IPushNotificationPublisher
    {
        public List<(string Topic, string Title, string Body, IReadOnlyDictionary<string, string>? Data)> TopicMessages { get; } = [];
        public List<(int CustomerId, string Title, string Body, IReadOnlyDictionary<string, string>? Data)> CustomerMessages { get; } = [];

        public Task NotifyTopicAsync(string topic, string title, string body, IReadOnlyDictionary<string, string>? data = null, CancellationToken cancellationToken = default)
        {
            TopicMessages.Add((topic, title, body, data));
            return Task.CompletedTask;
        }

        public Task NotifyCustomerAsync(int customerId, string title, string body, IReadOnlyDictionary<string, string>? data = null, CancellationToken cancellationToken = default)
        {
            CustomerMessages.Add((customerId, title, body, data));
            return Task.CompletedTask;
        }
    }

    private sealed class ContextScopeFactory(Func<NexusDb> createContext) : IServiceScopeFactory
    {
        public IServiceScope CreateScope() => new ContextScope(createContext());

        private sealed class ContextScope(NexusDb db) : IServiceScope, IServiceProvider
        {
            private readonly EfNexusStore _store = new(db);
            public IServiceProvider ServiceProvider => this;

            public object? GetService(Type serviceType) =>
                serviceType == typeof(IPushTokenStore) ? _store : null;

            public void Dispose() => db.Dispose();
        }
    }

    private sealed class TestHostEnvironment(string contentRootPath) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = Environments.Development;
        public string ApplicationName { get; set; } = "Nexus.DepositChecks";
        public string ContentRootPath { get; set; } = contentRootPath;
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}
