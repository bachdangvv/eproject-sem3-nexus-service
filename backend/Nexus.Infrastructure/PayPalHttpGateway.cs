using System.Globalization;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using Nexus.Application;

namespace Nexus.Infrastructure;

/// <summary>HTTP client implementation for PayPal Orders API v2 (OAuth2 token caching, create, capture).</summary>
public sealed class PayPalHttpGateway(
    HttpClient httpClient,
    PayPalOptions options,
    ILogger<PayPalHttpGateway> logger) : IPayPalGateway
{
    private static readonly SemaphoreSlim TokenLock = new(1, 1);
    private static string? _cachedTokenKey;
    private static string? _cachedToken;
    private static DateTimeOffset _tokenExpiresAt = DateTimeOffset.MinValue;

    public async Task<PayPalGatewayCreateResult> CreateOrderAsync(
        PayPalGatewayCreateRequest request,
        CancellationToken cancellationToken = default)
    {
        var token = await GetAccessTokenAsync(cancellationToken);
        var amountValue = request.Amount.ToString("0.00", CultureInfo.InvariantCulture);

        var payload = new
        {
            intent = "CAPTURE",
            purchase_units = new[]
            {
                new
                {
                    reference_id = request.AccountId,
                    custom_id = $"{request.AccountId}:{request.InvoiceId}",
                    description = request.Description.Length > 127 ? request.Description[..127] : request.Description,
                    amount = new
                    {
                        currency_code = request.Currency,
                        value = amountValue
                    }
                }
            },
            application_context = new
            {
                brand_name = "Nexus Service",
                shipping_preference = "NO_SHIPPING",
                user_action = "PAY_NOW"
            }
        };

        using var message = new HttpRequestMessage(HttpMethod.Post, $"{options.ResolvedBaseUrl}/v2/checkout/orders");
        message.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        message.Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");

        using var response = await SendAsync(message, "create PayPal order", cancellationToken);
        var body = await response.Content.ReadAsStringAsync(cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            logger.LogWarning("PayPal create order failed with HTTP {Status}: {Body}", (int)response.StatusCode, body);
            throw new UseCaseException(UseCaseFailure.Conflict, ExtractPayPalError(body, "Unable to initialize PayPal checkout order."));
        }

        using var doc = JsonDocument.Parse(body);
        var root = doc.RootElement;
        var id = root.TryGetProperty("id", out var idEl) ? idEl.GetString() : null;
        var status = root.TryGetProperty("status", out var statusEl) ? statusEl.GetString() : "CREATED";
        if (string.IsNullOrWhiteSpace(id))
            throw new UseCaseException(UseCaseFailure.Conflict, "PayPal did not return an order ID.");

        return new PayPalGatewayCreateResult(id, status ?? "CREATED");
    }

    public async Task<PayPalGatewayCaptureResult> CaptureOrderAsync(
        string payPalOrderId,
        CancellationToken cancellationToken = default)
    {
        var token = await GetAccessTokenAsync(cancellationToken);
        var encodedId = Uri.EscapeDataString(payPalOrderId.Trim());

        using var message = new HttpRequestMessage(HttpMethod.Post, $"{options.ResolvedBaseUrl}/v2/checkout/orders/{encodedId}/capture");
        message.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        message.Content = new StringContent("{}", Encoding.UTF8, "application/json");

        using var response = await SendAsync(message, "capture PayPal order", cancellationToken);
        var body = await response.Content.ReadAsStringAsync(cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            logger.LogWarning("PayPal capture failed for {OrderId} with HTTP {Status}: {Body}", payPalOrderId, (int)response.StatusCode, body);
            throw new UseCaseException(UseCaseFailure.Conflict, ExtractPayPalError(body, "PayPal could not capture this payment."));
        }

        using var doc = JsonDocument.Parse(body);
        var root = doc.RootElement;
        var orderStatus = root.TryGetProperty("status", out var statusEl) ? statusEl.GetString() ?? "" : "";
        string? payerEmail = null;
        if (root.TryGetProperty("payer", out var payerEl) &&
            payerEl.ValueKind == JsonValueKind.Object &&
            payerEl.TryGetProperty("email_address", out var emailEl))
        {
            payerEmail = emailEl.GetString();
        }

        string captureId = "";
        string captureStatus = orderStatus;
        decimal capturedAmount = 0m;
        string currency = "";

        if (root.TryGetProperty("purchase_units", out var unitsEl) &&
            unitsEl.ValueKind == JsonValueKind.Array &&
            unitsEl.GetArrayLength() > 0)
        {
            var firstUnit = unitsEl[0];
            if (firstUnit.TryGetProperty("payments", out var paymentsEl) &&
                paymentsEl.TryGetProperty("captures", out var capturesEl) &&
                capturesEl.ValueKind == JsonValueKind.Array &&
                capturesEl.GetArrayLength() > 0)
            {
                var firstCapture = capturesEl[0];
                captureId = firstCapture.TryGetProperty("id", out var capIdEl) ? capIdEl.GetString() ?? "" : "";
                captureStatus = firstCapture.TryGetProperty("status", out var capStatusEl) ? capStatusEl.GetString() ?? orderStatus : orderStatus;
                if (firstCapture.TryGetProperty("amount", out var amountEl))
                {
                    currency = amountEl.TryGetProperty("currency_code", out var curEl) ? curEl.GetString() ?? "" : "";
                    var rawVal = amountEl.TryGetProperty("value", out var valEl) ? valEl.GetString() : null;
                    if (!string.IsNullOrWhiteSpace(rawVal))
                        decimal.TryParse(rawVal, NumberStyles.Number, CultureInfo.InvariantCulture, out capturedAmount);
                }
            }
        }

        return new PayPalGatewayCaptureResult(
            payPalOrderId,
            captureStatus,
            captureId,
            capturedAmount,
            currency,
            payerEmail);
    }

    private async Task<string> GetAccessTokenAsync(CancellationToken cancellationToken)
    {
        var cacheKey = $"{options.ResolvedBaseUrl}|{options.ClientId.Trim()}";
        if (_cachedTokenKey == cacheKey && !string.IsNullOrEmpty(_cachedToken) && DateTimeOffset.UtcNow < _tokenExpiresAt)
            return _cachedToken;

        await TokenLock.WaitAsync(cancellationToken);
        try
        {
            if (_cachedTokenKey == cacheKey && !string.IsNullOrEmpty(_cachedToken) && DateTimeOffset.UtcNow < _tokenExpiresAt)
                return _cachedToken;

            var credentials = Convert.ToBase64String(Encoding.ASCII.GetBytes($"{options.ClientId.Trim()}:{options.ClientSecret.Trim()}"));
            using var message = new HttpRequestMessage(HttpMethod.Post, $"{options.ResolvedBaseUrl}/v1/oauth2/token");
            message.Headers.Authorization = new AuthenticationHeaderValue("Basic", credentials);
            message.Content = new FormUrlEncodedContent([new KeyValuePair<string, string>("grant_type", "client_credentials")]);

            using var response = await SendAsync(message, "authenticate with PayPal", cancellationToken);
            var body = await response.Content.ReadAsStringAsync(cancellationToken);
            if (!response.IsSuccessStatusCode)
            {
                logger.LogWarning("PayPal OAuth2 token request failed with HTTP {Status}: {Body}", (int)response.StatusCode, body);
                throw new UseCaseException(UseCaseFailure.Conflict, "Unable to authenticate with PayPal Sandbox. Verify PayPal credentials.");
            }

            using var doc = JsonDocument.Parse(body);
            var root = doc.RootElement;
            var accessToken = root.TryGetProperty("access_token", out var tokenEl) ? tokenEl.GetString() : null;
            var expiresIn = root.TryGetProperty("expires_in", out var expEl) && expEl.TryGetInt32(out var seconds) ? seconds : 300;
            if (string.IsNullOrWhiteSpace(accessToken))
                throw new UseCaseException(UseCaseFailure.Conflict, "PayPal authentication did not return an access token.");

            _cachedTokenKey = cacheKey;
            _cachedToken = accessToken;
            _tokenExpiresAt = DateTimeOffset.UtcNow.AddSeconds(Math.Max(60, expiresIn - 60));
            return accessToken;
        }
        finally
        {
            TokenLock.Release();
        }
    }

    private async Task<HttpResponseMessage> SendAsync(HttpRequestMessage message, string operation, CancellationToken cancellationToken)
    {
        try
        {
            return await httpClient.SendAsync(message, cancellationToken);
        }
        catch (HttpRequestException ex)
        {
            logger.LogWarning(ex, "Network error while attempting to {Operation}.", operation);
            throw new UseCaseException(UseCaseFailure.Conflict, $"Unable to reach PayPal Sandbox to {operation}. Try again in a moment.");
        }
        catch (TaskCanceledException ex) when (!cancellationToken.IsCancellationRequested)
        {
            logger.LogWarning(ex, "Timeout while attempting to {Operation}.", operation);
            throw new UseCaseException(UseCaseFailure.Conflict, $"PayPal Sandbox timed out while attempting to {operation}. Try again.");
        }
    }

    private static string ExtractPayPalError(string body, string fallback)
    {
        try
        {
            using var doc = JsonDocument.Parse(body);
            var root = doc.RootElement;
            if (root.TryGetProperty("details", out var details) &&
                details.ValueKind == JsonValueKind.Array &&
                details.GetArrayLength() > 0)
            {
                var first = details[0];
                if (first.TryGetProperty("description", out var desc) && !string.IsNullOrWhiteSpace(desc.GetString()))
                    return $"PayPal error: {desc.GetString()}";
            }
            if (root.TryGetProperty("message", out var msg) && !string.IsNullOrWhiteSpace(msg.GetString()))
                return $"PayPal error: {msg.GetString()}";
        }
        catch (JsonException)
        {
            // Fall through to generic message
        }
        return fallback;
    }
}
