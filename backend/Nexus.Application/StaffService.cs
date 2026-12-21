using Nexus.Domain;

namespace Nexus.Application;

/// <summary>Projected user account DTO omitting credential hashes.</summary>
public sealed record EmployeeView(int Id, string Username, string DisplayName, string Role, bool Active, int? RetailShopId, int? CustomerId = null);

/// <summary>Self-service staff account profile returned by GET/PUT /api/me.</summary>
public sealed record StaffProfileView(
    int Id,
    string Username,
    string DisplayName,
    string Role,
    bool Active,
    int? RetailShopId,
    string? RetailShopCode,
    string? RetailShopName,
    string? RetailShopCityCode);

/// <summary>Internal authentication/session-refresh outcome carrying the current security stamp without exposing it in JSON DTOs.</summary>
public sealed record AuthenticatedEmployee(EmployeeView Employee, string SecurityStamp);

/// <summary>Internal staff self-profile update outcome carrying both the projected profile view and refreshed session payload.</summary>
public sealed record UpdatedStaffProfile(StaffProfileView Profile, AuthenticatedEmployee Session);

/// <summary>Application service managing login authentication, staff creation, updates, and soft deactivation.</summary>
public sealed class StaffService(IStaffStore store, IPasswordService passwords)
{
    /// <summary>Authenticates active staff or customer portal credentials.</summary>
    public async Task<EmployeeView> AuthenticateAsync(LoginInput input) =>
        (await AuthenticateSessionAsync(input)).Employee;

    /// <summary>Authenticates active staff or customer portal credentials and returns the session security stamp.</summary>
    public async Task<AuthenticatedEmployee> AuthenticateSessionAsync(LoginInput input)
    {
        var user = await store.FindEmployeeAsync(input.Username.Trim().ToLowerInvariant());
        if (user is null || !passwords.Verify(user, input.Password))
            throw new UseCaseException(UseCaseFailure.Unauthorized, "Invalid username or password.");

        var isCustomer = user.Role == Roles.Customer || user.CustomerId.HasValue;
        if (!user.Active)
        {
            if (isCustomer)
                throw new UseCaseException(UseCaseFailure.Forbidden, "Customer login is deactivated.");
            throw new UseCaseException(UseCaseFailure.Unauthorized, "Invalid username or password.");
        }

        if (isCustomer && (!user.CustomerId.HasValue || user.Customer is null || user.Customer.IsSuspended))
            throw new UseCaseException(UseCaseFailure.Forbidden, "Customer account is suspended.");

        return new AuthenticatedEmployee(ToView(user), user.SecurityStamp);
    }

    public async Task<IReadOnlyList<EmployeeView>> EmployeesAsync() =>
        (await store.ListEmployeesAsync()).Select(ToView).ToArray();

    public async Task<EmployeeView> CreateAsync(EmployeeInput input)
    {
        if (!Roles.Staff.Contains(input.Role))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Select a valid staff role.");

        var username = input.Username.Trim().ToLowerInvariant();
        if (ReservedUsernames.IsReservedCustomerCode(username))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Usernames matching CUS-<number> are reserved.");

        if (string.IsNullOrWhiteSpace(input.DisplayName))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Display name is required.");

        if (string.IsNullOrWhiteSpace(input.Password))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Password cannot be blank.");

        if (input.RetailShopId.HasValue)
            await ValidateRetailShopAsync(input.RetailShopId.Value, checkActive: true);

        var user = new Employee
        {
            Username = username,
            DisplayName = input.DisplayName.Trim(),
            Role = input.Role,
            PasswordHash = "",
            Active = true,
            SecurityStamp = Guid.NewGuid().ToString("N"),
            RetailShopId = input.RetailShopId
        };
        const string duplicate = "That username already exists.";
        if (await store.FindEmployeeAsync(user.Username) is not null)
            throw new UseCaseException(UseCaseFailure.Conflict, duplicate);

        user.PasswordHash = passwords.Hash(user, input.Password);
        store.Add(user);
        try { await store.SaveChangesAsync(); }
        catch (StoreWriteException)
        {
            if (await store.FindEmployeeAsync(user.Username) is null) throw;
            throw new UseCaseException(UseCaseFailure.Conflict, duplicate);
        }
        return ToView(user);
    }

