using Nexus.Domain;

namespace Nexus.Application;

public sealed record RetailShopView(
    int Id,
    string Code,
    string Name,
    string CityCode,
    string? CityName,
    string Address,
    string Phone,
    bool Active);

public sealed record VendorView(
    int Id,
    string Code,
    string Name,
    string ContactPerson,
    string Phone,
    string Email,
    string Address,
    bool Active);

public sealed record PurchaseOrderView(
    int Id,
    string OrderNumber,
    int VendorId,
    string VendorName,
    int ProductId,
    string ProductName,
    int Quantity,
    decimal UnitPrice,
    decimal TotalAmount,
    string Status,
    DateTime OrderedAt,
    DateTime? ReceivedAt,
    string? Note,
    decimal PaidAmount,
    string PaymentStatus);

public sealed record VendorPaymentView(
    int Id,
    string PaymentNumber,
    int PurchaseOrderId,
    string PurchaseOrderNumber,
    int VendorId,
    string VendorName,
    decimal Amount,
    DateTime PaidAt,
    string Method,
    string? Reference,
    string? Note);

public sealed record EquipmentStockView(
    int Id,
    string Name,
    string Description,
    bool Active,
    int QuantityInStock,
    decimal ReplacementPrice,
    int PendingAllocations,
    int AllocatedCount);

public sealed record EquipmentInventorySummaryView(int PendingFeasibleOrders);

/// <summary>Public/Retail equipment catalog option exposing boolean stock availability without revealing raw warehouse counts.</summary>
public sealed record PublicEquipmentView(
    int Id,
    string Name,
    string Description,
    decimal ReplacementPrice,
    bool InStock);

/// <summary>Stock vs. active order demand projection for Admin procurement planning (spec: order equipment based on orders received).</summary>
public sealed record EquipmentDemandView(
    int ProductId,
    string ProductName,
    int QuantityInStock,
    int CommittedOrdersCount,
    int CommittedQuantity,
    int IncomingPurchaseOrderQty,
    int Shortage,
    decimal ReplacementPrice);

public sealed record EquipmentIncidentView(
    int Id,
    long ConnectionId,
    string AccountId,
    string? CustomerName,
    string? CustomerPhone,
    int ProductId,
    string ProductName,
    DateTime IncidentDate,
    string Description,
    decimal ReplacementFee,
    string RecordedByUsername,
    bool Settled);

public sealed record StockMovementView(
    long Id,
    int ProductId,
    string ProductName,
    string MovementType,
    int QuantityDelta,
    int QuantityAfter,
    string ReferenceType,
    string ReferenceId,
    string? SerialNumber,
    string? Note,
    string? ActorUsername,
    DateTime CreatedAt);

public sealed record EquipmentAssignmentView(
    long Id,
    long ConnectionId,
    string AccountId,
    int ProductId,
    string ProductName,
    string? SerialNumber,
    int Quantity,
    string Status,
    DateTime AssignedAt,
    string? AssignedByUsername,
    DateTime? ReturnedAt,
    string? ReturnedByUsername,
    string? Note);

/// <summary>Application service managing retail outlets, vendors, purchase orders, vendor payments, and equipment stock.</summary>
public sealed class InventoryService(IInventoryStore store, ICatalogStore catalog, IOperationsStore operations)
{
    // ==================== Retail Shops ====================

    public async Task<IReadOnlyList<RetailShopView>> RetailShopsAsync(string? cityCode, bool includeInactive = false)
    {
        var shops = await store.ListRetailShopsAsync(cityCode, includeInactive);
        return shops.Select(ToShopView).ToArray();
    }

    public async Task<RetailShopView> CreateRetailShopAsync(RetailShopInput input)
    {
        var cityCode = input.CityCode.Trim();
        var code = input.Code.Trim().ToUpperInvariant();
        if (!await catalog.CityExistsAsync(cityCode))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Select an existing city code.");

        const string duplicate = "A retail shop with this code already exists.";
        if (await store.RetailShopCodeExistsAsync(code))
            throw new UseCaseException(UseCaseFailure.Conflict, duplicate);

        var shop = new RetailShop
        {
            Code = code,
            Name = input.Name.Trim(),
            CityCode = cityCode,
            Address = input.Address.Trim(),
            Phone = input.Phone.Trim(),
            Active = input.Active
        };
        store.Add(shop);
        try { await store.SaveChangesAsync(); }
        catch (StoreWriteException error) when (!error.ConcurrentChange)
        {
            if (!await store.RetailShopCodeExistsAsync(code)) throw;
            throw new UseCaseException(UseCaseFailure.Conflict, duplicate);
        }
        var reloaded = await store.FindRetailShopAsync(shop.Id) ?? shop;
        return ToShopView(reloaded);
    }

