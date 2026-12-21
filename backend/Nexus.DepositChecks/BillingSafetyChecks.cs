using Nexus.Application;
using Nexus.Domain;
using Nexus.Infrastructure.Persistence;

internal static class BillingSafetyChecks
{
    private static void Check(bool ok, string label)
    {
        if (!ok) throw new InvalidOperationException($"FAIL {label}");
        Console.WriteLine($"PASS {label}");
    }

    private static async Task Reject(Func<Task> action, string label, UseCaseFailure expected = UseCaseFailure.Conflict)
    {
        try { await action(); }
        catch (UseCaseException e) when (e.Failure == expected) { Check(true, label); return; }
        throw new InvalidOperationException($"FAIL {label}");
    }

    public static async Task RunAsync(Func<NexusDb> createContext, int actorId, int customerId)
    {
        var start = new DateTime(2031, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        var cycle = new CreateInvoiceInput(PeriodStart: start, PeriodEnd: start.AddMonths(1));
        async Task<string> Account()
        {
            using var db = createContext();
            var plan = new ServicePlan { Name = "Billing safety fixture", Type = "B", Price = 225, Description = "Isolated regression" };
            var request = new ServiceRequest { CustomerId = customerId, Plan = plan, PlanName = plan.Name, Type = "B", CityCode = "101", Address = "Fixture", SnapshotPrice = 225, CreatedById = actorId };
            var order = request.Confirm(actorId);
            order.Assess(true, true, null, "Fixture", actorId);
            order.Deposit!.CollectedAmount = order.Deposit.RequiredAmount;
            order.Activate(actorId);
            db.Orders.Add(order); await db.SaveChangesAsync();
            return order.Connection!.AccountId;
        }
        async Task<BillingView> Bill(string account, CreateInvoiceInput input)
        {
            using var db = createContext(); var s = new EfNexusStore(db);
            return await new BillingService(s, s).CreateAsync(account, input, actorId);
        }
        async Task<BillingView> Pay(string account, RecordPaymentInput? input, string channel = "CityOffice", int? collector = null)
        {
            using var db = createContext(); var s = new EfNexusStore(db);
            return await new BillingService(s, s).PayAsync(account, input, collector ?? actorId, channel);
        }
        RecordPaymentInput Money(decimal? amount, long? invoice = null) => new(amount, "Real test receipt", Guid.NewGuid().ToString(), invoice);

        var account = await Account(); var first = await Bill(account, cycle);
        await Reject(async () => { await Bill(account, cycle); }, "B02.1 same period retry is rejected");
        await Reject(async () => { await Bill(account, cycle with { PeriodStart = start.AddDays(10) }); }, "B02.2 overlapping period is rejected");
        using (var db = createContext())
        {
            var s = new EfNexusStore(db); var unchanged = await new BillingService(s, s).FindAsync(account);
            Check(unchanged.Invoices!.Count == 1 && unchanged.DueAmount == 252.54m && unchanged.Status == "Unpaid", "B02.3 rejected issuance does not roll over debt or add charges");
        }

        // Partial payments are rejected across all channels; full settlement is idempotent.
        await Reject(async () => { await Pay(account, Money(100, first.InvoiceId)); }, "B03.0 partial invoice payment is rejected", UseCaseFailure.InvalidInput);

        var next = await Bill(account, cycle with { PeriodStart = start.AddMonths(1), PeriodEnd = start.AddMonths(2) });
        Check(next.PreviousDueBalance == 252.54m && next.DueAmount == 505.08m, "B02.4 adjacent next period carries unpaid debt exactly once");
        await Reject(async () => { await Pay(account, Money(252.54m, first.InvoiceId)); }, "B03.8 new receipts cannot target the rolled-over invoice");

        var payment = Money(505.08m, next.InvoiceId);
        var paid = await Pay(account, payment); var replay = await Pay(account, payment);
        Check(paid.Status == "Paid" && paid.PaidAmount == 505.08m && replay.PaidAmount == 505.08m && replay.Payments!.Count == 1 && replay.Payments[0].Id == paid.Payments![0].Id,
            "B03.1 retry of full settlement receipt returns the same saved payment");
        Check((await Pay(account, payment with { Amount = 505.080m })).Payments!.Count == 1,
            "B03.1b equivalent decimal representations share the same receipt");
        await Reject(async () => { await Pay(account, payment with { Amount = 505.09m }); }, "B03.2 operation ID cannot change amount");
        await Reject(async () => { await Pay(account, payment with { Note = "Changed note" }); }, "B03.3 operation ID cannot change note");
        await Reject(async () => { await Pay(account, payment, "RetailOutlet"); }, "B03.4 operation ID cannot change channel");
        int secondActor;
        using (var db = createContext())
        {
            var collector = new Employee { Username = $"other.collector.{Guid.NewGuid():N}"[..40], DisplayName = "Other collector", Role = Roles.Billing, PasswordHash = "fixture" };
            db.Employees.Add(collector); await db.SaveChangesAsync(); secondActor = collector.Id;
        }
        await Reject(async () => { await Pay(account, payment, collector: secondActor); }, "B03.4b operation ID cannot change collector");
        await Reject(async () => { await Pay(account, new(1)); }, "B03.5 unkeyed receipts are rejected", UseCaseFailure.InvalidInput);
        var other = await Account(); await Bill(other, cycle);
        await Reject(async () => { await Pay(other, payment); }, "B03.6 operation ID cannot be reused for another account");
        var third = await Bill(account, cycle with { PeriodStart = start.AddMonths(2), PeriodEnd = start.AddMonths(3) });
        var afterNextBill = await Pay(account, payment);
        Check(afterNextBill.PaidAmount == 0 && afterNextBill.DueAmount == 252.54m && afterNextBill.Payments!.Count == 1,
            "B03.7 a successful old receipt can replay after a later invoice without paying the new invoice");
        await Reject(async () => { await Pay(account, payment with { InvoiceId = third.InvoiceId }); }, "B03.7b operation ID cannot be retargeted to a new invoice");
        var full = Money(null, third.InvoiceId);
        await Pay(account, full); var settled = await Pay(account, full);
        Check(settled.Status == "Paid" && settled.Payments!.Count == 2, "B03.9 full settlement retry preserves the original receipt");
        await Reject(async () => { await Pay(account, Money(252.54m, third.InvoiceId)); }, "B03.10 a new receipt on a paid invoice is rejected");

        var lateAccount = await Account(); var lateBill = await Bill(lateAccount, cycle);
        var latePayment = Money(null, lateBill.InvoiceId);
        using (var late = createContext())
        {
            var s = new EfNexusStore(late);
            var interleaved = new GatedBillingStore(s, beforeLatest: async () => { await Pay(lateAccount, latePayment); });
            var result = await new BillingService(s, interleaved).PayAsync(lateAccount, latePayment, actorId);
            Check(result.Status == "Paid" && result.Payments!.Count == 1,
                "B03.10b retry rechecks its operation when settlement commits between lookup and invoice read");
        }

        // Pause both writers after validation but before SaveChanges: this exercises the database
        // concurrency predicate even on an empty account, rather than merely rechecking the list.
        async Task<(bool Success, BillingView? View)> Attempt(Func<Task<BillingView>> work)
        {
            try { return (true, await work()); }
            catch (UseCaseException e) when (e.Failure == UseCaseFailure.Conflict) { return (false, null); }
        }
        var raceAccount = await Account();
        var gate = new SaveGate();
        var issuance = await Task.WhenAll(Enumerable.Range(0, 2).Select(_ => Task.Run(async () =>
        {
            using var db = createContext(); var s = new EfNexusStore(db);
            return await Attempt(() => new BillingService(s, new GatedBillingStore(s, gate)).CreateAsync(raceAccount, cycle, actorId));
        })));
        using (var db = createContext())
        {
            var s = new EfNexusStore(db); var result = await new BillingService(s, s).FindAsync(raceAccount);
            Check(issuance.Count(r => r.Success) == 1 && result.Invoices!.Count == 1 && result.TotalAmount == 252.54m,
                "B02.5 simultaneous first issuance commits one bill and rolls back the losing transaction");
        }
        async Task CheckConcurrentPayment(bool sameOperation)
        {
            var target = await Account(); var invoice = await Bill(target, cycle);
            var same = Money(252.54m, invoice.InvoiceId); var paymentGate = new SaveGate();
            var results = await Task.WhenAll(Enumerable.Range(0, 2).Select(index => Task.Run(async () =>
            {
                using var db = createContext(); var s = new EfNexusStore(db);
                var input = sameOperation || index == 0 ? same : Money(252.54m, invoice.InvoiceId);
                return await Attempt(() => new BillingService(s, new GatedBillingStore(s, paymentGate)).PayAsync(target, input, actorId));
            })));
            using var verify = createContext(); var store = new EfNexusStore(verify);
            var current = await new BillingService(store, store).FindAsync(target);
            Check(results.Count(r => r.Success) == (sameOperation ? 2 : 1) && current.PaidAmount == 252.54m && current.Status == "Paid" && current.Payments!.Count == 1,
                sameOperation ? "B03.11 concurrent identical operations share one saved receipt" : "B03.12 concurrent distinct receipts cannot overwrite each other");
        }
        await CheckConcurrentPayment(true); await CheckConcurrentPayment(false);
    }

    private sealed class SaveGate
    {
        private int arrivals;
        private readonly TaskCompletionSource ready = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public async Task WaitAsync()
        {
            if (Interlocked.Increment(ref arrivals) == 2) ready.TrySetResult();
            await ready.Task.WaitAsync(TimeSpan.FromSeconds(20));
        }
    }

    private sealed class GatedBillingStore(IBillingStore inner, SaveGate? gate = null, Func<Task>? beforeLatest = null) : IBillingStore
    {
        public Task<PaymentTransaction?> FindPaymentByOperationIdAsync(string id) => inner.FindPaymentByOperationIdAsync(id);
        public Task<PaymentTransaction?> FindPaymentWithInvoiceAsync(long paymentId) => inner.FindPaymentWithInvoiceAsync(paymentId);
        public async Task<Invoice?> FindLatestInvoiceAsync(long id)
        {
            if (beforeLatest is not null) await beforeLatest();
            return await inner.FindLatestInvoiceAsync(id);
        }
        public Task<Invoice?> ReadLatestInvoiceAsync(long id) => inner.ReadLatestInvoiceAsync(id);
        public Task<IReadOnlyList<Invoice>> ListInvoicesAsync(long id) => inner.ListInvoicesAsync(id);
        public Task<IReadOnlyList<Invoice>> ListOpenTrackedInvoicesAsync(long id) => inner.ListOpenTrackedInvoicesAsync(id);
        public Task<IReadOnlyList<EquipmentIncident>> ListUnsettledIncidentsForConnectionAsync(long id) => inner.ListUnsettledIncidentsForConnectionAsync(id);
        public Task<IReadOnlyList<ServiceOrder>> ListConnectedOrdersAsync(string? q, string? status, string? city) => inner.ListConnectedOrdersAsync(q, status, city);
        public Task<PagedResult<ServiceOrder>> ListConnectedOrdersPagedAsync(string? q, string? status, string? city, int page, int pageSize) => inner.ListConnectedOrdersPagedAsync(q, status, city, page, pageSize);
        public void Add(Invoice invoice) => inner.Add(invoice);
        public void Add(PaymentTransaction payment) => inner.Add(payment);
        public async Task SaveChangesAsync()
        {
            if (gate is not null) await gate.WaitAsync();
            await inner.SaveChangesAsync();
        }
    }
}
