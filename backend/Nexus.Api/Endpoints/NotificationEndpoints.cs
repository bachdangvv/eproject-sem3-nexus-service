using System.Security.Claims;
using System.Text.Json;
using Microsoft.Extensions.Options;
using Nexus.Application;
using Nexus.Domain;

namespace Nexus.Api.Endpoints;

/// <summary>Minimal API endpoints for role-scoped notifications and real-time Server-Sent Events (SSE).</summary>
public static class NotificationEndpoints
{
    private static readonly TimeSpan KeepAliveInterval = TimeSpan.FromSeconds(25);

    /// <summary>Maps authenticated GET /notifications, POST read receipts, and GET /notifications/stream SSE.</summary>
    public static void MapNotifications(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/notifications")
            .RequireAuthorization(policy => policy.RequireRole(Roles.All));

        group.MapGet("/", async (
            int? limit,
            ClaimsPrincipal user,
            IStaffStore staffStore,
            NotificationService service,
            CancellationToken cancellationToken) =>
        {
            var (actorId, role, customerId, error) = await ResolveActorScopeAsync(user, staffStore);
            if (error is not null) return error;

            var feed = await service.ListAsync(actorId, role, customerId, limit ?? 50, cancellationToken);
            return Results.Ok(feed);
        });

        group.MapPost("/{id:long}/read", async (
            long id,
            ClaimsPrincipal user,
            IStaffStore staffStore,
            NotificationService service,
            CancellationToken cancellationToken) =>
        {
            var (actorId, role, customerId, error) = await ResolveActorScopeAsync(user, staffStore);
            if (error is not null) return error;

            await service.MarkReadAsync(id, actorId, role, customerId, cancellationToken);
            return Results.NoContent();
        });

        group.MapPost("/read-all", async (
            ClaimsPrincipal user,
            IStaffStore staffStore,
            NotificationService service,
            CancellationToken cancellationToken) =>
        {
            var (actorId, role, customerId, error) = await ResolveActorScopeAsync(user, staffStore);
            if (error is not null) return error;

            var markedCount = await service.MarkAllReadAsync(actorId, role, customerId, cancellationToken);
            return Results.Ok(new { markedCount });
        });

        group.MapGet("/stream", async (
            HttpContext httpContext,
            ClaimsPrincipal user,
            IStaffStore staffStore,
            INotificationStream stream,
            IHostApplicationLifetime lifetime,
            CancellationToken cancellationToken) =>
        {
            var (actorId, role, customerId, error) = await ResolveActorScopeAsync(user, staffStore);
            if (error is not null)
            {
                await error.ExecuteAsync(httpContext);
                return;
            }

            httpContext.Response.Headers.ContentType = "text/event-stream; charset=utf-8";
            httpContext.Response.Headers.CacheControl = "no-cache, no-transform";
            httpContext.Response.Headers["X-Accel-Buffering"] = "no";

            var jsonOptions = httpContext.RequestServices
                .GetRequiredService<IOptions<Microsoft.AspNetCore.Http.Json.JsonOptions>>()
                .Value.SerializerOptions;

            using var linkedCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, lifetime.ApplicationStopping);
            await using var subscription = stream.Subscribe(role, customerId, actorId);

            try
            {
                await httpContext.Response.WriteAsync("retry: 5000\n: connected\n\n", linkedCts.Token);
                await httpContext.Response.Body.FlushAsync(linkedCts.Token);

                Task<bool>? pendingRead = null;
                while (!linkedCts.Token.IsCancellationRequested)
                {
                    pendingRead ??= subscription.Reader.WaitToReadAsync(linkedCts.Token).AsTask();
                    using var pingCts = CancellationTokenSource.CreateLinkedTokenSource(linkedCts.Token);
                    var keepAliveTask = Task.Delay(KeepAliveInterval, pingCts.Token);
                    var completed = await Task.WhenAny(pendingRead, keepAliveTask);

                    if (completed != pendingRead)
                    {
                        var current = await staffStore.FindEmployeeByIdAsync(actorId);
                        if (current is null ||
                            !current.Active ||
                            !string.Equals(current.Role, role, StringComparison.Ordinal) ||
                            !AuthSession.MatchesSecurityStamp(user, current) ||
                            (string.Equals(role, Roles.Customer, StringComparison.Ordinal) && current.CustomerId != customerId))
                        {
                            break;
                        }

                        await httpContext.Response.WriteAsync(": ping\n\n", linkedCts.Token);
                        await httpContext.Response.Body.FlushAsync(linkedCts.Token);
                        continue;
                    }

                    await pingCts.CancelAsync();
                    var canRead = await pendingRead;
                    pendingRead = null;
                    if (!canRead)
                        break;

                    while (subscription.Reader.TryRead(out var item))
                    {
                        var json = JsonSerializer.Serialize(item, jsonOptions);
                        await httpContext.Response.WriteAsync(
                            $"id: {item.Id}\nevent: notification\ndata: {json}\n\n",
                            linkedCts.Token);
                    }
                    await httpContext.Response.Body.FlushAsync(linkedCts.Token);
                }
            }
            catch (Exception ex) when (ex is OperationCanceledException or IOException)
            {
                // Normal client disconnect, abrupt socket reset, or application shutdown.
            }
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
