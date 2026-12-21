using Microsoft.EntityFrameworkCore;
using Nexus.Application;
using Nexus.Domain;
using Nexus.Infrastructure.Persistence;

namespace Nexus.DepositChecks;

/// <summary>Automated checks for PayPal Sandbox customer invoice checkout, idempotency, IDOR, and stale-invoice protection.</summary>
internal static class PayPalCheckoutChecks
{
    private sealed class FakePayPalGateway : IPayPalGateway
    {
        private int _orderSeq;
        private int _captureSeq;
        public int CaptureCalls { get; private set; }

        public Task<PayPalGatewayCreateResult> CreateOrderAsync(
            PayPalGatewayCreateRequest request,
            CancellationToken cancellationToken = default)
        {
            var id = $"5O190127TN{++_orderSeq:D7}";
            return Task.FromResult(new PayPalGatewayCreateResult(id, "CREATED"));
        }

        public Task<PayPalGatewayCaptureResult> CaptureOrderAsync(
            string payPalOrderId,
            CancellationToken cancellationToken = default)
        {
            CaptureCalls++;
            var capId = $"CAP-SBX-{++_captureSeq:D8}";
            return Task.FromResult(new PayPalGatewayCaptureResult(
                payPalOrderId,
                "COMPLETED",
                capId,
                LastRequestedAmount,
                "USD",
                "sb-buyer@personal.example.com"));
        }

        public decimal LastRequestedAmount { get; set; }
    }

