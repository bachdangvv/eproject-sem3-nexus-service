using System.Globalization;
using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Nexus.Application;
using Nexus.Domain;

namespace Nexus.Api.Endpoints;

/// <summary>Shared cookie-authentication helper issuing and validating security-stamp-bound session principals.</summary>
internal static class AuthSession
{
    public const string SecurityStampClaimType = "nexus:stamp";

    public static Task SignInUserAsync(HttpContext context, EmployeeView employee, string securityStamp)
    {
        var claims = new List<Claim>
        {
            new(ClaimTypes.NameIdentifier, employee.Id.ToString(CultureInfo.InvariantCulture)),
            new(ClaimTypes.Name, employee.Username),
            new(ClaimTypes.Role, employee.Role),
            new("displayName", employee.DisplayName)
        };
        if (!string.IsNullOrEmpty(securityStamp))
            claims.Add(new(SecurityStampClaimType, securityStamp));

        if (employee.CustomerId is int cid)
        {
            claims.Add(new("customerId", cid.ToString(CultureInfo.InvariantCulture)));
            claims.Add(new("customerCode", $"CUS-{cid:D6}"));
        }

        var identity = new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme);
        return context.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, new ClaimsPrincipal(identity));
    }

    public static bool MatchesSecurityStamp(ClaimsPrincipal principal, Employee employee) =>
        string.IsNullOrEmpty(employee.SecurityStamp) ||
        string.Equals(principal.FindFirstValue(SecurityStampClaimType), employee.SecurityStamp, StringComparison.Ordinal);
}
