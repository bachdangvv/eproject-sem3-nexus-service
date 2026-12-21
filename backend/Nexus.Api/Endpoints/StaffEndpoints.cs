using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Nexus.Application;
using Nexus.Domain;

namespace Nexus.Api.Endpoints;

/// <summary>Minimal API endpoints for cookie authentication and Admin staff lifecycle management.</summary>
public static class StaffEndpoints
{
    /// <summary>Maps login, logout, and Admin employee CRUD and soft-deactivation endpoints.</summary>
    public static void MapStaff(this RouteGroupBuilder api)
    {
        api.MapPost("/login", Login).RequireRateLimiting("login");
        api.MapPost("/logout", async (HttpContext context, INotificationStream stream) =>
        {
            var actorId = EndpointHelpers.ActorId(context.User);
            await context.SignOutAsync();
            stream.DisconnectActor(actorId);
            return Results.NoContent();
        }).RequireAuthorization();

        var me = api.MapGroup("/me").RequireAuthorization(policy => policy.RequireRole(Roles.Staff));
        me.MapGet("", (StaffService service, ClaimsPrincipal user) =>
            service.ProfileAsync(EndpointHelpers.ActorId(user)));
        me.MapPut("", async (
            UpdateStaffProfileInput input,
            StaffService service,
            HttpContext httpContext,
            ClaimsPrincipal user) =>
        {
            var result = await service.UpdateSelfProfileAsync(EndpointHelpers.ActorId(user), input);
            await AuthSession.SignInUserAsync(httpContext, result.Session.Employee, result.Session.SecurityStamp);
            return Results.Ok(result.Profile);
        });
        me.MapPost("/password", async (
            ChangeCustomerPasswordInput input,
            StaffService service,
            HttpContext httpContext,
            INotificationStream stream,
            IPushTokenStore pushTokenStore,
            ClaimsPrincipal user,
            CancellationToken cancellationToken) =>
        {
            var actorId = EndpointHelpers.ActorId(user);
            var session = await service.ChangeSelfPasswordAsync(actorId, input);
            stream.DisconnectActor(actorId);
            await pushTokenStore.RemoveAllTokensForEmployeeAsync(actorId, cancellationToken);
            await AuthSession.SignInUserAsync(httpContext, session.Employee, session.SecurityStamp);
            return Results.NoContent();
        }).RequireRateLimiting("password-change");

        var users = api.MapGroup("/employees").RequireAuthorization(policy => policy.RequireRole(Roles.Admin));
        users.MapGet("", (StaffService service) => service.EmployeesAsync());
        users.MapPost("", async (EmployeeInput input, StaffService service) =>
            Results.Json(await service.CreateAsync(input), statusCode: 201));
        users.MapPut("/{id:int}", async (
            int id,
            EmployeeUpdateInput input,
            StaffService service,
            IStaffStore staffStore,
            INotificationStream stream,
            IPushTokenStore pushTokenStore,
            HttpContext httpContext,
            ClaimsPrincipal actor,
            CancellationToken cancellationToken) =>
        {
            var actorId = EndpointHelpers.ActorId(actor);
            var previous = await staffStore.FindEmployeeByIdAsync(id);
            var session = await service.UpdateSessionAsync(id, input, actorId);
            var updated = session.Employee;
            stream.DisconnectActor(id);
            if (!updated.Active ||
                !string.IsNullOrWhiteSpace(input.Password) ||
                (previous is not null && !string.Equals(previous.Role, updated.Role, StringComparison.Ordinal)))
            {
                await pushTokenStore.RemoveAllTokensForEmployeeAsync(id, cancellationToken);
            }
            if (id == actorId &&
                updated.Active &&
                previous is not null &&
                string.Equals(previous.Role, updated.Role, StringComparison.Ordinal))
            {
                await AuthSession.SignInUserAsync(httpContext, updated, session.SecurityStamp);
            }
            return updated;
        });
        users.MapDelete("/{id:int}", async (
            int id,
            StaffService service,
            INotificationStream stream,
            IPushTokenStore pushTokenStore,
            ClaimsPrincipal actor,
            CancellationToken cancellationToken) =>
        {
            var deactivated = await service.DeactivateAsync(id, EndpointHelpers.ActorId(actor));
            stream.DisconnectActor(id);
            await pushTokenStore.RemoveAllTokensForEmployeeAsync(id, cancellationToken);
            return Results.Ok(deactivated);
        });
    }

    private static async Task<IResult> Login(LoginInput input, StaffService service, HttpContext context)
    {
        var session = await service.AuthenticateSessionAsync(input);
        await AuthSession.SignInUserAsync(context, session.Employee, session.SecurityStamp);
        return Results.NoContent();
    }
}
