using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.Extensions.Options;
using Nexus.Application;
using Nexus.Domain;

namespace Nexus.Api.Endpoints;

/// <summary>Minimal API endpoints for the 8-step TechLead order workflow, Billing confirmations, Survey Reports, and Installation Reports.</summary>
public static class OrderWorkflowEndpoints
{
    /// <summary>Maps workflow inspection, Stage 1 & Stage 2 Billing confirmation, Technical report submission, and Tech Lead review/activation routes.</summary>
    public static void MapOrderWorkflow(this RouteGroupBuilder api)
    {
        var staff = api.MapGroup("").RequireAuthorization(p => p.RequireRole(Roles.Staff));
        var retail = api.MapGroup("").RequireAuthorization(p => p.RequireRole(Roles.Retail));
        var billing = api.MapGroup("").RequireAuthorization(p => p.RequireRole(Roles.Billing));
        var retailOrBilling = api.MapGroup("").RequireAuthorization(p => p.RequireRole(Roles.Retail, Roles.Billing));
        var technical = api.MapGroup("").RequireAuthorization(p => p.RequireRole(Roles.Technical));
        var technicalOrLead = api.MapGroup("").RequireAuthorization(p => p.RequireRole(Roles.Technical, Roles.TechLead));
        var techLead = api.MapGroup("").RequireAuthorization(p => p.RequireRole(Roles.TechLead));

        // Workflow inspection for Staff & owner-scoped Customer
        staff.MapGet("/orders/{code}/workflow", (string code, OrderWorkflowService service) =>
            service.GetWorkflowAsync(code));

        api.MapGet("/customer/orders/{code}/workflow", async (string code, ClaimsPrincipal user, CustomerPortalService portal, OrderWorkflowService service) =>
        {
            var profile = await portal.ProfileAsync(EndpointHelpers.ActorId(user));
            return await service.GetWorkflowAsync(code, profile.Id);
        }).RequireAuthorization(p => p.RequireRole(Roles.Customer));

        // Role-specific queues
        billing.MapGet("/billing/workflow-confirmations", (string? stage, string? q, OrderWorkflowService service) =>
            service.ListPendingBillingAsync(stage, q));

        technicalOrLead.MapGet("/technical/workflow-queue", (string? stage, string? q, OrderWorkflowService service) =>
        {
            var statuses = stage?.Trim().ToLowerInvariant() switch
            {
                "survey" => new[] { OrderStatus.SurveyPending },
                "installation" or "install" => new[] { OrderStatus.ReadyForInstallation },
                _ => new[] { OrderStatus.SurveyPending, OrderStatus.ReadyForInstallation }
            };
            return service.ListQueueAsync(statuses, q);
        });

        techLead.MapGet("/tech-lead/workflow-queue", (string? stage, string? q, OrderWorkflowService service) =>
        {
            var statuses = stage?.Trim().ToLowerInvariant() switch
            {
                "surveys" or "survey" => new[] { OrderStatus.SurveySubmitted },
                "activations" or "installation" or "install" => new[] { OrderStatus.InstallationSubmitted },
                _ => new[] { OrderStatus.SurveySubmitted, OrderStatus.InstallationSubmitted }
            };
            return service.ListQueueAsync(statuses, q);
        });

        // Step 2: Retail submits Stage 1 initial security deposit payment
        retail.MapPost("/orders/{code}/initial-payment", (string code, StagePaymentSubmitInput input, ClaimsPrincipal user, OrderWorkflowService service) =>
            service.SubmitInitialPaymentAsync(code, input, EndpointHelpers.ActorId(user)));

        // Step 3: Billing confirms or rejects Stage 1 deposit payment
        billing.MapPost("/orders/{code}/initial-payment/confirm", async (string code, HttpContext http, ClaimsPrincipal user, OrderWorkflowService service, CancellationToken ct) =>
        {
            var (ok, input, error) = await EndpointHelpers.TryReadOptionalJsonAsync<BillingConfirmInput>(http, ct);
            if (!ok) return error!;
            return Results.Ok(await service.ConfirmInitialPaymentAsync(code, input, EndpointHelpers.ActorId(user)));
        });

        billing.MapPost("/orders/{code}/initial-payment/reject", (string code, BillingRejectInput input, ClaimsPrincipal user, OrderWorkflowService service) =>
            service.RejectInitialPaymentAsync(code, input, EndpointHelpers.ActorId(user)));

        // Step 4: Technical submits Survey Report (JSON or multipart/form-data with optional file attachment)
        technical.MapPost("/orders/{code}/survey-report", async (string code, HttpContext http, ClaimsPrincipal user, OrderWorkflowService service, CancellationToken ct) =>
        {
            var (ok, input, attachment, error) = await ReadPayloadWithOptionalFileAsync<SubmitSurveyReportInput>(http, ct);
            if (!ok) return error!;
            try
            {
                var result = await service.SubmitSurveyReportAsync(code, input!, EndpointHelpers.ActorId(user), attachment, ct);
                return Results.Json(result, statusCode: 201);
            }
            finally
            {
                if (attachment is not null) await attachment.Content.DisposeAsync();
            }
        });

        // Step 5: Tech Lead reviews Survey Report & reprices equipment/material/installation charges (+12.24% tax)
        techLead.MapPost("/orders/{code}/survey-report/review", (string code, ReviewSurveyReportInput input, ClaimsPrincipal user, OrderWorkflowService service) =>
            service.ReviewSurveyReportAsync(code, input, EndpointHelpers.ActorId(user)));

        // Step 6: Stage 2 payment submission (Retail or Billing) and Billing confirmation/rejection/refund
        retailOrBilling.MapPost("/orders/{code}/final-payment", (string code, StagePaymentSubmitInput input, ClaimsPrincipal user, OrderWorkflowService service) =>
            service.SubmitFinalPaymentAsync(code, input, EndpointHelpers.ActorId(user)));

        billing.MapPost("/orders/{code}/final-payment/confirm", async (string code, HttpContext http, ClaimsPrincipal user, OrderWorkflowService service, CancellationToken ct) =>
        {
            var (ok, input, error) = await EndpointHelpers.TryReadOptionalJsonAsync<BillingConfirmInput>(http, ct);
            if (!ok) return error!;
            return Results.Ok(await service.ConfirmFinalPaymentAsync(code, input, EndpointHelpers.ActorId(user)));
        });

        billing.MapPost("/orders/{code}/final-payment/reject", (string code, BillingRejectInput input, ClaimsPrincipal user, OrderWorkflowService service) =>
            service.RejectFinalPaymentAsync(code, input, EndpointHelpers.ActorId(user)));

        billing.MapPost("/orders/{code}/final-payment/refund", (string code, StagePaymentRefundInput input, ClaimsPrincipal user, OrderWorkflowService service) =>
            service.RefundAdditionalChargeAsync(code, input, EndpointHelpers.ActorId(user)));

        // Step 7: Technical submits Installation Report (JSON or multipart/form-data with optional file attachment)
        technical.MapPost("/orders/{code}/installation-report", async (string code, HttpContext http, ClaimsPrincipal user, OrderWorkflowService service, CancellationToken ct) =>
        {
            var (ok, input, attachment, error) = await ReadPayloadWithOptionalFileAsync<SubmitInstallationReportInput>(http, ct);
            if (!ok) return error!;
            try
            {
                var result = await service.SubmitInstallationReportAsync(code, input!, EndpointHelpers.ActorId(user), attachment, ct);
                return Results.Json(result, statusCode: 201);
            }
            finally
            {
                if (attachment is not null) await attachment.Content.DisposeAsync();
            }
        });

        // Step 8: Tech Lead approves Installation Report to Activate (16-char Account ID + stock deduction) or rejects for rework
        techLead.MapPost("/orders/{code}/installation-report/review", (string code, ReviewInstallationReportInput input, ClaimsPrincipal user, OrderWorkflowService service) =>
            service.ReviewInstallationReportAsync(code, input, EndpointHelpers.ActorId(user)));
    }

