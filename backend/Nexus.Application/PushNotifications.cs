namespace Nexus.Application;

/// <summary>
/// Canonical FCM staff role topic names matching the Flutter companion app's NexusPushService.
/// Customer-specific notifications must never broadcast onto a shared customer topic; use authenticated per-device tokens instead.
/// </summary>
public static class PushTopics
{
    public const string All = "nexus_all";
    public const string Retail = "nexus_role_retail";
    public const string Technical = "nexus_role_technical";
    public const string TechLead = "nexus_role_techlead";
    public const string Billing = "nexus_role_billing";
    public const string Admin = "nexus_role_admin";
}

/// <summary>Publishes best-effort push notifications to mobile role topics and per-customer device tokens without blocking domain transactions.</summary>
public interface IPushNotificationPublisher
{
    Task NotifyTopicAsync(
        string topic,
        string title,
        string body,
        IReadOnlyDictionary<string, string>? data = null,
        CancellationToken cancellationToken = default);

    Task NotifyCustomerAsync(
        int customerId,
        string title,
        string body,
        IReadOnlyDictionary<string, string>? data = null,
        CancellationToken cancellationToken = default);
}

/// <summary>Persistence port for authenticated per-device FCM tokens.</summary>
public interface IPushTokenStore
{
    Task UpsertTokenAsync(
        int employeeId,
        int? customerId,
        string token,
        string platform,
        CancellationToken cancellationToken = default);

    Task RemoveTokenAsync(
        int employeeId,
        string token,
        CancellationToken cancellationToken = default);

    Task RemoveAllTokensForEmployeeAsync(
        int employeeId,
        CancellationToken cancellationToken = default);

    Task RemoveTokensAsync(
        IReadOnlyCollection<string> tokens,
        CancellationToken cancellationToken = default);

    Task<IReadOnlyList<string>> ListCustomerTokensAsync(
        int customerId,
        CancellationToken cancellationToken = default);
}

/// <summary>No-op fallback publisher used in offline tests or when Firebase credentials are not configured.</summary>
public sealed class NullPushNotificationPublisher : IPushNotificationPublisher
{
    public static readonly NullPushNotificationPublisher Instance = new();

    public Task NotifyTopicAsync(
        string topic,
        string title,
        string body,
        IReadOnlyDictionary<string, string>? data = null,
        CancellationToken cancellationToken = default) => Task.CompletedTask;

    public Task NotifyCustomerAsync(
        int customerId,
        string title,
        string body,
        IReadOnlyDictionary<string, string>? data = null,
        CancellationToken cancellationToken = default) => Task.CompletedTask;
}
