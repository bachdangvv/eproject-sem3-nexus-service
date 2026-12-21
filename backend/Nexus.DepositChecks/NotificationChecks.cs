using Nexus.Application;
using Nexus.Domain;
using Nexus.Infrastructure.Persistence;
using Xunit;

namespace Nexus.DepositChecks;

/// <summary>Automated tests covering role-scoped notifications, Customer isolation, per-user read receipts, workflow routes, and SSE hub routing.</summary>
internal static class NotificationChecks
{
    public static async Task RunAsync(Func<NexusDb> createContext, int billingActorId, int customerAId)
    {
        var hub = new NotificationStreamHub();
        int retail1Id, retail2Id, techId, techLeadId, adminId, customerBId, customerAEmployeeId, customerBEmployeeId;
        int plan1Id, plan2Id, productId;

        using (var setup = createContext())
        {
            var retail1 = new Employee { Username = "notif.retail1", DisplayName = "Retail One", Role = Roles.Retail, PasswordHash = "fixture" };
            var retail2 = new Employee { Username = "notif.retail2", DisplayName = "Retail Two", Role = Roles.Retail, PasswordHash = "fixture" };
            var tech = new Employee { Username = "notif.tech", DisplayName = "Tech One", Role = Roles.Technical, PasswordHash = "fixture" };
            var lead = new Employee { Username = "notif.lead", DisplayName = "Lead One", Role = Roles.TechLead, PasswordHash = "fixture" };
            var admin = new Employee { Username = "notif.admin", DisplayName = "Admin One", Role = Roles.Admin, PasswordHash = "fixture" };

            var customerA = setup.Customers.Single(c => c.Id == customerAId);
            var customerB = new Customer
            {
                Name = "Customer Bravo",
                SearchName = "CUSTOMER BRAVO",
                Phone = "0900000099",
                Address = "Bravo Ave",
                CityCode = "101",
                Status = "ACTIVE"
            };
            setup.Customers.Add(customerB);
            setup.SaveChanges();

            var custAUser = new Employee
            {
                Username = "notif.custA",
                DisplayName = customerA.Name,
                Role = Roles.Customer,
                PasswordHash = "fixture",
                CustomerId = customerA.Id
            };
            var custBUser = new Employee
            {
                Username = "notif.custB",
                DisplayName = customerB.Name,
                Role = Roles.Customer,
                PasswordHash = "fixture",
                CustomerId = customerB.Id
            };

            var plan1 = new ServicePlan { Name = "Notif BB Standard", Type = "B", Description = "Standard", Price = 200m, Active = true, ValidityMonths = 1 };
            var plan2 = new ServicePlan { Name = "Notif BB Pro", Type = "B", Description = "Pro", Price = 300m, Active = true, ValidityMonths = 1 };
            var prod = new Product { Name = "Notif ONT", Description = "Router", Active = true, QuantityInStock = 2, ReplacementPrice = 60m };

            setup.AddRange(retail1, retail2, tech, lead, admin, custAUser, custBUser, plan1, plan2, prod);
            await setup.SaveChangesAsync();

            retail1Id = retail1.Id;
            retail2Id = retail2.Id;
            techId = tech.Id;
            techLeadId = lead.Id;
            adminId = admin.Id;
            customerBId = customerB.Id;
            customerAEmployeeId = custAUser.Id;
            customerBEmployeeId = custBUser.Id;
            plan1Id = plan1.Id;
            plan2Id = plan2.Id;
            productId = prod.Id;
        }

        // 1. Real-time NotificationStreamHub subscription & isolation check
        await using var billingSub = hub.Subscribe(Roles.Billing, null);
        await using var techSub = hub.Subscribe(Roles.Technical, null);
        await using var custASub = hub.Subscribe(Roles.Customer, customerAId);
        await using var custBSub = hub.Subscribe(Roles.Customer, customerBId);

        NotificationService MakeNotifService(EfNexusStore store) => new(store, hub);

        // 2. Customer portal query -> notifies Retail (with /retail/queries) and Admin, isolated from Billing/Technical/Customers
        using (var db = createContext())
        {
            var s = new EfNexusStore(db);
            var ns = MakeNotifService(s);
            var ops = new OperationsService(s, s, new NoopDocuments(), s, ns);
            var billing = new BillingService(s, s, ns);
            var portal = new CustomerPortalService(s, s, s, billing, ops, new StubPasswordService());

            await portal.CreateQueryAsync(customerAEmployeeId, new("Initial inquiry", "General", "Checking coverage."));
        }

        Assert.True(billingSub.Reader.TryRead(out _) == false);
        Assert.True(techSub.Reader.TryRead(out _) == false);
        Assert.True(custASub.Reader.TryRead(out _) == false);
        Assert.True(custBSub.Reader.TryRead(out _) == false);

        // 3. Per-employee read receipts + full 8-step workflow & lifecycle notifications
        string orderCode;
        string accountId;
        using (var db = createContext())
        {
            var s = new EfNexusStore(db);
            var ns = MakeNotifService(s);
            var ops = new OperationsService(s, s, new NoopDocuments(), s, ns);

            // Retail #1 reads the query notification; Retail #2 must still have unreadCount == 1
            var retail1Feed = await ns.ListAsync(retail1Id, Roles.Retail, null);
            var retail2FeedBefore = await ns.ListAsync(retail2Id, Roles.Retail, null);
            Assert.Single(retail1Feed.Items);
            Assert.Equal("/retail/queries", retail1Feed.Items[0].Route);
            Assert.Equal(1, retail1Feed.UnreadCount);
            Assert.Equal(1, retail2FeedBefore.UnreadCount);

            await ns.MarkReadAsync(retail1Feed.Items[0].Id, retail1Id, Roles.Retail, null);
            var retail1AfterRead = await ns.ListAsync(retail1Id, Roles.Retail, null);
            var retail2AfterRetail1Read = await ns.ListAsync(retail2Id, Roles.Retail, null);
            Assert.Equal(0, retail1AfterRead.UnreadCount);
            Assert.Equal(1, retail2AfterRetail1Read.UnreadCount);

            // Retail confirms request -> Customer A notified (/customer/orders)
            var req = await ops.CreateRequestAsync(new(customerAId, plan1Id, false, 1, productId), retail1Id);
            orderCode = (await ops.ConfirmAsync(req.Id, retail1Id)).Value.Code;
        }

        Assert.True(custASub.Reader.TryRead(out var custAConfirmEvent));
        Assert.Equal("/customer/orders", custAConfirmEvent.Route);
        Assert.Equal(orderCode, custAConfirmEvent.OrderCode);
        Assert.False(custBSub.Reader.TryRead(out _));

        // Run Steps 2 -> 8
        using (var db = createContext())
        {
            var s = new EfNexusStore(db);
            var ns = MakeNotifService(s);
            var wf = new OrderWorkflowService(s, s, s, s, new NoopDocuments(), null, ns);

            // Step 2: Retail submits Stage 1 -> Billing + Customer A
            await wf.SubmitInitialPaymentAsync(orderCode, new(500m, Guid.NewGuid().ToString(), "Cash", "NOTIF-DEP-1", "Stage 1"), retail1Id);
            Assert.True(billingSub.Reader.TryRead(out var stage1BillingEvt));
            Assert.Equal("/billing/confirmations", stage1BillingEvt.Route);
            Assert.True(custASub.Reader.TryRead(out _));

            // Step 3 (Reject): Billing rejects -> Retail
            await wf.RejectInitialPaymentAsync(orderCode, new("Blurry photo"), billingActorId);
            await wf.SubmitInitialPaymentAsync(orderCode, new(500m, Guid.NewGuid().ToString(), "Cash", "NOTIF-DEP-2", "Stage 1 retry"), retail1Id);
            Assert.True(billingSub.Reader.TryRead(out _));
            Assert.True(custASub.Reader.TryRead(out _));

            // Step 3 (Approve): Billing confirms -> Technical (/technical/assessments/{code}), Retail, Customer A
            await wf.ConfirmInitialPaymentAsync(orderCode, new("Verified"), billingActorId);
            Assert.True(techSub.Reader.TryRead(out var surveyReadyEvt));
            Assert.Equal($"/technical/assessments/{orderCode}", surveyReadyEvt.Route);
            Assert.True(custASub.Reader.TryRead(out _));

            // Step 4: Technical submits survey -> TechLead (/tech-lead/surveys)
            var s4 = await wf.SubmitSurveyReportAsync(orderCode, new(120m, true, true, null, productId, 10m, 15m, "Survey ok",
                [new SurveyMaterialInput("Fiber", "m", 25m, 1m, null)]), techId);
            var matId = s4.SurveyReports[0].Materials[0].Id;

            // Step 5: TechLead approves with extra charges -> Retail + Customer A
            await wf.ReviewSurveyReportAsync(orderCode, new("Approved", 10m, 15m, "Approved",
                [new ReviewSurveyMaterialInput(matId, 25m, 1m)]), techLeadId);
            Assert.True(custASub.Reader.TryRead(out _));

            // Step 6: Retail submits Stage 2 -> Billing; Billing confirms -> Technical (/technical/connections), Retail, Customer A
            await wf.SubmitFinalPaymentAsync(orderCode, new(56.12m, Guid.NewGuid().ToString(), "Cash", "NOTIF-STG2", "Stage 2"), retail1Id);
            Assert.True(billingSub.Reader.TryRead(out _));
            await wf.ConfirmFinalPaymentAsync(orderCode, new("Confirmed"), billingActorId);
            Assert.True(techSub.Reader.TryRead(out var installReadyEvt));
            Assert.Equal("/technical/connections", installReadyEvt.Route);
            Assert.True(custASub.Reader.TryRead(out _));

            // Step 7: Technical submits installation -> TechLead (/tech-lead/activations)
            await wf.SubmitInstallationReportAsync(orderCode, new(productId, "SN-NOTIF-1", 1, "P1", true, 100, "OK", "Cust Rep", true, "Done", null), techId);

            // Step 8: TechLead activates -> Customer A (/customer/billing), Retail (/retail/lifecycle), Billing (/billing/accounts), Admin (/admin/purchases because stock=1 <= 2)
            var activated = await wf.ReviewInstallationReportAsync(orderCode, new("Approved", "Live"), techLeadId);
            accountId = activated.Order.AccountId!;

            Assert.True(custASub.Reader.TryRead(out var activatedCustEvt));
            Assert.Equal("/customer/billing", activatedCustEvt.Route);
            Assert.True(billingSub.Reader.TryRead(out var activatedBillingEvt));
            Assert.Equal("/billing/accounts", activatedBillingEvt.Route);
        }

        // 4. Billing invoice + Customer online payment + Operations plan change + Query + Lifecycle
        using (var db = createContext())
        {
            var s = new EfNexusStore(db);
            var ns = MakeNotifService(s);
            var billing = new BillingService(s, s, ns);
            var ops = new OperationsService(s, s, new NoopDocuments(), s, ns);
            var portal = new CustomerPortalService(s, s, s, billing, ops, new StubPasswordService());

            await billing.CreateAsync(accountId, null, billingActorId);
            Assert.True(custASub.Reader.TryRead(out _));

            await portal.PayOnlineAsync(customerAEmployeeId, accountId, new(Note: "Online pay", OperationId: Guid.NewGuid().ToString()));
            Assert.True(billingSub.Reader.TryRead(out var paidEvt));
            Assert.Equal("/billing/accounts", paidEvt.Route);
            Assert.Contains("PayPal", paidEvt.Body);
            Assert.Contains("PP-", paidEvt.Body);

            var conn = (await ops.ConnectionsAsync(code: accountId)).Single();
            var pc = await portal.SubmitPlanChangeAsync(customerAEmployeeId, new(conn.Id, plan2Id, "Upgrade"));
            await ops.ApprovePlanChangeAsync(pc.Id, techLeadId);
            await portal.CreateQueryAsync(customerAEmployeeId, new("Speed question", "Technical", "How fast?"));
            await ops.TerminateConnectionAsync(accountId, new("Closed"), techId);
        }

        // 5. Verify strict isolation & cross-tenant access denial
        using (var db = createContext())
        {
            var s = new EfNexusStore(db);
            var ns = MakeNotifService(s);

            var adminFeed = await ns.ListAsync(adminId, Roles.Admin, null);
            var techLeadFeed = await ns.ListAsync(techLeadId, Roles.TechLead, null);
            var techFeed = await ns.ListAsync(techId, Roles.Technical, null);
            var billingFeed = await ns.ListAsync(billingActorId, Roles.Billing, null);
            var retailFeed = await ns.ListAsync(retail1Id, Roles.Retail, null);
            var custAFeed = await ns.ListAsync(customerAEmployeeId, Roles.Customer, customerAId);
            var custBFeed = await ns.ListAsync(customerBEmployeeId, Roles.Customer, customerBId);

            Assert.All(adminFeed.Items, n => Assert.Equal(Roles.Admin, n.Role));
            Assert.All(techLeadFeed.Items, n => Assert.Equal(Roles.TechLead, n.Role));
            Assert.All(techFeed.Items, n => Assert.Equal(Roles.Technical, n.Role));
            Assert.All(billingFeed.Items, n => Assert.Equal(Roles.Billing, n.Role));
            Assert.All(retailFeed.Items, n => Assert.Equal(Roles.Retail, n.Role));
            Assert.All(custAFeed.Items, n => Assert.Equal(Roles.Customer, n.Role));

            Assert.Contains(adminFeed.Items, n => n.Route == "/admin/purchases");
            Assert.Contains(adminFeed.Items, n => n.Route == "/admin/plan-changes");
            Assert.Contains(adminFeed.Items, n => n.Route == "/admin/queries");
            Assert.Contains(techLeadFeed.Items, n => n.Route == "/tech-lead/surveys");
            Assert.Contains(techLeadFeed.Items, n => n.Route == "/tech-lead/activations");
            Assert.Contains(techLeadFeed.Items, n => n.Route == "/tech-lead/plan-changes");
            Assert.Contains(techFeed.Items, n => n.Route == $"/technical/assessments/{orderCode}");
            Assert.Contains(techFeed.Items, n => n.Route == "/technical/connections");
            Assert.Contains(billingFeed.Items, n => n.Route == "/billing/confirmations");
            Assert.Contains(billingFeed.Items, n => n.Route == "/billing/accounts");
            Assert.Contains(billingFeed.Items, n => n.Route == "/billing/deposits");
            Assert.Contains(retailFeed.Items, n => n.Route == "/retail/lifecycle");
            Assert.Contains(retailFeed.Items, n => n.Route == "/retail/queries");
            Assert.True(custAFeed.Items.Count >= 6);
            Assert.Empty(custBFeed.Items);

            // Customer B cannot read/mark Customer A's notifications -> UseCaseFailure.NotFound
            var custANotifId = custAFeed.Items[0].Id;
            var custBEx = await Assert.ThrowsAsync<UseCaseException>(
                () => ns.MarkReadAsync(custANotifId, customerBEmployeeId, Roles.Customer, customerBId));
            Assert.Equal(UseCaseFailure.NotFound, custBEx.Failure);

            // Staff cannot mark Customer A's notification
            var staffEx = await Assert.ThrowsAsync<UseCaseException>(
                () => ns.MarkReadAsync(custANotifId, retail1Id, Roles.Retail, null));
            Assert.Equal(UseCaseFailure.NotFound, staffEx.Failure);

            // MarkAllReadAsync clears only caller's unread count
            var marked = await ns.MarkAllReadAsync(customerAEmployeeId, Roles.Customer, customerAId);
            Assert.Equal(custAFeed.UnreadCount, marked);
            var custAAfter = await ns.ListAsync(customerAEmployeeId, Roles.Customer, customerAId);
            Assert.Equal(0, custAAfter.UnreadCount);

            // Retail #2 still has unread items unaffected by Retail #1 or Customer A
            var retail2FeedFinal = await ns.ListAsync(retail2Id, Roles.Retail, null);
            Assert.True(retail2FeedFinal.UnreadCount >= 4);
        }

        // 5b. Retail/Admin customer creation (with and without auto-generated portal login) notifies Admin (/admin/customers)
        await using (var adminSub = hub.Subscribe(Roles.Admin, null, actorId: adminId))
        {
            using (var db = createContext())
            {
                var s = new EfNexusStore(db);
                var ns = MakeNotifService(s);
                var ops = new OperationsService(s, s, new NoopDocuments(), s, ns, s, new StubPasswordService());

                var withLogin = await ops.CreateCustomerAsync(new(
                    "Notif Auto Login",
                    "0909888777",
                    "88 Counter Lane",
                    "101",
                    CreatePortalLogin: true));

                Assert.Equal("notif.auto.login", withLogin.PortalUsername);
                Assert.False(string.IsNullOrWhiteSpace(withLogin.TemporaryPassword));
                Assert.True(adminSub.Reader.TryRead(out var withLoginAdminEvt));
                Assert.Equal("/admin/customers", withLoginAdminEvt.Route);
                Assert.Contains("Notif Auto Login", withLoginAdminEvt.Body);
                Assert.Contains("@notif.auto.login", withLoginAdminEvt.Body);

                await ops.CreateCustomerAsync(new(
                    "Notif Retail Created",
                    "0909777666",
                    "99 Counter St",
                    "101"));

                Assert.True(adminSub.Reader.TryRead(out var createdAdminEvt));
                Assert.Equal("/admin/customers", createdAdminEvt.Route);
                Assert.Contains("Notif Retail Created", createdAdminEvt.Body);
            }
        }

        // 6. Verify per-actor SSE subscription cap (evicts oldest) and DisconnectActor immediate revocation
        var testHub = new NotificationStreamHub();
        var actorSubs = new List<INotificationSubscription>();
        try
        {
            for (var i = 0; i < 10; i++)
                actorSubs.Add(testHub.Subscribe(Roles.Retail, null, actorId: 42));

            await using var peerSub = testHub.Subscribe(Roles.Retail, null, actorId: 99);
            Assert.True(actorSubs[0].Reader.Completion.IsCompleted);
            Assert.True(actorSubs[1].Reader.Completion.IsCompleted);
            Assert.False(actorSubs[9].Reader.Completion.IsCompleted);

            testHub.DisconnectActor(42);
            for (var i = 2; i < 10; i++)
                Assert.True(actorSubs[i].Reader.Completion.IsCompleted);
            Assert.False(peerSub.Reader.Completion.IsCompleted);
        }
        finally
        {
            foreach (var sub in actorSubs)
                await sub.DisposeAsync();
        }
    }

    private sealed class NoopDocuments : IDocumentStorage
    {
        public Task<StoredDocumentFile> SaveAsync(Stream content, string fileName, string? contentType, int year, string cityCode, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
        public bool Exists(string? relativePath) => false;
        public Stream? OpenRead(string? relativePath) => null;
        public Task DeleteAsync(string? relativePath, CancellationToken cancellationToken = default) => Task.CompletedTask;
    }

    private sealed class StubPasswordService : IPasswordService
    {
        public string Hash(Employee employee, string password) => "stub";
        public bool Verify(Employee employee, string password) => true;
    }
}
