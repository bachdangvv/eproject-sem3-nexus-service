using System.ComponentModel.DataAnnotations;

namespace Nexus.Application;

public sealed record CreatePayPalOrderInput(
    [property: Range(1, long.MaxValue)] long? InvoiceId = null);

public sealed record CapturePayPalOrderInput(
    [property: Required, RegularExpression("^[A-Za-z0-9-]{9,57}$")] string PayPalOrderId,
    [property: Range(1, long.MaxValue)] long? InvoiceId = null);

public sealed record PayPalCreateOrderRequest(
    string AccountId,
    long InvoiceId,
    string InvoiceNumber,
    decimal Amount,
    string Currency,
    string CustomId,
    string ReturnUrl,
    string CancelUrl);

public sealed record PayPalCreatedOrder(
    string PayPalOrderId,
    string ApproveUrl);

public sealed record PayPalCapturedOrder(
    string PayPalOrderId,
    string CaptureId,
    string? PayerEmail,
    decimal Amount,
    string Currency);

public sealed record PayPalOrderView(
    string PayPalOrderId,
    string ApproveUrl,
    string AccountId,
    long InvoiceId,
    string InvoiceNumber,
    decimal Amount,
    string Currency);

public sealed record PayPalCaptureView(
    string PayPalOrderId,
    string CaptureId,
    string? PayerEmail,
    decimal AmountPaid,
    string Currency,
    BillingView Billing);

/// <summary>Port for PayPal REST Orders v2 Sandbox checkout and capture verification.</summary>
public interface IPayPalGateway
{
    bool IsConfigured { get; }
    string DefaultFrontendBaseUrl { get; }

    Task<PayPalCreatedOrder> CreateOrderAsync(
        PayPalCreateOrderRequest request,
        CancellationToken cancellationToken = default);

    Task<PayPalCapturedOrder> CaptureOrderAsync(
        string paypalOrderId,
        string expectedCustomId,
        decimal expectedAmount,
        CancellationToken cancellationToken = default);

    /// <summary>Records an operator-visible critical alert when PayPal captured funds but local ledger settlement failed.</summary>
    void ReportSettlementFailure(
        string paypalOrderId,
        string captureId,
        string accountId,
        long invoiceId,
        decimal amount,
        Exception exception) { }
}
