using System.Collections.Concurrent;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading.Channels;
using FirebaseAdmin;
using FirebaseAdmin.Messaging;
using Google.Apis.Auth.OAuth2;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Nexus.Application;

namespace Nexus.Infrastructure;

/// <summary>
/// Sends best-effort Firebase Cloud Messaging (FCM) staff topic and per-customer device notifications asynchronously via a bounded background channel.
/// Strictly opt-in via Firebase:Enabled=true; degrades gracefully without blocking HTTP workflow transactions.
/// </summary>
public sealed class FirebasePushNotificationPublisher : BackgroundService, IPushNotificationPublisher
{
    private const string AndroidChannelId = "nexus_updates";
    private const string AndroidNotificationIcon = "ic_stat_nexus";
    private const int ChannelCapacity = 256;
    private const int MaxTitleChars = 100;
    private const int MaxTitleUtf8Bytes = 100;
    private const int MaxBodyChars = 200;
    private const int MaxBodyUtf8Bytes = 200;
    private const int MaxDataValueBytes = 200;

    private static readonly Regex ValidTopicPattern = new("^[a-zA-Z0-9-_.~%]{1,900}$", RegexOptions.Compiled);
    private static readonly TimeSpan DefaultSendTimeout = TimeSpan.FromSeconds(5);

    private readonly IConfiguration _configuration;
    private readonly IHostEnvironment _environment;
    private readonly ILogger<FirebasePushNotificationPublisher> _logger;
    private readonly IServiceScopeFactory? _scopeFactory;
    private readonly bool _enabled;
    private readonly TimeSpan _sendTimeout;
    private readonly Func<Message, CancellationToken, Task<string>>? _sendOverride;
    private readonly Lazy<FirebaseMessaging?> _lazyMessaging;
    private readonly Channel<PushWorkItem> _channel;

    public FirebasePushNotificationPublisher(
        IConfiguration configuration,
        IHostEnvironment environment,
        ILogger<FirebasePushNotificationPublisher> logger,
        IServiceScopeFactory? scopeFactory = null)
        : this(configuration, environment, logger, sendTimeout: null, sendOverride: null, scopeFactory: scopeFactory)
    {
    }

    internal FirebasePushNotificationPublisher(
        IConfiguration configuration,
        IHostEnvironment environment,
        ILogger<FirebasePushNotificationPublisher> logger,
        TimeSpan? sendTimeout,
        Func<Message, CancellationToken, Task<string>>? sendOverride,
        IServiceScopeFactory? scopeFactory = null)
    {
        _configuration = configuration;
        _environment = environment;
        _logger = logger;
        _scopeFactory = scopeFactory;
        _enabled = ParseEnabled(configuration);
        _sendTimeout = sendTimeout ?? DefaultSendTimeout;
        _sendOverride = sendOverride;
        _lazyMessaging = new Lazy<FirebaseMessaging?>(InitializeMessaging, LazyThreadSafetyMode.ExecutionAndPublication);
        _channel = Channel.CreateBounded<PushWorkItem>(new BoundedChannelOptions(ChannelCapacity)
        {
            FullMode = BoundedChannelFullMode.DropOldest,
            SingleReader = true,
            SingleWriter = false
        });
    }

    internal bool IsEnabled => _enabled;

    public Task NotifyTopicAsync(
        string topic,
        string title,
        string body,
        IReadOnlyDictionary<string, string>? data = null,
        CancellationToken cancellationToken = default)
    {
        if (!_enabled) return Task.CompletedTask;

        var trimmedTopic = topic?.Trim();
        if (string.IsNullOrEmpty(trimmedTopic) || !ValidTopicPattern.IsMatch(trimmedTopic))
        {
            _logger.LogWarning("Skipping FCM push with invalid topic name.");
            return Task.CompletedTask;
        }

        var safeTitle = TruncateUtf8(title, MaxTitleChars, MaxTitleUtf8Bytes);
        var safeBody = TruncateUtf8(body, MaxBodyChars, MaxBodyUtf8Bytes);
        if (string.IsNullOrEmpty(safeTitle) && string.IsNullOrEmpty(safeBody))
        {
            return Task.CompletedTask;
        }

        var payload = BuildPayloadData(safeTitle, safeBody, data);
        var message = BuildMessage(topic: trimmedTopic, token: null, safeTitle, safeBody, payload);
        _channel.Writer.TryWrite(PushWorkItem.ForTopic(trimmedTopic, safeTitle, safeBody, payload, message));
        return Task.CompletedTask;
    }