    public async Task<RetailShopView> UpdateRetailShopAsync(int id, RetailShopInput input)
    {
        var shop = await store.FindRetailShopAsync(id)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Retail shop not found.");

        var cityCode = input.CityCode.Trim();
        var code = input.Code.Trim().ToUpperInvariant();
        if (!await catalog.CityExistsAsync(cityCode))
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Select an existing city code.");

        const string duplicate = "A retail shop with this code already exists.";
        if (await store.RetailShopCodeExistsAsync(code, id))
            throw new UseCaseException(UseCaseFailure.Conflict, duplicate);

        shop.Code = code;
        shop.Name = input.Name.Trim();
        shop.CityCode = cityCode;
        shop.Address = input.Address.Trim();
        shop.Phone = input.Phone.Trim();
        shop.Active = input.Active;

        try { await store.SaveChangesAsync(); }
        catch (StoreWriteException error) when (!error.ConcurrentChange)
        {
            if (!await store.RetailShopCodeExistsAsync(code, id)) throw;
            throw new UseCaseException(UseCaseFailure.Conflict, duplicate);
        }
        var reloaded = await store.FindRetailShopAsync(shop.Id) ?? shop;
        return ToShopView(reloaded);
    }

    public async Task ArchiveRetailShopAsync(int id)
    {
        var shop = await store.FindRetailShopAsync(id)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Retail shop not found.");
        shop.Active = false;
        await store.SaveChangesAsync();
    }

    // ==================== Vendors ====================

    public async Task<IReadOnlyList<VendorView>> VendorsAsync(bool includeInactive = false)
    {
        var vendors = await store.ListVendorsAsync(includeInactive);
        return vendors.Select(ToVendorView).ToArray();
    }

    public async Task<VendorView> CreateVendorAsync(VendorInput input)
    {
        var code = input.Code.Trim().ToUpperInvariant();
        const string duplicate = "A vendor with this code already exists.";
        if (await store.VendorCodeExistsAsync(code))
            throw new UseCaseException(UseCaseFailure.Conflict, duplicate);

        var vendor = new Vendor
        {
            Code = code,
            Name = input.Name.Trim(),
            ContactPerson = input.ContactPerson.Trim(),
            Phone = input.Phone.Trim(),
            Email = input.Email.Trim().ToLowerInvariant(),
            Address = input.Address.Trim(),
            Active = input.Active
        };
        store.Add(vendor);
        try { await store.SaveChangesAsync(); }
        catch (StoreWriteException error) when (!error.ConcurrentChange)
        {
            if (!await store.VendorCodeExistsAsync(code)) throw;
            throw new UseCaseException(UseCaseFailure.Conflict, duplicate);
        }
        return ToVendorView(vendor);
    }

    public async Task<VendorView> UpdateVendorAsync(int id, VendorInput input)
    {
        var vendor = await store.FindVendorAsync(id)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Vendor not found.");

        var code = input.Code.Trim().ToUpperInvariant();
        const string duplicate = "A vendor with this code already exists.";
        if (await store.VendorCodeExistsAsync(code, id))
            throw new UseCaseException(UseCaseFailure.Conflict, duplicate);

        vendor.Code = code;
        vendor.Name = input.Name.Trim();
        vendor.ContactPerson = input.ContactPerson.Trim();
        vendor.Phone = input.Phone.Trim();
        vendor.Email = input.Email.Trim().ToLowerInvariant();
        vendor.Address = input.Address.Trim();
        vendor.Active = input.Active;

        try { await store.SaveChangesAsync(); }
        catch (StoreWriteException error) when (!error.ConcurrentChange)
        {
            if (!await store.VendorCodeExistsAsync(code, id)) throw;
            throw new UseCaseException(UseCaseFailure.Conflict, duplicate);
        }
        return ToVendorView(vendor);
    }

    public async Task ArchiveVendorAsync(int id)
    {
        var vendor = await store.FindVendorAsync(id)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Vendor not found.");
        vendor.Active = false;
        await store.SaveChangesAsync();
    }

