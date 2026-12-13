using Microsoft.EntityFrameworkCore;
using Nexus.Application;
using Nexus.Domain;

namespace Nexus.Infrastructure.Persistence;

public abstract partial class NexusDb
{
    public DbSet<UserDeviceToken> UserDeviceTokens => Set<UserDeviceToken>();

    /// <summary>Configures authenticated per-device push token storage for SQLite and SQL Server.</summary>
    private static void ConfigurePushTokens(ModelBuilder model)
    {
        model.Entity<UserDeviceToken>(t =>
        {
            t.HasKey(x => x.Id);
            t.Property(x => x.Token).HasMaxLength(512).IsRequired();
            t.Property(x => x.Platform).HasMaxLength(32).IsRequired();
            t.HasIndex(x => x.Token)
                .HasDatabaseName("IX_UserDeviceTokens_Token")
                .IsUnique();
            t.HasIndex(x => x.EmployeeId);
            t.HasIndex(x => x.CustomerId);
            t.HasOne(x => x.Employee).WithMany()
                .HasForeignKey(x => x.EmployeeId).OnDelete(DeleteBehavior.Restrict);
            t.HasOne(x => x.Customer).WithMany()
                .HasForeignKey(x => x.CustomerId).OnDelete(DeleteBehavior.Restrict);
        });
    }
}

public sealed partial class EfNexusStore : IPushTokenStore
{
    private const int MaxPushTokensPerEmployee = 10;

    public async Task UpsertTokenAsync(
        int employeeId,
        int? customerId,
        string token,
        string platform,
        CancellationToken cancellationToken = default)
    {
        var trimmedToken = token.Trim();
        var normalizedPlatform = platform.Trim().ToLowerInvariant();
        var now = DateTime.UtcNow;

        const int maxAttempts = 3;
        for (var attempt = 1; attempt <= maxAttempts; attempt++)
        {
            var existing = await db.UserDeviceTokens
                .SingleOrDefaultAsync(t => t.Token == trimmedToken, cancellationToken);

            UserDeviceToken tracked;
            if (existing is not null)
            {
                existing.EmployeeId = employeeId;
                existing.CustomerId = customerId;
                existing.Platform = normalizedPlatform;
                existing.UpdatedAt = now;
                tracked = existing;
            }
            else
            {
                tracked = new UserDeviceToken
                {
                    EmployeeId = employeeId,
                    CustomerId = customerId,
                    Token = trimmedToken,
                    Platform = normalizedPlatform,
                    CreatedAt = now,
                    UpdatedAt = now
                };
                db.UserDeviceTokens.Add(tracked);
            }

            try
            {
                await db.SaveChangesAsync(cancellationToken);
                break;
            }
            catch (DbUpdateException) when (attempt < maxAttempts)
            {
                db.Entry(tracked).State = EntityState.Detached;
            }
        }

        var employeeTokens = await db.UserDeviceTokens
            .Where(t => t.EmployeeId == employeeId)
            .OrderByDescending(t => t.UpdatedAt)
            .ThenByDescending(t => t.Id)
            .ToListAsync(cancellationToken);

        if (employeeTokens.Count > MaxPushTokensPerEmployee)
        {
            var overflow = employeeTokens
                .Where(t => !string.Equals(t.Token, trimmedToken, StringComparison.Ordinal))
                .Skip(MaxPushTokensPerEmployee - 1)
                .ToList();
            if (overflow.Count > 0)
            {
                db.UserDeviceTokens.RemoveRange(overflow);
                try
                {
                    await db.SaveChangesAsync(cancellationToken);
                }
                catch (DbUpdateConcurrencyException)
                {
                    foreach (var row in overflow)
                        db.Entry(row).State = EntityState.Detached;
                }
            }
        }
    }

    public async Task RemoveTokenAsync(
        int employeeId,
        string token,
        CancellationToken cancellationToken = default)
    {
        var trimmedToken = token.Trim();
        if (string.IsNullOrEmpty(trimmedToken))
            return;

        var rows = await db.UserDeviceTokens
            .Where(t => t.Token == trimmedToken && t.EmployeeId == employeeId)
            .ToListAsync(cancellationToken);
        if (rows.Count == 0)
            return;

        db.UserDeviceTokens.RemoveRange(rows);
        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateConcurrencyException)
        {
            foreach (var row in rows)
                db.Entry(row).State = EntityState.Detached;
        }
    }

    public async Task RemoveAllTokensForEmployeeAsync(
        int employeeId,
        CancellationToken cancellationToken = default)
    {
        if (employeeId <= 0)
            return;

        var rows = await db.UserDeviceTokens
            .Where(t => t.EmployeeId == employeeId)
            .ToListAsync(cancellationToken);
        if (rows.Count == 0)
            return;

        db.UserDeviceTokens.RemoveRange(rows);
        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateConcurrencyException)
        {
            foreach (var row in rows)
                db.Entry(row).State = EntityState.Detached;
        }
    }

    public async Task RemoveTokensAsync(
        IReadOnlyCollection<string> tokens,
        CancellationToken cancellationToken = default)
    {
        if (tokens.Count == 0)
            return;

        var normalized = tokens
            .Where(t => !string.IsNullOrWhiteSpace(t))
            .Select(t => t.Trim())
            .Distinct(StringComparer.Ordinal)
            .ToArray();
        if (normalized.Length == 0)
            return;

        var rows = await db.UserDeviceTokens
            .Where(t => normalized.Contains(t.Token))
            .ToListAsync(cancellationToken);
        if (rows.Count == 0)
            return;

        db.UserDeviceTokens.RemoveRange(rows);
        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateConcurrencyException)
        {
            foreach (var row in rows)
                db.Entry(row).State = EntityState.Detached;
        }
    }

    public async Task<IReadOnlyList<string>> ListCustomerTokensAsync(
        int customerId,
        CancellationToken cancellationToken = default)
    {
        if (customerId <= 0)
            return [];

        return await db.UserDeviceTokens.AsNoTracking()
            .Where(t =>
                t.CustomerId == customerId &&
                t.Employee.Active &&
                t.Employee.Role == Roles.Customer &&
                t.Employee.CustomerId == customerId)
            .OrderByDescending(t => t.UpdatedAt)
            .ThenByDescending(t => t.Id)
            .Select(t => t.Token)
            .ToListAsync(cancellationToken);
    }
}
