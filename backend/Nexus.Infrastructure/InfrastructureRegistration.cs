using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Nexus.Application;
using Nexus.Domain;
using Nexus.Infrastructure.Persistence;

namespace Nexus.Infrastructure;

/// <summary>Registers EF Core persistence, stores, and Identity password hashing services.</summary>
public static class InfrastructureRegistration
{
    /// <summary>Configures SQLite demo or SQL Server database context and application store bindings.</summary>
    public static IServiceCollection AddNexusInfrastructure(this IServiceCollection services, bool demo, string connection)
    {
        // Demo mode uses SQLite with deterministic seeding; production uses SQL Server.
        if (demo)
        {
            services.AddDbContext<NexusDb, DemoDb>(options =>
                options.UseSqlite(connection).UseSeeding(NexusDb.SeedDemo));
        }
        else
        {
            services.AddDbContext<NexusDb, SqlServerDb>(options => options.UseSqlServer(connection));
        }

        services.AddScoped<EfNexusStore>();
        services.AddScoped<ICatalogStore>(provider => provider.GetRequiredService<EfNexusStore>());
        services.AddScoped<IOperationsStore>(provider => provider.GetRequiredService<EfNexusStore>());
        services.AddScoped<IBillingStore>(provider => provider.GetRequiredService<EfNexusStore>());
        services.AddScoped<IStaffStore>(provider => provider.GetRequiredService<EfNexusStore>());
        services.AddScoped<IInventoryStore>(provider => provider.GetRequiredService<EfNexusStore>());
        services.AddScoped<ICustomerPortalStore>(provider => provider.GetRequiredService<EfNexusStore>());
        services.AddScoped<IDepositStore>(provider => provider.GetRequiredService<EfNexusStore>());
        services.AddScoped<IAdvanceStore>(provider => provider.GetRequiredService<EfNexusStore>());
        services.AddScoped<IWorkflowStore>(provider => provider.GetRequiredService<EfNexusStore>());
        services.AddScoped<IPasswordHasher<Employee>, PasswordHasher<Employee>>();
        services.AddScoped<IPasswordService, IdentityPasswordService>();
        return services;
    }

    /// <summary>Applies pending EF migrations and seeds the initial production admin if configured.</summary>
    public static void InitializeNexusDatabase(this IServiceProvider services, string? initialPassword)
    {
        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NexusDb>();
        db.Database.Migrate();
        db.InitializeLegacyDeposits();
        db.InitializeLegacyAdvances();
        if (db.Employees.Any(e => e.Username == "retail.demo") && !db.Employees.Any(e => e.Username == "techlead.demo"))
        {
            var techLead = new Employee
            {
                Username = "techlead.demo",
                DisplayName = "TechLead Demo",
                Role = Roles.TechLead,
                PasswordHash = "",
                Active = true
            };
            techLead.PasswordHash = scope.ServiceProvider.GetRequiredService<IPasswordService>().Hash(techLead, "Nexus-Demo-2026!");
            db.Employees.Add(techLead);
            db.SaveChanges();
        }
        BackfillInitialWorkflowInvoices(db);
        if (string.IsNullOrEmpty(initialPassword) || db.Employees.Any()) return;

        if (initialPassword.Length is < 12 or > 128)
            throw new InvalidOperationException("NexusBootstrapPassword must be 12 to 128 characters.");
        var admin = new Employee { Username = "admin", DisplayName = "Administrator", Role = Roles.Admin, PasswordHash = "" };
        admin.PasswordHash = scope.ServiceProvider.GetRequiredService<IPasswordService>().Hash(admin, initialPassword);
        db.Employees.Add(admin);
        db.SaveChanges();
    }