    // ==================== Purchase Orders ====================

    public async Task<IReadOnlyList<PurchaseOrderView>> PurchaseOrdersAsync(string? status)
    {
        var orders = await store.ListPurchaseOrdersAsync(status);
        return orders.Select(ToPurchaseOrderView).ToArray();
    }

    public async Task<PurchaseOrderView> CreatePurchaseOrderAsync(PurchaseOrderInput input)
    {
        var vendor = await store.FindVendorAsync(input.VendorId)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Vendor not found.");
        if (!vendor.Active)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Selected vendor is inactive.");

        var product = await catalog.FindProductAsync(input.ProductId)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Product not found.");
        if (!product.Active)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Selected product is inactive.");

        ValidatePrice(input.UnitPrice);
        var po = new PurchaseOrder
        {
            OrderNumber = "",
            VendorId = vendor.Id,
            ProductId = product.Id,
            Quantity = input.Quantity,
            UnitPrice = input.UnitPrice,
            TotalAmount = Math.Round(input.Quantity * input.UnitPrice, 2),
            Status = "Ordered",
            OrderedAt = DateTime.UtcNow,
            Note = input.Note?.Trim()
        };
        store.Add(po);

        // Retry unique OrderNumber collisions across concurrent PO insertions.
        var serial = 0;
        const int maxAttempts = 12;
        for (var attempt = 1; ; attempt++)
        {
            serial = Math.Max(await store.NextPurchaseOrderSerialAsync(), serial + 1);
            po.OrderNumber = $"PO-{serial:D6}";
            try
            {
                await store.SaveChangesAsync();
                break;
            }
            catch (StoreWriteException error) when (!error.ConcurrentChange && attempt < maxAttempts)
            {
                await Task.Delay(Random.Shared.Next(5, 25));
            }
        }

        var reloaded = await store.FindPurchaseOrderAsync(po.Id) ?? po;
        return ToPurchaseOrderView(reloaded);
    }

    public async Task<PurchaseOrderView> ReceivePurchaseOrderAsync(int id, int? actorId = null)
    {
        var po = await store.FindPurchaseOrderAsync(id)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Purchase order not found.");

        var wasReceived = po.Status == "Received";
        po.Receive();
        if (!wasReceived)
        {
            store.Add(new StockMovement
            {
                ProductId = po.ProductId,
                MovementType = "Receipt",
                QuantityDelta = po.Quantity,
                QuantityAfter = po.Product.QuantityInStock,
                ReferenceType = "PurchaseOrder",
                ReferenceId = po.OrderNumber,
                Note = $"Received PO {po.OrderNumber} ({po.Quantity} unit(s)).",
                ActorId = actorId,
                CreatedAt = DateTime.UtcNow
            });
        }
        await store.SaveChangesAsync();
        return ToPurchaseOrderView(po);
    }

    public async Task<PurchaseOrderView> CancelPurchaseOrderAsync(int id)
    {
        var po = await store.FindPurchaseOrderAsync(id)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Purchase order not found.");

        po.Cancel();
        await store.SaveChangesAsync();
        return ToPurchaseOrderView(po);
    }

    // ==================== Vendor Payments ====================

    public async Task<IReadOnlyList<VendorPaymentView>> VendorPaymentsAsync(int? purchaseOrderId)
    {
        var payments = await store.ListVendorPaymentsAsync(purchaseOrderId);
        return payments.Select(ToVendorPaymentView).ToArray();
    }