    public Task NotifyCustomerAsync(
        int customerId,
        string title,
        string body,
        IReadOnlyDictionary<string, string>? data = null,
        CancellationToken cancellationToken = default)
    {
        if (!_enabled || customerId <= 0 || _scopeFactory is null)
            return Task.CompletedTask;

        var safeTitle = TruncateUtf8(title, MaxTitleChars, MaxTitleUtf8Bytes);
        var safeBody = TruncateUtf8(body, MaxBodyChars, MaxBodyUtf8Bytes);
        if (string.IsNullOrEmpty(safeTitle) && string.IsNullOrEmpty(safeBody))
        {
            return Task.CompletedTask;
        }

        var payload = BuildPayloadData(safeTitle, safeBody, data);
        _channel.Writer.TryWrite(PushWorkItem.ForCustomer(customerId, safeTitle, safeBody, payload));
        return Task.CompletedTask;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!_enabled)
        {
            _logger.LogInformation("Firebase push notifications disabled (set Firebase:Enabled=true to enable).");
            return;
        }

        try
        {
            await foreach (var item in _channel.Reader.ReadAllAsync(stoppingToken))
            {
                await DispatchItemAsync(item, stoppingToken);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // Normal host shutdown.
        }
    }

    public override Task StopAsync(CancellationToken cancellationToken)
    {
        _channel.Writer.TryComplete();
        return base.StopAsync(cancellationToken);
    }

    private async Task DispatchItemAsync(PushWorkItem item, CancellationToken stoppingToken)
    {
        if (item.CustomerId.HasValue)
        {
            await DispatchCustomerItemAsync(item, stoppingToken);
            return;
        }

        if (item.TopicMessage is null)
            return;

        using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
        timeoutCts.CancelAfter(_sendTimeout);

        try
        {
            string? messageId;
            if (_sendOverride is not null)
            {
                messageId = await _sendOverride(item.TopicMessage, timeoutCts.Token);
            }
            else
            {
                var messaging = _lazyMessaging.Value;
                if (messaging is null) return;
                messageId = await messaging.SendAsync(item.TopicMessage, timeoutCts.Token);
            }

            _logger.LogInformation("Sent FCM push to topic {Topic}: {Title} (id: {MessageId})", item.Topic, item.Title, messageId);
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            throw;
        }
        catch (OperationCanceledException ex)
        {
            _logger.LogWarning(
                ex,
                "Best-effort FCM push to topic {Topic} timed out after {TimeoutSeconds:0.##}s for '{Title}'.",
                item.Topic,
                _sendTimeout.TotalSeconds,
                item.Title);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Best-effort FCM push to topic {Topic} failed for '{Title}'.", item.Topic, item.Title);
        }
    }

    private async Task DispatchCustomerItemAsync(PushWorkItem item, CancellationToken stoppingToken)
    {
        if (_scopeFactory is null || item.CustomerId is not int customerId)
            return;

        FirebaseMessaging? messaging = null;
        if (_sendOverride is null)
        {
            messaging = _lazyMessaging.Value;
            if (messaging is null) return;
        }

        IReadOnlyList<string> tokens;
        try
        {
            using var scope = _scopeFactory.CreateScope();
            var tokenStore = scope.ServiceProvider.GetRequiredService<IPushTokenStore>();
            tokens = await tokenStore.ListCustomerTokensAsync(customerId, stoppingToken);
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed to load push tokens for customer {CustomerId}.", customerId);
            return;
        }

        if (tokens.Count == 0)
            return;

        var staleTokens = new ConcurrentBag<string>();
        using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
        timeoutCts.CancelAfter(_sendTimeout);

        await Task.WhenAll(tokens.Select(token =>
            SendToCustomerTokenAsync(customerId, token, item, messaging, staleTokens, timeoutCts.Token, stoppingToken)));

        if (staleTokens.IsEmpty)
            return;

        var staleList = staleTokens.ToArray();
        try
        {
            using var pruneScope = _scopeFactory.CreateScope();
            var tokenStore = pruneScope.ServiceProvider.GetRequiredService<IPushTokenStore>();
            await tokenStore.RemoveTokensAsync(staleList, stoppingToken);
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed to prune {Count} stale FCM token(s) for customer {CustomerId}.", staleList.Length, customerId);
        }
    }

