using Microsoft.EntityFrameworkCore;
using Nexus.Application;
using Nexus.Domain;

namespace Nexus.Infrastructure.Persistence;

public abstract partial class NexusDb
{
    public DbSet<RoleNotification> RoleNotifications => Set<RoleNotification>();
    public DbSet<RoleNotificationRead> RoleNotificationReads => Set<RoleNotificationRead>();

    /// <summary>Configures role-scoped notifications and per-user read receipts for SQLite and SQL Server.</summary>
    private static void ConfigureNotifications(ModelBuilder model)
    {
        model.Entity<RoleNotification>(n =>
        {
            n.HasKey(x => x.Id);
            n.Property(x => x.TargetRole).HasMaxLength(30).IsRequired();
            n.Property(x => x.Title).HasMaxLength(140).IsRequired();
            n.Property(x => x.Body).HasMaxLength(500).IsRequired();
            n.Property(x => x.Route).HasMaxLength(200);
            n.Property(x => x.OrderCode).HasMaxLength(30);
            n.HasIndex(x => new { x.TargetRole, x.TargetCustomerId, x.Id });
            n.HasOne(x => x.TargetCustomer).WithMany()
                .HasForeignKey(x => x.TargetCustomerId).OnDelete(DeleteBehavior.Restrict);
            n.ToTable(table => table.HasCheckConstraint(
                "CK_RoleNotifications_CustomerScope",
                "(TargetRole = 'Customer' AND TargetCustomerId IS NOT NULL) OR (TargetRole <> 'Customer' AND TargetCustomerId IS NULL)"));
        });

        model.Entity<RoleNotificationRead>(r =>
        {
            r.HasKey(x => new { x.NotificationId, x.EmployeeId });
            r.HasIndex(x => x.EmployeeId);
            r.HasOne(x => x.Notification).WithMany()
                .HasForeignKey(x => x.NotificationId).OnDelete(DeleteBehavior.Cascade);
            r.HasOne(x => x.Employee).WithMany()
                .HasForeignKey(x => x.EmployeeId).OnDelete(DeleteBehavior.Restrict);
        });
    }
}

public sealed partial class EfNexusStore : INotificationStore
{
    private IQueryable<RoleNotification> ScopedNotifications(string targetRole, int? targetCustomerId) =>
        string.Equals(targetRole, Roles.Customer, StringComparison.Ordinal)
            ? db.RoleNotifications.AsNoTracking()
                .Where(n => n.TargetRole == Roles.Customer && n.TargetCustomerId == targetCustomerId)
            : db.RoleNotifications.AsNoTracking()
                .Where(n => n.TargetRole == targetRole && n.TargetCustomerId == null);

    public async Task<NotificationFeedView> ListForActorAsync(
        int actorId,
        string targetRole,
        int? targetCustomerId,
        int limit,
        CancellationToken cancellationToken = default)
    {
        var scoped = ScopedNotifications(targetRole, targetCustomerId);
        var items = await scoped
            .OrderByDescending(n => n.Id)
            .Take(limit)
            .ToListAsync(cancellationToken);

        var unreadCount = await scoped.CountAsync(
            n => !db.RoleNotificationReads.Any(r => r.NotificationId == n.Id && r.EmployeeId == actorId),
            cancellationToken);

        if (items.Count == 0)
            return new NotificationFeedView([], unreadCount);

        var ids = items.Select(n => n.Id).ToArray();
        var readIds = await db.RoleNotificationReads.AsNoTracking()
            .Where(r => r.EmployeeId == actorId && ids.Contains(r.NotificationId))
            .Select(r => r.NotificationId)
            .ToListAsync(cancellationToken);
        var readSet = readIds.ToHashSet();

        var views = items
            .Select(n => NotificationService.ToView(n, readSet.Contains(n.Id)))
            .ToArray();

        return new NotificationFeedView(views, unreadCount);
    }

    public async Task<bool> MarkReadAsync(
        long notificationId,
        int actorId,
        string targetRole,
        int? targetCustomerId,
        CancellationToken cancellationToken = default)
    {
        var exists = await ScopedNotifications(targetRole, targetCustomerId)
            .AnyAsync(n => n.Id == notificationId, cancellationToken);
        if (!exists)
            return false;

        var alreadyRead = await db.RoleNotificationReads.AsNoTracking()
            .AnyAsync(r => r.NotificationId == notificationId && r.EmployeeId == actorId, cancellationToken);
        if (alreadyRead)
            return true;

        var entry = new RoleNotificationRead
        {
            NotificationId = notificationId,
            EmployeeId = actorId,
            ReadAt = DateTime.UtcNow
        };
        db.RoleNotificationReads.Add(entry);
        try
        {
            await db.SaveChangesAsync(cancellationToken);
            return true;
        }
        catch (DbUpdateException)
        {
            db.Entry(entry).State = EntityState.Detached;
            return await db.RoleNotificationReads.AsNoTracking()
                .AnyAsync(r => r.NotificationId == notificationId && r.EmployeeId == actorId, cancellationToken);
        }
    }

    public async Task<int> MarkAllReadAsync(
        int actorId,
        string targetRole,
        int? targetCustomerId,
        CancellationToken cancellationToken = default)
    {
        const int maxAttempts = 3;
        for (var attempt = 1; attempt <= maxAttempts; attempt++)
        {
            var unreadIds = await ScopedNotifications(targetRole, targetCustomerId)
                .Where(n => !db.RoleNotificationReads.Any(r => r.NotificationId == n.Id && r.EmployeeId == actorId))
                .Select(n => n.Id)
                .ToListAsync(cancellationToken);

            if (unreadIds.Count == 0)
                return 0;

            var now = DateTime.UtcNow;
            var entries = unreadIds.Select(id => new RoleNotificationRead
            {
                NotificationId = id,
                EmployeeId = actorId,
                ReadAt = now
            }).ToList();

            db.RoleNotificationReads.AddRange(entries);
            try
            {
                await db.SaveChangesAsync(cancellationToken);
                return entries.Count;
            }
            catch (DbUpdateException)
            {
                foreach (var entry in entries)
                    db.Entry(entry).State = EntityState.Detached;

                if (attempt == maxAttempts)
                {
                    var stillUnread = await ScopedNotifications(targetRole, targetCustomerId)
                        .AnyAsync(n => !db.RoleNotificationReads.Any(r => r.NotificationId == n.Id && r.EmployeeId == actorId), cancellationToken);
                    if (!stillUnread)
                        return 0;
                    throw;
                }
            }
        }

        return 0;
    }

    public async Task<IReadOnlyList<RoleNotification>> AddNotificationsAsync(
        IReadOnlyList<RoleNotification> notifications,
        CancellationToken cancellationToken = default)
    {
        if (notifications.Count == 0)
            return notifications;

        db.RoleNotifications.AddRange(notifications);
        try
        {
            await db.SaveChangesAsync(cancellationToken);
            return notifications;
        }
        catch
        {
            foreach (var notification in notifications)
                db.Entry(notification).State = EntityState.Detached;
            throw;
        }
    }
}