    public async Task<VendorPaymentView> CreateVendorPaymentAsync(VendorPaymentInput input)
    {
        ValidatePrice(input.Amount);
        var po = await store.FindPurchaseOrderAsync(input.PurchaseOrderId)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Purchase order not found.");

        if (po.Status == "Cancelled")
            throw new UseCaseException(UseCaseFailure.Conflict, "Cannot record payment against a cancelled purchase order.");

        var alreadyPaid = po.Payments.Sum(p => p.Amount);
        var remaining = po.TotalAmount - alreadyPaid;
        if (remaining <= 0m)
            throw new UseCaseException(UseCaseFailure.Conflict, "Purchase order is already paid in full.");
        if (input.Amount > remaining)
            throw new UseCaseException(UseCaseFailure.InvalidInput, $"Payment amount exceeds remaining balance (${remaining:F2}).");
        if (input.Amount < remaining)
            throw new UseCaseException(UseCaseFailure.InvalidInput, $"Purchase orders must be paid in full (${remaining:F2}). Partial vendor payments are not supported.");

        var payment = new VendorPayment
        {
            PaymentNumber = "",
            PurchaseOrderId = po.Id,
            VendorId = po.VendorId,
            Amount = input.Amount,
            PaidAt = DateTime.UtcNow,
            Method = input.Method,
            Reference = input.Reference?.Trim(),
            Note = input.Note?.Trim()
        };
        po.Version++;
        store.Add(payment);

        // Retry unique PaymentNumber collisions across concurrent VP insertions.
        var serial = 0;
        const int maxAttempts = 12;
        for (var attempt = 1; ; attempt++)
        {
            serial = Math.Max(await store.NextVendorPaymentSerialAsync(), serial + 1);
            payment.PaymentNumber = $"VP-{serial:D6}";
            try
            {
                await store.SaveChangesAsync();
                break;
            }
            catch (StoreWriteException error) when (!error.ConcurrentChange && attempt < maxAttempts)
            {
                await Task.Delay(Random.Shared.Next(5, 25));
            }
        }

        payment.PurchaseOrder = po;
        payment.Vendor = po.Vendor;
        return ToVendorPaymentView(payment);
    }

    // ==================== Technical Equipment & Incidents ====================

    public async Task<IReadOnlyList<EquipmentStockView>> EquipmentStockAsync()
    {
        var products = await store.ListEquipmentProductsAsync();
        var allocatedCounts = await store.GetProductAllocatedCountsAsync();

        // Pending feasible orders do not bind a product SKU until activation; report 0 per SKU.
        return products.Select(p => new EquipmentStockView(
            p.Id,
            p.Name,
            p.Description,
            p.Active,
            p.QuantityInStock,
            p.ReplacementPrice,
            0,
            allocatedCounts.GetValueOrDefault(p.Id, 0)
        )).ToArray();
    }

    public async Task<EquipmentInventorySummaryView> EquipmentSummaryAsync() =>
        new(await store.CountPendingFeasibleOrdersNeedingConnectionAsync());

    /// <summary>Computes per-SKU committed equipment quantities and counts across unconfirmed requests and active pre-connection orders in a single snapshot.</summary>
    internal static async Task<(Dictionary<int, int> Quantities, Dictionary<int, int> Counts)> ComputeCommittedEquipmentAsync(
        IInventoryStore store,
        int? excludeRequestId = null)
    {
        var rows = await store.ListCommittedEquipmentRowsAsync();

        var committedQtyByProduct = new Dictionary<int, int>();
        var committedOrdersByProduct = new Dictionary<int, int>();

        foreach (var row in rows)
        {
            if (excludeRequestId.HasValue && row.RequestId == excludeRequestId.Value)
                continue;

            var productId = row.HasApprovedSurvey
                ? row.ApprovedRecommendedProductId
                : row.RequestedProductId;
            if (!productId.HasValue) continue;

            var qty = Math.Max(1, row.ConnectionCount);
            committedQtyByProduct[productId.Value] = committedQtyByProduct.GetValueOrDefault(productId.Value, 0) + qty;
            committedOrdersByProduct[productId.Value] = committedOrdersByProduct.GetValueOrDefault(productId.Value, 0) + 1;
        }

        return (committedQtyByProduct, committedOrdersByProduct);
    }

    /// <summary>Verifies that enough uncommitted stock remains (QuantityInStock - Committed >= requiredQuantity) before reserving or issuing equipment.</summary>
    internal static async Task EnsureEquipmentAvailableAsync(
        IInventoryStore? store,
        Product product,
        int requiredQuantity,
        int? excludeRequestId = null)
    {
        if (store is null) return;
        var (committedQtyByProduct, _) = await ComputeCommittedEquipmentAsync(store, excludeRequestId);
        var committed = committedQtyByProduct.GetValueOrDefault(product.Id, 0);
        var available = Math.Max(0, product.QuantityInStock - committed);
        if (available <= 0)
            throw new UseCaseException(UseCaseFailure.Conflict,
                $"'{product.Name}' is currently out of stock.");
        if (available < requiredQuantity)
            throw new UseCaseException(UseCaseFailure.Conflict,
                $"Insufficient available stock for '{product.Name}' for {requiredQuantity} line(s). Reduce the connection count or replenish stock.");
    }

