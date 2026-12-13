namespace Nexus.Domain;

/// <summary>
/// Persisted per-device Firebase Cloud Messaging (FCM) registration token bound to an authenticated user account.
/// Unique token ownership ensures shared-device sign-ins immediately reassign delivery away from previous accounts.
/// </summary>
public sealed class UserDeviceToken
{
    public long Id { get; set; }
    public int EmployeeId { get; set; }
    public Employee Employee { get; set; } = null!;
    public int? CustomerId { get; set; }
    public Customer? Customer { get; set; }
    public required string Token { get; set; }
    public required string Platform { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}
