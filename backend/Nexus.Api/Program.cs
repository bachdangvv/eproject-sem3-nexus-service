using System.Globalization;
using System.Security.Claims;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.HttpOverrides;
using Nexus.Api;
using Nexus.Api.Endpoints;
using Nexus.Application;
using Nexus.Domain;
using Nexus.Infrastructure;

namespace Nexus.Api;

/// <summary>ASP.NET Core Web API host entry point and configuration builder.</summary>
public partial class Program
{
    public static void Main(string[] args) => BuildApp(args).Run();

    /// <summary>Builds and initializes the Nexus WebApplication (shared by runtime host and integration tests).</summary>
    public static WebApplication BuildApp(string[] args)
    {
        // Configure ASP.NET Core services: ProblemDetails, Antiforgery CSRF, Cookie Auth, and Rate Limiting.
        var demo = args.Contains("--demo");
        var builder = WebApplication.CreateBuilder(args.Where(argument => argument != "--demo").ToArray());
        LoadDotEnvOverrides(builder);
        var seedDemoData = string.Equals(builder.Configuration["NexusSeedDemoData"], "true", StringComparison.OrdinalIgnoreCase);
        var allowHttpCookies = demo || string.Equals(builder.Configuration["NexusAllowHttpCookies"], "true", StringComparison.OrdinalIgnoreCase);
        builder.Services.AddProblemDetails();
        builder.Services.AddExceptionHandler<ApiExceptionHandler>();
        builder.Services.AddValidation();
        builder.Services.Configure<ForwardedHeadersOptions>(options =>
        {
            options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
            options.ForwardLimit = 1;
        });
        builder.Services.AddAntiforgery(options =>
        {
            options.HeaderName = "X-CSRF-Token";
            options.Cookie.HttpOnly = true;
            options.Cookie.SameSite = SameSiteMode.Lax;
            options.Cookie.SecurePolicy = allowHttpCookies ? CookieSecurePolicy.SameAsRequest : CookieSecurePolicy.Always;
        });
        builder.Services.Configure<FormOptions>(options =>
        {
            options.MultipartBodyLengthLimit = 12 * 1024 * 1024;
        });
        builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(options =>
        {
            options.Cookie.Name = "Nexus.Session";
            options.Cookie.HttpOnly = true;
            options.Cookie.SecurePolicy = allowHttpCookies ? CookieSecurePolicy.SameAsRequest : CookieSecurePolicy.Always;
            options.Cookie.SameSite = SameSiteMode.Lax;
            options.ExpireTimeSpan = TimeSpan.FromHours(8);
            options.SlidingExpiration = true;
            options.Events.OnValidatePrincipal = async context =>
            {
                var user = context.Principal;
                if (user is null) return;

                var rawId = user.FindFirstValue(ClaimTypes.NameIdentifier);
                var claimRole = user.FindFirstValue(ClaimTypes.Role);
                if (!int.TryParse(rawId, NumberStyles.None, CultureInfo.InvariantCulture, out var actorId) ||
                    actorId <= 0 ||
                    string.IsNullOrEmpty(claimRole))
                {
                    context.RejectPrincipal();
                    await context.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
                    return;
                }

                var staffStore = context.HttpContext.RequestServices.GetRequiredService<IStaffStore>();
                var employee = await staffStore.FindEmployeeByIdAsync(actorId);
                // Staff sessions revoke immediately on deactivation, role change, or credential rotation; Customer deactivation keeps 403 via CustomerPortalService.
                var isCustomer = employee is not null && string.Equals(employee.Role, Roles.Customer, StringComparison.Ordinal);
                var invalid = employee is null ||
                    !string.Equals(employee.Role, claimRole, StringComparison.Ordinal) ||
                    (!employee.Active && !isCustomer) ||
                    ((employee.Active || !isCustomer) && !AuthSession.MatchesSecurityStamp(user, employee));
                if (invalid)
                {
                    context.RejectPrincipal();
                    await context.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
                }
            };
            options.Events.OnRedirectToLogin = context =>
            {
                context.Response.StatusCode = 401;
                return Task.CompletedTask;
            };
            options.Events.OnRedirectToAccessDenied = context =>
            {
                context.Response.StatusCode = 403;
                return Task.CompletedTask;
            };
        });
        builder.Services.AddAuthorization();
        builder.Services.AddSingleton<IDocumentStorage, LocalDocumentStorage>();
        builder.Services.AddScoped<StaffService>();
        builder.Services.AddScoped<CatalogService>();
        builder.Services.AddScoped<OperationsService>();
        builder.Services.AddScoped<BillingService>();
        builder.Services.AddScoped<InventoryService>();
        var payPalOptions = new PayPalOptions();
        builder.Configuration.GetSection(PayPalOptions.SectionName).Bind(payPalOptions);
        builder.Services.AddSingleton(payPalOptions);
        if (payPalOptions.IsConfigured)
        {
            builder.Services.AddHttpClient<IPayPalGateway, PayPalHttpGateway>(client =>
            {
                client.Timeout = TimeSpan.FromSeconds(20);
            });
        }
        else
        {
            builder.Services.AddSingleton<IPayPalGateway>(NullPayPalGateway.Instance);
        }
        builder.Services.AddScoped<CustomerPortalService>();
        builder.Services.AddScoped<PayPalCheckoutService>();
        builder.Services.AddScoped<DepositService>();
        builder.Services.AddScoped<AdvanceService>();
        builder.Services.AddScoped<OrderWorkflowService>();
        builder.Services.AddScoped<NotificationService>();
        builder.Services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = 429;
            options.AddPolicy("login", context => RateLimitPartition.GetFixedWindowLimiter(
                context.Connection.RemoteIpAddress?.ToString() ?? "local",
                _ => new FixedWindowRateLimiterOptions { PermitLimit = 12, Window = TimeSpan.FromMinutes(1) }));
            options.AddPolicy("password-change", context =>
            {
                var actorKey = context.User.FindFirstValue(ClaimTypes.NameIdentifier);
                var partition = !string.IsNullOrWhiteSpace(actorKey)
                    ? $"actor:{actorKey}"
                    : $"ip:{context.Connection.RemoteIpAddress?.ToString() ?? "local"}";
                return RateLimitPartition.GetFixedWindowLimiter(
                    partition,
                    _ => new FixedWindowRateLimiterOptions { PermitLimit = 20, Window = TimeSpan.FromMinutes(1) });
            });
        });
        if (demo)
        {
            var keyDirectory = Directory.CreateDirectory(Path.Combine(builder.Environment.ContentRootPath, "data", "demo-keys"));
            builder.Services.AddDataProtection().SetApplicationName("Nexus Demo").PersistKeysToFileSystem(keyDirectory);
            var demoPath = Path.Combine(builder.Environment.ContentRootPath, "demo.db");
            builder.Services.AddNexusInfrastructure(true,
                builder.Configuration.GetConnectionString("Demo") ?? $"Data Source={demoPath};Foreign Keys=True");
        }
        else
        {
            var keysPath = builder.Configuration["NEXUS_DATA_PROTECTION_KEYS_PATH"]
                ?? builder.Configuration["DataProtection:KeyDirectory"];
            if (string.IsNullOrWhiteSpace(keysPath) && Directory.Exists("/app/data"))
                keysPath = "/app/data/keys";
            if (!string.IsNullOrWhiteSpace(keysPath))
            {
                var keyDirectory = Directory.CreateDirectory(keysPath.Trim());
                builder.Services.AddDataProtection().SetApplicationName("Nexus").PersistKeysToFileSystem(keyDirectory);
            }
            var sql = builder.Configuration.GetConnectionString("Nexus");
            if (string.IsNullOrWhiteSpace(sql))
                throw new InvalidOperationException("Set ConnectionStrings__Nexus or run the local demo with --demo.");
            builder.Services.AddNexusInfrastructure(false, sql);
        }

        var app = builder.Build();
        if (!demo && app.Environment.IsProduction())
        {
            if (seedDemoData)
                app.Logger.LogCritical("SECURITY WARNING: NexusSeedDemoData=true is enabled in Production, seeding demo accounts with well-known passwords. Disable this flag in production deployments.");
            if (allowHttpCookies)
                app.Logger.LogCritical("SECURITY WARNING: NexusAllowHttpCookies=true is enabled in Production, downgrading session and CSRF cookies to SameAsRequest. Serve over HTTPS with NexusAllowHttpCookies=false.");
        }
        app.Services.InitializeNexusDatabase(demo ? null : app.Configuration["NexusBootstrapPassword"], seedDemoData);

        app.UseForwardedHeaders();
        app.UseExceptionHandler();
        app.UseStatusCodePages();
        app.UseAuthentication();
        app.UseAuthorization();
        app.UseRateLimiter();

        app.MapGet("/healthz", () => Results.Ok(new { status = "ok" })).AllowAnonymous();

        // Enforce X-CSRF-Token validation on all non-GET /api routes and expose session/endpoint groups.
        var api = app.MapGroup("/api");
        api.AddEndpointFilter(async (context, next) =>
        {
            var request = context.HttpContext.Request;
            if (!HttpMethods.IsGet(request.Method))
            {
                var tokens = context.HttpContext.RequestServices.GetRequiredService<IAntiforgery>();
                if (!await tokens.IsRequestValidAsync(context.HttpContext))
                    return Results.Problem("Refresh the session and try again.", statusCode: 400);
            }
            return await next(context);
        });
        api.MapGet("/session", (HttpContext context, IAntiforgery tokens) =>
        {
            int? customerId = int.TryParse(
                context.User.FindFirstValue("customerId"),
                NumberStyles.None,
                CultureInfo.InvariantCulture,
                out var parsedCustomerId) && parsedCustomerId > 0
                ? parsedCustomerId
                : null;
            return new
            {
                csrfToken = tokens.GetAndStoreTokens(context).RequestToken,
                username = context.User.FindFirstValue(ClaimTypes.Name),
                displayName = context.User.FindFirstValue("displayName"),
                role = context.User.FindFirstValue(ClaimTypes.Role),
                customerId,
                customerCode = context.User.FindFirstValue("customerCode")
            };
        });
        api.MapStaff();
        api.MapCatalog();
        api.MapOperations();
        api.MapBilling();
        api.MapInventory();
        api.MapPublic();
        api.MapCustomer();
        api.MapDeposits();
        api.MapAdvances();
        api.MapOrderWorkflow();
        api.MapNotifications();
        api.MapPushTokens();
        return app;
    }

    /// <summary>Loads optional PayPal keys from the nearest repo-root .env file when not already set in the environment.</summary>
    private static void LoadDotEnvOverrides(WebApplicationBuilder builder)
    {
        var envFile = FindDotEnvFile(builder.Environment.ContentRootPath);
        if (envFile is null) return;

        var raw = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var line in File.ReadLines(envFile))
        {
            var trimmed = line.Trim();
            if (trimmed.Length == 0 || trimmed.StartsWith('#')) continue;
            var sep = trimmed.IndexOf('=');
            if (sep <= 0) continue;
            var key = trimmed[..sep].Trim();
            var value = trimmed[(sep + 1)..].Trim();
            if (value.Length >= 2 &&
                ((value.StartsWith('"') && value.EndsWith('"')) ||
                 (value.StartsWith('\'') && value.EndsWith('\''))))
            {
                value = value[1..^1];
            }
            raw[key] = value;
        }

        var mapped = new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase);
        void TryMap(string configKey, params string[] envKeys)
        {
            if (!string.IsNullOrEmpty(builder.Configuration[configKey])) return;
            foreach (var envKey in envKeys)
            {
                if (raw.TryGetValue(envKey, out var value) && !string.IsNullOrWhiteSpace(value))
                {
                    mapped[configKey] = value;
                    return;
                }
            }
        }

        TryMap("PayPal:Enabled", "PayPal__Enabled", "NEXUS_PAYPAL_ENABLED");
        TryMap("PayPal:Environment", "PayPal__Environment", "NEXUS_PAYPAL_ENVIRONMENT");
        TryMap("PayPal:ClientId", "PayPal__ClientId", "NEXUS_PAYPAL_CLIENT_ID");
        TryMap("PayPal:ClientSecret", "PayPal__ClientSecret", "NEXUS_PAYPAL_CLIENT_SECRET");
        TryMap("PayPal:BaseUrl", "PayPal__BaseUrl", "NEXUS_PAYPAL_BASE_URL");

        if (mapped.Count > 0)
        {
            builder.Configuration.AddInMemoryCollection(mapped);
        }
    }

    private static string? FindDotEnvFile(string startDirectory)
    {
        var current = new DirectoryInfo(startDirectory);
        for (var depth = 0; depth < 5 && current is not null; depth++)
        {
            var candidate = Path.Combine(current.FullName, ".env");
            if (File.Exists(candidate)) return candidate;
            current = current.Parent;
        }
        return null;
    }
}