    /// <summary>Lists active equipment with boolean InStock availability (QuantityInStock - Committed > 0), ordered with in-stock hardware first.</summary>
    public async Task<IReadOnlyList<PublicEquipmentView>> PublicEquipmentAsync()
    {
        var products = await store.ListEquipmentProductsAsync();
        var (committedQtyByProduct, _) = await ComputeCommittedEquipmentAsync(store);

        return products
            .Where(p => p.Active)
            .Select(p =>
            {
                var committed = committedQtyByProduct.GetValueOrDefault(p.Id, 0);
                var inStock = (p.QuantityInStock - committed) > 0;
                return new PublicEquipmentView(p.Id, p.Name, p.Description, p.ReplacementPrice, inStock);
            })
            .OrderByDescending(x => x.InStock)
            .ThenBy(x => x.Name, StringComparer.OrdinalIgnoreCase)
            .ToArray();
    }

    /// <summary>Computes per-SKU equipment demand from active pre-activation orders and pending requests against current stock and open Purchase Orders.</summary>
    public async Task<IReadOnlyList<EquipmentDemandView>> EquipmentDemandAsync()
    {
        var products = await store.ListEquipmentProductsAsync();
        var (committedQtyByProduct, committedOrdersByProduct) = await ComputeCommittedEquipmentAsync(store);
        var openPos = await store.ListPurchaseOrdersAsync("Ordered");

        var incomingByProduct = openPos
            .GroupBy(po => po.ProductId)
            .ToDictionary(g => g.Key, g => g.Sum(po => po.Quantity));

        return products
            .Where(p => p.Active || committedQtyByProduct.GetValueOrDefault(p.Id, 0) > 0)
            .Select(p =>
        {
            var committed = committedQtyByProduct.GetValueOrDefault(p.Id, 0);
            var orderCount = committedOrdersByProduct.GetValueOrDefault(p.Id, 0);
            var incoming = incomingByProduct.GetValueOrDefault(p.Id, 0);
            var shortage = Math.Max(0, committed - p.QuantityInStock);
            return new EquipmentDemandView(
                p.Id,
                p.Name,
                p.QuantityInStock,
                orderCount,
                committed,
                incoming,
                shortage,
                p.ReplacementPrice);
        }).OrderByDescending(x => x.Shortage).ThenByDescending(x => x.CommittedQuantity).ThenBy(x => x.ProductName).ToArray();
    }

    public async Task<IReadOnlyList<EquipmentIncidentView>> IncidentsAsync(bool? settled)
    {
        var incidents = await store.ListIncidentsAsync(settled);
        if (incidents.Count == 0)
            return [];

        var connectionIds = incidents.Select(i => i.ConnectionId).Distinct().ToArray();
        var orders = await operations.ListOrdersByConnectionIdsAsync(connectionIds);
        var ordersByConnectionId = orders
            .Where(o => o.Connection != null)
            .ToDictionary(o => o.Connection!.Id);

        var results = new List<EquipmentIncidentView>(incidents.Count);
        foreach (var inc in incidents)
        {
            var order = ordersByConnectionId.GetValueOrDefault(inc.ConnectionId);
            results.Add(new EquipmentIncidentView(
                inc.Id,
                inc.ConnectionId,
                inc.Connection.AccountId,
                order?.Request.Customer.Name,
                order?.Request.Customer.Phone,
                inc.ProductId,
                inc.Product.Name,
                AsUtc(inc.IncidentDate),
                inc.Description,
                inc.ReplacementFee,
                inc.RecordedBy?.Username ?? "system",
                inc.Settled
            ));
        }
        return results;
    }

