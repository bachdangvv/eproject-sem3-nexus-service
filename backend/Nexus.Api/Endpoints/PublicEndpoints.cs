using Nexus.Application;

namespace Nexus.Api.Endpoints;

/// <summary>Anonymous public endpoints for active service plans, cities, and equipment availability catalog.</summary>
public static class PublicEndpoints
{
    /// <summary>Maps public tariff, city, and equipment catalog routes without exposing subscriber PII.</summary>
    public static void MapPublic(this RouteGroupBuilder api)
    {
        api.MapGet("/public/plans", (CatalogService catalog) =>
            catalog.PlansAsync(includeInactive: false));

        api.MapGet("/public/cities", (CatalogService catalog) =>
            catalog.CitiesAsync());

        api.MapGet("/public/equipment", (InventoryService inventory) =>
            inventory.PublicEquipmentAsync());
    }
}