    private static void BackfillInitialWorkflowInvoices(NexusDb db)
    {
        var ordersToBackfill = db.Orders
            .Include(o => o.Request).ThenInclude(r => r.Plan)
            .Include(o => o.Connection).ThenInclude(c => c!.Invoices)
            .Where(o => o.Status == OrderStatus.Connected
                && o.Connection != null
                && !o.Connection.Invoices.Any()
                && (o.UpfrontPaid || (o.SurchargeTotalAmount > 0m && o.SurchargePaid)))
            .ToList();

        if (ordersToBackfill.Count == 0) return;

        var shopByEmployeeId = db.Employees.AsNoTracking()
            .Select(e => new { e.Id, e.RetailShopId })
            .ToDictionary(e => e.Id, e => e.RetailShopId);
        var fallbackActorId = db.Employees.AsNoTracking()
            .OrderBy(e => e.Id)
            .Select(e => e.Id)
            .FirstOrDefault();

        var existingOpIds = db.Payments.AsNoTracking()
            .Where(p => p.OperationId != null && (p.OperationId.StartsWith("WF-UPF-") || p.OperationId.StartsWith("WF-SUR-")))
            .Select(p => p.OperationId!)
            .ToHashSet(StringComparer.Ordinal);

        var now = DateTime.UtcNow;
        var created = false;
        foreach (var order in ordersToBackfill)
        {
            var conn = order.Connection!;
            var rentalAmount = order.UpfrontPaid ? order.UpfrontRentalAmount : 0m;
            var equipmentFee = (order.SurchargeTotalAmount > 0m && order.SurchargePaid) ? order.SurchargeSubtotal : 0m;
            var subtotal = Math.Round(rentalAmount + equipmentFee, 2);
            var upfrontTax = order.UpfrontPaid ? order.UpfrontTaxAmount : 0m;
            var surchargeTax = (order.SurchargeTotalAmount > 0m && order.SurchargePaid) ? order.SurchargeTaxAmount : 0m;
            var taxAmount = Math.Round(upfrontTax + surchargeTax, 2);
            var totalAmount = Math.Round(subtotal + taxAmount, 2);
            if (totalAmount <= 0m) continue;

            var start = DateTime.SpecifyKind(conn.ActivatedAt, DateTimeKind.Utc);
            var validityMonths = order.Request.SnapshotValidityMonths > 0
                ? order.Request.SnapshotValidityMonths
                : Math.Max(1, order.Request.Plan?.ValidityMonths ?? 1);
            var end = start.AddMonths(validityMonths);
            var dueDate = end.AddDays(15);
            var paidAt = order.SurchargePaidAt ?? order.UpfrontPaidAt ?? now;
            var paidById = order.SurchargePaidById ?? order.UpfrontPaidById ?? fallbackActorId;
            if (paidById <= 0) continue;

            var invoice = new Invoice
            {
                ConnectionId = conn.Id,
                InvoiceNumber = $"INV-{conn.AccountId}-{now:yyyyMMddHHmmssfff}-INIT",
                BillingPeriodStart = start,
                BillingPeriodEnd = end,
                DueDate = dueDate,
                RentalAmount = rentalAmount,
                EquipmentFee = equipmentFee,
                Subtotal = subtotal,
                TaxRate = FinancialConstants.ServiceTaxRate,
                TaxAmount = taxAmount,
                TotalAmount = totalAmount,
                PaidAmount = totalAmount,
                DueAmount = 0m,
                Status = "Paid",
                CreatedAt = now,
                CreatedById = paidById,
                PaidAt = paidAt,
                PaidById = paidById
            };

            var upfrontGross = Math.Round(order.UpfrontRentalAmount + order.UpfrontTaxAmount, 2);
            var upfrontOpId = $"WF-UPF-{order.Code}";
            if (order.UpfrontPaid && upfrontGross > 0m && !existingOpIds.Contains(upfrontOpId))
            {
                var upfrontActorId = order.UpfrontPaidById ?? paidById;
                shopByEmployeeId.TryGetValue(upfrontActorId, out var retailShopId);
                invoice.Payments.Add(new PaymentTransaction
                {
                    Amount = upfrontGross,
                    PaidAt = order.UpfrontPaidAt ?? now,
                    PaidById = upfrontActorId,
                    RetailShopId = retailShopId,
                    Channel = "RetailOutlet",
                    Method = string.IsNullOrWhiteSpace(order.UpfrontPaymentMethod) ? "Cash" : order.UpfrontPaymentMethod,
                    Reference = string.IsNullOrWhiteSpace(order.UpfrontPaymentReference) ? $"UPFRONT-{order.Code}" : order.UpfrontPaymentReference,
                    OperationId = upfrontOpId,
                    Note = $"Upfront plan rental (${order.UpfrontRentalAmount:F2}) + 12.24% tax (${order.UpfrontTaxAmount:F2}) collected at Retail."
                });
                existingOpIds.Add(upfrontOpId);
            }

            var surchargeOpId = $"WF-SUR-{order.Code}";
            if (order.SurchargeTotalAmount > 0m && order.SurchargePaid && !existingOpIds.Contains(surchargeOpId))
            {
                var surchargeActorId = order.SurchargePaidById ?? paidById;
                shopByEmployeeId.TryGetValue(surchargeActorId, out var retailShopId);
                invoice.Payments.Add(new PaymentTransaction
                {
                    Amount = order.SurchargeTotalAmount,
                    PaidAt = order.SurchargePaidAt ?? now,
                    PaidById = surchargeActorId,
                    RetailShopId = retailShopId,
                    Channel = "CityOffice",
                    Method = string.IsNullOrWhiteSpace(order.SurchargePaymentMethod) ? "Cash" : order.SurchargePaymentMethod,
                    Reference = string.IsNullOrWhiteSpace(order.SurchargePaymentReference) ? $"SUR-{order.Code}" : order.SurchargePaymentReference,
                    OperationId = surchargeOpId,
                    Note = $"Post-survey cable/material surcharge (${order.SurchargeSubtotal:F2}) + 12.24% tax (${order.SurchargeTaxAmount:F2}) collected at Billing."
                });
                existingOpIds.Add(surchargeOpId);
            }

            conn.BillingVersion++;
            db.Invoices.Add(invoice);
            created = true;
        }

        if (created) db.SaveChanges();
    }
}

internal sealed class IdentityPasswordService(IPasswordHasher<Employee> hasher) : IPasswordService
{
    public string Hash(Employee employee, string password) => hasher.HashPassword(employee, password);

    public bool Verify(Employee employee, string password) =>
        hasher.VerifyHashedPassword(employee, employee.PasswordHash, password) != PasswordVerificationResult.Failed;
}