    public async Task<EquipmentIncidentView> RecordIncidentAsync(EquipmentIncidentInput input, int actorId)
    {
        ValidatePrice(input.ReplacementFee);
        Connection? connection = null;
        if (input.ConnectionId.HasValue)
        {
            connection = await store.FindConnectionAsync(input.ConnectionId.Value);
        }
        else if (!string.IsNullOrWhiteSpace(input.AccountId))
        {
            connection = await store.FindConnectionByAccountIdAsync(input.AccountId);
        }

        if (connection is null)
            throw new UseCaseException(UseCaseFailure.NotFound, "Connection or account not found.");

        var product = await catalog.FindProductAsync(input.ProductId)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Equipment product not found.");

        var incident = new EquipmentIncident
        {
            ConnectionId = connection.Id,
            ProductId = product.Id,
            IncidentDate = DateTime.UtcNow,
            Description = input.Description.Trim(),
            ReplacementFee = input.ReplacementFee > 0 ? input.ReplacementFee : product.ReplacementPrice,
            RecordedById = actorId,
            Settled = false
        };
        store.Add(incident);
        await store.SaveChangesAsync();

        var reloaded = await store.FindIncidentAsync(incident.Id) ?? incident;
        var order = await operations.FindOrderByAccountIdAsync(connection.AccountId);
        return new EquipmentIncidentView(
            reloaded.Id,
            reloaded.ConnectionId,
            connection.AccountId,
            order?.Request.Customer.Name,
            order?.Request.Customer.Phone,
            product.Id,
            product.Name,
            AsUtc(reloaded.IncidentDate),
            reloaded.Description,
            reloaded.ReplacementFee,
            reloaded.RecordedBy?.Username ?? "staff",
            reloaded.Settled
        );
    }

    // ==================== Stock Ledger & Equipment Assignments ====================

    public async Task<PagedResult<StockMovementView>> StockMovementsPagedAsync(int? productId, string? movementType, int page, int pageSize)
    {
        var total = await store.CountStockMovementsAsync(productId, movementType);
        var items = await store.ListStockMovementsAsync(productId, movementType, page, pageSize);
        var views = items.Select(m => new StockMovementView(
            m.Id,
            m.ProductId,
            m.Product?.Name ?? $"Product #{m.ProductId}",
            m.MovementType,
            m.QuantityDelta,
            m.QuantityAfter,
            m.ReferenceType,
            m.ReferenceId,
            m.SerialNumber,
            m.Note,
            m.Actor?.Username,
            AsUtc(m.CreatedAt)
        )).ToArray();
        return new PagedResult<StockMovementView>(views, total, page, pageSize);
    }

    public async Task<IReadOnlyList<EquipmentAssignmentView>> EquipmentAssignmentsAsync(string? accountId, string? status)
    {
        long? connectionId = null;
        if (!string.IsNullOrWhiteSpace(accountId))
        {
            var conn = await store.FindConnectionByAccountIdAsync(accountId);
            if (conn is null) return Array.Empty<EquipmentAssignmentView>();
            connectionId = conn.Id;
        }
        var items = await store.ListEquipmentAssignmentsAsync(connectionId, status);
        return items.Select(ToAssignmentView).ToArray();
    }

    public async Task<EquipmentAssignmentView> ReturnEquipmentAsync(long assignmentId, ReturnEquipmentInput input, int actorId)
    {
        var assignment = await store.FindEquipmentAssignmentAsync(assignmentId)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Equipment assignment not found.");
        if (assignment.Status != "Assigned")
            throw new UseCaseException(UseCaseFailure.Conflict, $"Only Assigned equipment can be returned (current status: {assignment.Status}).");

        var now = DateTime.UtcNow;
        assignment.Status = "Returned";
        assignment.ReturnedAt = now;
        assignment.ReturnedById = actorId;
        if (!string.IsNullOrWhiteSpace(input.Note))
        {
            var combinedNote = string.IsNullOrWhiteSpace(assignment.Note)
                ? input.Note.Trim()
                : $"{assignment.Note} | Return: {input.Note.Trim()}";
            assignment.Note = TextGuard.Truncate(combinedNote, 500);
        }

        var remainingActive = await store.ListEquipmentAssignmentsAsync(assignment.ConnectionId, "Assigned");
        var otherActive = remainingActive.FirstOrDefault(a => a.Id != assignment.Id);
        assignment.Connection.AssignedProductId = otherActive?.ProductId;

        if (input.Restock)
        {
            var product = await catalog.FindProductAsync(assignment.ProductId)
                ?? throw new UseCaseException(UseCaseFailure.NotFound, "Product not found.");
            product.QuantityInStock += assignment.Quantity;
            store.Add(new StockMovement
            {
                ProductId = product.Id,
                MovementType = "Return",
                QuantityDelta = assignment.Quantity,
                QuantityAfter = product.QuantityInStock,
                ReferenceType = "Assignment",
                ReferenceId = $"ASG-{assignment.Id}",
                SerialNumber = assignment.SerialNumber,
                Note = TextGuard.Truncate(string.IsNullOrWhiteSpace(input.Note) ? $"Returned from {assignment.Connection.AccountId}" : input.Note.Trim(), 500),
                ActorId = actorId,
                CreatedAt = now
            });
        }

        try { await store.SaveChangesAsync(); }
        catch (StoreWriteException error) when (error.ConcurrentChange)
        {
            throw new UseCaseException(UseCaseFailure.Conflict, "Assignment or stock changed concurrently. Refresh and try again.");
        }

        var reloaded = await store.FindEquipmentAssignmentAsync(assignment.Id) ?? assignment;
        return ToAssignmentView(reloaded);
    }

