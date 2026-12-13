using System.Collections.Concurrent;
using System.Diagnostics;
using System.Threading.Channels;
using Nexus.Domain;

namespace Nexus.Application;

public sealed record NotificationView(
    long Id,
    string Role,
    string Title,
    string Body,
    DateTime CreatedAt,
    bool IsRead,
    string? Route = null,
    string? OrderCode = null);

public sealed record NotificationFeedView(
    IReadOnlyList<NotificationView> Items,
    int UnreadCount);

public sealed record NotificationDraft(
    string TargetRole,
    int? TargetCustomerId,
    string Title,
    string Body,
    string? Route = null,
    string? OrderCode = null);

/// <summary>Persistence port for role-scoped notifications and per-user read receipts.</summary>
public interface INotificationStore
{
    Task<NotificationFeedView> ListForActorAsync(
        int actorId,
        string targetRole,
        int? targetCustomerId,
        int limit,
        CancellationToken cancellationToken = default);

    Task<bool> MarkReadAsync(
        long notificationId,
        int actorId,
        string targetRole,
        int? targetCustomerId,
        CancellationToken cancellationToken = default);

    Task<int> MarkAllReadAsync(
        int actorId,
        string targetRole,
        int? targetCustomerId,
        CancellationToken cancellationToken = default);

    Task<IReadOnlyList<RoleNotification>> AddNotificationsAsync(
        IReadOnlyList<RoleNotification> notifications,
        CancellationToken cancellationToken = default);
}

public interface INotificationSubscription : IAsyncDisposable
{
    ChannelReader<NotificationView> Reader { get; }
}

/// <summary>In-memory real-time fan-out hub routing notifications to active SSE subscribers by role/customer.</summary>
public interface INotificationStream
{
    INotificationSubscription Subscribe(string role, int? customerId, int actorId = 0);
    void Publish(NotificationView notification, int? targetCustomerId);
    void DisconnectActor(int actorId);
}

public sealed class NotificationStreamHub : INotificationStream
{
    private const int ChannelCapacity = 64;
    private const int MaxSubscriptionsPerActor = 8;
    private readonly ConcurrentDictionary<Guid, Subscription> _subscriptions = new();
    private long _nextSequence;

    public INotificationSubscription Subscribe(string role, int? customerId, int actorId = 0)
    {
        var normalizedCustomerId = string.Equals(role, Roles.Customer, StringComparison.Ordinal)
            ? customerId
            : null;
        var seq = Interlocked.Increment(ref _nextSequence);
        var sub = new Subscription(this, Guid.NewGuid(), actorId, seq, role, normalizedCustomerId);
        _subscriptions[sub.Id] = sub;

        if (actorId > 0)
        {
            EnforceActorLimit(actorId);
        }

        return sub;
    }

    public void DisconnectActor(int actorId)
    {
        if (actorId <= 0)
            return;

        foreach (var sub in _subscriptions.Values)
        {
            if (sub.ActorId == actorId)
            {
                sub.Close();
            }
        }
    }

    private void EnforceActorLimit(int actorId)
    {
        var actorSubs = _subscriptions.Values
            .Where(s => s.ActorId == actorId)
            .OrderBy(s => s.Sequence)
            .ToList();

        var overflow = actorSubs.Count - MaxSubscriptionsPerActor;
        for (var i = 0; i < overflow; i++)
        {
            actorSubs[i].Close();
        }
    }

    public void Publish(NotificationView notification, int? targetCustomerId)
    {
        foreach (var sub in _subscriptions.Values)
        {
            if (!string.Equals(sub.Role, notification.Role, StringComparison.Ordinal))
                continue;

            if (string.Equals(notification.Role, Roles.Customer, StringComparison.Ordinal))
            {
                if (!targetCustomerId.HasValue || sub.CustomerId != targetCustomerId.Value)
                    continue;
            }

            sub.TryWrite(notification);
        }
    }

    private void Remove(Guid id) => _subscriptions.TryRemove(id, out _);

