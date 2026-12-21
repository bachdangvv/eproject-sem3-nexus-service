using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using Nexus.Application;

namespace Nexus.Infrastructure;

/// <summary>PayPal REST API v2 Sandbox gateway supporting OAuth2 token caching, order creation, and capture verification.</summary>
public sealed class PayPalSandboxGateway : IPayPalGateway, IDisposable
{
    private const string DefaultPayPalBaseUrl = "https://api-m.sandbox.paypal.com";
    private const string DefaultFrontendUrl = "http://localhost:5173";

    private sealed record CachedTokenEntry(string Token, DateTime ExpiresUtc);

    private readonly HttpClient http;
    private readonly ILogger<PayPalSandboxGateway> logger;
    private readonly string clientId;
    private readonly string clientSecret;
    private readonly string baseUrl;
    private readonly string frontendBaseUrl;
    private readonly SemaphoreSlim tokenLock = new(1, 1);
    private volatile CachedTokenEntry? tokenCache;

    public PayPalSandboxGateway(IConfiguration configuration, ILogger<PayPalSandboxGateway> logger)
    {
        this.logger = logger;
        clientId = FirstNonWhiteSpace(configuration["PayPal:ClientId"], configuration["PAYPAL_CLIENT_ID"]) ?? "";
        clientSecret = FirstNonWhiteSpace(configuration["PayPal:ClientSecret"], configuration["PAYPAL_CLIENT_SECRET"]) ?? "";
        baseUrl = ResolveAbsoluteHttpUrl(
            FirstNonWhiteSpace(configuration["PayPal:BaseUrl"], configuration["PAYPAL_BASE_URL"]),
            DefaultPayPalBaseUrl,
            "PayPal BaseUrl");
        frontendBaseUrl = ResolveAbsoluteHttpUrl(
            FirstNonWhiteSpace(configuration["PayPal:FrontendBaseUrl"], configuration["PAYPAL_FRONTEND_BASE_URL"]),
            DefaultFrontendUrl,
            "PayPal FrontendBaseUrl");

        var handler = new SocketsHttpHandler { PooledConnectionLifetime = TimeSpan.FromMinutes(2) };
        http = new HttpClient(handler)
        {
            BaseAddress = new Uri(baseUrl + "/"),
            Timeout = TimeSpan.FromSeconds(25)
        };
    }

    public bool IsConfigured => !string.IsNullOrWhiteSpace(clientId) && !string.IsNullOrWhiteSpace(clientSecret);

    public string DefaultFrontendBaseUrl => frontendBaseUrl;

    public async Task<PayPalCreatedOrder> CreateOrderAsync(
        PayPalCreateOrderRequest request,
        CancellationToken cancellationToken = default)
    {
        EnsureConfigured();

        var description = $"Nexus Invoice {request.InvoiceNumber}";
        if (description.Length > 127) description = description[..127];

        var payloadJson = JsonSerializer.Serialize(new
        {
            intent = "CAPTURE",
            purchase_units = new[]
            {
                new
                {
                    reference_id = request.AccountId,
                    custom_id = request.CustomId,
                    description,
                    amount = new
                    {
                        currency_code = request.Currency,
                        value = request.Amount.ToString("0.00", CultureInfo.InvariantCulture)
                    }
                }
            },
            payment_source = new
            {
                paypal = new
                {
                    experience_context = new
                    {
                        brand_name = "Nexus Communication System",
                        landing_page = "LOGIN",
                        shipping_preference = "NO_SHIPPING",
                        user_action = "PAY_NOW",
                        return_url = request.ReturnUrl,
                        cancel_url = request.CancelUrl
                    }
                }
            }
        });
        var requestId = $"nexus-ord-{request.InvoiceId}-{Guid.NewGuid():N}";

        using var response = await SendAuthenticatedAsync(
            token =>
            {
                var message = new HttpRequestMessage(HttpMethod.Post, "v2/checkout/orders");
                message.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
                message.Headers.Add("PayPal-Request-Id", requestId);
                message.Content = new StringContent(payloadJson, Encoding.UTF8, "application/json");
                return message;
            },
            "create PayPal checkout order",
            cancellationToken);

        var body = await response.Content.ReadAsStringAsync(cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            logger.LogWarning("PayPal CreateOrder failed with HTTP {Status}: {Body}", (int)response.StatusCode, body);
            throw new UseCaseException(UseCaseFailure.ServiceUnavailable, ExtractPayPalError(body, "PayPal Sandbox rejected the checkout order request."));
        }

        using var doc = JsonDocument.Parse(body);
        var root = doc.RootElement;
        var orderId = root.TryGetProperty("id", out var idEl) ? idEl.GetString() : null;
        string? approveUrl = null;
        if (root.TryGetProperty("links", out var linksEl) && linksEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var link in linksEl.EnumerateArray())
            {
                var rel = link.TryGetProperty("rel", out var relEl) ? relEl.GetString() : null;
                if (rel is "payer-action" or "approve")
                {
                    approveUrl = link.TryGetProperty("href", out var hrefEl) ? hrefEl.GetString() : null;
                    if (!string.IsNullOrWhiteSpace(approveUrl)) break;
                }
            }
        }