    private async Task SendToCustomerTokenAsync(
        int customerId,
        string token,
        PushWorkItem item,
        FirebaseMessaging? messaging,
        ConcurrentBag<string> staleTokens,
        CancellationToken sendToken,
        CancellationToken stoppingToken)
    {
        var message = BuildMessage(topic: null, token: token, item.Title, item.Body, item.Data);
        try
        {
            var messageId = _sendOverride is not null
                ? await _sendOverride(message, sendToken)
                : await messaging!.SendAsync(message, sendToken);

            _logger.LogInformation(
                "Sent unicast FCM push to customer {CustomerId}: {Title} (id: {MessageId})",
                customerId,
                item.Title,
                messageId);
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            throw;
        }
        catch (OperationCanceledException ex)
        {
            _logger.LogWarning(
                ex,
                "Best-effort unicast FCM push to customer {CustomerId} timed out after {TimeoutSeconds:0.##}s for '{Title}'.",
                customerId,
                _sendTimeout.TotalSeconds,
                item.Title);
        }
        catch (FirebaseMessagingException ex) when (ex.MessagingErrorCode is MessagingErrorCode.Unregistered or MessagingErrorCode.InvalidArgument or MessagingErrorCode.SenderIdMismatch)
        {
            staleTokens.Add(token);
            _logger.LogInformation(
                "Pruning invalid/unregistered FCM token for customer {CustomerId} (error: {ErrorCode}).",
                customerId,
                ex.MessagingErrorCode);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Best-effort unicast FCM push to customer {CustomerId} failed for '{Title}'.", customerId, item.Title);
        }
    }

    private FirebaseMessaging? InitializeMessaging()
    {
        if (!_enabled) return null;

        var existingApp = FirebaseApp.DefaultInstance;
        if (existingApp is not null)
        {
            return FirebaseMessaging.GetMessaging(existingApp);
        }

        var credentialsPath = ResolveCredentialsPath();
        if (credentialsPath is null)
        {
            return null;
        }

        try
        {
            var credential = LoadCredentialFromFile(credentialsPath);
            var app = FirebaseApp.Create(new AppOptions { Credential = credential });
            var messaging = FirebaseMessaging.GetMessaging(app);
            _logger.LogInformation("Firebase Admin SDK initialized from {Path}.", credentialsPath);
            return messaging;
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Could not initialize Firebase Admin SDK from {Path}; push notifications disabled.", credentialsPath);
            return null;
        }
    }

    private static GoogleCredential LoadCredentialFromFile(string credentialsPath)
    {
        using var doc = JsonDocument.Parse(File.ReadAllBytes(credentialsPath));
        var type = doc.RootElement.TryGetProperty("type", out var typeProp) && typeProp.ValueKind == JsonValueKind.String
            ? typeProp.GetString()
            : null;

        return type switch
        {
            JsonCredentialParameters.ServiceAccountCredentialType
                or JsonCredentialParameters.AuthorizedUserCredentialType
                or JsonCredentialParameters.ExternalAccountCredentialType
                or JsonCredentialParameters.ImpersonatedServiceAccountCredentialType =>
                CredentialFactory.FromFile(credentialsPath, type),
            _ => throw new InvalidOperationException($"Unsupported Firebase credential JSON type '{type ?? "missing"}'.")
        };
    }

    internal string? ResolveCredentialsPath()
    {
        var explicitConfigured = FirstNonWhiteSpace(
            _configuration["Firebase:CredentialsPath"],
            _configuration["FIREBASE_CREDENTIALS_PATH"],
            _configuration["GOOGLE_APPLICATION_CREDENTIALS"],
            Environment.GetEnvironmentVariable("GOOGLE_APPLICATION_CREDENTIALS"));

        if (explicitConfigured is not null)
        {
            var trimmed = explicitConfigured.Trim();
            if (File.Exists(trimmed))
            {
                return trimmed;
            }

            _logger.LogWarning(
                "Configured Firebase credentials path '{Path}' does not exist; push notifications disabled without falling back to default paths.",
                trimmed);
            return null;
        }

        var contentRoot = _environment.ContentRootPath;
        var fallbacks = new[]
        {
            "/app/secrets/firebase-service-account.json",
            Path.GetFullPath(Path.Combine(contentRoot, "..", "..", "secrets", "firebase-service-account.json")),
            Path.Combine(contentRoot, "secrets", "firebase-service-account.json"),
            Path.Combine(contentRoot, "firebase-service-account.json")
        };

        foreach (var candidate in fallbacks)
        {
            if (File.Exists(candidate))
            {
                return candidate;
            }
        }

        _logger.LogInformation(
            "Firebase push notifications disabled: no service-account key found. " +
            "Mount firebase-service-account.json or set FIREBASE_CREDENTIALS_PATH with Firebase:Enabled=true to enable live pushes.");
        return null;
    }

