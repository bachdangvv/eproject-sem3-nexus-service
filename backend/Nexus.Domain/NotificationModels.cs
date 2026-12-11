namespace Nexus.Domain;

/// <summary>
/// Persisted in-app notification scoped either to a staff role (TargetCustomerId == null)
/// or to a specific Customer account (TargetRole == Roles.Customer &amp;&amp; TargetCustomerId != null).
/// </summary>
public sealed class RoleNotification
{
    public long Id { get; set; }
    public required string TargetRole { get; set; }
    public int? TargetCustomerId { get; set; }
    public Customer? TargetCustomer { get; set; }
    public required string Title { get; set; }
    public required string Body { get; set; }
    public string? Route { get; set; }
    public string? OrderCode { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Per-user read receipt so reading a role notification does not clear unread state for colleagues.</summary>
public sealed class RoleNotificationRead
{
    public long NotificationId { get; set; }
    public RoleNotification Notification { get; set; } = null!;
    public int EmployeeId { get; set; }
    public Employee Employee { get; set; } = null!;
    public DateTime ReadAt { get; set; } = DateTime.UtcNow;
}
