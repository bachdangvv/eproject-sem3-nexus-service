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
            services.AddDbContext<NexusDb, SqlServerDb>(options =>
                options.UseSqlServer(connection, sqlOptions => sqlOptions.EnableRetryOnFailure()));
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
        services.AddScoped<IOrderWorkflowStore>(provider => provider.GetRequiredService<EfNexusStore>());
        services.AddScoped<INotificationStore>(provider => provider.GetRequiredService<EfNexusStore>());
        services.AddScoped<IPushTokenStore>(provider => provider.GetRequiredService<EfNexusStore>());
        services.AddScoped<IPayPalCheckoutStore>(provider => provider.GetRequiredService<EfNexusStore>());
        services.AddSingleton<INotificationStream, NotificationStreamHub>();
        services.AddScoped<IPasswordHasher<Employee>, PasswordHasher<Employee>>();
        services.AddScoped<IPasswordService, IdentityPasswordService>();
        if (demo)
        {
            services.AddSingleton<IPushNotificationPublisher>(NullPushNotificationPublisher.Instance);
        }
        else
        {
            services.AddSingleton<FirebasePushNotificationPublisher>();
            services.AddSingleton<IPushNotificationPublisher>(provider => provider.GetRequiredService<FirebasePushNotificationPublisher>());
            services.AddHostedService(provider => provider.GetRequiredService<FirebasePushNotificationPublisher>());
        }
        return services;
    }

    /// <summary>Applies pending EF migrations and seeds the initial production admin if configured.</summary>
    public static void InitializeNexusDatabase(this IServiceProvider services, string? initialPassword, bool seedDemoData = false)
    {
        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NexusDb>();
        db.Database.Migrate();
        if (seedDemoData)
        {
            NexusDb.SeedDemo(db, true);
        }
        db.InitializeLegacyDeposits();
        db.InitializeLegacyAdvances();
        var legacyEmployees = db.Employees.Where(e => e.SecurityStamp == "").ToList();
        if (legacyEmployees.Count > 0)
        {
            foreach (var employee in legacyEmployees)
                employee.SecurityStamp = Guid.NewGuid().ToString("N");
            db.SaveChanges();
        }
        // Normalize whitespace/casing on legacy CustomerType values and backfill legacy CUS-000001 to Individual.
        var customersToClean = db.Customers
            .Where(c =>
                (c.Id == 1 && c.CustomerType == null) ||
                (c.CustomerType != null &&
                 c.CustomerType != CustomerTypes.Individual &&
                 c.CustomerType != CustomerTypes.Corporate &&
                 c.CustomerType != CustomerTypes.Enterprise &&
                 c.CustomerType != CustomerTypes.Government))
            .ToList();
        if (customersToClean.Count > 0)
        {
            var customerChanged = false;
            var pendingIndividualPhones = new HashSet<string>(StringComparer.Ordinal);
            foreach (var customer in customersToClean)
            {
                if (customer.CustomerType is null) continue;
                var trimmed = customer.CustomerType.Trim();
                var canonical = trimmed.Length == 0
                    ? null
                    : CustomerTypes.TryCanonicalize(trimmed) ?? trimmed;
                if (canonical == customer.CustomerType) continue;

                if (canonical == CustomerTypes.Individual)
                {
                    var phoneTaken = pendingIndividualPhones.Contains(customer.Phone) ||
                        db.Customers.Any(other =>
                            other.Id != customer.Id &&
                            other.Phone == customer.Phone &&
                            other.CustomerType != null &&
                            other.CustomerType.ToUpper() == "INDIVIDUAL");
                    if (phoneTaken) continue;
                    pendingIndividualPhones.Add(customer.Phone);
                }

                customer.CustomerType = canonical;
                customerChanged = true;
            }

            var firstCustomer = customersToClean.FirstOrDefault(c => c.Id == 1);
            if (firstCustomer is not null && firstCustomer.CustomerType is null)
            {
                var phoneTaken = pendingIndividualPhones.Contains(firstCustomer.Phone) ||
                    db.Customers.Any(other =>
                        other.Id != firstCustomer.Id &&
                        other.Phone == firstCustomer.Phone &&
                        other.CustomerType != null &&
                        other.CustomerType.ToUpper() == "INDIVIDUAL");
                if (!phoneTaken)
                {
                    firstCustomer.CustomerType = CustomerTypes.Individual;
                    customerChanged = true;
                }
            }

            if (customerChanged)
                db.SaveChanges();
        }
        var hasNonDemoAdmin = db.Employees.Any(e => e.Role == Roles.Admin && (!seedDemoData || e.Username != "admin.demo"));
        if (string.IsNullOrEmpty(initialPassword) || hasNonDemoAdmin || db.Employees.Any(e => e.Username == "admin")) return;

        if (initialPassword.Length is < 12 or > 128)
            throw new InvalidOperationException("NexusBootstrapPassword must be 12 to 128 characters.");
        var admin = new Employee { Username = "admin", DisplayName = "Administrator", Role = Roles.Admin, PasswordHash = "" };
        admin.PasswordHash = scope.ServiceProvider.GetRequiredService<IPasswordService>().Hash(admin, initialPassword);
        db.Employees.Add(admin);
        db.SaveChanges();
    }
}

internal sealed class IdentityPasswordService(IPasswordHasher<Employee> hasher) : IPasswordService
{
    public string Hash(Employee employee, string password) => hasher.HashPassword(employee, password);

    public bool Verify(Employee employee, string password) =>
        hasher.VerifyHashedPassword(employee, employee.PasswordHash, password) != PasswordVerificationResult.Failed;
}
