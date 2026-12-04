using System.Globalization;
using System.Security.Claims;
using Microsoft.Net.Http.Headers;
using Nexus.Application;
using Nexus.Domain;

namespace Nexus.Api.Endpoints;

/// <summary>Minimal API endpoints for the Retail → Survey → Tech-Lead → Billing Surcharge → Installation → Activation workflow.</summary>
public static class WorkflowEndpoints
{
    public static void MapWorkflow(this RouteGroupBuilder api)
    {
        var staff = api.MapGroup("").RequireAuthorization(p => p.RequireRole(Roles.Staff));
        var retailOrBilling = api.MapGroup("").RequireAuthorization(p => p.RequireRole(Roles.Retail, Roles.Billing));
        var technical = api.MapGroup("").RequireAuthorization(p => p.RequireRole(Roles.Technical));
        var techLead = api.MapGroup("").RequireAuthorization(p => p.RequireRole(Roles.TechLead));
        var surchargeReaders = api.MapGroup("").RequireAuthorization(p => p.RequireRole(Roles.Billing, Roles.Retail, Roles.TechLead, Roles.Admin));

        staff.MapGet("/workflow/orders", (string? status, string? q, InstallationWorkflowService service) =>
            service.ListOrdersAsync(status, q));

        staff.MapGet("/workflow/orders/{code}", (string code, InstallationWorkflowService service) =>
            service.GetOrderAsync(code));

        retailOrBilling.MapPost("/orders/{code}/upfront-payment", async (
            string code,
            HttpContext http,
            InstallationWorkflowService service,
            ClaimsPrincipal user,
            CancellationToken ct) =>
        {
            var (ok, input, error) = await EndpointHelpers.TryReadOptionalJsonAsync<UpfrontPaymentInput>(http, ct);
            if (!ok) return error!;
            return Results.Ok(await service.CollectUpfrontPaymentAsync(code, input ?? new UpfrontPaymentInput(), EndpointHelpers.ActorId(user)));
        });

        technical.MapPost("/technical/orders/{code}/survey", async (
            string code,
            HttpContext httpContext,
            InstallationWorkflowService service,
            ClaimsPrincipal user,
            CancellationToken ct) =>
        {
            if (!httpContext.Request.HasFormContentType)
                return Results.Problem("Submit site survey as multipart/form-data with evidence photo.", statusCode: 400);

            IFormCollection form;
            try
            {
                form = await httpContext.Request.ReadFormAsync(ct);
            }
            catch (Exception ex) when (ex is InvalidDataException or BadHttpRequestException or IOException)
            {
                return Results.Problem("Invalid or incomplete multipart survey payload.", statusCode: 400);
            }

            var file = form.Files.GetFile("evidence");
            var distanceOk = ParseBool(form["distanceOk"]);
            var serverAvailable = ParseBool(form["serverAvailable"]);
            bool? landlineFeasible = string.IsNullOrWhiteSpace(form["landlineFeasible"]) ? null : ParseBool(form["landlineFeasible"]);
            var isSiteSuitable = ParseBool(form["isSiteSuitable"]);
            var needsExtraCable = ParseBool(form["needsExtraCable"]);
            var cableDistanceTier = form["cableDistanceTier"].ToString();
            int.TryParse(form["estimatedCableMeters"].ToString(), NumberStyles.Integer, CultureInfo.InvariantCulture, out var meters);
            var surveyNotes = form["surveyNotes"].ToString();

            await using var stream = file?.OpenReadStream();
            var req = new SubmitSurveyRequest(
                distanceOk,
                serverAvailable,
                landlineFeasible,
                isSiteSuitable,
                needsExtraCable,
                cableDistanceTier,
                meters,
                surveyNotes,
                stream,
                file?.FileName,
                file?.ContentType);

            return Results.Ok(await service.SubmitSiteSurveyAsync(code, req, EndpointHelpers.ActorId(user), ct));
        });

        staff.MapGet("/orders/{code}/survey/evidence", async (string code, HttpContext http, InstallationWorkflowService service) =>
        {
            var (stream, contentType, fileName) = await service.OpenEvidenceAsync(code, installation: false);
            http.Response.Headers.XContentTypeOptions = "nosniff";
            var disposition = new ContentDispositionHeaderValue("inline");
            disposition.SetHttpFileName(fileName);
            http.Response.Headers.ContentDisposition = disposition.ToString();
            return Results.File(stream, contentType);
        });

        techLead.MapPost("/techlead/orders/{code}/review-survey", (
            string code,
            ReviewSurveyInput input,
            InstallationWorkflowService service,
            ClaimsPrincipal user) =>
            service.ReviewSurveyAsync(code, input, EndpointHelpers.ActorId(user)));

        surchargeReaders.MapGet("/billing/surcharges", (bool? paid, InstallationWorkflowService service) =>
            service.ListSurchargesAsync(paid));

        retailOrBilling.MapPost("/billing/orders/{code}/surcharge-payment", async (
            string code,
            HttpContext http,
            InstallationWorkflowService service,
            ClaimsPrincipal user,
            CancellationToken ct) =>
        {
            var (ok, input, error) = await EndpointHelpers.TryReadOptionalJsonAsync<SurchargePaymentInput>(http, ct);
            if (!ok) return error!;
            return Results.Ok(await service.CollectSurchargePaymentAsync(code, input ?? new SurchargePaymentInput(), EndpointHelpers.ActorId(user)));
        });

        technical.MapPost("/technical/orders/{code}/installation", async (
            string code,
            HttpContext httpContext,
            InstallationWorkflowService service,
            ClaimsPrincipal user,
            CancellationToken ct) =>
        {
            if (!httpContext.Request.HasFormContentType)
                return Results.Problem("Submit installation report as multipart/form-data.", statusCode: 400);

            IFormCollection form;
            try
            {
                form = await httpContext.Request.ReadFormAsync(ct);
            }
            catch (Exception ex) when (ex is InvalidDataException or BadHttpRequestException or IOException)
            {
                return Results.Problem("Invalid or incomplete multipart installation payload.", statusCode: 400);
            }

            var file = form.Files.GetFile("evidence");
            int.TryParse(form["actualCableMeters"].ToString(), NumberStyles.Integer, CultureInfo.InvariantCulture, out var actualMeters);
            var signalTestResult = form["signalTestResult"].ToString();
            var customerHandoverName = form["customerHandoverName"].ToString();
            var installationNotes = form["installationNotes"].ToString();

            await using var stream = file?.OpenReadStream();
            var req = new SubmitInstallationRequest(
                actualMeters,
                signalTestResult,
                customerHandoverName,
                installationNotes,
                stream,
                file?.FileName,
                file?.ContentType);

            return Results.Ok(await service.SubmitInstallationReportAsync(code, req, EndpointHelpers.ActorId(user), ct));
        });

        staff.MapGet("/orders/{code}/installation/evidence", async (string code, HttpContext http, InstallationWorkflowService service) =>
        {
            var (stream, contentType, fileName) = await service.OpenEvidenceAsync(code, installation: true);
            http.Response.Headers.XContentTypeOptions = "nosniff";
            var disposition = new ContentDispositionHeaderValue("inline");
            disposition.SetHttpFileName(fileName);
            http.Response.Headers.ContentDisposition = disposition.ToString();
            return Results.File(stream, contentType);
        });

        techLead.MapPost("/techlead/orders/{code}/activate", (
            string code,
            InstallationWorkflowService service,
            ClaimsPrincipal user) =>
            service.ActivateInstalledOrderAsync(code, EndpointHelpers.ActorId(user)));
    }

    private static bool ParseBool(string? raw) =>
        string.Equals(raw?.Trim(), "true", StringComparison.OrdinalIgnoreCase) ||
        string.Equals(raw?.Trim(), "1", StringComparison.Ordinal);
}
