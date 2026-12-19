using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;
using Nexus.Application;
using Nexus.Domain;
using Nexus.Infrastructure.Persistence;
using Xunit;

namespace Nexus.DepositChecks;

/// <summary>End-to-end HTTP checks covering Employee.SecurityStamp cookie revocation, SSE/FCM cleanup, legacy backfill, and password-change rate limiting.</summary>
internal static class SecurityStampHttpChecks
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public static async Task RunAsync()
    {
        var dir = Path.Combine(Path.GetTempPath(), $"nexus-http-stamp-{Guid.NewGuid():N}");
        Directory.CreateDirectory(dir);
        var dbPath = Path.Combine(dir, "http-stamp.db");

        try
        {
            // Seed a legacy Employee row with empty SecurityStamp before the EmployeeSecurityStamp migration runs
            var opts = new DbContextOptionsBuilder<DemoDb>().UseSqlite($"Data Source={dbPath};Foreign Keys=True").Options;
            int legacyEmpId;
            using (var preDb = new DemoDb(opts))
            {
                await preDb.GetService<IMigrator>().MigrateAsync("20261217102358_CustomerPortalPasswordTracking");
                await preDb.Database.ExecuteSqlInterpolatedAsync(
                    $"INSERT INTO Employees (Username, DisplayName, Role, PasswordHash, Active, PasswordChangedByUser) VALUES ({"legacy.staff"}, {"Legacy Staff"}, {Roles.Billing}, {"fixture-hash"}, {true}, {false})");
                legacyEmpId = await preDb.Database.SqlQuery<int>($"SELECT Id AS Value FROM Employees WHERE Username = {"legacy.staff"}").SingleAsync();
            }

            var app = Nexus.Api.Program.BuildApp([
                "--demo",
                $"--contentRoot={dir}",
                $"--ConnectionStrings:Demo=Data Source={dbPath};Foreign Keys=True",
                "--NexusSeedDemoData=true",
                "--urls=http://127.0.0.1:0"
            ]);

            try
            {
                await app.StartAsync();
                var baseUri = new Uri(app.Urls.First());

                // Verify legacy empty SecurityStamp was backfilled on startup and demo users have deterministic stamps
                int adminDemoId;
                using (var scope = app.Services.CreateScope())
                {
                    var db = scope.ServiceProvider.GetRequiredService<NexusDb>();
                    var legacyEmp = await db.Employees.AsNoTracking().SingleAsync(e => e.Id == legacyEmpId);
                    Assert.False(string.IsNullOrWhiteSpace(legacyEmp.SecurityStamp));
                    Assert.Equal(32, legacyEmp.SecurityStamp.Length);

                    var adminDemo = await db.Employees.AsNoTracking().SingleAsync(e => e.Username == "admin.demo");
                    Assert.Equal("demo-stamp-admin", adminDemo.SecurityStamp);
                    adminDemoId = adminDemo.Id;
                }

                var stream = app.Services.GetRequiredService<INotificationStream>();

                var retail = await SignInAsync(baseUri, "retail.demo", "Nexus-Demo-2026!");
                var adminA = await SignInAsync(baseUri, "admin.demo", "Nexus-Demo-2026!");
                var adminB = await SignInAsync(baseUri, "admin.demo", "Nexus-Demo-2026!");

                // Provision a customer portal login via Retail
                var createdResp = await PostJsonAsync(retail, "/api/customers", new
                {
                    name = "Stamp Guard Customer",
                    phone = "0900112233",
                    address = "12 Stamp Way",
                    cityCode = "101",
                    customerType = "Individual",
                    createPortalLogin = true
                });
                Assert.Equal(HttpStatusCode.Created, createdResp.StatusCode);
                var created = await createdResp.Content.ReadFromJsonAsync<CustomerView>(JsonOptions);
                Assert.NotNull(created);
                Assert.NotNull(created!.PortalUsername);
                Assert.NotNull(created.TemporaryPassword);

                int custEmpId;
                using (var scope = app.Services.CreateScope())
                {
                    var db = scope.ServiceProvider.GetRequiredService<NexusDb>();
                    custEmpId = (await db.Employees.AsNoTracking().SingleAsync(e => e.CustomerId == created.Id)).Id;
                }

                // 1. Self-service password change: re-signs caller cookie, invalidates other session cookies (401), disconnects SSE, purges FCM
                var custA = await SignInAsync(baseUri, created.PortalUsername!, created.TemporaryPassword!);
                var custB = await SignInAsync(baseUri, created.PortalUsername!, created.TemporaryPassword!);

                var sseSub1 = stream.Subscribe(Roles.Customer, created.Id, custEmpId);
                var regToken1 = await PostJsonAsync(custA, "/api/push-tokens", new { token = "fcm_stamp_self_change_000001", platform = "android" });
                Assert.Equal(HttpStatusCode.NoContent, regToken1.StatusCode);

                const string customPass1 = "CustomerSelfPass!2026";
                var selfChangeResp = await PostJsonAsync(custA, "/api/customer/password", new
                {
                    currentPassword = created.TemporaryPassword,
                    newPassword = customPass1
                });
                Assert.Equal(HttpStatusCode.NoContent, selfChangeResp.StatusCode);

                // Caller cookie stays valid; other session gets 401; SSE closed; FCM tokens purged
                Assert.Equal(HttpStatusCode.OK, (await custA.Http.GetAsync("/api/customer/profile")).StatusCode);
                Assert.Equal(HttpStatusCode.Unauthorized, (await custB.Http.GetAsync("/api/customer/profile")).StatusCode);
                Assert.Equal(HttpStatusCode.Unauthorized, (await custB.Http.GetAsync("/api/notifications")).StatusCode);
                Assert.True(sseSub1.Reader.Completion.IsCompleted);
                using (var scope = app.Services.CreateScope())
                {
                    var db = scope.ServiceProvider.GetRequiredService<NexusDb>();
                    Assert.Equal(0, await db.UserDeviceTokens.CountAsync(t => t.EmployeeId == custEmpId));
                }
                await sseSub1.DisposeAsync();

                // 2. Admin reset-password: invalidates all existing customer cookies (401, including SSE stream), disconnects SSE, purges FCM
                var custC = await SignInAsync(baseUri, created.PortalUsername!, customPass1);
                var sseSub2 = stream.Subscribe(Roles.Customer, created.Id, custEmpId);
                Assert.Equal(HttpStatusCode.NoContent,
                    (await PostJsonAsync(custC, "/api/push-tokens", new { token = "fcm_stamp_admin_reset_000002", platform = "ios" })).StatusCode);

                var resetResp = await PostJsonAsync(adminA, $"/api/customers/{created.Id}/portal-login/reset-password", null);
                Assert.Equal(HttpStatusCode.OK, resetResp.StatusCode);
                var resetBody = await resetResp.Content.ReadFromJsonAsync<CustomerPortalLoginView>(JsonOptions);
                Assert.NotNull(resetBody);

                Assert.Equal(HttpStatusCode.Unauthorized, (await custA.Http.GetAsync("/api/customer/profile")).StatusCode);
                Assert.Equal(HttpStatusCode.Unauthorized, (await custC.Http.GetAsync("/api/customer/profile")).StatusCode);
                Assert.Equal(HttpStatusCode.Unauthorized, (await custC.Http.GetAsync("/api/notifications/stream")).StatusCode);
                Assert.True(sseSub2.Reader.Completion.IsCompleted);
                using (var scope = app.Services.CreateScope())
                {
                    var db = scope.ServiceProvider.GetRequiredService<NexusDb>();
                    Assert.Equal(0, await db.UserDeviceTokens.CountAsync(t => t.EmployeeId == custEmpId));
                }
                await sseSub2.DisposeAsync();

                // 3. Admin PUT /api/employees/{id} password update: purges FCM tokens, disconnects SSE, invalidates customer cookie
                var custD = await SignInAsync(baseUri, created.PortalUsername!, resetBody!.TemporaryPassword);
                var sseSub3 = stream.Subscribe(Roles.Customer, created.Id, custEmpId);
                Assert.Equal(HttpStatusCode.NoContent,
                    (await PostJsonAsync(custD, "/api/push-tokens", new { token = "fcm_stamp_put_emp_00000003", platform = "web" })).StatusCode);

                const string adminSetCustPass = "AdminUpdatedEmpPass!2026";
                var empPutResp = await PutJsonAsync(adminA, $"/api/employees/{custEmpId}", new
                {
                    displayName = "Stamp Guard Customer",
                    role = Roles.Customer,
                    password = adminSetCustPass,
                    active = true
                });
                Assert.Equal(HttpStatusCode.OK, empPutResp.StatusCode);

                Assert.Equal(HttpStatusCode.Unauthorized, (await custD.Http.GetAsync("/api/customer/profile")).StatusCode);
                Assert.True(sseSub3.Reader.Completion.IsCompleted);
                using (var scope = app.Services.CreateScope())
                {
                    var db = scope.ServiceProvider.GetRequiredService<NexusDb>();
                    Assert.Equal(0, await db.UserDeviceTokens.CountAsync(t => t.EmployeeId == custEmpId));
                }
                await sseSub3.DisposeAsync();

                // 4. Admin self-update via PUT /api/employees/{adminId}: caller cookie re-signed (200), peer Admin session invalidated (401)
                const string newAdminPass = "AdminRotatedSelf!2026";
                var adminSelfResp = await PutJsonAsync(adminA, $"/api/employees/{adminDemoId}", new
                {
                    displayName = "Admin Demo Updated",
                    role = Roles.Admin,
                    password = newAdminPass,
                    active = true
                });
                Assert.Equal(HttpStatusCode.OK, adminSelfResp.StatusCode);
                Assert.Equal(HttpStatusCode.OK, (await adminA.Http.GetAsync("/api/employees")).StatusCode);
                Assert.Equal(HttpStatusCode.Unauthorized, (await adminB.Http.GetAsync("/api/employees")).StatusCode);

                // 5. Customer deactivation preserves 403 while deactivated, and pre-deactivation cookie becomes 401 after reactivation
                var custE = await SignInAsync(baseUri, created.PortalUsername!, adminSetCustPass);
                Assert.Equal(HttpStatusCode.OK, (await custE.Http.GetAsync("/api/customer/profile")).StatusCode);

                var deactResp = await DeleteAsync(adminA, $"/api/employees/{custEmpId}");
                Assert.Equal(HttpStatusCode.OK, deactResp.StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await custE.Http.GetAsync("/api/customer/profile")).StatusCode);

                var reactResp = await PutJsonAsync(adminA, $"/api/employees/{custEmpId}", new
                {
                    displayName = "Stamp Guard Customer",
                    role = Roles.Customer,
                    active = true
                });
                Assert.Equal(HttpStatusCode.OK, reactResp.StatusCode);
                Assert.Equal(HttpStatusCode.Unauthorized, (await custE.Http.GetAsync("/api/customer/profile")).StatusCode);

                // 6. Rate limiter ("password-change") enforces 20 req/min per actor on POST /api/customer/password
                var rateCreated = await (await PostJsonAsync(retail, "/api/customers", new
                {
                    name = "Rate Limit Customer",
                    phone = "0900334455",
                    address = "34 Rate Ave",
                    cityCode = "101",
                    customerType = "Individual",
                    createPortalLogin = true
                })).Content.ReadFromJsonAsync<CustomerView>(JsonOptions);
                var rateClient = await SignInAsync(baseUri, rateCreated!.PortalUsername!, rateCreated.TemporaryPassword!);

                for (var i = 0; i < 20; i++)
                {
                    var r = await PostJsonAsync(rateClient, "/api/customer/password", new
                    {
                        currentPassword = "WrongCurrentPassword!1",
                        newPassword = "ValidAttemptPass!2026"
                    });
                    Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
                }

                var limited = await PostJsonAsync(rateClient, "/api/customer/password", new
                {
                    currentPassword = "WrongCurrentPassword!1",
                    newPassword = "ValidAttemptPass!2026"
                });
                Assert.Equal(HttpStatusCode.TooManyRequests, limited.StatusCode);

                // 7. HTTP contract checks: atomic POST /api/orders, DELETE /api/requests/{id}, read-only PUT /api/customer/profile CustomerType, and committed product archive 409
                int httpPlanId, httpScarceProductId;
                using (var scope = app.Services.CreateScope())
                {
                    var db = scope.ServiceProvider.GetRequiredService<NexusDb>();
                    httpPlanId = (await db.Plans.AsNoTracking().FirstAsync(p => p.Active && p.Type == "B")).Id;
                    var httpProduct = new Product { Name = "HTTP Atomic Router", Description = "1 unit", Active = true, QuantityInStock = 1, ReplacementPrice = 85m };
                    db.Products.Add(httpProduct);
                    await db.SaveChangesAsync();
                    httpScarceProductId = httpProduct.Id;
                }

                // Atomic POST /api/orders returns 201 OrderView; second attempt returns 409; archiving committed product returns 409
                var atomicOrderResp = await PostJsonAsync(retail, "/api/orders", new
                {
                    customerId = created.Id,
                    planId = httpPlanId,
                    hasNexusLandline = false,
                    connectionCount = 1,
                    requestedProductId = httpScarceProductId
                });
                Assert.Equal(HttpStatusCode.Created, atomicOrderResp.StatusCode);
                var atomicOrder = await atomicOrderResp.Content.ReadFromJsonAsync<OrderView>(JsonOptions);
                Assert.NotNull(atomicOrder);
                Assert.Equal("Pending", atomicOrder!.Status);

                var oversellResp = await PostJsonAsync(retail, "/api/orders", new
                {
                    customerId = created.Id,
                    planId = httpPlanId,
                    hasNexusLandline = false,
                    connectionCount = 1,
                    requestedProductId = httpScarceProductId
                });
                Assert.Equal(HttpStatusCode.Conflict, oversellResp.StatusCode);

                var archiveCommittedResp = await DeleteAsync(adminA, $"/api/products/{httpScarceProductId}");
                Assert.Equal(HttpStatusCode.Conflict, archiveCommittedResp.StatusCode);

                // DELETE /api/requests/{id}: 409 on confirmed request, 404 on missing, 204 on unconfirmed pending request
                Assert.Equal(HttpStatusCode.Conflict, (await DeleteAsync(retail, $"/api/requests/{atomicOrder.RequestId}")).StatusCode);
                Assert.Equal(HttpStatusCode.NotFound, (await DeleteAsync(retail, "/api/requests/999999")).StatusCode);

                // Cancel atomic order -> stock released -> pending request can be created and deleted with 204 -> product archive now 204
                Assert.Equal(HttpStatusCode.OK,
                    (await PostJsonAsync(retail, $"/api/orders/{atomicOrder.Code}/cancel", new { reason = "Release HTTP check" })).StatusCode);

                var pendingReqResp = await PostJsonAsync(retail, "/api/requests", new
                {
                    customerId = created.Id,
                    planId = httpPlanId,
                    hasNexusLandline = false,
                    connectionCount = 1,
                    requestedProductId = httpScarceProductId
                });
                Assert.Equal(HttpStatusCode.Created, pendingReqResp.StatusCode);
                var pendingReq = await pendingReqResp.Content.ReadFromJsonAsync<RequestView>(JsonOptions);
                Assert.Equal(HttpStatusCode.NoContent, (await DeleteAsync(retail, $"/api/requests/{pendingReq!.Id}")).StatusCode);
                Assert.Equal(HttpStatusCode.NoContent, (await DeleteAsync(adminA, $"/api/products/{httpScarceProductId}")).StatusCode);

                // PUT /api/customer/profile preserves read-only CustomerType & enforces Individual duplicate phone 409 with "phone number"
                var profileDupResp = await PutJsonAsync(rateClient, "/api/customer/profile", new
                {
                    name = "Rate Limit Customer",
                    phone = "0900112233",
                    address = "34 Rate Ave",
                    cityCode = "101",
                    customerType = "Corporate"
                });
                Assert.Equal(HttpStatusCode.Conflict, profileDupResp.StatusCode);
                var profileDupBody = await profileDupResp.Content.ReadAsStringAsync();
                Assert.Contains("phone number", profileDupBody, StringComparison.OrdinalIgnoreCase);

                var profileKeepTypeResp = await PutJsonAsync(rateClient, "/api/customer/profile", new
                {
                    name = "Rate Limit Customer",
                    phone = "0900334455",
                    address = "34B Rate Ave",
                    cityCode = "101",
                    customerType = "Corporate"
                });
                Assert.Equal(HttpStatusCode.OK, profileKeepTypeResp.StatusCode);
                var updatedProfile = await profileKeepTypeResp.Content.ReadFromJsonAsync<CustomerProfileView>(JsonOptions);
                Assert.Equal("Individual", updatedProfile!.CustomerType);
            }
            finally
            {
                await app.StopAsync();
                await app.DisposeAsync();
            }
        }
        finally
        {
            Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
            if (Directory.Exists(dir))
            {
                try { Directory.Delete(dir, recursive: true); }
                catch { /* best-effort temp cleanup */ }
            }
        }
    }

    private sealed record ApiClient(HttpClient Http, string CsrfToken);

    private static async Task<ApiClient> SignInAsync(Uri baseUri, string username, string password)
    {
        var handler = new HttpClientHandler { UseCookies = true, AllowAutoRedirect = false };
        var http = new HttpClient(handler) { BaseAddress = baseUri };
        var csrf = await FetchCsrfAsync(http);
        using var req = new HttpRequestMessage(HttpMethod.Post, "/api/login")
        {
            Content = JsonContent.Create(new { username, password })
        };
        req.Headers.Add("X-CSRF-Token", csrf);
        var resp = await http.SendAsync(req);
        Assert.Equal(HttpStatusCode.NoContent, resp.StatusCode);
        csrf = await FetchCsrfAsync(http);
        return new ApiClient(http, csrf);
    }

    private static async Task<string> FetchCsrfAsync(HttpClient http)
    {
        var session = await http.GetFromJsonAsync<JsonElement>("/api/session");
        return session.GetProperty("csrfToken").GetString()!;
    }

    private static async Task<HttpResponseMessage> PostJsonAsync(ApiClient client, string path, object? payload)
    {
        using var req = new HttpRequestMessage(HttpMethod.Post, path);
        req.Headers.Add("X-CSRF-Token", client.CsrfToken);
        if (payload is not null)
            req.Content = JsonContent.Create(payload);
        return await client.Http.SendAsync(req);
    }

    private static async Task<HttpResponseMessage> PutJsonAsync(ApiClient client, string path, object payload)
    {
        using var req = new HttpRequestMessage(HttpMethod.Put, path)
        {
            Content = JsonContent.Create(payload)
        };
        req.Headers.Add("X-CSRF-Token", client.CsrfToken);
        return await client.Http.SendAsync(req);
    }

    private static async Task<HttpResponseMessage> DeleteAsync(ApiClient client, string path)
    {
        using var req = new HttpRequestMessage(HttpMethod.Delete, path);
        req.Headers.Add("X-CSRF-Token", client.CsrfToken);
        return await client.Http.SendAsync(req);
    }
}
