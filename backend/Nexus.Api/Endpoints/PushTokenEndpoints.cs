using System.Security.Claims;
using Nexus.Application;
using Nexus.Domain;

namespace Nexus.Api.Endpoints;

public sealed record RegisterPushTokenInput(string? Token, string? Platform = null);

public sealed record UnregisterPushTokenInput(string? Token);

/// <summary>Minimal API endpoints for registering and removing authenticated per-device FCM tokens.</summary>
public static class PushTokenEndpoints
{
    private const int MinTokenLength = 20;
    private const int MaxTokenLength = 512;

    private static readonly HashSet<string> AllowedPlatforms = new(StringComparer.Ordinal)
    {
        "android",
        "ios",
        "web"
    };

    /// <summary>Maps POST /push-tokens and POST /push-tokens/unregister under /api (CSRF-protected, authenticated Roles.All).</summary>
    public static void MapPushTokens(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/push-tokens")
            .RequireAuthorization(policy => policy.RequireRole(Roles.All));

        group.MapPost("", async (
            RegisterPushTokenInput input,
            ClaimsPrincipal user,
            IStaffStore staffStore,
            IPushTokenStore pushTokenStore,
            CancellationToken cancellationToken) =>
        {
            var (actorId, _, customerId, error) = await ResolveActorScopeAsync(user, staffStore);
            if (error is not null) return error;

            var token = input.Token?.Trim() ?? "";
            if (token.Length is < MinTokenLength or > MaxTokenLength)
            {
                return Results.Problem(
                    $"Push token must be between {MinTokenLength} and {MaxTokenLength} characters.",
                    statusCode: StatusCodes.Status400BadRequest);
            }

            if (token.Any(c => char.IsWhiteSpace(c) || char.IsControl(c)))
            {
                return Results.Problem(
                    "Push token must not contain whitespace or control characters.",
                    statusCode: StatusCodes.Status400BadRequest);
            }

            var platform = string.IsNullOrWhiteSpace(input.Platform)
                ? "android"
                : input.Platform.Trim().ToLowerInvariant();
            if (!AllowedPlatforms.Contains(platform))
            {
                return Results.Problem(
                    "Platform must be one of: android, ios, web.",
                    statusCode: StatusCodes.Status400BadRequest);
            }

            await pushTokenStore.UpsertTokenAsync(actorId, customerId, token, platform, cancellationToken);
            return Results.NoContent();
        });

        group.MapPost("/unregister", async (
            UnregisterPushTokenInput input,
            ClaimsPrincipal user,
            IStaffStore staffStore,
            IPushTokenStore pushTokenStore,
            CancellationToken cancellationToken) =>
        {
            var (actorId, _, _, error) = await ResolveActorScopeAsync(user, staffStore);
            if (error is not null) return error;

            var token = input.Token?.Trim() ?? "";
            if (string.IsNullOrEmpty(token))
            {
                return Results.Problem(
                    "Push token is required.",
                    statusCode: StatusCodes.Status400BadRequest);
            }

            if (token.Length > MaxTokenLength)
            {
                return Results.Problem(
                    $"Push token must not exceed {MaxTokenLength} characters.",
                    statusCode: StatusCodes.Status400BadRequest);
            }

            await pushTokenStore.RemoveTokenAsync(actorId, token, cancellationToken);
            return Results.NoContent();
        });
    }

    private static async Task<(int ActorId, string Role, int? CustomerId, IResult? Error)> ResolveActorScopeAsync(
        ClaimsPrincipal user,
        IStaffStore staffStore)
    {
        var actorId = EndpointHelpers.ActorId(user);
        var role = user.FindFirstValue(ClaimTypes.Role);
        if (string.IsNullOrWhiteSpace(role))
            return (0, "", null, Results.Unauthorized());

        if (!string.Equals(role, Roles.Customer, StringComparison.Ordinal))
            return (actorId, role, null, null);

        var employee = await staffStore.FindEmployeeByIdAsync(actorId);
        if (employee is null || employee.Role != Roles.Customer || !employee.CustomerId.HasValue)
            return (0, "", null, Results.Unauthorized());

        if (!employee.Active)
            return (0, "", null, Results.Problem("Customer login is deactivated.", statusCode: StatusCodes.Status403Forbidden));

        if (!AuthSession.MatchesSecurityStamp(user, employee))
            return (0, "", null, Results.Unauthorized());

        return (actorId, Roles.Customer, employee.CustomerId.Value, null);
    }
}