    private static Dictionary<string, string> BuildPayloadData(
        string title,
        string body,
        IReadOnlyDictionary<string, string>? data)
    {
        var payload = new Dictionary<string, string>(StringComparer.Ordinal);
        if (data is not null)
        {
            foreach (var (key, value) in data)
            {
                if (string.IsNullOrWhiteSpace(key) || value is null) continue;
                var trimmedKey = key.Trim();
                if (IsReservedDataKey(trimmedKey)) continue;
                payload[trimmedKey] = TruncateUtf8(value, MaxDataValueBytes, MaxDataValueBytes);
            }
        }

        // Canonical title/body stay bounded and cannot be overwritten by caller data entries.
        payload["title"] = title;
        payload["body"] = body;
        return payload;
    }

    private static Message BuildMessage(
        string? topic,
        string? token,
        string title,
        string body,
        IReadOnlyDictionary<string, string> payload)
    {
        // Flutter firebase_messaging getToken()/onTokenRefresh supplies FCM registration tokens targeting Message.Token ("token").
#pragma warning disable CS0618
        return new Message
        {
            Topic = topic,
            Token = token,
            Notification = new Notification
            {
                Title = title,
                Body = body
            },
            Android = new AndroidConfig
            {
                Priority = Priority.High,
                Notification = new AndroidNotification
                {
                    ChannelId = AndroidChannelId,
                    Icon = AndroidNotificationIcon
                }
            },
            Data = payload
        };
#pragma warning restore CS0618
    }

    private static bool IsReservedDataKey(string key) =>
        key.Equals("from", StringComparison.OrdinalIgnoreCase) ||
        key.Equals("notification", StringComparison.OrdinalIgnoreCase) ||
        key.Equals("message_type", StringComparison.OrdinalIgnoreCase) ||
        key.StartsWith("google.", StringComparison.OrdinalIgnoreCase) ||
        key.StartsWith("gcm.", StringComparison.OrdinalIgnoreCase);

    private static bool ParseEnabled(IConfiguration configuration)
    {
        var raw = configuration["Firebase:Enabled"] ?? configuration["FIREBASE_ENABLED"];
        return string.Equals(raw?.Trim(), "true", StringComparison.OrdinalIgnoreCase);
    }

    private static string? FirstNonWhiteSpace(params string?[] candidates)
    {
        foreach (var candidate in candidates)
        {
            if (!string.IsNullOrWhiteSpace(candidate))
            {
                return candidate;
            }
        }
        return null;
    }

    internal static string TruncateUtf8(string? value, int maxChars, int maxUtf8Bytes)
    {
        if (string.IsNullOrWhiteSpace(value)) return string.Empty;

        var trimmed = value.Trim();
        var len = Math.Min(trimmed.Length, maxChars);
        if (len > 0 && len < trimmed.Length && char.IsHighSurrogate(trimmed[len - 1]))
        {
            len--;
        }

        while (len > 0 && Encoding.UTF8.GetByteCount(trimmed.AsSpan(0, len)) > maxUtf8Bytes)
        {
            len--;
            if (len > 0 && char.IsHighSurrogate(trimmed[len - 1]))
            {
                len--;
            }
        }

        return len == trimmed.Length ? trimmed : trimmed[..len];
    }

    private sealed record PushWorkItem(
        string? Topic,
        int? CustomerId,
        string Title,
        string Body,
        IReadOnlyDictionary<string, string> Data,
        Message? TopicMessage)
    {
        public static PushWorkItem ForTopic(
            string topic,
            string title,
            string body,
            IReadOnlyDictionary<string, string> data,
            Message message) =>
            new(topic, null, title, body, data, message);

        public static PushWorkItem ForCustomer(
            int customerId,
            string title,
            string body,
            IReadOnlyDictionary<string, string> data) =>
            new(null, customerId, title, body, data, null);
    }
}
