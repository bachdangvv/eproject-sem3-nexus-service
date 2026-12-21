using System.Globalization;
using System.Text.RegularExpressions;
using Nexus.Domain;

namespace Nexus.Application;

public sealed record CustomerView(int Id, string Code, string Name, string Phone, string Address, string CityCode,
    string? TaxId, string? Email, string? ContactPerson, string? CustomerType, string Status,
    string? PortalUsername = null, string? TemporaryPassword = null, bool PortalPasswordChangedByUser = false);
public sealed record CustomerPortalLoginView(int CustomerId, string CustomerCode, string Username, string TemporaryPassword);
public sealed record ResetCustomerPortalPasswordResult(int EmployeeId, CustomerPortalLoginView Login);
public sealed record RequestView(int Id, int CustomerId, string CustomerName, int PlanId, string PlanName,
    string Type, string CityCode, string Address, bool HasNexusLandline, decimal Price, DateTime CreatedAt, int ConnectionCount = 1, string? CustomerPhone = null,
    int? RequestedProductId = null, string? RequestedProductName = null);
public sealed record OrderView(string Code, int RequestId, string Status, RequestView Request, DateTime CreatedAt,
    string? AccountId, DateTime? ActivatedAt, int? AssignedProductId = null, DepositView? Deposit = null,
    decimal AdditionalChargeTotal = 0m, decimal AdditionalChargePaid = 0m, bool HasPendingStage2Payment = false,
    bool HasFeedback = false)
{
    public string CustomerName => Request.CustomerName;
    public string Type => Request.Type;
    public string ServiceType => Request.Type;
    public string? CustomerPhone => Request.CustomerPhone;
}
public sealed record OrderHistoryView(string Status, DateTime At, string Actor, string Note,
    bool? DistanceOk, bool? ServerAvailable, bool? LandlineFeasible);
public sealed record FeedbackView(int Rating, string Comment, DateTime CreatedAt);
public sealed record CreatedFeedback(long Id, int Rating, string Comment, DateTime CreatedAt);
public sealed record OrderDetailView(OrderView Order, IReadOnlyList<OrderHistoryView> History, IReadOnlyList<FeedbackView> Feedback)
{
    public int PlanId => Order.Request.PlanId;
    public string PlanName => Order.Request.PlanName;
    public decimal SnapshotPrice => Order.Request.Price;
}

public sealed record ConnectionLifecycleView(
    long Id,
    string AccountId,
    long OrderId,
    string Type,
    string CityCode,
    string Status,
    string? SuspendReason,
    DateTime? SuspendedAt,
    DateTime? TerminatedAt,
    string? RefundStatus,
    decimal? RefundAmount,
    string CustomerName,
    string CustomerPhone,
    string PlanName,
    DateTime ActivatedAt,
    DepositView? Deposit = null,
    bool IsOverdue = false,
    decimal OverdueAmount = 0m);

public sealed record DocumentUploadRequest(
    int CustomerId,
    string DocumentType,
    string Title,
    int Year,
    string CityCode,
    Stream FileStream,
    string FileName,
    string? ContentType,
    long FileSizeBytes);

public sealed record DocumentDownloadResult(
    Stream Stream,
    string DownloadFileName,
    string ContentType);

public sealed record CustomerDocumentView(
    int Id,
    int CustomerId,
    string CustomerName,
    string DocumentType,
    string Title,
    string FilePathOrUrl,
    string? OriginalFileName,
    string? ContentType,
    long? FileSizeBytes,
    bool HasStoredFile,
    int Year,
    string CityCode,
    DateTime UploadedAt,
    int UploadedById,
    string? UploadedByName = null);

public sealed record PlanChangeRequestView(
    int Id,
    long ConnectionId,
    string? AccountId,
    string CustomerName,
    string ServiceType,
    int CurrentPlanId,
    string CurrentPlanName,
    decimal CurrentPlanPrice,
    int TargetPlanId,
    string TargetPlanName,
    decimal TargetPlanPrice,
    DateTime RequestedAt,
    string Status,
    string? Note,
    int? ReviewedById,
    string? ReviewedByName,
    DateTime? ReviewedAt,
    int? RequestedById = null);

public sealed record ConnectionLifecycleRequestView(
    int Id,
    long ConnectionId,
    string? AccountId,
    string CustomerName,
    string CustomerPhone,
    string ServiceType,
    string PlanName,
    string CurrentConnectionStatus,
    string Action,
    string? Reason,
    string Status,
    DateTime RequestedAt,
    int? RequestedById,
    string? RequestedByName,
    string? RequestedByRole,
    int? ReviewedById,
    string? ReviewedByName,
    DateTime? ReviewedAt,
    string? ReviewNote);

public sealed record CustomerQueryView(
    int Id,
    int CustomerId,
    string CustomerName,
    string Subject,
    string Category,
    string Question,
    string? Answer,
    string Status,
    DateTime CreatedAt,
    DateTime? AnsweredAt,
    int? AnsweredById,
    string? AnsweredByName,
    bool IsFaq,
    int? CreatedById = null,
    DateTime? ClosedAt = null,
    int? ClosedById = null);

public sealed record FaqItemView(
    int Id,
    string Category,
    string Subject,
    string Question,
    string Answer);