    public async Task<EquipmentAssignmentView> ReplaceEquipmentAsync(long assignmentId, ReplaceEquipmentInput input, int actorId)
    {
        ValidatePrice(input.ReplacementFee);

        var newAssignmentId = await store.ExecuteInStockTransactionAsync(input.NewProductId, async () =>
        {
            var oldAssignment = await store.FindEquipmentAssignmentAsync(assignmentId)
                ?? throw new UseCaseException(UseCaseFailure.NotFound, "Equipment assignment not found.");
            if (oldAssignment.Status != "Assigned")
                throw new UseCaseException(UseCaseFailure.Conflict, $"Only Assigned equipment can be replaced (current status: {oldAssignment.Status}).");

            var newProduct = await catalog.FindProductAsync(input.NewProductId)
                ?? throw new UseCaseException(UseCaseFailure.NotFound, "Replacement equipment not found.");
            if (!newProduct.Active)
                throw new UseCaseException(UseCaseFailure.InvalidInput, "Replacement equipment product is inactive.");
            await EnsureEquipmentAvailableAsync(store, newProduct, oldAssignment.Quantity);

            var newSerial = string.IsNullOrWhiteSpace(input.NewSerialNumber) ? null : input.NewSerialNumber.Trim().ToUpperInvariant();
            if (newSerial is not null && await store.ActiveSerialExistsAsync(newSerial, oldAssignment.Id))
                throw new UseCaseException(UseCaseFailure.Conflict, $"Equipment serial '{newSerial}' is already assigned to an active connection.");

            var now = DateTime.UtcNow;
            oldAssignment.Status = "Replaced";
            oldAssignment.ReturnedAt = now;
            oldAssignment.ReturnedById = actorId;
            var noteText = input.Note?.Trim();
            if (!string.IsNullOrWhiteSpace(noteText))
            {
                var combinedOldNote = string.IsNullOrWhiteSpace(oldAssignment.Note) ? noteText : $"{oldAssignment.Note} | Replaced: {noteText}";
                oldAssignment.Note = TextGuard.Truncate(combinedOldNote, 500);
            }

            if (input.RestockOld)
            {
                var oldProduct = await catalog.FindProductAsync(oldAssignment.ProductId);
                if (oldProduct is not null)
                {
                    oldProduct.QuantityInStock += oldAssignment.Quantity;
                    store.Add(new StockMovement
                    {
                        ProductId = oldProduct.Id,
                        MovementType = "Return",
                        QuantityDelta = oldAssignment.Quantity,
                        QuantityAfter = oldProduct.QuantityInStock,
                        ReferenceType = "Assignment",
                        ReferenceId = $"ASG-{oldAssignment.Id}",
                        SerialNumber = oldAssignment.SerialNumber,
                        Note = $"Restocked replaced unit from {oldAssignment.Connection.AccountId}",
                        ActorId = actorId,
                        CreatedAt = now
                    });
                }
            }

            newProduct.QuantityInStock -= oldAssignment.Quantity;
            var newAssignment = new EquipmentAssignment
            {
                ConnectionId = oldAssignment.ConnectionId,
                ProductId = newProduct.Id,
                SerialNumber = newSerial,
                Quantity = oldAssignment.Quantity,
                Status = "Assigned",
                AssignedAt = now,
                AssignedById = actorId,
                Note = TextGuard.Truncate(string.IsNullOrWhiteSpace(noteText) ? $"Replaced assignment #{oldAssignment.Id}" : noteText, 500)
            };
            store.Add(newAssignment);
            oldAssignment.Connection.AssignedProductId = newProduct.Id;

            store.Add(new StockMovement
            {
                ProductId = newProduct.Id,
                MovementType = "ReplaceOut",
                QuantityDelta = -oldAssignment.Quantity,
                QuantityAfter = newProduct.QuantityInStock,
                ReferenceType = "Connection",
                ReferenceId = oldAssignment.Connection.AccountId,
                SerialNumber = newSerial,
                Note = TextGuard.Truncate($"Replacement issued for {oldAssignment.Connection.AccountId} (prev ASG-{oldAssignment.Id})", 500),
                ActorId = actorId,
                CreatedAt = now
            });

            if (input.ReplacementFee > 0m)
            {
                store.Add(new EquipmentIncident
                {
                    ConnectionId = oldAssignment.ConnectionId,
                    ProductId = newProduct.Id,
                    IncidentDate = now,
                    Description = TextGuard.Truncate(string.IsNullOrWhiteSpace(noteText) ? $"Equipment replacement fee (ASG-{oldAssignment.Id})" : noteText, 500),
                    ReplacementFee = input.ReplacementFee,
                    RecordedById = actorId,
                    Settled = false
                });
            }

            try { await store.SaveChangesAsync(); }
            catch (StoreWriteException error) when (error.ConcurrentChange)
            {
                throw new UseCaseException(UseCaseFailure.Conflict, "Assignment or stock changed concurrently. Refresh and try again.");
            }

            return newAssignment.Id;
        });

        var reloaded = await store.FindEquipmentAssignmentAsync(newAssignmentId)
            ?? throw new UseCaseException(UseCaseFailure.NotFound, "Equipment assignment not found.");
        return ToAssignmentView(reloaded);
    }