    public static async Task RunAsync(Func<NexusDb> createContext, int staffActorId, int customerId)
    {
        var payPalOptions = new PayPalOptions
        {
            Enabled = true,
            Environment = "Sandbox",
            ClientId = "sb-test-client-id",
            ClientSecret = "sb-test-client-secret"
        };

        int customerActorId;
        int otherCustomerActorId;
        string accountId1;
        string accountId2;

        // Seed two connected accounts with unpaid invoices and two customer logins.
        using (var db = createContext())
        {
            var store = new EfNexusStore(db);
            var billing = new BillingService(store, store);

            var plan = new ServicePlan
            {
                Name = "BB PayPal Check",
                Type = "B",
                Description = "PayPal checkout fixture",
                Price = 225m,
                ValidityMonths = 1,
                Active = true
            };
            var customer1 = await db.Customers.SingleAsync(c => c.Id == customerId);
            var customer2 = new Customer
            {
                Name = "Other PayPal Customer",
                SearchName = "OTHER PAYPAL CUSTOMER",
                Phone = "0900000199",
                Address = "Other Addr",
                CityCode = customer1.CityCode,
                Status = "ACTIVE"
            };
            db.AddRange(plan, customer2);
            await db.SaveChangesAsync();

            var emp1 = new Employee
            {
                Username = "paypal.cust1",
                DisplayName = "PayPal Cust 1",
                Role = Roles.Customer,
                PasswordHash = "fixture",
                Active = true,
                CustomerId = customer1.Id,
                SecurityStamp = Guid.NewGuid().ToString("N")
            };
            var emp2 = new Employee
            {
                Username = "paypal.cust2",
                DisplayName = "PayPal Cust 2",
                Role = Roles.Customer,
                PasswordHash = "fixture",
                Active = true,
                CustomerId = customer2.Id,
                SecurityStamp = Guid.NewGuid().ToString("N")
            };
            db.AddRange(emp1, emp2);
            await db.SaveChangesAsync();
            customerActorId = emp1.Id;
            otherCustomerActorId = emp2.Id;

            async Task<string> CreateBilledAccountAsync(Customer owner, string suffix)
            {
                var req = new ServiceRequest
                {
                    CustomerId = owner.Id,
                    PlanId = plan.Id,
                    PlanName = plan.Name,
                    Type = "B",
                    CityCode = owner.CityCode,
                    Address = $"PayPal Addr {suffix}",
                    SnapshotPrice = 225m,
                    ConnectionCount = 1,
                    CreatedById = staffActorId
                };
                db.Requests.Add(req);
                await db.SaveChangesAsync();

                var order = req.Confirm(staffActorId);
                order.Assess(true, true, null, "Feasible", staffActorId);
                order.Deposit!.CollectedAmount = 500m;
                order.Activate(staffActorId);
                db.Orders.Add(order);
                await db.SaveChangesAsync();

                var accId = order.Connection!.AccountId;
                await billing.CreateAsync(accId, null, staffActorId);
                return accId;
            }

            accountId1 = await CreateBilledAccountAsync(customer1, "A1");
            accountId2 = await CreateBilledAccountAsync(customer1, "A2");
        }

        var gateway = new FakePayPalGateway();

        PayPalCheckoutService CreatePayPalService(NexusDb db)
        {
            var store = new EfNexusStore(db);
            var billing = new BillingService(store, store);
            return new PayPalCheckoutService(payPalOptions, gateway, store, store, store, store, billing);
        }

        // 1. Config check
        using (var db = createContext())
        {
            var svc = CreatePayPalService(db);
            var cfg = await svc.GetConfigAsync(customerActorId);
            Ensure(cfg.Enabled && cfg.ClientId == "sb-test-client-id" && cfg.Environment == "Sandbox" && cfg.Currency == "USD",
                "PayPal config should expose enabled Sandbox USD config.");
        }

        // 2. Direct legacy POST /customer/billing/{accountId}/payments must be blocked (409 Conflict) when PayPal:Enabled=true
        using (var db = createContext())
        {
            var store = new EfNexusStore(db);
            var billing = new BillingService(store, store);
            var portalSvc = new CustomerPortalService(store, store, store, billing, null!, new FakePasswordService(), payPalOptions);

            await ExpectFailureAsync(
                () => portalSvc.PayOnlineAsync(customerActorId, accountId1, new CustomerPaymentInput(null, 100m, "bypass", "direct-bypass-op-00001")),
                UseCaseFailure.Conflict,
                "Direct online payment must be blocked with Conflict when PayPal is enabled.");
        }

        // 3. Partial payment Create + Capture + Idempotent double-capture
        string partialOrderId;
        using (var db = createContext())
        {
            var svc = CreatePayPalService(db);
            gateway.LastRequestedAmount = 100.00m;
            var created = await svc.CreateBillingOrderAsync(customerActorId, accountId1, new CreatePayPalBillingOrderInput(null, 100.00m, "Partial via PayPal"));
            partialOrderId = created.PayPalOrderId;
            Ensure(created.Amount == 100.00m && created.Currency == "USD" && created.Status == PayPalCheckoutStatuses.Created,
                "Created PayPal checkout order should match requested partial amount.");

            var afterCapture = await svc.CaptureBillingOrderAsync(customerActorId, accountId1, partialOrderId);
            Ensure(afterCapture.Status == "PartiallyPaid", $"Expected PartiallyPaid, got {afterCapture.Status}");
            Ensure(afterCapture.PaidAmount == 100.00m && afterCapture.DueAmount == 152.54m,
                $"Expected Paid=100.00 Due=152.54, got Paid={afterCapture.PaidAmount} Due={afterCapture.DueAmount}");
            var payment = afterCapture.Payments!.Single();
            Ensure(payment.Channel == "CustomerPortal" && payment.Method == "PayPal" && payment.Reference == "CAP-SBX-00000001",
                "Recorded payment should use CustomerPortal channel, PayPal method, and capture reference.");

            var callsBeforeReplay = gateway.CaptureCalls;
            var replay = await svc.CaptureBillingOrderAsync(customerActorId, accountId1, partialOrderId);
            Ensure(gateway.CaptureCalls == callsBeforeReplay, "Double-capture must be idempotent and not call PayPal again.");
            Ensure(replay.PaidAmount == 100.00m && replay.Payments!.Count == 1, "Idempotent capture must not create duplicate payments.");
        }

        // 4. IDOR protection: other customer cannot create, capture, or cancel on accountId1
        using (var db = createContext())
        {
            var svc = CreatePayPalService(db);
            await ExpectFailureAsync(
                () => svc.CreateBillingOrderAsync(otherCustomerActorId, accountId1, new CreatePayPalBillingOrderInput(null, 50m, null)),
                UseCaseFailure.NotFound,
                "Other customer create must return NotFound.");
            await ExpectFailureAsync(
                () => svc.CaptureBillingOrderAsync(otherCustomerActorId, accountId1, partialOrderId),
                UseCaseFailure.NotFound,
                "Other customer capture must return NotFound.");
            await ExpectFailureAsync(
                () => svc.CancelBillingOrderAsync(otherCustomerActorId, accountId1, partialOrderId),
                UseCaseFailure.NotFound,
                "Other customer cancel must return NotFound.");
        }

        // 5. Full remaining balance capture -> Paid
        using (var db = createContext())
        {
            var svc = CreatePayPalService(db);
            gateway.LastRequestedAmount = 152.54m;
            var created = await svc.CreateBillingOrderAsync(customerActorId, accountId1, new CreatePayPalBillingOrderInput(null, null, "Remaining balance"));
            var paidView = await svc.CaptureBillingOrderAsync(customerActorId, accountId1, created.PayPalOrderId);
            Ensure(paidView.Status == "Paid" && paidView.DueAmount == 0m && paidView.Payments!.Count == 2,
                "Capturing remaining balance must settle invoice to Paid.");
        }

        // 6. Cancel order prevents capture
        using (var db = createContext())
        {
            var svc = CreatePayPalService(db);
            var created = await svc.CreateBillingOrderAsync(customerActorId, accountId2, new CreatePayPalBillingOrderInput(null, 100m, "Will cancel"));
            await svc.CancelBillingOrderAsync(customerActorId, accountId2, created.PayPalOrderId);
            var callsBefore = gateway.CaptureCalls;
            await ExpectFailureAsync(
                () => svc.CaptureBillingOrderAsync(customerActorId, accountId2, created.PayPalOrderId),
                UseCaseFailure.Conflict,
                "Cancelled PayPal order must not be capturable.");
            Ensure(gateway.CaptureCalls == callsBefore, "Cancelled order must not invoke PayPal capture gateway.");
        }

        // 7. Stale invoice changed before capture -> blocked BEFORE calling PayPal Capture
        using (var db = createContext())
        {
            var store = new EfNexusStore(db);
            var billing = new BillingService(store, store);
            var svc = new PayPalCheckoutService(payPalOptions, gateway, store, store, store, store, billing);

            var created = await svc.CreateBillingOrderAsync(customerActorId, accountId2, new CreatePayPalBillingOrderInput(null, 200m, "Stale check"));
            // Billing collects full invoice before customer finishes PayPal approval
            await billing.PayAsync(accountId2, new RecordPaymentInput(252.54m, "Paid at City Office", "cityoffice-paid-00001"), staffActorId, "CityOffice");

            var callsBefore = gateway.CaptureCalls;
            await ExpectFailureAsync(
                () => svc.CaptureBillingOrderAsync(customerActorId, accountId2, created.PayPalOrderId),
                UseCaseFailure.Conflict,
                "Stale invoice must fail capture with Conflict.");
            Ensure(gateway.CaptureCalls == callsBefore, "Stale invoice check must happen BEFORE charging PayPal.");

            var persisted = await db.PayPalCheckoutOrders.AsNoTracking().SingleAsync(x => x.PayPalOrderId == created.PayPalOrderId);
            Ensure(persisted.Status == PayPalCheckoutStatuses.Failed, $"Expected Failed status on stale order, got {persisted.Status}");
        }
    }

    private sealed class FakePasswordService : IPasswordService
    {
        public string Hash(Employee user, string password) => password;
        public bool Verify(Employee user, string password) => user.PasswordHash == password;
    }

    private static void Ensure(bool condition, string message)
    {
        if (!condition) throw new InvalidOperationException($"PayPalCheckoutChecks failed: {message}");
    }

    private static async Task ExpectFailureAsync(Func<Task> action, UseCaseFailure expected, string message)
    {
        try
        {
            await action();
        }
        catch (UseCaseException ex) when (ex.Failure == expected)
        {
            return;
        }
        throw new InvalidOperationException($"PayPalCheckoutChecks failed: {message} (expected {expected}).");
    }
}
