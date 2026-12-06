using Nexus.Application;

namespace Nexus.Api.Endpoints;

/// <summary>Anonymous Zero-PII endpoints for public order/account tracking and active service plan catalog.</summary>
public static class PublicEndpoints
{
    /// <summary>Maps public tracking and public tariff catalog routes without exposing subscriber PII.</summary>
    public static void MapPublic(this RouteGroupBuilder api)
    {
        api.MapGet("/public/track/order/{code}", async (string code, IOperationsStore operations) =>
        {
            var number = Nexus.Domain.OrderNumber.Parse(code);
            if (number is null) return Results.NotFound();

            var order = await operations.FindPublicOrderTrackAsync(number.Value);
            if (order is null) return Results.NotFound();

            return Results.Ok(new
            {
                type = "order",
                id = order.OrderCode,
                serviceType = ServiceType(order.ServiceTypeCode),
                status = order.OrderStatus.ToString(),
                cityCode = order.CityCode,
                accountId = order.AccountId,
                orderId = order.OrderCode
            });
        }).RequireRateLimiting("public-track");

        api.MapGet("/public/track/account/{accountId}", async (string accountId, IOperationsStore operations) =>
        {
            var order = await operations.FindPublicAccountTrackAsync(accountId);
            if (order is null || order.AccountId is null) return Results.NotFound();

            return Results.Ok(new
            {
                type = "account",
                id = order.AccountId,
                orderId = order.OrderCode,
                serviceType = ServiceType(order.ServiceTypeCode),
                status = order.OrderStatus == Nexus.Domain.OrderStatus.Connected
                    ? order.ConnectionStatus
                    : order.OrderStatus.ToString(),
                cityCode = order.CityCode,
                accountId = order.AccountId
            });
        }).RequireRateLimiting("public-track");

        api.MapGet("/public/plans", (CatalogService catalog) =>
            catalog.PlansAsync(includeInactive: false));

        api.MapGet("/public/cities", (CatalogService catalog) =>
            catalog.CitiesAsync());

        api.MapGet("/public/equipment", async (CatalogService catalog) =>
            (await catalog.ProductsAsync())
                .Where(p => p.Active)
                .Select(p => new { p.Id, p.Name, p.Description, p.ReplacementPrice }));

        api.MapPost("/register", async (RegisterCustomerInput input, CustomerPortalService portal, HttpContext context) =>
        {
            var outcome = await portal.RegisterAsync(input);
            await StaffEndpoints.SignInUserAsync(context, outcome.Employee);
            return Results.Json(outcome.View, statusCode: 201);
        }).RequireRateLimiting("register");
    }

    private static string ServiceType(string type) => type switch
    {
        "D" => "DIAL_UP",
        "T" => "LANDLINE",
        _ => "BROADBAND"
    };
}