        if (string.IsNullOrWhiteSpace(orderId) || string.IsNullOrWhiteSpace(approveUrl))
            throw new UseCaseException(UseCaseFailure.ServiceUnavailable, "PayPal Sandbox did not return a valid approval URL.");

        return new PayPalCreatedOrder(orderId, approveUrl);
    }

    public async Task<PayPalCapturedOrder> CaptureOrderAsync(
        string paypalOrderId,
        string expectedCustomId,
        decimal expectedAmount,
        CancellationToken cancellationToken = default)
    {
        EnsureConfigured();

        // 1. Inspect the PayPal order first to verify custom_id, currency, amount, and status BEFORE capturing funds.
        using (var getRes = await GetOrderHttpAsync(paypalOrderId, cancellationToken))
        {
            var getBody = await getRes.Content.ReadAsStringAsync(cancellationToken);
            if (getRes.StatusCode == HttpStatusCode.NotFound)
                throw new UseCaseException(UseCaseFailure.NotFound, "PayPal order was not found.");
            if (!getRes.IsSuccessStatusCode)
            {
                logger.LogWarning("PayPal GetOrder {OrderId} failed with HTTP {Status}: {Body}", paypalOrderId, (int)getRes.StatusCode, getBody);
                throw new UseCaseException(UseCaseFailure.ServiceUnavailable, ExtractPayPalError(getBody, "Could not verify PayPal order status."));
            }

            using var getDoc = JsonDocument.Parse(getBody);
            var root = getDoc.RootElement;
            var orderStatus = root.TryGetProperty("status", out var statusEl) ? statusEl.GetString() : null;
            var customId = ExtractCustomId(root);
            if (!string.Equals(customId, expectedCustomId, StringComparison.Ordinal))
                throw new UseCaseException(UseCaseFailure.Conflict, "PayPal order does not belong to this account or current invoice.");

            if (string.Equals(orderStatus, "COMPLETED", StringComparison.OrdinalIgnoreCase))
                return ParseCompletedCapture(root, paypalOrderId, expectedAmount);

            if (!string.Equals(orderStatus, "APPROVED", StringComparison.OrdinalIgnoreCase))
                throw new UseCaseException(UseCaseFailure.InvalidInput, $"PayPal checkout has not been approved yet (status: {orderStatus ?? "UNKNOWN"}).");

            ValidateOrderPurchaseAmount(root, expectedAmount);
        }

        // 2. Capture the approved order with an idempotent PayPal-Request-Id.
        using var capRes = await SendAuthenticatedAsync(
            token =>
            {
                var capReq = new HttpRequestMessage(HttpMethod.Post, $"v2/checkout/orders/{Uri.EscapeDataString(paypalOrderId)}/capture");
                capReq.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
                capReq.Headers.Add("PayPal-Request-Id", $"nexus-cap-{paypalOrderId}");
                capReq.Content = new StringContent("{}", Encoding.UTF8, "application/json");
                return capReq;
            },
            "capture PayPal order",
            cancellationToken);

        var capBody = await capRes.Content.ReadAsStringAsync(cancellationToken);
        if (!capRes.IsSuccessStatusCode)
        {
            // Under concurrent double-submit, PayPal returns HTTP 422 ORDER_ALREADY_CAPTURED: recover via GET.
            if (capRes.StatusCode == HttpStatusCode.UnprocessableEntity &&
                capBody.Contains("ORDER_ALREADY_CAPTURED", StringComparison.OrdinalIgnoreCase))
            {
                using var retryGetRes = await GetOrderHttpAsync(paypalOrderId, cancellationToken);
                var retryGetBody = await retryGetRes.Content.ReadAsStringAsync(cancellationToken);
                if (retryGetRes.IsSuccessStatusCode)
                {
                    using var retryDoc = JsonDocument.Parse(retryGetBody);
                    var retryRoot = retryDoc.RootElement;
                    if (string.Equals(ExtractCustomId(retryRoot), expectedCustomId, StringComparison.Ordinal))
                        return ParseCompletedCapture(retryRoot, paypalOrderId, expectedAmount);
                }
            }

            logger.LogWarning("PayPal CaptureOrder {OrderId} failed with HTTP {Status}: {Body}", paypalOrderId, (int)capRes.StatusCode, capBody);
            throw new UseCaseException(UseCaseFailure.Conflict, ExtractPayPalError(capBody, "PayPal could not capture this payment."));
        }

        using var capDoc = JsonDocument.Parse(capBody);
        return ParseCompletedCapture(capDoc.RootElement, paypalOrderId, expectedAmount);
    }

    private Task<HttpResponseMessage> GetOrderHttpAsync(string paypalOrderId, CancellationToken cancellationToken) =>
        SendAuthenticatedAsync(
            token =>
            {
                var getReq = new HttpRequestMessage(HttpMethod.Get, $"v2/checkout/orders/{Uri.EscapeDataString(paypalOrderId)}");
                getReq.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
                return getReq;
            },
            "inspect PayPal order",
            cancellationToken);

    private static void ValidateOrderPurchaseAmount(JsonElement root, decimal expectedAmount)
    {
        if (!root.TryGetProperty("purchase_units", out var units) ||
            units.ValueKind != JsonValueKind.Array ||
            units.GetArrayLength() == 0)
            throw new UseCaseException(UseCaseFailure.Conflict, "PayPal order is missing purchase unit details.");

        var unit = units[0];
        if (!unit.TryGetProperty("amount", out var amountEl) ||
            !amountEl.TryGetProperty("currency_code", out var currencyEl) ||
            !amountEl.TryGetProperty("value", out var valueEl))
            throw new UseCaseException(UseCaseFailure.Conflict, "PayPal order is missing payment amount details.");

        var currency = currencyEl.GetString() ?? "";
        var rawValue = valueEl.GetString() ?? "";
        if (!string.Equals(currency, "USD", StringComparison.OrdinalIgnoreCase) ||
            !decimal.TryParse(rawValue, NumberStyles.Number, CultureInfo.InvariantCulture, out var approvedAmount))
            throw new UseCaseException(UseCaseFailure.Conflict, "PayPal order has an invalid currency or amount.");

        if (approvedAmount != expectedAmount)
            throw new UseCaseException(
                UseCaseFailure.Conflict,
                $"PayPal order amount (${approvedAmount:0.00}) does not match current invoice balance (${expectedAmount:0.00}). Refresh and start a new checkout.");
    }

    private static string? ExtractCustomId(JsonElement root)
    {
        if (!root.TryGetProperty("purchase_units", out var units) || units.ValueKind != JsonValueKind.Array || units.GetArrayLength() == 0)
            return null;
        var unit = units[0];
        if (unit.TryGetProperty("custom_id", out var direct) && direct.ValueKind == JsonValueKind.String)
            return direct.GetString();
        if (unit.TryGetProperty("payments", out var payments) &&
            payments.TryGetProperty("captures", out var captures) &&
            captures.ValueKind == JsonValueKind.Array &&
            captures.GetArrayLength() > 0 &&
            captures[0].TryGetProperty("custom_id", out var capCustom))
            return capCustom.GetString();
        return null;
    }

    private static PayPalCapturedOrder ParseCompletedCapture(JsonElement root, string paypalOrderId, decimal expectedAmount)
    {
        string? payerEmail = null;
        if (root.TryGetProperty("payer", out var payerEl) && payerEl.TryGetProperty("email_address", out var emailEl))
            payerEmail = emailEl.GetString();

        if (!root.TryGetProperty("purchase_units", out var units) || units.ValueKind != JsonValueKind.Array || units.GetArrayLength() == 0)
            throw new UseCaseException(UseCaseFailure.Conflict, "PayPal capture response did not include purchase units.");

        var unit = units[0];
        if (!unit.TryGetProperty("payments", out var payments) ||
            !payments.TryGetProperty("captures", out var captures) ||
            captures.ValueKind != JsonValueKind.Array ||
            captures.GetArrayLength() == 0)
            throw new UseCaseException(UseCaseFailure.Conflict, "PayPal capture response did not include a completed capture.");

        var capture = captures[0];
        var captureId = capture.TryGetProperty("id", out var idEl) ? idEl.GetString() : null;
        var captureStatus = capture.TryGetProperty("status", out var statusEl) ? statusEl.GetString() : null;
        if (string.IsNullOrWhiteSpace(captureId) || !string.Equals(captureStatus, "COMPLETED", StringComparison.OrdinalIgnoreCase))
            throw new UseCaseException(UseCaseFailure.Conflict, $"PayPal capture did not complete (status: {captureStatus ?? "UNKNOWN"}).");

        if (!capture.TryGetProperty("amount", out var amountEl) ||
            !amountEl.TryGetProperty("currency_code", out var currencyEl) ||
            !amountEl.TryGetProperty("value", out var valueEl))
            throw new UseCaseException(UseCaseFailure.Conflict, "PayPal capture response was missing payment amount details.");

        var currency = currencyEl.GetString() ?? "";
        var rawValue = valueEl.GetString() ?? "";
        if (!string.Equals(currency, "USD", StringComparison.OrdinalIgnoreCase) ||
            !decimal.TryParse(rawValue, NumberStyles.Number, CultureInfo.InvariantCulture, out var capturedAmount))
            throw new UseCaseException(UseCaseFailure.Conflict, "PayPal capture returned an invalid currency or amount.");

        if (capturedAmount != expectedAmount)
            throw new UseCaseException(UseCaseFailure.Conflict, $"PayPal captured amount (${capturedAmount:0.00}) does not match invoice balance (${expectedAmount:0.00}).");

        return new PayPalCapturedOrder(paypalOrderId, captureId, payerEmail, capturedAmount, "USD");
    }

    private async Task<HttpResponseMessage> SendAuthenticatedAsync(
        Func<string, HttpRequestMessage> requestFactory,
        string action,
        CancellationToken cancellationToken)
    {
        var token = await GetAccessTokenAsync(forceRefresh: false, cancellationToken);
        using var firstReq = requestFactory(token);
        var response = await SendAsync(firstReq, action, cancellationToken);
        if (response.StatusCode != HttpStatusCode.Unauthorized)
            return response;

        response.Dispose();
        logger.LogInformation("PayPal returned HTTP 401 while attempting to {Action}; refreshing OAuth2 token and retrying once.", action);
        var refreshedToken = await GetAccessTokenAsync(forceRefresh: true, cancellationToken);
        using var retryReq = requestFactory(refreshedToken);
        return await SendAsync(retryReq, action, cancellationToken);
    }

    private async Task<string> GetAccessTokenAsync(bool forceRefresh, CancellationToken cancellationToken)
    {
        var snapshot = tokenCache;
        if (!forceRefresh && snapshot is not null && DateTime.UtcNow < snapshot.ExpiresUtc)
            return snapshot.Token;

        await tokenLock.WaitAsync(cancellationToken);
        try
        {
            snapshot = tokenCache;
            if (!forceRefresh && snapshot is not null && DateTime.UtcNow < snapshot.ExpiresUtc)
                return snapshot.Token;

            using var req = new HttpRequestMessage(HttpMethod.Post, "v1/oauth2/token");
            var basic = Convert.ToBase64String(Encoding.ASCII.GetBytes($"{clientId}:{clientSecret}"));
            req.Headers.Authorization = new AuthenticationHeaderValue("Basic", basic);
            req.Content = new FormUrlEncodedContent([new KeyValuePair<string, string>("grant_type", "client_credentials")]);

            using var res = await SendAsync(req, "authenticate with PayPal Sandbox", cancellationToken);
            var body = await res.Content.ReadAsStringAsync(cancellationToken);
            if (!res.IsSuccessStatusCode)
            {
                tokenCache = null;
                logger.LogWarning("PayPal OAuth2 token request failed with HTTP {Status}: {Body}", (int)res.StatusCode, body);
                throw new UseCaseException(UseCaseFailure.ServiceUnavailable, "Online PayPal checkout is temporarily unavailable. Please retry later.");
            }

            using var doc = JsonDocument.Parse(body);
            var token = doc.RootElement.TryGetProperty("access_token", out var tokenEl) ? tokenEl.GetString() : null;
            var expiresIn = doc.RootElement.TryGetProperty("expires_in", out var expEl) && expEl.TryGetInt32(out var secs) ? secs : 300;
            if (string.IsNullOrWhiteSpace(token))
                throw new UseCaseException(UseCaseFailure.ServiceUnavailable, "Online PayPal checkout is temporarily unavailable. Please retry later.");

            var updated = new CachedTokenEntry(token, DateTime.UtcNow.AddSeconds(Math.Max(60, expiresIn - 60)));
            tokenCache = updated;
            return updated.Token;
        }
        finally
        {
            tokenLock.Release();
        }
    }

    private void EnsureConfigured()
    {
        if (!IsConfigured)
        {
            logger.LogWarning("PayPal checkout requested while PayPal credentials are not configured.");
            throw new UseCaseException(
                UseCaseFailure.ServiceUnavailable,
                "Online PayPal checkout is temporarily unavailable. Please contact Billing or retry later.");
        }
    }

    private string ResolveAbsoluteHttpUrl(string? candidate, string fallback, string settingName)
    {
        if (!string.IsNullOrWhiteSpace(candidate))
        {
            var trimmed = candidate.Trim().TrimEnd('/');
            if (Uri.TryCreate(trimmed, UriKind.Absolute, out var uri) &&
                (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps))
            {
                return trimmed;
            }
            logger.LogWarning("Invalid {SettingName} '{Candidate}'; falling back to default.", settingName, candidate);
        }
        return fallback;
    }

    private static string? FirstNonWhiteSpace(params string?[] values)
    {
        foreach (var value in values)
        {
            if (!string.IsNullOrWhiteSpace(value))
                return value.Trim();
        }
        return null;
    }

    private async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, string action, CancellationToken cancellationToken)
    {
        try
        {
            return await http.SendAsync(request, cancellationToken);
        }
        catch (HttpRequestException ex)
        {
            logger.LogWarning(ex, "Network error while attempting to {Action}", action);
            throw new UseCaseException(UseCaseFailure.ServiceUnavailable, $"Unable to reach PayPal Sandbox to {action}. Please retry shortly.");
        }
        catch (TaskCanceledException ex) when (!cancellationToken.IsCancellationRequested)
        {
            logger.LogWarning(ex, "Timeout while attempting to {Action}", action);
            throw new UseCaseException(UseCaseFailure.ServiceUnavailable, $"Timed out waiting for PayPal Sandbox to {action}. Please retry.");
        }
    }

    private static string ExtractPayPalError(string rawBody, string fallback)
    {
        try
        {
            using var doc = JsonDocument.Parse(rawBody);
            var root = doc.RootElement;
            if (root.TryGetProperty("details", out var details) && details.ValueKind == JsonValueKind.Array && details.GetArrayLength() > 0)
            {
                var d = details[0];
                var issue = d.TryGetProperty("issue", out var iEl) ? iEl.GetString() : null;
                var desc = d.TryGetProperty("description", out var dEl) ? dEl.GetString() : null;
                if (!string.IsNullOrWhiteSpace(desc))
                    return !string.IsNullOrWhiteSpace(issue) ? $"{desc} ({issue})" : desc;
            }
            if (root.TryGetProperty("message", out var msgEl) && !string.IsNullOrWhiteSpace(msgEl.GetString()))
                return msgEl.GetString()!;
        }
        catch (JsonException)
        {
            // Fall through to generic message
        }
        return fallback;
    }

    public void ReportSettlementFailure(
        string paypalOrderId,
        string captureId,
        string accountId,
        long invoiceId,
        decimal amount,
        Exception exception)
    {
        logger.LogCritical(
            exception,
            "PayPal capture {CaptureId} (Order {PayPalOrderId}, Amount {Amount}) succeeded at gateway but ledger settlement failed for Account {AccountId} Invoice {InvoiceId}",
            captureId,
            paypalOrderId,
            amount,
            accountId,
            invoiceId);
    }

    public void Dispose()
    {
        http.Dispose();
        tokenLock.Dispose();
    }
}