    public async Task<EmployeeView> UpdateAsync(int id, EmployeeUpdateInput input, int? actorId = null) =>
        (await UpdateSessionAsync(id, input, actorId)).Employee;

    /// <summary>Updates an employee account, rotating SecurityStamp on password, active-status, or role changes.</summary>
    public async Task<AuthenticatedEmployee> UpdateSessionAsync(int id, EmployeeUpdateInput input, int? actorId = null)
    {
        var user = await store.FindTrackedEmployeeByIdAsync(id)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Employee not found.");

        if (string.IsNullOrWhiteSpace(input.DisplayName))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Display name is required.");

        if (user.Role == Roles.Customer)
        {
            if (input.Role != Roles.Customer)
                throw new UseCaseException(UseCaseFailure.InvalidInput, "Customer login role cannot be changed.");
            if (input.RetailShopId.HasValue)
                throw new UseCaseException(UseCaseFailure.InvalidInput, "Customer logins cannot be assigned to a retail shop.");
        }
        else if (!Roles.Staff.Contains(input.Role))
        {
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Select a valid staff role.");
        }

        if (user.Active && user.Role == Roles.Admin && input.Role != Roles.Admin && await store.CountActiveAdminsAsync() <= 1)
            throw new UseCaseException(UseCaseFailure.Conflict, "Cannot change the role of the last active administrator.");

        var activeChanged = input.Active is { } targetActive && targetActive != user.Active;
        if (input.Active is { } active)
        {
            if (!active)
            {
                if (actorId.HasValue && user.Id == actorId.Value)
                    throw new UseCaseException(UseCaseFailure.Conflict, "You cannot deactivate your own account.");
                if (user.Active && user.Role == Roles.Admin && await store.CountActiveAdminsAsync() <= 1)
                    throw new UseCaseException(UseCaseFailure.Conflict, "Cannot deactivate the last active administrator.");
            }
            user.Active = active;
        }

        if (input.RetailShopId.HasValue)
            await ValidateRetailShopAsync(input.RetailShopId.Value, checkActive: user.RetailShopId != input.RetailShopId.Value);

        if (input.Password is not null && string.IsNullOrWhiteSpace(input.Password))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Password cannot be blank.");

        var roleChanged = !string.Equals(user.Role, input.Role, StringComparison.Ordinal);
        var passwordChanged = !string.IsNullOrWhiteSpace(input.Password);

        user.DisplayName = input.DisplayName.Trim();
        user.Role = input.Role;
        user.RetailShopId = input.RetailShopId;
        if (passwordChanged)
        {
            user.PasswordHash = passwords.Hash(user, input.Password!);
            if (user.Role == Roles.Customer)
            {
                user.PasswordChangedByUser = false;
            }
        }

        if (activeChanged || roleChanged || passwordChanged)
        {
            user.SecurityStamp = Guid.NewGuid().ToString("N");
        }

        await store.SaveChangesAsync();
        return new AuthenticatedEmployee(ToView(user), user.SecurityStamp);
    }

    /// <summary>Soft-deactivates a staff or customer account while preventing self-deactivation or removing the last active Admin.</summary>
    public async Task<EmployeeView> DeactivateAsync(int id, int actorId)
    {
        var user = await store.FindTrackedEmployeeByIdAsync(id)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Employee not found.");

        if (user.Id == actorId)
            throw new UseCaseException(UseCaseFailure.Conflict, "You cannot deactivate your own account.");

        if (user.Active && user.Role == Roles.Admin && await store.CountActiveAdminsAsync() <= 1)
            throw new UseCaseException(UseCaseFailure.Conflict, "Cannot deactivate the last active administrator.");

        user.Active = false;
        user.SecurityStamp = Guid.NewGuid().ToString("N");
        await store.SaveChangesAsync();
        return ToView(user);
    }