    private sealed class Subscription(NotificationStreamHub hub, Guid id, int actorId, long sequence, string role, int? customerId)
        : INotificationSubscription
    {
        private readonly Channel<NotificationView> _channel = Channel.CreateBounded<NotificationView>(
            new BoundedChannelOptions(ChannelCapacity)
            {
                FullMode = BoundedChannelFullMode.DropOldest,
                SingleReader = true,
                SingleWriter = false
            });

        private int _disposed;

        public Guid Id { get; } = id;
        public int ActorId { get; } = actorId;
        public long Sequence { get; } = sequence;
        public string Role { get; } = role;
        public int? CustomerId { get; } = customerId;
        public ChannelReader<NotificationView> Reader => _channel.Reader;

        public void TryWrite(NotificationView item)
        {
            if (Volatile.Read(ref _disposed) == 0)
            {
                _channel.Writer.TryWrite(item);
            }
        }

        public void Close()
        {
            if (Interlocked.Exchange(ref _disposed, 1) == 0)
            {
                hub.Remove(Id);
                _channel.Writer.TryComplete();
            }
        }

        public ValueTask DisposeAsync()
        {
            Close();
            return ValueTask.CompletedTask;
        }
    }
}

/// <summary>Application service managing role-scoped notification feeds, read tracking, and real-time dispatch.</summary>
public sealed class NotificationService(
    INotificationStore store,
    INotificationStream stream,
    IPushNotificationPublisher? push = null)
{
    private static readonly HashSet<string> ValidRoles = new(Roles.All, StringComparer.Ordinal);
    private readonly IPushNotificationPublisher _push = push ?? NullPushNotificationPublisher.Instance;

    public Task<NotificationFeedView> ListAsync(
        int actorId,
        string role,
        int? customerId,
        int limit = 50,
        CancellationToken cancellationToken = default)
    {
        var (normalizedRole, scopedCustomerId) = NormalizeScope(role, customerId);
        var clampedLimit = Math.Clamp(limit, 1, 100);
        return store.ListForActorAsync(actorId, normalizedRole, scopedCustomerId, clampedLimit, cancellationToken);
    }

    public async Task MarkReadAsync(
        long notificationId,
        int actorId,
        string role,
        int? customerId,
        CancellationToken cancellationToken = default)
    {
        if (notificationId <= 0)
            throw new UseCaseException(UseCaseFailure.NotFound, "Notification not found.");

        var (normalizedRole, scopedCustomerId) = NormalizeScope(role, customerId);
        var updated = await store.MarkReadAsync(notificationId, actorId, normalizedRole, scopedCustomerId, cancellationToken);
        if (!updated)
            throw new UseCaseException(UseCaseFailure.NotFound, "Notification not found.");
    }

    public Task<int> MarkAllReadAsync(
        int actorId,
        string role,
        int? customerId,
        CancellationToken cancellationToken = default)
    {
        var (normalizedRole, scopedCustomerId) = NormalizeScope(role, customerId);
        return store.MarkAllReadAsync(actorId, normalizedRole, scopedCustomerId, cancellationToken);
    }

    public Task NotifyRoleAsync(
        string targetRole,
        string title,
        string body,
        string? route = null,
        string? orderCode = null)
    {
        if (string.Equals(targetRole, Roles.Customer, StringComparison.Ordinal))
        {
            Trace.TraceWarning("Skipping NotifyRoleAsync for Customer role without TargetCustomerId.");
            return Task.CompletedTask;
        }
        return NotifyManyAsync([new NotificationDraft(targetRole, null, title, body, route, orderCode)]);
    }

    public Task NotifyCustomerAsync(
        int customerId,
        string title,
        string body,
        string? route = null,
        string? orderCode = null)
    {
        if (customerId <= 0)
            return Task.CompletedTask;
        return NotifyManyAsync([new NotificationDraft(Roles.Customer, customerId, title, body, route, orderCode)]);
    }

    public async Task NotifyManyAsync(IEnumerable<NotificationDraft> drafts)
    {
        var now = DateTime.UtcNow;
        var entities = new List<RoleNotification>();

        foreach (var draft in drafts)
        {
            var role = draft.TargetRole?.Trim() ?? "";
            if (!ValidRoles.Contains(role))
                continue;

            var isCustomer = string.Equals(role, Roles.Customer, StringComparison.Ordinal);
            if (isCustomer && (!draft.TargetCustomerId.HasValue || draft.TargetCustomerId.Value <= 0))
                continue;
            if (!isCustomer && draft.TargetCustomerId.HasValue)
                continue;

            var title = TextGuard.Truncate(draft.Title?.Trim(), 140);
            var body = TextGuard.Truncate(draft.Body?.Trim(), 500);
            if (string.IsNullOrWhiteSpace(title) || string.IsNullOrWhiteSpace(body))
                continue;

            var sanitizedRoute = SanitizeInternalRoute(draft.Route);
            var sanitizedCode = string.IsNullOrWhiteSpace(draft.OrderCode)
                ? null
                : TextGuard.Truncate(draft.OrderCode.Trim(), 30);

            entities.Add(new RoleNotification
            {
                TargetRole = role,
                TargetCustomerId = isCustomer ? draft.TargetCustomerId : null,
                Title = title,
                Body = body,
                Route = sanitizedRoute,
                OrderCode = sanitizedCode,
                CreatedAt = now
            });
        }

        if (entities.Count == 0)
            return;

        try
        {
            var saved = await store.AddNotificationsAsync(entities);
            foreach (var item in saved)
            {
                stream.Publish(ToView(item, isRead: false), item.TargetCustomerId);
            }

            foreach (var item in saved)
            {
                if (!string.Equals(item.TargetRole, Roles.Customer, StringComparison.Ordinal) ||
                    !item.TargetCustomerId.HasValue)
                    continue;

                var data = new Dictionary<string, string>(StringComparer.Ordinal)
                {
                    ["route"] = MapCustomerMobileRoute(item.Route)
                };
                if (!string.IsNullOrWhiteSpace(item.OrderCode))
                {
                    data["orderCode"] = item.OrderCode;
                }

                try
                {
                    await _push.NotifyCustomerAsync(item.TargetCustomerId.Value, item.Title, item.Body, data);
                }
                catch (Exception ex)
                {
                    Trace.TraceWarning($"Customer push dispatch failed: {ex.Message}");
                }
            }
        }
        catch (Exception ex)
        {
            // Notifications must never abort an already-committed business transaction.
            Trace.TraceWarning($"Notification dispatch failed: {ex.Message}");
        }
    }

    public static NotificationView ToView(RoleNotification notification, bool isRead) =>
        new(
            notification.Id,
            notification.TargetRole,
            notification.Title,
            notification.Body,
            DateTime.SpecifyKind(notification.CreatedAt, DateTimeKind.Utc),
            isRead,
            notification.Route,
            notification.OrderCode);

    private static (string Role, int? CustomerId) NormalizeScope(string role, int? customerId)
    {
        var trimmed = role?.Trim() ?? "";
        if (!ValidRoles.Contains(trimmed))
            throw new UseCaseException(UseCaseFailure.Unauthorized, "Authenticated session required.");

        if (string.Equals(trimmed, Roles.Customer, StringComparison.Ordinal))
        {
            if (!customerId.HasValue || customerId.Value <= 0)
                throw new UseCaseException(UseCaseFailure.Unauthorized, "Customer session required.");
            return (Roles.Customer, customerId.Value);
        }

        return (trimmed, null);
    }

    private static string MapCustomerMobileRoute(string? route)
    {
        if (string.IsNullOrWhiteSpace(route))
            return "/customer/orders";

        var trimmed = route.Trim();
        if (trimmed.Equals("/customer/billing", StringComparison.OrdinalIgnoreCase) ||
            trimmed.StartsWith("/customer/billing/", StringComparison.OrdinalIgnoreCase) ||
            trimmed.Equals("/customer/bills", StringComparison.OrdinalIgnoreCase) ||
            trimmed.StartsWith("/customer/bills/", StringComparison.OrdinalIgnoreCase))
            return "/customer/bills";

        if (trimmed.Equals("/customer/support", StringComparison.OrdinalIgnoreCase) ||
            trimmed.StartsWith("/customer/support/", StringComparison.OrdinalIgnoreCase) ||
            trimmed.Equals("/customer/overview", StringComparison.OrdinalIgnoreCase) ||
            trimmed.StartsWith("/customer/overview/", StringComparison.OrdinalIgnoreCase))
            return "/customer/overview";

        return "/customer/orders";
    }

    private static string? SanitizeInternalRoute(string? route)
    {
        if (string.IsNullOrWhiteSpace(route))
            return null;
        var trimmed = route.Trim();
        if (!trimmed.StartsWith('/') || trimmed.StartsWith("//", StringComparison.Ordinal))
            return null;
        return TextGuard.Truncate(trimmed, 200);
    }
}