/// <summary>Application service orchestrating customer requests, order lifecycle, documents, plan changes, and inquiries.</summary>
public sealed class OperationsService(
    IOperationsStore operations,
    ICatalogStore catalog,
    IDocumentStorage documentStorage,
    IInventoryStore? inventory = null,
    NotificationService? notifications = null,
    IStaffStore? staff = null,
    IPasswordService? passwords = null)
{
    private IInventoryStore? InventoryStore => inventory ?? operations as IInventoryStore;
    private IStaffStore? StaffStore => staff ?? operations as IStaffStore;

    private Task NotifyAsync(params NotificationDraft[] drafts) =>
        notifications is null ? Task.CompletedTask : notifications.NotifyManyAsync(drafts);

    public async Task<IReadOnlyList<CustomerView>> CustomersAsync(string? q) =>
        (await CustomersPagedAsync(q, 1, 100)).Items;

    public async Task<PagedResult<CustomerView>> CustomersPagedAsync(string? q, int page, int pageSize)
    {
        var term = q?.Trim() ?? "";
        if (term.Length > 120)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Search text is too long.");

        int? id = term.StartsWith("CUS-", StringComparison.OrdinalIgnoreCase) && int.TryParse(term.AsSpan(4), out var number)
            ? number : null;
        var paged = await operations.SearchCustomersPagedAsync(id, term, page, pageSize);
        var customerIds = paged.Items.Select(c => c.Id).ToArray();
        var portalLogins = StaffStore is null || customerIds.Length == 0
            ? new Dictionary<int, CustomerPortalLoginStatus>()
            : await StaffStore.ListCustomerPortalLoginsAsync(customerIds);
        return new PagedResult<CustomerView>(
            paged.Items.Select(c =>
            {
                var login = portalLogins.GetValueOrDefault(c.Id);
                return ToView(c, login?.Username, temporaryPassword: null, login?.PasswordChangedByUser ?? false);
            }).ToArray(),
            paged.TotalCount,
            paged.Page,
            paged.PageSize);
    }

    public async Task<CustomerView> CreateCustomerAsync(CustomerInput input)
    {
        await EnsureCityExistsAsync(input.CityCode);
        var name = input.Name.Trim();
        if (string.IsNullOrWhiteSpace(name))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Name is required.");

        var address = input.Address.Trim();
        if (string.IsNullOrWhiteSpace(address))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Address is required.");

        var status = input.Status?.Trim() ?? "ACTIVE";
        if (input.CreatePortalLogin && string.Equals(status, "SUSPENDED", StringComparison.OrdinalIgnoreCase))
            throw new UseCaseException(UseCaseFailure.Conflict, "Cannot create an active portal login for a suspended customer.");

        var phone = input.Phone.Trim();
        var customerType = NormalizeCustomerType(input.CustomerType) ?? "Corporate";
        await EnsureIndividualPhoneUniqueAsync(operations, phone, customerType);

        var customer = new Customer
        {
            Name = name, SearchName = name.ToUpperInvariant(), Phone = phone,
            Address = address, CityCode = input.CityCode,
            TaxId = input.TaxId?.Trim(), Email = input.Email?.Trim(), ContactPerson = input.ContactPerson?.Trim(),
            CustomerType = customerType, Status = status
        };

        string? portalUsername = null;
        string? temporaryPassword = null;

        if (input.CreatePortalLogin)
        {
            var staffStore = StaffStore ?? throw new InvalidOperationException("Staff store is required to provision a customer portal login.");
            var passwordService = passwords ?? throw new InvalidOperationException("Password service is required to provision a customer portal login.");

            var baseSlug = CustomerCredentialGenerator.BuildBaseUsername(name, customer.Phone);
            temporaryPassword = CustomerCredentialGenerator.GenerateTemporaryPassword();
            var attempt = 0;
            var candidate = await FindAvailableUsernameAsync(staffStore, baseSlug, attempt);
            attempt = candidate.NextAttempt;

            var employee = new Employee
            {
                Username = candidate.Username,
                DisplayName = name.Length > 100 ? name[..100] : name,
                Role = Roles.Customer,
                PasswordHash = "",
                Active = true,
                SecurityStamp = Guid.NewGuid().ToString("N"),
                Customer = customer
            };
            employee.PasswordHash = passwordService.Hash(employee, temporaryPassword);

            operations.Add(customer);
            staffStore.Add(employee);

            var saved = false;
            for (var retry = 0; retry < 10; retry++)
            {
                try
                {
                    await operations.SaveChangesAsync();
                    saved = true;
                    break;
                }
                catch (StoreWriteException error) when (!error.ConcurrentChange)
                {
                    if (string.Equals(customerType, "Individual", StringComparison.OrdinalIgnoreCase) &&
                        await operations.IndividualPhoneExistsAsync(phone))
                    {
                        throw DuplicateIndividualPhoneException(phone);
                    }
                    if (await staffStore.FindEmployeeAsync(employee.Username) is null)
                        throw;

                    candidate = await FindAvailableUsernameAsync(staffStore, baseSlug, attempt);
                    attempt = candidate.NextAttempt;
                    employee.Username = candidate.Username;
                    employee.PasswordHash = passwordService.Hash(employee, temporaryPassword);
                }
            }

            if (!saved)
                throw new UseCaseException(UseCaseFailure.Conflict, "Could not allocate a unique portal username. Please try again.");

            portalUsername = employee.Username;
        }
        else
        {
            operations.Add(customer);
            try
            {
                await operations.SaveChangesAsync();
            }
            catch (StoreWriteException error) when (!error.ConcurrentChange)
            {
                if (string.Equals(customerType, "Individual", StringComparison.OrdinalIgnoreCase) &&
                    await operations.IndividualPhoneExistsAsync(phone))
                {
                    throw DuplicateIndividualPhoneException(phone);
                }
                throw;
            }
        }

        var notificationBody = portalUsername is not null
            ? $"{customer.Name} ({customer.Code}, @{portalUsername}) was created in City {customer.CityCode}."
            : $"{customer.Name} ({customer.Code}) was created in City {customer.CityCode}.";
        await NotifyAsync(new NotificationDraft(
            Roles.Admin,
            null,
            "New Customer Profile",
            notificationBody,
            "/admin/customers"));

        return ToView(customer, portalUsername, temporaryPassword);
    }

    /// <summary>Provisions a one-time auto-generated Customer Portal login for an existing ACTIVE customer without one.</summary>
    public async Task<CustomerPortalLoginView> ProvisionCustomerPortalLoginAsync(int customerId)
    {
        var staffStore = StaffStore ?? throw new InvalidOperationException("Staff store is required to provision a customer portal login.");
        var passwordService = passwords ?? throw new InvalidOperationException("Password service is required to provision a customer portal login.");

        var customer = await operations.FindCustomerAsync(customerId)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Customer not found.");
        if (customer.IsSuspended)
            throw new UseCaseException(UseCaseFailure.Conflict, "Cannot create a portal login for a suspended customer.");
        if (await staffStore.FindCustomerLoginAsync(customer.Id) is not null)
            throw new UseCaseException(UseCaseFailure.Conflict, "This customer already has a portal login.");

        var baseSlug = CustomerCredentialGenerator.BuildBaseUsername(customer.Name, customer.Phone);
        var temporaryPassword = CustomerCredentialGenerator.GenerateTemporaryPassword();
        var candidate = await FindAvailableUsernameAsync(staffStore, baseSlug, 0);
        var attempt = candidate.NextAttempt;

        var employee = new Employee
        {
            Username = candidate.Username,
            DisplayName = customer.Name.Length > 100 ? customer.Name[..100] : customer.Name,
            Role = Roles.Customer,
            PasswordHash = "",
            Active = true,
            SecurityStamp = Guid.NewGuid().ToString("N"),
            CustomerId = customer.Id
        };
        employee.PasswordHash = passwordService.Hash(employee, temporaryPassword);
        staffStore.Add(employee);

        var saved = false;
        for (var retry = 0; retry < 10; retry++)
        {
            try
            {
                await staffStore.SaveChangesAsync();
                saved = true;
                break;
            }
            catch (StoreWriteException)
            {
                if (await staffStore.FindCustomerLoginAsync(customer.Id) is not null)
                    throw new UseCaseException(UseCaseFailure.Conflict, "This customer already has a portal login.");
                if (await staffStore.FindEmployeeAsync(employee.Username) is null)
                    throw;

                candidate = await FindAvailableUsernameAsync(staffStore, baseSlug, attempt);
                attempt = candidate.NextAttempt;
                employee.Username = candidate.Username;
                employee.PasswordHash = passwordService.Hash(employee, temporaryPassword);
            }
        }

        if (!saved)
            throw new UseCaseException(UseCaseFailure.Conflict, "Could not allocate a unique portal username. Please try again.");

        return new CustomerPortalLoginView(customer.Id, customer.Code, employee.Username, temporaryPassword);
    }

    /// <summary>
    /// Re-issues a one-time temporary password for an existing customer portal login.
    /// Retail is only permitted while the customer has not yet changed their initial temporary password; Admin can always reset.
    /// </summary>
    public async Task<ResetCustomerPortalPasswordResult> ResetCustomerPortalPasswordAsync(int customerId, string actorRole)
    {
        var staffStore = StaffStore ?? throw new InvalidOperationException("Staff store is required to reset a customer portal password.");
        var passwordService = passwords ?? throw new InvalidOperationException("Password service is required to reset a customer portal password.");

        var customer = await operations.FindCustomerAsync(customerId)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Customer not found.");
        if (customer.IsSuspended)
            throw new UseCaseException(UseCaseFailure.Conflict, "Cannot reset portal password for a suspended customer.");

        var employee = await staffStore.FindTrackedCustomerLoginAsync(customer.Id)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "This customer does not have a portal login yet.");
        if (!employee.Active)
            throw new UseCaseException(UseCaseFailure.Conflict, "This customer portal login is deactivated. Reactivate it before resetting the password.");

        var isAdmin = string.Equals(actorRole, Roles.Admin, StringComparison.Ordinal);
        if (employee.PasswordChangedByUser && !isAdmin)
        {
            throw new UseCaseException(
                UseCaseFailure.Forbidden,
                "This customer has already set their own password. Only an Admin can reset it.");
        }

        var temporaryPassword = CustomerCredentialGenerator.GenerateTemporaryPassword();
        employee.PasswordHash = passwordService.Hash(employee, temporaryPassword);
        employee.PasswordChangedByUser = false;
        employee.SecurityStamp = Guid.NewGuid().ToString("N");
        await staffStore.SaveChangesAsync();

        return new ResetCustomerPortalPasswordResult(
            employee.Id,
            new CustomerPortalLoginView(customer.Id, customer.Code, employee.Username, temporaryPassword));
    }

    public async Task<CustomerView> UpdateCustomerAsync(int id, CustomerInput input)
    {
        var customer = await operations.FindCustomerAsync(id) ?? throw new UseCaseException(UseCaseFailure.NotFound);
        await EnsureCityExistsAsync(input.CityCode);
        var name = input.Name.Trim();
        if (string.IsNullOrWhiteSpace(name))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Name is required.");

        var address = input.Address.Trim();
        if (string.IsNullOrWhiteSpace(address))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Address is required.");

        var phone = input.Phone.Trim();
        var requestedType = NormalizeCustomerType(input.CustomerType);
        var existingType = TryCanonicalizeCustomerType(customer.CustomerType);
        var customerType = requestedType ?? existingType ?? "Corporate";
        await EnsureIndividualPhoneUniqueAsync(operations, phone, customerType, excludeCustomerId: customer.Id);

        customer.Name = name;
        customer.SearchName = name.ToUpperInvariant();
        customer.Phone = phone;
        customer.Address = address;
        customer.CityCode = input.CityCode;
        customer.TaxId = input.TaxId?.Trim();
        customer.Email = input.Email?.Trim();
        customer.ContactPerson = input.ContactPerson?.Trim();
        customer.CustomerType = customerType;
        customer.Status = input.Status?.Trim() ?? customer.Status ?? "ACTIVE";
        var linkedLogin = StaffStore is null ? null : await StaffStore.FindTrackedCustomerLoginAsync(customer.Id);
        if (linkedLogin is not null)
        {
            linkedLogin.DisplayName = name.Length > 100 ? name[..100] : name;
        }
        try
        {
            await operations.SaveChangesAsync();
        }
        catch (StoreWriteException error) when (!error.ConcurrentChange)
        {
            if (string.Equals(customerType, "Individual", StringComparison.OrdinalIgnoreCase) &&
                await operations.IndividualPhoneExistsAsync(phone, excludeCustomerId: customer.Id))
            {
                throw DuplicateIndividualPhoneException(phone);
            }
            throw;
        }
        return ToView(customer, linkedLogin?.Username, temporaryPassword: null, linkedLogin?.PasswordChangedByUser ?? false);
    }

    internal static string? TryCanonicalizeCustomerType(string? value) =>
        CustomerTypes.TryCanonicalize(value);

    internal static string? NormalizeCustomerType(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
            return null;

        return CustomerTypes.TryCanonicalize(value)
            ?? throw new UseCaseException(
                UseCaseFailure.InvalidInput,
                "Customer type must be Individual, Corporate, Enterprise, or Government.");
    }

    internal static UseCaseException DuplicateIndividualPhoneException(string phone) =>
        new(UseCaseFailure.Conflict, $"This phone number ('{phone}') is already registered to another Individual customer.");

    internal static async Task EnsureIndividualPhoneUniqueAsync(
        IOperationsStore operations,
        string phone,
        string? customerType,
        int? excludeCustomerId = null)
    {
        if (!string.Equals(customerType?.Trim(), "Individual", StringComparison.OrdinalIgnoreCase))
            return;

        if (await operations.IndividualPhoneExistsAsync(phone, excludeCustomerId))
            throw DuplicateIndividualPhoneException(phone);
    }

    private static async Task<(string Username, int NextAttempt)> FindAvailableUsernameAsync(
        IStaffStore staffStore,
        string baseSlug,
        int startAttempt)
    {
        for (var attempt = startAttempt; attempt < startAttempt + 25; attempt++)
        {
            var candidate = CustomerCredentialGenerator.BuildCandidateUsername(baseSlug, attempt);
            if (await staffStore.FindEmployeeAsync(candidate) is null)
                return (candidate, attempt + 1);
        }

        var fallback = CustomerCredentialGenerator.BuildCandidateUsername(baseSlug, startAttempt + 25);
        return (fallback, startAttempt + 26);
    }

    public async Task<IReadOnlyList<RequestView>> PendingRequestsAsync() =>
        (await operations.ListPendingRequestsAsync()).Select(ToView).ToArray();

    public async Task<RequestView> CreateRequestAsync(RequestInput input, int actorId) =>
        await operations.ExecuteInStockTransactionAsync(input.RequestedProductId, async () =>
        {
            var request = await BuildValidatedRequestAsync(input, actorId);
            operations.Add(request);
            await operations.SaveChangesAsync();
            return ToView(request);
        });

    /// <summary>Atomically reserves equipment stock, creates the ServiceRequest, and confirms the initial ServiceOrder in one transaction.</summary>
    public async Task<OrderView> CreateAndConfirmOrderAsync(RequestInput input, int actorId)
    {
        var (orderView, customerId, planName, orderCode) = await operations.ExecuteInStockTransactionAsync(input.RequestedProductId, async () =>
        {
            var request = await BuildValidatedRequestAsync(input, actorId);
            var order = request.Confirm(actorId);
            operations.Add(request);
            operations.Add(order);
            await operations.SaveChangesAsync();
            return (ToView(order), request.CustomerId, request.PlanName, order.Code);
        });

        await NotifyAsync(new NotificationDraft(
            Roles.Customer,
            customerId,
            "Service Order Confirmed",
            $"Order {orderCode} for {planName} has been confirmed.",
            "/customer/orders",
            orderCode));

        return orderView;
    }

    /// <summary>Deletes an unconfirmed ServiceRequest, releasing any uncommitted equipment reservation.</summary>
    public async Task DeletePendingRequestAsync(int id)
    {
        var requestedProductId = await operations.FindRequestProductIdAsync(id);
        try
        {
            await operations.ExecuteInStockTransactionAsync(requestedProductId, async () =>
            {
                var request = await operations.FindRequestForConfirmationAsync(id)
                    ?? throw new UseCaseException(UseCaseFailure.NotFound, "Service request not found.");
                if (request.Confirmed || request.Order is not null)
                    throw new UseCaseException(UseCaseFailure.Conflict, "Confirmed service requests cannot be deleted. Cancel the order instead.");

                operations.Remove(request);
                await operations.SaveChangesAsync();
                return true;
            });
        }
        catch (StoreWriteException)
        {
            throw new UseCaseException(UseCaseFailure.Conflict, "The service request was modified or confirmed concurrently. Refresh and try again.");
        }
    }

    public async Task<Creation<OrderView>> ConfirmAsync(int id, int actorId)
    {
        var requestedProductId = await operations.FindRequestProductIdAsync(id);
        (Creation<OrderView> Result, int CustomerId, string PlanName, string OrderCode) outcome;
        try
        {
            outcome = await operations.ExecuteInStockTransactionAsync(requestedProductId, async () =>
            {
                var request = await operations.FindRequestForConfirmationAsync(id)
                    ?? throw new UseCaseException(UseCaseFailure.NotFound);
                if (request.Order is not null)
                    return (new Creation<OrderView>(ToView(request.Order), false), request.CustomerId, request.PlanName, request.Order.Code);

                if (request.RequestedProductId.HasValue)
                {
                    var product = request.RequestedProduct ?? await catalog.FindProductAsync(request.RequestedProductId.Value);
                    if (product is null || !product.Active)
                        throw new UseCaseException(UseCaseFailure.Conflict, "Selected equipment product is no longer active.");
                    await InventoryService.EnsureEquipmentAvailableAsync(
                        InventoryStore,
                        product,
                        Math.Max(1, request.ConnectionCount),
                        excludeRequestId: request.Id);
                }

                var order = request.Confirm(actorId);
                operations.Add(order);
                // The request flag, order and initial audit entry commit together.
                await operations.SaveChangesAsync();
                return (new Creation<OrderView>(ToView(order), true), order.Request.CustomerId, order.Request.PlanName, order.Code);
            });
        }
        catch (StoreWriteException)
        {
            var existing = await operations.ReadOrderByRequestAsync(id);
            if (existing is null) throw;
            return new Creation<OrderView>(ToView(existing), false);
        }

        if (outcome.Result.Created)
        {
            await NotifyAsync(new NotificationDraft(
                Roles.Customer,
                outcome.CustomerId,
                "Service Order Confirmed",
                $"Order {outcome.OrderCode} for {outcome.PlanName} has been confirmed.",
                "/customer/orders",
                outcome.OrderCode));
        }

        return outcome.Result;
    }

    private async Task<ServiceRequest> BuildValidatedRequestAsync(RequestInput input, int actorId)
    {
        var customer = await operations.FindCustomerAsync(input.CustomerId);
        var plan = await catalog.FindPlanAsync(input.PlanId);
        if (customer is null || customer.Status == "SUSPENDED")
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Select an active customer.");
        if (plan is null || !plan.Active)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Select an active service plan.");

        var count = Math.Max(1, input.ConnectionCount ?? 1);
        Product? requestedProduct = null;
        if (input.RequestedProductId.HasValue)
        {
            requestedProduct = await catalog.FindProductAsync(input.RequestedProductId.Value);
            if (requestedProduct is null || !requestedProduct.Active)
                throw new UseCaseException(UseCaseFailure.InvalidInput, "Select an active equipment product.");
            await InventoryService.EnsureEquipmentAvailableAsync(InventoryStore, requestedProduct, count);
        }

        var actor = await operations.FindEmployeeByIdAsync(actorId);
        return new ServiceRequest
        {
            Customer = customer, Plan = plan, PlanName = plan.Name, Type = plan.Type,
            CityCode = customer.CityCode, Address = customer.Address,
            HasNexusLandline = plan.Type == "D" && input.HasNexusLandline, CreatedById = actorId,
            RetailShopId = actor?.RetailShopId,
            SnapshotPrice = plan.Price,
            SnapshotValidityMonths = plan.ValidityMonths,
            SnapshotLocalCallRate = plan.LocalCallRate,
            SnapshotStdCallRate = plan.StdCallRate,
            SnapshotMobileMsgRate = plan.MobileMsgRate,
            ConnectionCount = count,
            RequestedProductId = requestedProduct?.Id,
            RequestedProduct = requestedProduct
        };
    }

    public async Task<IReadOnlyList<OrderView>> OrdersAsync(string? code, string? status) =>
        (await OrdersPagedAsync(code, status, 1, 100)).Items;

    public async Task<PagedResult<OrderView>> OrdersPagedAsync(string? code, string? status, int page, int pageSize)
    {
        OrderNumber? number = null;
        if (!string.IsNullOrWhiteSpace(code))
            number = OrderNumber.Parse(code) ??
                throw new UseCaseException(UseCaseFailure.InvalidInput, "Use an Order ID like B0000000001.");

        OrderStatus? orderStatus = null;
        if (!string.IsNullOrWhiteSpace(status))
        {
            if (!Enum.TryParse<OrderStatus>(status, true, out var parsed) || !Enum.IsDefined(parsed) || char.IsDigit(status[0]))
                throw new UseCaseException(UseCaseFailure.InvalidInput, "Unknown order status.");
            orderStatus = parsed;
        }
        var paged = await operations.ListOrdersPagedAsync(number, orderStatus, page, pageSize);
        return new PagedResult<OrderView>(paged.Items.Select(ToView).ToArray(), paged.TotalCount, paged.Page, paged.PageSize);
    }

    public async Task<OrderDetailView> DetailAsync(string code)
    {
        var order = await FindOrderAsync(code);
        var history = await operations.ReadHistoryAsync(order.Id);
        var feedback = await operations.ReadFeedbackAsync(order.Id);
        return new OrderDetailView(ToView(order),
            history.Select(entry => new OrderHistoryView(entry.Status.ToString(), AsUtc(entry.At),
                entry.Actor.Username, entry.Note, entry.DistanceOk, entry.ServerAvailable, entry.LandlineFeasible)).ToArray(),
            feedback.Select(entry => new FeedbackView(entry.Rating, entry.Comment, AsUtc(entry.CreatedAt))).ToArray());
    }

    public async Task<CreatedFeedback> RecordFeedbackAsync(string code, FeedbackInput input, int actorId)
    {
        var order = await FindOrderAsync(code);
        var feedback = order.RecordFeedback(input.Rating, input.Comment, actorId);
        operations.Add(feedback);
        await operations.SaveChangesAsync();
        return new CreatedFeedback(feedback.Id, feedback.Rating, feedback.Comment, AsUtc(feedback.CreatedAt));
    }

    public async Task<OrderView> AssessAsync(string code, AssessmentInput input, int actorId)
    {
        var order = await FindOrderAsync(code);
        order.Assess(input.DistanceOk, input.ServerAvailable, input.LandlineFeasible, input.Note, actorId);
        try { await operations.SaveChangesAsync(); }
        catch (StoreWriteException error) when (error.ConcurrentChange)
        {
            throw new UseCaseException(UseCaseFailure.Conflict, "The order changed. Refresh and try again.");
        }
        return ToView(order);
    }

    public async Task<Creation<OrderView>> ConnectAsync(string code, int? productId, int actorId, string? serialNumber = null)
    {
        var order = await FindOrderAsync(code);
        if (order.Connection is not null) return new Creation<OrderView>(ToView(order), false);

        var requiredQty = Math.Max(1, order.Request.ConnectionCount);
        var normalizedSerial = string.IsNullOrWhiteSpace(serialNumber) ? null : serialNumber.Trim().ToUpperInvariant();
        Product? product = null;
        if (productId.HasValue)
        {
            product = await catalog.FindProductAsync(productId.Value);
            if (product is null || !product.Active)
                throw new UseCaseException(UseCaseFailure.NotFound, "Equipment not found or inactive.");
            if (product.QuantityInStock < requiredQty)
                throw new UseCaseException(UseCaseFailure.InvalidInput, $"Insufficient equipment stock (required {requiredQty}, available {product.QuantityInStock}).");
            if (normalizedSerial is not null && InventoryStore is not null && await InventoryStore.ActiveSerialExistsAsync(normalizedSerial))
                throw new UseCaseException(UseCaseFailure.Conflict, $"Equipment serial '{normalizedSerial}' is already assigned to an active connection.");
        }

        // Validate and activate order state before mutating tracked product stock.
        order.Activate(actorId, productId);
        if (product is not null)
        {
            product.QuantityInStock -= requiredQty;
            if (InventoryStore is not null && order.Connection is not null)
            {
                InventoryStore.Add(new EquipmentAssignment
                {
                    Connection = order.Connection,
                    ProductId = product.Id,
                    SerialNumber = normalizedSerial,
                    Quantity = requiredQty,
                    Status = "Assigned",
                    AssignedAt = DateTime.UtcNow,
                    AssignedById = actorId,
                    Note = $"Allocated during activation of order {order.Code}."
                });
                InventoryStore.Add(new StockMovement
                {
                    ProductId = product.Id,
                    MovementType = "Issue",
                    QuantityDelta = -requiredQty,
                    QuantityAfter = product.QuantityInStock,
                    ReferenceType = "Order",
                    ReferenceId = order.Code,
                    SerialNumber = normalizedSerial,
                    Note = $"Issued {requiredQty} unit(s) for order {order.Code}.",
                    ActorId = actorId,
                    CreatedAt = DateTime.UtcNow
                });
            }
        }

        try { await operations.SaveChangesAsync(); }
        catch (StoreWriteException error)
        {
            var existing = await operations.ReadOrderByIdAsync(order.Id);
            if (existing?.Connection is not null)
                return new Creation<OrderView>(ToView(existing), false);
            if (error.ConcurrentChange)
                throw new UseCaseException(UseCaseFailure.Conflict, "Order or equipment stock changed concurrently. Refresh and try again.");
            throw;
        }
        return new Creation<OrderView>(ToView(order), true);
    }

    public async Task<OrderView> CancelOrderAsync(string code, CancelOrderInput input, int actorId)
    {
        var order = await FindOrderAsync(code);
        order.Cancel(input.Reason, actorId);
        try { await operations.SaveChangesAsync(); }
        catch (StoreWriteException) { throw new UseCaseException(UseCaseFailure.Conflict, "Order or deposit changed concurrently. Refresh before cancelling."); }

        var cancelDrafts = new List<NotificationDraft>
        {
            new(
                Roles.Customer,
                order.Request.CustomerId,
                "Order Cancelled",
                $"Order {order.Code} has been cancelled.",
                "/customer/orders",
                order.Code)
        };
        if ((order.Deposit is { } d && d.CollectedAmount > d.RefundedAmount) ||
            order.AdditionalChargePaid > order.AdditionalChargeRefunded)
        {
            cancelDrafts.Add(new NotificationDraft(
                Roles.Billing,
                null,
                "Cancelled Order Refund Pending",
                $"Order {order.Code} was cancelled with held funds awaiting refund.",
                "/billing/deposits",
                order.Code));
        }
        await NotifyAsync([.. cancelDrafts]);
        return ToView(order);
    }

    // --- Group 3.1: Connection Lifecycle ---
    public async Task<IReadOnlyList<ConnectionLifecycleView>> ConnectionsAsync(
        string? q = null,
        string? code = null,
        string? customerName = null,
        string? serviceType = null,
        string? phone = null,
        string? fromDate = null,
        string? toDate = null,
        string? status = null,
        string? cityCode = null,
        bool? overdueOnly = null) =>
        (await ConnectionsPagedAsync(
            q, code, customerName, serviceType, phone, fromDate, toDate,
            status, cityCode, overdueOnly, page: 1, pageSize: 100)).Items;

    public async Task<PagedResult<ConnectionLifecycleView>> ConnectionsPagedAsync(
        string? q = null,
        string? code = null,
        string? customerName = null,
        string? serviceType = null,
        string? phone = null,
        string? fromDate = null,
        string? toDate = null,
        string? status = null,
        string? cityCode = null,
        bool? overdueOnly = null,
        int page = 1,
        int pageSize = 100)
    {
        if (q?.Length > 120 || code?.Length > 120 || customerName?.Length > 120 || phone?.Length > 120)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Search text is too long.");

        var normalizedServiceType = NormalizeServiceType(serviceType);

        string? normalizedStatus = null;
        if (!string.IsNullOrWhiteSpace(status) && !status.Trim().Equals("ALL", StringComparison.OrdinalIgnoreCase))
        {
            var trimmedStatus = status.Trim();
            normalizedStatus = trimmedStatus.ToUpperInvariant() switch
            {
                "ACTIVE" => "Active",
                "SUSPENDED" or "TEMPORARILYINACTIVE" => "TemporarilyInactive",
                "PERMANENTLYINACTIVE" or "TERMINATED" => "PermanentlyInactive",
                _ => trimmedStatus
            };
        }

        string? normalizedCityCode = null;
        if (!string.IsNullOrWhiteSpace(cityCode) && !cityCode.Trim().Equals("ALL", StringComparison.OrdinalIgnoreCase))
        {
            normalizedCityCode = cityCode.Trim();
        }

        var (fromUtc, toExclusiveUtc) = ParseSearchDateRangeUtc(fromDate, toDate);

        var paged = await operations.ListConnectionsPagedAsync(
            q, code, customerName, normalizedServiceType, phone,
            fromUtc, toExclusiveUtc, normalizedStatus, normalizedCityCode, overdueOnly, page, pageSize);
        return new PagedResult<ConnectionLifecycleView>(
            paged.Items.Select(ToLifecycleView).ToArray(), paged.TotalCount, paged.Page, paged.PageSize);
    }

    private static string? NormalizeServiceType(string? serviceType)
    {
        if (string.IsNullOrWhiteSpace(serviceType) || serviceType.Trim().Equals("ALL", StringComparison.OrdinalIgnoreCase))
            return null;

        return serviceType.Trim().ToUpperInvariant() switch
        {
            "B" or "BROADBAND" => "B",
            "D" or "DIALUP" or "DIAL-UP" or "DIAL_UP" => "D",
            "T" or "LANDLINE" or "TELEPHONE" => "T",
            _ => throw new UseCaseException(UseCaseFailure.InvalidInput, "Unknown service type.")
        };
    }

    private static (DateTime? FromUtc, DateTime? ToExclusiveUtc) ParseSearchDateRangeUtc(string? fromDate, string? toDate)
    {
        DateTime? fromUtc = null;
        if (!string.IsNullOrWhiteSpace(fromDate))
            fromUtc = ParseSearchDateUtc(fromDate, "fromDate");

        DateTime? toStartUtc = null;
        if (!string.IsNullOrWhiteSpace(toDate))
            toStartUtc = ParseSearchDateUtc(toDate, "toDate");

        if (fromUtc.HasValue && toStartUtc.HasValue && fromUtc.Value > toStartUtc.Value)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "From date cannot be after to date.");

        return (fromUtc, toStartUtc?.AddDays(1));
    }

    private static DateTime ParseSearchDateUtc(string value, string paramName)
    {
        var trimmed = value.Trim();
        if (DateOnly.TryParseExact(trimmed, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var dateOnly))
            return new DateTime(dateOnly.Year, dateOnly.Month, dateOnly.Day, 0, 0, 0, DateTimeKind.Utc);
        if (DateTime.TryParse(trimmed, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out var parsed))
            return DateTime.SpecifyKind(parsed.Date, DateTimeKind.Utc);
        throw new UseCaseException(UseCaseFailure.InvalidInput, $"Invalid {paramName} format.");
    }

    public async Task<ConnectionLifecycleView> ConnectionDetailAsync(string accountId)
    {
        var order = await operations.FindOrderWithConnectionByAccountIdAsync(accountId)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Connection not found.");
        return ToLifecycleView(order);
    }

    public async Task<ConnectionLifecycleView> SuspendConnectionAsync(string accountId, SuspendConnectionInput input, int actorId)
    {
        if (string.IsNullOrWhiteSpace(input.Reason))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Enter a valid suspension reason.");

        var order = await operations.FindOrderWithConnectionByAccountIdAsync(accountId)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Connection not found.");

        var conn = order.Connection!;
        if (conn.Status == "TemporarilyInactive")
            throw new UseCaseException(UseCaseFailure.Conflict, "Connection is already suspended.");
        if (conn.Status == "PermanentlyInactive")
            throw new UseCaseException(UseCaseFailure.Conflict, "Terminated connection cannot be suspended.");
        if (conn.Status != "Active")
            throw new UseCaseException(UseCaseFailure.Conflict, "Only active connections can be suspended.");

        conn.Status = "TemporarilyInactive";
        conn.SuspendReason = input.Reason.Trim();
        conn.SuspendedAt = DateTime.UtcNow;

        order.History.Add(new OrderEvent
        {
            OrderId = order.Id,
            Status = order.Status,
            ActorId = actorId,
            At = DateTime.UtcNow,
            Note = TextGuard.Truncate($"Tech Lead suspended connection: {conn.SuspendReason}", 500)
        });

        await ResolvePendingLifecycleRequestOnDirectActionAsync(conn.Id, "Suspend", actorId);
        await operations.SaveChangesAsync();
        await NotifyAsync(
            new NotificationDraft(
                Roles.Customer,
                order.Request.CustomerId,
                "Connection Suspended",
                $"Account {conn.AccountId} was temporarily suspended: {conn.SuspendReason}",
                "/customer/billing",
                order.Code),
            new NotificationDraft(
                Roles.Retail,
                null,
                "Connection Suspended",
                $"Account {conn.AccountId} ({order.Request.Customer.Name}) was suspended.",
                "/retail/lifecycle",
                order.Code),
            new NotificationDraft(
                Roles.Technical,
                null,
                "Connection Suspended",
                $"Account {conn.AccountId} ({order.Request.Customer.Name}) was suspended.",
                "/technical/lifecycle",
                order.Code));
        return ToLifecycleView(order);
    }

    public async Task<ConnectionLifecycleView> ReactivateConnectionAsync(string accountId, int actorId)
    {
        var order = await operations.FindOrderWithConnectionByAccountIdAsync(accountId)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Connection not found.");

        var conn = order.Connection!;
        if (conn.Status == "Active")
            throw new UseCaseException(UseCaseFailure.Conflict, "Connection is already active.");
        if (conn.Status == "PermanentlyInactive")
            throw new UseCaseException(UseCaseFailure.Conflict, "Terminated connection cannot be reactivated.");
        if (conn.Status != "TemporarilyInactive")
            throw new UseCaseException(UseCaseFailure.Conflict, "Only temporarily suspended connections can be reactivated.");

        conn.Status = "Active";
        conn.SuspendReason = null;

        order.History.Add(new OrderEvent
        {
            OrderId = order.Id,
            Status = order.Status,
            ActorId = actorId,
            At = DateTime.UtcNow,
            Note = "Tech Lead reactivated connection."
        });

        await ResolvePendingLifecycleRequestOnDirectActionAsync(conn.Id, "Reactivate", actorId);
        await operations.SaveChangesAsync();
        await NotifyAsync(
            new NotificationDraft(
                Roles.Customer,
                order.Request.CustomerId,
                "Connection Reactivated",
                $"Account {conn.AccountId} has been restored to Active.",
                "/customer/billing",
                order.Code),
            new NotificationDraft(
                Roles.Retail,
                null,
                "Connection Reactivated",
                $"Account {conn.AccountId} ({order.Request.Customer.Name}) was restored to Active.",
                "/retail/lifecycle",
                order.Code),
            new NotificationDraft(
                Roles.Technical,
                null,
                "Connection Reactivated",
                $"Account {conn.AccountId} ({order.Request.Customer.Name}) was restored to Active.",
                "/technical/lifecycle",
                order.Code));
        return ToLifecycleView(order);
    }

    public async Task<ConnectionLifecycleView> TerminateConnectionAsync(string accountId, TerminateConnectionInput? input, int actorId)
    {
        var order = await operations.FindOrderWithConnectionByAccountIdAsync(accountId)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Connection not found.");

        var conn = order.Connection!;
        if (conn.Status == "PermanentlyInactive")
            throw new UseCaseException(UseCaseFailure.Conflict, "Connection is already terminated.");

        conn.Status = "PermanentlyInactive";
        conn.TerminatedAt = DateTime.UtcNow;

        // Tech Lead closes service only. Billing refunds verified ledger cash, independently of debt/damage bills.
        if (order.Deposit is not null) order.Deposit.Version++;
        DepositService.ApplyRefundSummary(order);

        var note = input?.Note?.Trim();
        var auditNote = TextGuard.Truncate(string.IsNullOrWhiteSpace(note)
            ? "Tech Lead terminated connection. Billing must refund the verified deposit balance; debts remain separate."
            : $"Tech Lead terminated connection ({note}). Billing must refund the verified deposit balance; debts remain separate.", 500);

        order.History.Add(new OrderEvent
        {
            OrderId = order.Id,
            Status = order.Status,
            ActorId = actorId,
            At = DateTime.UtcNow,
            Note = auditNote
        });

        await ResolvePendingLifecycleRequestOnDirectActionAsync(conn.Id, "Terminate", actorId);
        await operations.SaveChangesAsync();
        await NotifyAsync(
            new NotificationDraft(
                Roles.Customer,
                order.Request.CustomerId,
                "Connection Terminated",
                $"Account {conn.AccountId} has been permanently terminated.",
                "/customer/billing",
                order.Code),
            new NotificationDraft(
                Roles.Billing,
                null,
                "Connection Terminated — Review Refund",
                $"Account {conn.AccountId} (Order {order.Code}) was terminated. Review deposit refund.",
                "/billing/deposits",
                order.Code),
            new NotificationDraft(
                Roles.Retail,
                null,
                "Connection Terminated",
                $"Account {conn.AccountId} ({order.Request.Customer.Name}) was permanently terminated.",
                "/retail/lifecycle",
                order.Code),
            new NotificationDraft(
                Roles.Technical,
                null,
                "Connection Terminated",
                $"Account {conn.AccountId} ({order.Request.Customer.Name}) was permanently terminated.",
                "/technical/lifecycle",
                order.Code));
        return ToLifecycleView(order);
    }

    private async Task ResolvePendingLifecycleRequestOnDirectActionAsync(long connectionId, string directAction, int actorId)
    {
        var pending = await operations.FindPendingLifecycleRequestByConnectionIdAsync(connectionId);
        if (pending is null) return;

        pending.ReviewedById = actorId;
        pending.ReviewedAt = DateTime.UtcNow;
        if (string.Equals(pending.Action, directAction, StringComparison.OrdinalIgnoreCase))
        {
            pending.Status = "Approved";
            pending.ReviewNote = "Completed directly by Tech Lead.";
        }
        else
        {
            pending.Status = "Rejected";
            pending.ReviewNote = $"Superseded by direct {directAction} action.";
        }
    }

    // --- Group 3.2: 5-Criteria Advanced Search ---
    public async Task<IReadOnlyList<OrderView>> SearchOrdersAsync(
        string? code, string? customerName, string? serviceType, string? phone,
        string? fromDate, string? toDate, string? status) =>
        (await SearchOrdersPagedAsync(code, customerName, serviceType, phone, fromDate, toDate, status, 1, 100)).Items;

    public async Task<PagedResult<OrderView>> SearchOrdersPagedAsync(
        string? code, string? customerName, string? serviceType, string? phone,
        string? fromDate, string? toDate, string? status, int page, int pageSize)
    {
        if (code?.Length > 120 || customerName?.Length > 120 || phone?.Length > 120)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Search text is too long.");

        var normalizedServiceType = NormalizeServiceType(serviceType);
        var (fromUtc, toExclusiveUtc) = ParseSearchDateRangeUtc(fromDate, toDate);

        var paged = await operations.SearchOrdersPagedAsync(code, customerName, normalizedServiceType, phone, fromUtc, toExclusiveUtc, status, page, pageSize);
        return new PagedResult<OrderView>(paged.Items.Select(ToView).ToArray(), paged.TotalCount, paged.Page, paged.PageSize);
    }

    // --- Group 4.1: Customer Document Archival ---
    private const long MaxDocumentFileSizeBytes = 10L * 1024 * 1024;

    private static readonly Dictionary<string, string> CanonicalDocumentTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        ["AddressProof"] = "AddressProof",
        ["RegistrationForm"] = "RegistrationForm",
        ["PaymentReceipt"] = "PaymentReceipt",
        ["Other"] = "Other"
    };

    private static readonly HashSet<string> AllowedDocumentExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".pdf", ".png", ".jpg", ".jpeg", ".webp", ".txt", ".csv", ".doc", ".docx"
    };

    public async Task<CustomerDocumentView> RecordDocumentAsync(CustomerDocumentInput input, int actorId)
    {
        if (input.CustomerId < 1)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "CustomerId must be a positive integer.");

        var title = input.Title?.Trim() ?? "";
        if (string.IsNullOrWhiteSpace(title) || title.Length > 200)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Title is required and must be at most 200 characters.");

        var filePathOrUrl = input.FilePathOrUrl?.Trim() ?? "";
        if (string.IsNullOrWhiteSpace(filePathOrUrl) || filePathOrUrl.Length > 500)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "FilePathOrUrl is required and must be at most 500 characters.");
        ValidateDocumentFilePathOrUrl(filePathOrUrl);

        if (input.Year < 2000 || input.Year > 2100)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Year must be between 2000 and 2100.");

        var docTypeKey = input.DocumentType?.Trim() ?? "";
        if (!CanonicalDocumentTypes.TryGetValue(docTypeKey, out var canonicalDocType))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Invalid document type.");

        var cityCode = input.CityCode?.Trim() ?? "";
        if (!Regex.IsMatch(cityCode, "^[0-9]{3}$"))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "CityCode must be a 3-digit code.");

        var customer = await operations.FindCustomerAsync(input.CustomerId)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Customer does not exist.");

        if (!await catalog.CityExistsAsync(cityCode))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "City code does not exist.");

        var doc = new CustomerDocument
        {
            CustomerId = customer.Id,
            Customer = customer,
            DocumentType = canonicalDocType,
            Title = title,
            FilePathOrUrl = filePathOrUrl,
            Year = input.Year,
            CityCode = cityCode,
            UploadedAt = DateTime.UtcNow,
            UploadedById = actorId
        };

        operations.Add(doc);
        await operations.SaveChangesAsync();

        var actor = await operations.FindEmployeeByIdAsync(actorId);
        return ToDocumentView(doc, actor?.DisplayName ?? actor?.Username);
    }

    private static void ValidateDocumentFilePathOrUrl(string filePathOrUrl)
    {
        foreach (var ch in filePathOrUrl)
        {
            if (char.IsControl(ch) || ch == '\\')
                throw new UseCaseException(UseCaseFailure.InvalidInput, "Document path or URL contains invalid characters.");
        }

        if (filePathOrUrl.StartsWith("//", StringComparison.Ordinal))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Protocol-relative URLs are not allowed.");

        if (Uri.TryCreate(filePathOrUrl, UriKind.Absolute, out var absUri))
        {
            if (!string.Equals(absUri.Scheme, Uri.UriSchemeHttp, StringComparison.OrdinalIgnoreCase) &&
                !string.Equals(absUri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase))
                throw new UseCaseException(UseCaseFailure.InvalidInput, "Only http or https document URLs are allowed.");

            if (string.IsNullOrEmpty(absUri.Host))
                throw new UseCaseException(UseCaseFailure.InvalidInput, "Document URL must specify a valid host.");

            var unescapedPath = Uri.UnescapeDataString(absUri.AbsolutePath);
            if (unescapedPath.Contains('\\') || unescapedPath.Any(char.IsControl))
                throw new UseCaseException(UseCaseFailure.InvalidInput, "Document URL path contains invalid characters.");

            var urlSegments = unescapedPath.Split('/', StringSplitOptions.RemoveEmptyEntries);
            if (urlSegments.Any(s => s is "." or ".."))
                throw new UseCaseException(UseCaseFailure.InvalidInput, "Document URL path cannot contain traversal segments.");

            var urlExt = Path.GetExtension(absUri.AbsolutePath);
            if (string.IsNullOrEmpty(urlExt) || !AllowedDocumentExtensions.Contains(urlExt))
                throw new UseCaseException(UseCaseFailure.InvalidInput, "Unsupported document file extension.");
            return;
        }

        var colonIndex = filePathOrUrl.IndexOf(':');
        var slashIndex = filePathOrUrl.IndexOf('/');
        if (colonIndex >= 0 && (slashIndex < 0 || colonIndex < slashIndex))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Invalid document path scheme.");

        if (filePathOrUrl.Contains('?') || filePathOrUrl.Contains('#'))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Relative document paths cannot contain query or fragment characters.");

        var relative = filePathOrUrl.StartsWith('/') ? filePathOrUrl[1..] : filePathOrUrl;
        if (string.IsNullOrWhiteSpace(relative))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Document path is required.");

        var segments = relative.Split('/', StringSplitOptions.None);
        if (segments.Any(s => string.IsNullOrEmpty(s) || s is "." or ".." || Uri.UnescapeDataString(s) is "." or ".." || s.Contains(':')))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Document path contains invalid or traversal segments.");

        var fileExt = Path.GetExtension(segments[^1]);
        if (string.IsNullOrEmpty(fileExt) || !AllowedDocumentExtensions.Contains(fileExt))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Unsupported document file extension.");
    }

    public async Task<CustomerDocumentView> UploadDocumentAsync(
        DocumentUploadRequest input,
        int actorId,
        CancellationToken cancellationToken = default)
    {
        if (input.CustomerId < 1)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "CustomerId must be a positive integer.");

        var title = input.Title?.Trim() ?? "";
        if (string.IsNullOrWhiteSpace(title) || title.Length > 200)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Title is required and must be at most 200 characters.");

        if (input.Year < 2000 || input.Year > 2100)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Year must be between 2000 and 2100.");

        var docTypeKey = input.DocumentType?.Trim() ?? "";
        if (!CanonicalDocumentTypes.TryGetValue(docTypeKey, out var canonicalDocType))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Invalid document type.");

        var cityCode = input.CityCode?.Trim() ?? "";
        if (!Regex.IsMatch(cityCode, "^[0-9]{3}$"))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "CityCode must be a 3-digit code.");

        if (string.IsNullOrWhiteSpace(input.FileName))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "A document file is required.");

        var ext = Path.GetExtension(input.FileName.Trim());
        if (string.IsNullOrEmpty(ext) || !AllowedDocumentExtensions.Contains(ext))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Unsupported document file extension.");

        if (input.FileSizeBytes <= 0)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Uploaded file cannot be empty.");

        if (input.FileSizeBytes > MaxDocumentFileSizeBytes)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Uploaded file exceeds maximum allowed size of 10 MB.");

        var customer = await operations.FindCustomerAsync(input.CustomerId)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Customer does not exist.");

        if (!await catalog.CityExistsAsync(cityCode))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "City code does not exist.");

        var stored = await documentStorage.SaveAsync(
            input.FileStream,
            input.FileName,
            input.ContentType,
            input.Year,
            cityCode,
            cancellationToken);

        var doc = new CustomerDocument
        {
            CustomerId = customer.Id,
            Customer = customer,
            DocumentType = canonicalDocType,
            Title = title,
            FilePathOrUrl = stored.RelativePath,
            OriginalFileName = stored.OriginalFileName,
            ContentType = stored.ContentType,
            FileSizeBytes = stored.FileSizeBytes,
            Year = input.Year,
            CityCode = cityCode,
            UploadedAt = DateTime.UtcNow,
            UploadedById = actorId
        };

        try
        {
            operations.Add(doc);
            await operations.SaveChangesAsync();
        }
        catch
        {
            await documentStorage.DeleteAsync(stored.RelativePath, CancellationToken.None);
            throw;
        }

        var actor = await operations.FindEmployeeByIdAsync(actorId);
        return ToDocumentView(doc, actor?.DisplayName ?? actor?.Username);
    }

    public async Task<IReadOnlyList<CustomerDocumentView>> DocumentsAsync(int? year, string? cityCode, int? customerId, string? documentType)
    {
        var normalizedDocType = documentType;
        if (!string.IsNullOrWhiteSpace(documentType)
            && !documentType.Trim().Equals("ALL", StringComparison.OrdinalIgnoreCase)
            && CanonicalDocumentTypes.TryGetValue(documentType.Trim(), out var canonical))
        {
            normalizedDocType = canonical;
        }

        var docs = await operations.ListDocumentsAsync(year, cityCode, customerId, normalizedDocType);
        return docs.Select(d => ToDocumentView(d)).ToArray();
    }

    public async Task<DocumentDownloadResult> OpenDocumentDownloadAsync(int id)
    {
        var doc = await operations.FindDocumentAsync(id)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Document not found.");

        if (string.IsNullOrWhiteSpace(doc.OriginalFileName)
            || doc.FileSizeBytes is not > 0
            || string.IsNullOrWhiteSpace(doc.FilePathOrUrl))
        {
            throw new UseCaseException(UseCaseFailure.NotFound, "Stored document file not found.");
        }

        var stream = documentStorage.OpenRead(doc.FilePathOrUrl);
        if (stream is null)
            throw new UseCaseException(UseCaseFailure.NotFound, "Stored document file not found.");

        var contentType = string.IsNullOrWhiteSpace(doc.ContentType)
            ? "application/octet-stream"
            : doc.ContentType;

        return new DocumentDownloadResult(stream, doc.OriginalFileName, contentType);
    }

    private CustomerDocumentView ToDocumentView(CustomerDocument d, string? uploadedByName = null)
    {
        var hasStoredFile = !string.IsNullOrWhiteSpace(d.OriginalFileName)
            && d.FileSizeBytes is > 0
            && documentStorage.Exists(d.FilePathOrUrl);

        return new CustomerDocumentView(
            d.Id,
            d.CustomerId,
            d.Customer?.Name ?? "",
            d.DocumentType,
            d.Title,
            d.FilePathOrUrl,
            d.OriginalFileName,
            d.ContentType,
            d.FileSizeBytes,
            hasStoredFile,
            d.Year,
            d.CityCode,
            AsUtc(d.UploadedAt),
            d.UploadedById,
            uploadedByName ?? d.UploadedBy?.DisplayName ?? d.UploadedBy?.Username
        );
    }

    // --- Group 4.2: Plan Change Requests ---
    public async Task<PlanChangeRequestView> SubmitPlanChangeAsync(PlanChangeRequestInput input, int actorId)
    {
        var order = await operations.FindOrderWithConnectionByIdAsync(input.ConnectionId)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Connection does not exist.");

        var conn = order.Connection!;
        if (conn.Status != "Active")
            throw new UseCaseException(UseCaseFailure.Conflict, "Only active connections can request plan changes.");

        var targetPlan = await catalog.FindPlanAsync(input.TargetPlanId)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Target plan does not exist.");

        if (!targetPlan.Active)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Selected plan is archived or inactive.");

        if (!string.Equals(targetPlan.Type, order.Request.Type, StringComparison.OrdinalIgnoreCase))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Target plan must match the connection's service type.");

        if (order.Request.PlanId == targetPlan.Id)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Target plan must be different from current plan.");

        if (await operations.HasPendingPlanChangeAsync(conn.Id))
            throw new UseCaseException(UseCaseFailure.Conflict, "A pending plan change request already exists for this connection.");

        var request = new PlanChangeRequest
        {
            ConnectionId = conn.Id,
            Connection = conn,
            TargetPlanId = targetPlan.Id,
            TargetPlan = targetPlan,
            RequestedById = actorId,
            RequestedAt = DateTime.UtcNow,
            Status = "Pending",
            Note = input.Note?.Trim()
        };

        operations.Add(request);
        operations.MarkConnectionStatusModified(conn);
        try
        {
            await operations.SaveChangesAsync();
        }
        catch (StoreWriteException)
        {
            throw new UseCaseException(UseCaseFailure.Conflict, "Connection status or pending plan change changed concurrently. Refresh and try again.");
        }

        var planChangeBody = $"Account {conn.AccountId} requested change from {order.Request.PlanName} to {targetPlan.Name}.";
        await NotifyAsync(
            new NotificationDraft(Roles.Admin, null, "New Plan Change Request", planChangeBody, "/admin/plan-changes", order.Code),
            new NotificationDraft(Roles.TechLead, null, "New Plan Change Request", planChangeBody, "/tech-lead/plan-changes", order.Code));

        return ToPlanChangeView(request, order);
    }

    public async Task<IReadOnlyList<PlanChangeRequestView>> PlanChangesAsync(string? status, long? connectionId)
    {
        var list = await operations.ListPlanChangesAsync(status, connectionId);
        if (list.Count == 0)
            return [];

        var connectionIds = list.Select(r => r.ConnectionId).Distinct().ToArray();
        var orders = await operations.ListOrdersByConnectionIdsAsync(connectionIds);
        var ordersByConnectionId = orders
            .Where(o => o.Connection != null)
            .ToDictionary(o => o.Connection!.Id);

        return list.Select(r => ToPlanChangeView(r, ordersByConnectionId.GetValueOrDefault(r.ConnectionId))).ToArray();
    }

    public async Task<PlanChangeRequestView> ApprovePlanChangeAsync(int id, int actorId)
    {
        var request = await operations.FindPlanChangeAsync(id)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Plan change request not found.");

        if (request.Status != "Pending")
            throw new UseCaseException(UseCaseFailure.Conflict, "Request has already been reviewed.");

        var order = await operations.FindOrderWithConnectionByIdAsync(request.ConnectionId)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Associated order not found.");

        var targetPlan = await catalog.FindPlanAsync(request.TargetPlanId)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Target plan not found.");

        if (order.Connection?.Status != "Active")
            throw new UseCaseException(UseCaseFailure.Conflict, "Only active connections can approve plan changes.");

        if (!targetPlan.Active)
            throw new UseCaseException(UseCaseFailure.Conflict, "Target plan is archived or inactive.");

        if (!string.Equals(targetPlan.Type, order.Request.Type, StringComparison.OrdinalIgnoreCase))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Target plan must match the connection's service type.");

        request.Status = "Approved";
        request.ReviewedById = actorId;
        request.ReviewedAt = DateTime.UtcNow;

        order.Request.PlanId = targetPlan.Id;
        order.Request.Plan = targetPlan;
        order.Request.PlanName = targetPlan.Name;
        order.Request.SnapshotPrice = targetPlan.Price;
        order.Request.SnapshotValidityMonths = targetPlan.ValidityMonths;
        order.Request.SnapshotLocalCallRate = targetPlan.LocalCallRate;
        order.Request.SnapshotStdCallRate = targetPlan.StdCallRate;
        order.Request.SnapshotMobileMsgRate = targetPlan.MobileMsgRate;

        order.History.Add(new OrderEvent
        {
            OrderId = order.Id,
            Status = order.Status,
            ActorId = actorId,
            At = DateTime.UtcNow,
            Note = TextGuard.Truncate($"Staff approved plan change to {targetPlan.Name} (${targetPlan.Price:F2}).", 500)
        });

        operations.MarkConnectionStatusModified(order.Connection);
        try
        {
            await operations.SaveChangesAsync();
        }
        catch (StoreWriteException)
        {
            throw new UseCaseException(UseCaseFailure.Conflict, "Connection or plan change request changed concurrently. Refresh and try again.");
        }

        await NotifyAsync(
            new NotificationDraft(
                Roles.Customer,
                order.Request.CustomerId,
                "Plan Change Approved",
                $"Your plan change to {targetPlan.Name} for Account {order.Connection.AccountId} was approved.",
                "/customer/support",
                order.Code),
            new NotificationDraft(
                Roles.Retail,
                null,
                "Plan Change Approved",
                $"Account {order.Connection.AccountId} switched to {targetPlan.Name}.",
                "/retail/plan-changes",
                order.Code),
            new NotificationDraft(
                Roles.Technical,
                null,
                "Plan Change Approved",
                $"Account {order.Connection.AccountId} switched to {targetPlan.Name}.",
                "/technical/plan-changes",
                order.Code));

        var actor = await operations.FindEmployeeByIdAsync(actorId);
        return ToPlanChangeView(request, order, actor?.DisplayName ?? actor?.Username);
    }

    public async Task<PlanChangeRequestView> RejectPlanChangeAsync(int id, RejectPlanChangeInput? input, int actorId)
    {
        var request = await operations.FindPlanChangeAsync(id)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Plan change request not found.");

        if (request.Status != "Pending")
            throw new UseCaseException(UseCaseFailure.Conflict, "Request has already been reviewed.");

        request.Status = "Rejected";
        if (!string.IsNullOrWhiteSpace(input?.Note))
            request.Note = input.Note.Trim();
        request.ReviewedById = actorId;
        request.ReviewedAt = DateTime.UtcNow;

        var order = await operations.FindOrderWithConnectionByIdAsync(request.ConnectionId);
        if (order != null)
        {
            var eventNote = string.IsNullOrWhiteSpace(request.Note)
                ? "Staff rejected plan change."
                : $"Staff rejected plan change: {request.Note}";
            if (eventNote.Length > 500)
                eventNote = eventNote[..500];

            order.History.Add(new OrderEvent
            {
                OrderId = order.Id,
                Status = order.Status,
                ActorId = actorId,
                At = DateTime.UtcNow,
                Note = eventNote
            });
        }

        await operations.SaveChangesAsync();

        if (order is not null)
        {
            var reasonText = string.IsNullOrWhiteSpace(request.Note) ? "Request rejected." : request.Note;
            await NotifyAsync(
                new NotificationDraft(
                    Roles.Customer,
                    order.Request.CustomerId,
                    "Plan Change Rejected",
                    $"Plan change request for Account {order.Connection?.AccountId} was rejected: {reasonText}",
                    "/customer/support",
                    order.Code),
                new NotificationDraft(
                    Roles.Retail,
                    null,
                    "Plan Change Rejected",
                    $"Plan change request for Account {order.Connection?.AccountId} was rejected.",
                    "/retail/plan-changes",
                    order.Code),
                new NotificationDraft(
                    Roles.Technical,
                    null,
                    "Plan Change Rejected",
                    $"Plan change request for Account {order.Connection?.AccountId} was rejected.",
                    "/technical/plan-changes",
                    order.Code));
        }

        var actor = await operations.FindEmployeeByIdAsync(actorId);
        return ToPlanChangeView(request, order, actor?.DisplayName ?? actor?.Username);
    }

    internal static PlanChangeRequestView ToPlanChangeView(PlanChangeRequest r, ServiceOrder? order, string? reviewedByName = null)
    {
        var req = order?.Request;
        var currentPrice = req is null
            ? 0m
            : (req.SnapshotPrice > 0 ? req.SnapshotPrice : req.Plan?.Price ?? 0m);

        return new PlanChangeRequestView(
            r.Id,
            r.ConnectionId,
            r.Connection?.AccountId ?? order?.Connection?.AccountId,
            req?.Customer?.Name ?? "",
            req?.Type ?? r.Connection?.Type ?? "",
            req?.PlanId ?? 0,
            req?.PlanName ?? "",
            currentPrice,
            r.TargetPlanId,
            r.TargetPlan?.Name ?? "",
            r.TargetPlan?.Price ?? 0m,
            AsUtc(r.RequestedAt),
            r.Status,
            r.Note,
            r.ReviewedById,
            reviewedByName ?? r.ReviewedBy?.DisplayName ?? r.ReviewedBy?.Username,
            r.ReviewedAt.HasValue ? AsUtc(r.ReviewedAt.Value) : null,
            r.RequestedById
        );
    }

    // --- Group 4.2b: Connection Lifecycle Change Requests ---
    private static string NormalizeLifecycleAction(string? raw)
    {
        return raw?.Trim().ToUpperInvariant() switch
        {
            "SUSPEND" => "Suspend",
            "REACTIVATE" => "Reactivate",
            "TERMINATE" => "Terminate",
            _ => throw new UseCaseException(UseCaseFailure.InvalidInput, "Action must be Suspend, Reactivate, or Terminate.")
        };
    }

    private static void EnsureConnectionAllowsLifecycleAction(Connection conn, string action)
    {
        switch (action)
        {
            case "Suspend":
                if (conn.Status == "TemporarilyInactive")
                    throw new UseCaseException(UseCaseFailure.Conflict, "Connection is already suspended.");
                if (conn.Status == "PermanentlyInactive")
                    throw new UseCaseException(UseCaseFailure.Conflict, "Terminated connection cannot be suspended.");
                if (conn.Status != "Active")
                    throw new UseCaseException(UseCaseFailure.Conflict, "Only active connections can be suspended.");
                break;
            case "Reactivate":
                if (conn.Status == "Active")
                    throw new UseCaseException(UseCaseFailure.Conflict, "Connection is already active.");
                if (conn.Status == "PermanentlyInactive")
                    throw new UseCaseException(UseCaseFailure.Conflict, "Terminated connection cannot be reactivated.");
                if (conn.Status != "TemporarilyInactive")
                    throw new UseCaseException(UseCaseFailure.Conflict, "Only suspended connections can be reactivated.");
                break;
            case "Terminate":
                if (conn.Status == "PermanentlyInactive")
                    throw new UseCaseException(UseCaseFailure.Conflict, "Connection is already terminated.");
                break;
        }
    }

    public async Task<ConnectionLifecycleRequestView> SubmitLifecycleRequestAsync(LifecycleRequestInput input, int actorId)
    {
        var action = NormalizeLifecycleAction(input.Action);
        var reason = input.Reason?.Trim();
        if (action == "Suspend" && string.IsNullOrWhiteSpace(reason))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Enter a valid suspension reason.");
        if (reason is not null && reason.Length > 500)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Reason must not exceed 500 characters.");

        var order = await operations.FindOrderWithConnectionByIdAsync(input.ConnectionId)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Connection does not exist.");

        var conn = order.Connection!;
        EnsureConnectionAllowsLifecycleAction(conn, action);

        if (await operations.HasPendingLifecycleRequestAsync(conn.Id))
            throw new UseCaseException(UseCaseFailure.Conflict, "A pending lifecycle request already exists for this connection.");

        var request = new ConnectionLifecycleRequest
        {
            ConnectionId = conn.Id,
            Connection = conn,
            Action = action,
            RequestedById = actorId,
            RequestedAt = DateTime.UtcNow,
            Status = "Pending",
            Reason = string.IsNullOrWhiteSpace(reason) ? null : reason
        };

        operations.Add(request);
        operations.MarkConnectionStatusModified(conn);
        try
        {
            await operations.SaveChangesAsync();
        }
        catch (StoreWriteException)
        {
            throw new UseCaseException(UseCaseFailure.Conflict, "Connection status changed or a pending lifecycle request already exists. Refresh and try again.");
        }

        var actor = await operations.FindEmployeeByIdAsync(actorId);
        var actorName = actor?.DisplayName ?? actor?.Username ?? "Staff";
        var body = $"Account {conn.AccountId} ({order.Request.Customer.Name}): {action} requested by {actorName}.";
        await NotifyAsync(
            new NotificationDraft(Roles.TechLead, null, $"Lifecycle Request: {action}", body, "/tech-lead/lifecycle", order.Code),
            new NotificationDraft(Roles.Admin, null, $"Lifecycle Request: {action}", body, "/admin/lifecycle-requests", order.Code));

        return ToLifecycleRequestView(request, order, actor, null);
    }

    public async Task<IReadOnlyList<ConnectionLifecycleRequestView>> LifecycleRequestsAsync(string? status, string? action, long? connectionId)
    {
        var list = await operations.ListLifecycleRequestsAsync(status, action, connectionId);
        if (list.Count == 0)
            return [];

        var connectionIds = list.Select(r => r.ConnectionId).Distinct().ToArray();
        var orders = await operations.ListOrdersByConnectionIdsAsync(connectionIds);
        var ordersByConnectionId = orders
            .Where(o => o.Connection != null)
            .ToDictionary(o => o.Connection!.Id);

        return list.Select(r => ToLifecycleRequestView(r, ordersByConnectionId.GetValueOrDefault(r.ConnectionId))).ToArray();
    }

    public async Task<ConnectionLifecycleRequestView> ApproveLifecycleRequestAsync(int id, ReviewLifecycleRequestInput? input, int actorId)
    {
        var request = await operations.FindLifecycleRequestAsync(id)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Lifecycle request not found.");

        if (request.Status != "Pending")
            throw new UseCaseException(UseCaseFailure.Conflict, "Request has already been reviewed.");

        var order = await operations.FindOrderWithConnectionByIdAsync(request.ConnectionId)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Associated connection order not found.");

        var conn = order.Connection!;
        EnsureConnectionAllowsLifecycleAction(conn, request.Action);

        var reviewNote = input?.Note?.Trim();
        if (reviewNote is not null && reviewNote.Length > 500)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Review note must not exceed 500 characters.");

        request.Status = "Approved";
        request.ReviewedById = actorId;
        request.ReviewedAt = DateTime.UtcNow;
        request.ReviewNote = string.IsNullOrWhiteSpace(reviewNote) ? null : reviewNote;

        var drafts = new List<NotificationDraft>();
        switch (request.Action)
        {
            case "Suspend":
                conn.Status = "TemporarilyInactive";
                conn.SuspendReason = string.IsNullOrWhiteSpace(request.Reason) ? "Suspended" : request.Reason;
                conn.SuspendedAt = DateTime.UtcNow;
                order.History.Add(new OrderEvent
                {
                    OrderId = order.Id,
                    Status = order.Status,
                    ActorId = actorId,
                    At = DateTime.UtcNow,
                    Note = TextGuard.Truncate($"Approved suspend request #{request.Id}: {conn.SuspendReason}", 500)
                });
                drafts.Add(new NotificationDraft(Roles.Customer, order.Request.CustomerId, "Connection Suspended", $"Account {conn.AccountId} was temporarily suspended: {conn.SuspendReason}", "/customer/billing", order.Code));
                drafts.Add(new NotificationDraft(Roles.Retail, null, "Suspend Request Approved", $"Account {conn.AccountId} ({order.Request.Customer.Name}) was suspended.", "/retail/lifecycle", order.Code));
                drafts.Add(new NotificationDraft(Roles.Technical, null, "Suspend Request Approved", $"Account {conn.AccountId} ({order.Request.Customer.Name}) was suspended.", "/technical/lifecycle", order.Code));
                break;

            case "Reactivate":
                conn.Status = "Active";
                conn.SuspendReason = null;
                order.History.Add(new OrderEvent
                {
                    OrderId = order.Id,
                    Status = order.Status,
                    ActorId = actorId,
                    At = DateTime.UtcNow,
                    Note = TextGuard.Truncate($"Approved reactivation request #{request.Id}.", 500)
                });
                drafts.Add(new NotificationDraft(Roles.Customer, order.Request.CustomerId, "Connection Reactivated", $"Account {conn.AccountId} has been restored to Active.", "/customer/billing", order.Code));
                drafts.Add(new NotificationDraft(Roles.Retail, null, "Reactivation Request Approved", $"Account {conn.AccountId} ({order.Request.Customer.Name}) was restored to Active.", "/retail/lifecycle", order.Code));
                drafts.Add(new NotificationDraft(Roles.Technical, null, "Reactivation Request Approved", $"Account {conn.AccountId} ({order.Request.Customer.Name}) was restored to Active.", "/technical/lifecycle", order.Code));
                break;

            case "Terminate":
                conn.Status = "PermanentlyInactive";
                conn.TerminatedAt = DateTime.UtcNow;
                if (order.Deposit is not null) order.Deposit.Version++;
                DepositService.ApplyRefundSummary(order);
                var reasonSuffix = string.IsNullOrWhiteSpace(request.Reason) ? "" : $" ({request.Reason})";
                order.History.Add(new OrderEvent
                {
                    OrderId = order.Id,
                    Status = order.Status,
                    ActorId = actorId,
                    At = DateTime.UtcNow,
                    Note = TextGuard.Truncate($"Approved termination request #{request.Id}{reasonSuffix}. Billing must refund the verified deposit balance; debts remain separate.", 500)
                });
                drafts.Add(new NotificationDraft(Roles.Customer, order.Request.CustomerId, "Connection Terminated", $"Account {conn.AccountId} has been permanently terminated.", "/customer/billing", order.Code));
                drafts.Add(new NotificationDraft(Roles.Billing, null, "Connection Terminated — Review Refund", $"Account {conn.AccountId} (Order {order.Code}) was terminated. Review deposit refund.", "/billing/deposits", order.Code));
                drafts.Add(new NotificationDraft(Roles.Retail, null, "Termination Request Approved", $"Account {conn.AccountId} ({order.Request.Customer.Name}) was permanently terminated.", "/retail/lifecycle", order.Code));
                drafts.Add(new NotificationDraft(Roles.Technical, null, "Termination Request Approved", $"Account {conn.AccountId} ({order.Request.Customer.Name}) was permanently terminated.", "/technical/lifecycle", order.Code));
                break;
        }

        await operations.SaveChangesAsync();
        await NotifyAsync([.. drafts]);

        var reviewer = await operations.FindEmployeeByIdAsync(actorId);
        return ToLifecycleRequestView(request, order, request.RequestedBy, reviewer);
    }

    public async Task<ConnectionLifecycleRequestView> RejectLifecycleRequestAsync(int id, ReviewLifecycleRequestInput? input, int actorId)
    {
        var request = await operations.FindLifecycleRequestAsync(id)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Lifecycle request not found.");

        if (request.Status != "Pending")
            throw new UseCaseException(UseCaseFailure.Conflict, "Request has already been reviewed.");

        var reviewNote = input?.Note?.Trim();
        if (reviewNote is not null && reviewNote.Length > 500)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Review note must not exceed 500 characters.");

        request.Status = "Rejected";
        request.ReviewedById = actorId;
        request.ReviewedAt = DateTime.UtcNow;
        request.ReviewNote = string.IsNullOrWhiteSpace(reviewNote) ? null : reviewNote;

        var order = await operations.FindOrderWithConnectionByIdAsync(request.ConnectionId);
        if (order is not null)
        {
            var eventNote = string.IsNullOrWhiteSpace(request.ReviewNote)
                ? $"Rejected {request.Action.ToLowerInvariant()} request #{request.Id}."
                : $"Rejected {request.Action.ToLowerInvariant()} request #{request.Id}: {request.ReviewNote}";
            order.History.Add(new OrderEvent
            {
                OrderId = order.Id,
                Status = order.Status,
                ActorId = actorId,
                At = DateTime.UtcNow,
                Note = TextGuard.Truncate(eventNote, 500)
            });
        }

        await operations.SaveChangesAsync();

        if (order is not null)
        {
            var reasonText = string.IsNullOrWhiteSpace(request.ReviewNote) ? "Request rejected." : request.ReviewNote;
            await NotifyAsync(
                new NotificationDraft(Roles.Retail, null, $"{request.Action} Request Rejected", $"Account {order.Connection?.AccountId}: {reasonText}", "/retail/lifecycle", order.Code),
                new NotificationDraft(Roles.Technical, null, $"{request.Action} Request Rejected", $"Account {order.Connection?.AccountId}: {reasonText}", "/technical/lifecycle", order.Code));
        }

        var reviewer = await operations.FindEmployeeByIdAsync(actorId);
        return ToLifecycleRequestView(request, order, request.RequestedBy, reviewer);
    }

    internal static ConnectionLifecycleRequestView ToLifecycleRequestView(
        ConnectionLifecycleRequest r,
        ServiceOrder? order,
        Employee? requestedBy = null,
        Employee? reviewedBy = null)
    {
        var req = order?.Request;
        var reqActor = requestedBy ?? r.RequestedBy;
        var revActor = reviewedBy ?? r.ReviewedBy;
        return new ConnectionLifecycleRequestView(
            r.Id,
            r.ConnectionId,
            r.Connection?.AccountId ?? order?.Connection?.AccountId,
            req?.Customer?.Name ?? "",
            req?.Customer?.Phone ?? "",
            req?.Type ?? r.Connection?.Type ?? "",
            req?.PlanName ?? "",
            r.Connection?.Status ?? order?.Connection?.Status ?? "Active",
            r.Action,
            r.Reason,
            r.Status,
            AsUtc(r.RequestedAt),
            r.RequestedById,
            reqActor?.DisplayName ?? reqActor?.Username,
            reqActor?.Role,
            r.ReviewedById,
            revActor?.DisplayName ?? revActor?.Username,
            r.ReviewedAt.HasValue ? AsUtc(r.ReviewedAt.Value) : null,
            r.ReviewNote
        );
    }

    // --- Group 4.3: Customer Queries & Dynamic FAQ Catalog ---
    private static readonly HashSet<string> ValidQueryCategories = new(StringComparer.OrdinalIgnoreCase)
    {
        "Billing", "Technical", "Plan", "General"
    };

    public async Task<CustomerQueryView> CreateQueryAsync(CustomerQueryInput input, int actorId)
    {
        if (string.IsNullOrWhiteSpace(input.Subject))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Subject is required.");

        if (string.IsNullOrWhiteSpace(input.Question))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Question is required.");

        if (input.Question.Length > 1000)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Question text exceeds maximum length.");

        if (!ValidQueryCategories.Contains(input.Category.Trim()))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Invalid category.");

        var customer = await operations.FindCustomerAsync(input.CustomerId)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Customer does not exist.");

        var query = new CustomerQuery
        {
            CustomerId = customer.Id,
            Customer = customer,
            Subject = input.Subject.Trim(),
            Category = input.Category.Trim(),
            Question = input.Question.Trim(),
            Status = "Open",
            CreatedAt = DateTime.UtcNow,
            CreatedById = actorId
        };

        operations.Add(query);
        await operations.SaveChangesAsync();

        var creator = await operations.FindEmployeeByIdAsync(actorId);
        var queryBody = $"{customer.Name} ({query.Category}): {query.Subject}";
        var queryDrafts = new List<NotificationDraft>
        {
            new(Roles.Admin, null, "New Support Query", queryBody, "/admin/queries")
        };
        if (string.Equals(creator?.Role, Roles.Customer, StringComparison.Ordinal))
        {
            queryDrafts.Add(new NotificationDraft(Roles.Retail, null, "New Support Query", queryBody, "/retail/queries"));
        }
        await NotifyAsync([.. queryDrafts]);

        return ToQueryView(query);
    }

    public async Task<IReadOnlyList<CustomerQueryView>> QueriesAsync(string? status, string? category, int? customerId)
    {
        var queries = await operations.ListQueriesAsync(status, category, customerId);
        return queries.Select(q => ToQueryView(q)).ToArray();
    }

    public async Task<CustomerQueryView> AnswerQueryAsync(int id, AnswerQueryInput input, int actorId)
    {
        if (string.IsNullOrWhiteSpace(input.Answer))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Answer is required.");

        var query = await operations.FindQueryAsync(id)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Query not found.");

        if (query.Status == "Closed")
            throw new UseCaseException(UseCaseFailure.Conflict, "Closed inquiries cannot be re-answered.");

        query.Status = "Answered";
        query.Answer = input.Answer.Trim();
        query.AnsweredAt = DateTime.UtcNow;
        query.AnsweredById = actorId;
        query.IsFaq = input.IsFaq;

        await operations.SaveChangesAsync();

        await NotifyAsync(new NotificationDraft(
            Roles.Customer,
            query.CustomerId,
            "Support Query Answered",
            $"Your inquiry \"{query.Subject}\" has received a reply.",
            "/customer/support"));

        var actor = await operations.FindEmployeeByIdAsync(actorId);
        return ToQueryView(query, actor?.DisplayName ?? actor?.Username);
    }

    public async Task<CustomerQueryView> CloseQueryAsync(int id, int actorId)
    {
        var query = await operations.FindQueryAsync(id)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Query not found.");

        if (query.Status != "Closed")
        {
            query.Status = "Closed";
            query.ClosedById = actorId;
            query.ClosedAt = DateTime.UtcNow;
            await operations.SaveChangesAsync();
        }

        return ToQueryView(query);
    }

    internal static CustomerQueryView ToQueryView(CustomerQuery q, string? answeredByName = null) =>
        new(
            q.Id,
            q.CustomerId,
            q.Customer?.Name ?? "",
            q.Subject,
            q.Category,
            q.Question,
            q.Answer,
            q.Status,
            AsUtc(q.CreatedAt),
            q.AnsweredAt.HasValue ? AsUtc(q.AnsweredAt.Value) : null,
            q.AnsweredById,
            answeredByName ?? q.AnsweredBy?.DisplayName ?? q.AnsweredBy?.Username,
            q.IsFaq,
            q.CreatedById,
            q.ClosedAt.HasValue ? AsUtc(q.ClosedAt.Value) : null,
            q.ClosedById
        );

    public async Task<IReadOnlyList<FaqItemView>> FaqCatalogAsync(string? category)
    {
        var queries = await operations.ListFaqCatalogAsync(category);
        return queries.Select(q => new FaqItemView(
            q.Id,
            q.Category,
            q.Subject,
            q.Question,
            q.Answer!
        )).ToArray();
    }

    internal static ConnectionLifecycleView ToLifecycleView(ServiceOrder order)
    {
        var conn = order.Connection!;
        var refund = DepositService.RefundSummary(order);
        var nowUtc = DateTime.UtcNow;
        var overdueAmount = (conn.Invoices ?? [])
            .Where(i => i.Status is "Unpaid" or "PartiallyPaid" && i.DueAmount > 0m && i.DueDate.HasValue && i.DueDate.Value < nowUtc)
            .Sum(i => i.DueAmount);
        return new ConnectionLifecycleView(
            conn.Id,
            conn.AccountId,
            order.Id,
            conn.Type,
            conn.CityCode,
            conn.Status,
            conn.SuspendReason,
            conn.SuspendedAt.HasValue ? AsUtc(conn.SuspendedAt.Value) : null,
            conn.TerminatedAt.HasValue ? AsUtc(conn.TerminatedAt.Value) : null,
            refund.Status,
            refund.Amount,
            order.Request.Customer.Name,
            order.Request.Customer.Phone,
            order.Request.PlanName,
            AsUtc(conn.ActivatedAt),
            order.Deposit is null ? null : DepositService.ToView(order),
            overdueAmount > 0m,
            overdueAmount
        );
    }


    private async Task<ServiceOrder> FindOrderAsync(string code)
    {
        var number = OrderNumber.Parse(code);
        if (number is null) throw new UseCaseException(UseCaseFailure.NotFound);
        return await operations.FindOrderAsync(number.Value) ?? throw new UseCaseException(UseCaseFailure.NotFound);
    }

    private async Task EnsureCityExistsAsync(string code)
    {
        if (!await catalog.CityExistsAsync(code))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Select an existing city.");
    }

    internal static CustomerView ToView(
        Customer customer,
        string? portalUsername = null,
        string? temporaryPassword = null,
        bool portalPasswordChangedByUser = false) =>
        new(customer.Id, customer.Code, customer.Name, customer.Phone, customer.Address, customer.CityCode,
            customer.TaxId, customer.Email, customer.ContactPerson, customer.CustomerType, customer.Status ?? "ACTIVE",
            portalUsername, temporaryPassword, portalPasswordChangedByUser);

    internal static RequestView ToView(ServiceRequest request) =>
        new(request.Id, request.CustomerId, request.Customer.Name, request.PlanId, request.PlanName,
            request.Type, request.CityCode, request.Address, request.HasNexusLandline,
            request.SnapshotPrice > 0 ? request.SnapshotPrice : request.Plan.Price, AsUtc(request.CreatedAt),
            request.ConnectionCount >= 1 ? request.ConnectionCount : 1, request.Customer?.Phone,
            request.RequestedProductId, request.RequestedProduct?.Name);

    internal static OrderView ToView(ServiceOrder order) =>
        new(order.Code, order.RequestId, order.Status.ToString(), ToView(order.Request), AsUtc(order.CreatedAt),
            order.Connection?.AccountId, order.Connection is null ? null : AsUtc(order.Connection.ActivatedAt),
            order.Connection?.AssignedProductId, order.Deposit is null ? null : DepositService.ToView(order),
            order.AdditionalChargeTotal, order.AdditionalChargePaid,
            order.StagePayments.Any(p => p.Stage == "InstallationAdjustment" && p.Status == "PendingBilling"),
            order.Feedback.Count > 0);

    internal static DateTime AsUtc(DateTime value) => DateTime.SpecifyKind(value, DateTimeKind.Utc);
}