    /// <summary>Parses either a JSON request body or a multipart/form-data payload (JSON in "payload" field + optional "file").</summary>
    private static async Task<(bool Ok, T? Payload, WorkflowAttachmentUpload? Attachment, IResult? Error)> ReadPayloadWithOptionalFileAsync<T>(
        HttpContext http,
        CancellationToken cancellationToken) where T : class
    {
        var jsonOptions = http.RequestServices
            .GetRequiredService<IOptions<Microsoft.AspNetCore.Http.Json.JsonOptions>>()
            .Value.SerializerOptions;

        if (http.Request.HasFormContentType)
        {
            IFormCollection form;
            try { form = await http.Request.ReadFormAsync(cancellationToken); }
            catch (Exception ex) when (ex is InvalidDataException or BadHttpRequestException || (ex is IOException && !cancellationToken.IsCancellationRequested))
            {
                return (false, null, null, Results.Problem("Invalid or oversized multipart form payload.", statusCode: 400));
            }

            var rawJson = form["payload"].ToString();
            if (string.IsNullOrWhiteSpace(rawJson))
                return (false, null, null, Results.Problem("Missing 'payload' JSON field in multipart form.", statusCode: 400));

            T? payload;
            try { payload = JsonSerializer.Deserialize<T>(rawJson, jsonOptions); }
            catch (JsonException)
            {
                return (false, null, null, Results.Problem("Invalid JSON inside 'payload' form field.", statusCode: 400));
            }

            if (payload is null)
                return (false, null, null, Results.Problem("Payload cannot be null.", statusCode: 400));

            if (ValidatePayload(payload) is { } validationError)
                return (false, null, null, validationError);

            WorkflowAttachmentUpload? attachment = null;
            var file = form.Files.GetFile("file");
            if (file is not null && file.Length > 0)
            {
                attachment = new WorkflowAttachmentUpload(
                    file.OpenReadStream(),
                    file.FileName,
                    file.ContentType,
                    file.Length);
            }

            return (true, payload, attachment, null);
        }

        if (http.Request.HasJsonContentType())
        {
            try
            {
                var payload = await http.Request.ReadFromJsonAsync<T>(jsonOptions, cancellationToken);
                if (payload is null)
                    return (false, null, null, Results.Problem("Request body is required.", statusCode: 400));
                if (ValidatePayload(payload) is { } validationError)
                    return (false, null, null, validationError);
                return (true, payload, null, null);
            }
            catch (JsonException)
            {
                return (false, null, null, Results.Problem("Invalid JSON payload.", statusCode: 400));
            }
        }

        return (false, null, null, Results.StatusCode(StatusCodes.Status415UnsupportedMediaType));
    }

    private static IResult? ValidatePayload<T>(T payload) where T : class
    {
        var results = new List<ValidationResult>();
        if (!Validator.TryValidateObject(payload, new ValidationContext(payload), results, validateAllProperties: true))
        {
            var errors = results
                .SelectMany(r => (r.MemberNames.Any() ? r.MemberNames : [""])
                    .Select(member => new { member, error = r.ErrorMessage ?? "Invalid value." }))
                .GroupBy(x => x.member)
                .ToDictionary(g => g.Key, g => g.Select(x => x.error).ToArray());
            return Results.ValidationProblem(errors);
        }

        if (payload is SubmitSurveyReportInput survey && survey.Materials is not null)
        {
            foreach (var item in survey.Materials)
            {
                if (ValidatePayload(item) is { } itemError) return itemError;
            }
        }
        else if (payload is SubmitInstallationReportInput install && install.Materials is not null)
        {
            foreach (var item in install.Materials)
            {
                if (ValidatePayload(item) is { } itemError) return itemError;
            }
        }

        return null;
    }
}