    private static EquipmentAssignmentView ToAssignmentView(EquipmentAssignment a) =>
        new(
            a.Id,
            a.ConnectionId,
            a.Connection?.AccountId ?? $"CONN-{a.ConnectionId}",
            a.ProductId,
            a.Product?.Name ?? $"Product #{a.ProductId}",
            a.SerialNumber,
            a.Quantity,
            a.Status,
            AsUtc(a.AssignedAt),
            a.AssignedBy?.Username,
            a.ReturnedAt.HasValue ? AsUtc(a.ReturnedAt.Value) : null,
            a.ReturnedBy?.Username,
            a.Note
        );

    // ==================== Private Helpers ====================

    private static void ValidatePrice(decimal price)
    {
        if (decimal.Round(price, 2) != price)
            throw new UseCaseException(UseCaseFailure.InvalidInput, "Enter an amount with up to two decimal places.");
    }

    private static RetailShopView ToShopView(RetailShop shop) =>
        new(shop.Id, shop.Code, shop.Name, shop.CityCode, shop.City?.Name, shop.Address, shop.Phone, shop.Active);

    private static VendorView ToVendorView(Vendor vendor) =>
        new(vendor.Id, vendor.Code, vendor.Name, vendor.ContactPerson, vendor.Phone, vendor.Email, vendor.Address, vendor.Active);

    private static PurchaseOrderView ToPurchaseOrderView(PurchaseOrder po)
    {
        var paid = po.Payments?.Sum(p => p.Amount) ?? 0m;
        var paymentStatus = paid >= po.TotalAmount ? "Paid" : "Unpaid";
        return new PurchaseOrderView(
            po.Id,
            po.OrderNumber,
            po.VendorId,
            po.Vendor?.Name ?? $"Vendor #{po.VendorId}",
            po.ProductId,
            po.Product?.Name ?? $"Product #{po.ProductId}",
            po.Quantity,
            po.UnitPrice,
            po.TotalAmount,
            po.Status,
            AsUtc(po.OrderedAt),
            po.ReceivedAt.HasValue ? AsUtc(po.ReceivedAt.Value) : null,
            po.Note,
            paid,
            paymentStatus
        );
    }

    private static VendorPaymentView ToVendorPaymentView(VendorPayment payment) =>
        new(
            payment.Id,
            payment.PaymentNumber,
            payment.PurchaseOrderId,
            payment.PurchaseOrder?.OrderNumber ?? $"PO #{payment.PurchaseOrderId}",
            payment.VendorId,
            payment.Vendor?.Name ?? $"Vendor #{payment.VendorId}",
            payment.Amount,
            AsUtc(payment.PaidAt),
            payment.Method,
            payment.Reference,
            payment.Note
        );

    private static DateTime AsUtc(DateTime value) => DateTime.SpecifyKind(value, DateTimeKind.Utc);
}