    /// <summary>Returns the signed-in staff user's profile and assigned retail shop metadata.</summary>
    public async Task<StaffProfileView> ProfileAsync(int actorId)
    {
        var user = await store.FindEmployeeByIdAsync(actorId)
            ?? throw new UseCaseException(UseCaseFailure.Unauthorized);
        if (!user.Active || !Roles.Staff.Contains(user.Role))
            throw new UseCaseException(UseCaseFailure.Forbidden, "Staff account is inactive.");

        RetailShop? shop = user.RetailShopId.HasValue
            ? await store.FindRetailShopAsync(user.RetailShopId.Value)
            : null;
        return ToProfileView(user, shop);
    }

    /// <summary>Updates the signed-in staff user's display name.</summary>
    public async Task<UpdatedStaffProfile> UpdateSelfProfileAsync(int actorId, UpdateStaffProfileInput input)
    {
        var user = await store.FindTrackedEmployeeByIdAsync(actorId)
            ?? throw new UseCaseException(UseCaseFailure.Unauthorized);
        if (!user.Active || !Roles.Staff.Contains(user.Role))
            throw new UseCaseException(UseCaseFailure.Forbidden, "Staff account is inactive.");

        var displayName = input.DisplayName?.Trim() ?? "";
        if (string.IsNullOrWhiteSpace(displayName))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Display name is required.");
        if (displayName.Length > 100)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Display name must be 100 characters or fewer.");

        user.DisplayName = displayName;
        await store.SaveChangesAsync();

        RetailShop? shop = user.RetailShopId.HasValue
            ? await store.FindRetailShopAsync(user.RetailShopId.Value)
            : null;
        return new UpdatedStaffProfile(ToProfileView(user, shop), new AuthenticatedEmployee(ToView(user), user.SecurityStamp));
    }

    /// <summary>Verifies the signed-in staff user's current password, saves a new password, and rotates SecurityStamp.</summary>
    public async Task<AuthenticatedEmployee> ChangeSelfPasswordAsync(int actorId, ChangeCustomerPasswordInput input)
    {
        var user = await store.FindTrackedEmployeeByIdAsync(actorId)
            ?? throw new UseCaseException(UseCaseFailure.Unauthorized);
        if (!user.Active || !Roles.Staff.Contains(user.Role))
            throw new UseCaseException(UseCaseFailure.Forbidden, "Staff account is inactive.");

        if (string.IsNullOrEmpty(input.CurrentPassword))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Current password is required.");

        if (string.IsNullOrWhiteSpace(input.NewPassword) || input.NewPassword.Length is < 12 or > 128)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "New password must be between 12 and 128 characters and cannot be blank.");

        if (!passwords.Verify(user, input.CurrentPassword))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Current password is incorrect.");

        if (string.Equals(input.CurrentPassword, input.NewPassword, StringComparison.Ordinal))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "New password must be different from your current password.");

        user.PasswordHash = passwords.Hash(user, input.NewPassword);
        user.SecurityStamp = Guid.NewGuid().ToString("N");
        await store.SaveChangesAsync();
        return new AuthenticatedEmployee(ToView(user), user.SecurityStamp);
    }

    private static StaffProfileView ToProfileView(Employee user, RetailShop? shop) =>
        new(
            user.Id,
            user.Username,
            user.DisplayName,
            user.Role,
            user.Active,
            user.RetailShopId,
            shop?.Code,
            shop?.Name,
            shop?.CityCode);

    private async Task ValidateRetailShopAsync(int retailShopId, bool checkActive)
    {
        var shop = await store.FindRetailShopAsync(retailShopId)
            ?? throw new UseCaseException(UseCaseFailure.InvalidInput, "Selected retail shop does not exist.");
        if (checkActive && !shop.Active)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Selected retail shop is inactive.");
    }

    internal static EmployeeView ToView(Employee employee) =>
        new(employee.Id, employee.Username, employee.DisplayName, employee.Role, employee.Active, employee.RetailShopId, employee.CustomerId);
}
