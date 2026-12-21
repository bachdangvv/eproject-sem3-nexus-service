using Microsoft.EntityFrameworkCore;
using Nexus.Application;
using Nexus.Domain;

namespace Nexus.Infrastructure.Persistence;

public abstract partial class NexusDb
{
    public DbSet<OrderStagePayment> OrderStagePayments => Set<OrderStagePayment>();
    public DbSet<OrderStagePaymentRefund> OrderStagePaymentRefunds => Set<OrderStagePaymentRefund>();
    public DbSet<SurveyReport> SurveyReports => Set<SurveyReport>();
    public DbSet<SurveyMaterialItem> SurveyMaterialItems => Set<SurveyMaterialItem>();
    public DbSet<InstallationReport> InstallationReports => Set<InstallationReport>();
    public DbSet<InstallationMaterialItem> InstallationMaterialItems => Set<InstallationMaterialItem>();

    /// <summary>Configures EF Core mappings, indexes, decimal precisions, and Restrict FKs for the 8-step TechLead order workflow.</summary>
    private static void ConfigureOrderWorkflow(ModelBuilder model)
    {
        model.Entity<ServiceRequest>()
            .HasOne(r => r.RequestedProduct)
            .WithMany()
            .HasForeignKey(r => r.RequestedProductId)
            .OnDelete(DeleteBehavior.Restrict);

        model.Entity<ServiceOrder>(o =>
        {
            o.Property(x => x.AdditionalChargeSubtotal).HasPrecision(12, 2);
            o.Property(x => x.AdditionalChargeTax).HasPrecision(12, 2);
            o.Property(x => x.AdditionalChargeTotal).HasPrecision(12, 2);
            o.Property(x => x.AdditionalChargePaid).HasPrecision(12, 2);
            o.Property(x => x.AdditionalChargeRefunded).HasPrecision(12, 2).IsConcurrencyToken();
        });

        model.Entity<OrderStagePayment>(p =>
        {
            p.HasKey(x => x.Id);
            p.HasIndex(x => x.OperationId).IsUnique();
            p.HasIndex(x => new { x.OrderId, x.Stage, x.Status });
            p.HasIndex(x => new { x.OrderId, x.Stage })
                .HasDatabaseName("IX_OrderStagePayments_OrderId_Stage_PendingBilling")
                .IsUnique()
                .HasFilter("Status = 'PendingBilling'");
            p.Property(x => x.Stage).HasMaxLength(40);
            p.Property(x => x.Status).HasMaxLength(30).IsConcurrencyToken();
            p.Property(x => x.OperationId).HasMaxLength(80);
            p.Property(x => x.Amount).HasPrecision(12, 2);
            p.Property(x => x.Method).HasMaxLength(30);
            p.Property(x => x.Reference).HasMaxLength(100);
            p.Property(x => x.Note).HasMaxLength(500);
            p.Property(x => x.RejectionReason).HasMaxLength(500);
            p.Property(x => x.RefundedAmount).HasPrecision(12, 2).IsConcurrencyToken();
            p.Property(x => x.RefundReference).HasMaxLength(100);
            p.Property(x => x.RefundNote).HasMaxLength(500);
            p.HasOne(x => x.Order).WithMany(o => o.StagePayments).HasForeignKey(x => x.OrderId).OnDelete(DeleteBehavior.Restrict);
            p.HasOne(x => x.SubmittedBy).WithMany().HasForeignKey(x => x.SubmittedById).OnDelete(DeleteBehavior.Restrict);
            p.HasOne(x => x.ConfirmedBy).WithMany().HasForeignKey(x => x.ConfirmedById).OnDelete(DeleteBehavior.Restrict);
            p.HasOne(x => x.RefundedBy).WithMany().HasForeignKey(x => x.RefundedById).OnDelete(DeleteBehavior.Restrict);
            p.HasOne(x => x.RetailShop).WithMany().HasForeignKey(x => x.RetailShopId).OnDelete(DeleteBehavior.Restrict);
        });

        model.Entity<OrderStagePaymentRefund>(r =>
        {
            r.HasKey(x => x.Id);
            r.HasIndex(x => x.OperationId).IsUnique();
            r.HasIndex(x => x.OrderId);
            r.HasIndex(x => x.StagePaymentId);
            r.Property(x => x.OperationId).HasMaxLength(80);
            r.Property(x => x.Amount).HasPrecision(12, 2);
            r.Property(x => x.Method).HasMaxLength(30);
            r.Property(x => x.Reference).HasMaxLength(100);
            r.Property(x => x.Note).HasMaxLength(500);
            r.Property(x => x.RefundedAfter).HasPrecision(12, 2);
            r.HasOne(x => x.Order).WithMany(o => o.StagePaymentRefunds).HasForeignKey(x => x.OrderId).OnDelete(DeleteBehavior.Restrict);
            r.HasOne(x => x.StagePayment).WithMany(p => p.Refunds).HasForeignKey(x => x.StagePaymentId).OnDelete(DeleteBehavior.Restrict);
            r.HasOne(x => x.RefundedBy).WithMany().HasForeignKey(x => x.RefundedById).OnDelete(DeleteBehavior.Restrict);
        });

        model.Entity<SurveyReport>(r =>
        {
            r.HasKey(x => x.Id);
            r.HasIndex(x => new { x.OrderId, x.Version }).IsUnique();
            r.Property(x => x.DistanceMeters).HasPrecision(10, 2);
            r.Property(x => x.ProposedEquipmentFee).HasPrecision(12, 2);
            r.Property(x => x.ProposedInstallationFee).HasPrecision(12, 2);
            r.Property(x => x.SiteNotes).HasMaxLength(1000);
            r.Property(x => x.Decision).HasMaxLength(30).IsConcurrencyToken();
            r.Property(x => x.ReviewNote).HasMaxLength(1000);
            r.Property(x => x.ApprovedEquipmentFee).HasPrecision(12, 2);
            r.Property(x => x.ApprovedMaterialFee).HasPrecision(12, 2);
            r.Property(x => x.ApprovedInstallationFee).HasPrecision(12, 2);
            r.Property(x => x.ApprovedSubtotal).HasPrecision(12, 2);
            r.Property(x => x.TaxRate).HasPrecision(6, 4);
            r.Property(x => x.TaxAmount).HasPrecision(12, 2);
            r.Property(x => x.ApprovedAdditionalTotal).HasPrecision(12, 2);
            r.HasOne(x => x.Order).WithMany(o => o.SurveyReports).HasForeignKey(x => x.OrderId).OnDelete(DeleteBehavior.Restrict);
            r.HasOne(x => x.RecommendedProduct).WithMany().HasForeignKey(x => x.RecommendedProductId).OnDelete(DeleteBehavior.Restrict);
            r.HasOne(x => x.AttachmentDocument).WithMany().HasForeignKey(x => x.AttachmentDocumentId).OnDelete(DeleteBehavior.Restrict);
            r.HasOne(x => x.SurveyedBy).WithMany().HasForeignKey(x => x.SurveyedById).OnDelete(DeleteBehavior.Restrict);
            r.HasOne(x => x.ReviewedBy).WithMany().HasForeignKey(x => x.ReviewedById).OnDelete(DeleteBehavior.Restrict);
            r.HasMany(x => x.Materials).WithOne(m => m.SurveyReport).HasForeignKey(m => m.SurveyReportId).OnDelete(DeleteBehavior.Restrict);
        });

        model.Entity<SurveyMaterialItem>(m =>
        {
            m.HasKey(x => x.Id);
            m.Property(x => x.ItemName).HasMaxLength(160);
            m.Property(x => x.Unit).HasMaxLength(30);
            m.Property(x => x.Quantity).HasPrecision(10, 2);
            m.Property(x => x.UnitPrice).HasPrecision(12, 2);
            m.Property(x => x.ApprovedQuantity).HasPrecision(10, 2);
            m.Property(x => x.ApprovedUnitPrice).HasPrecision(12, 2);
            m.Property(x => x.Note).HasMaxLength(300);
        });

        model.Entity<InstallationReport>(r =>
        {
            r.HasKey(x => x.Id);
            r.HasIndex(x => new { x.OrderId, x.Version }).IsUnique();
            r.Property(x => x.SerialNumber).HasMaxLength(80);
            r.Property(x => x.PortOrLineCode).HasMaxLength(80);
            r.Property(x => x.SignalNote).HasMaxLength(500);
            r.Property(x => x.CustomerRepresentative).HasMaxLength(120);
            r.Property(x => x.HandoverNote).HasMaxLength(1000);
            r.Property(x => x.Decision).HasMaxLength(30).IsConcurrencyToken();
            r.Property(x => x.ReviewNote).HasMaxLength(1000);
            r.HasOne(x => x.Order).WithMany(o => o.InstallationReports).HasForeignKey(x => x.OrderId).OnDelete(DeleteBehavior.Restrict);
            r.HasOne(x => x.AssignedProduct).WithMany().HasForeignKey(x => x.AssignedProductId).OnDelete(DeleteBehavior.Restrict);
            r.HasOne(x => x.AttachmentDocument).WithMany().HasForeignKey(x => x.AttachmentDocumentId).OnDelete(DeleteBehavior.Restrict);
            r.HasOne(x => x.InstalledBy).WithMany().HasForeignKey(x => x.InstalledById).OnDelete(DeleteBehavior.Restrict);
            r.HasOne(x => x.ReviewedBy).WithMany().HasForeignKey(x => x.ReviewedById).OnDelete(DeleteBehavior.Restrict);
            r.HasMany(x => x.Materials).WithOne(m => m.InstallationReport).HasForeignKey(m => m.InstallationReportId).OnDelete(DeleteBehavior.Restrict);
        });

        model.Entity<InstallationMaterialItem>(m =>
        {
            m.HasKey(x => x.Id);
            m.Property(x => x.ItemName).HasMaxLength(160);
            m.Property(x => x.Unit).HasMaxLength(30);
            m.Property(x => x.Quantity).HasPrecision(10, 2);
            m.Property(x => x.Note).HasMaxLength(300);
        });
    }
}

public sealed partial class EfNexusStore : IOrderWorkflowStore
{
    private IQueryable<ServiceOrder> WorkflowOrders() => db.Orders.AsSplitQuery()
        .Include(o => o.Request).ThenInclude(r => r.Customer)
        .Include(o => o.Request).ThenInclude(r => r.Plan)
        .Include(o => o.Request).ThenInclude(r => r.RequestedProduct)
        .Include(o => o.Connection)
        .Include(o => o.Feedback)
        .Include(o => o.Deposit)!.ThenInclude(d => d!.Transactions).ThenInclude(t => t.Actor)
        .Include(o => o.StagePayments).ThenInclude(p => p.SubmittedBy)
        .Include(o => o.StagePayments).ThenInclude(p => p.ConfirmedBy)
        .Include(o => o.StagePayments).ThenInclude(p => p.RefundedBy)
        .Include(o => o.SurveyReports).ThenInclude(r => r.RecommendedProduct)
        .Include(o => o.SurveyReports).ThenInclude(r => r.AttachmentDocument)
        .Include(o => o.SurveyReports).ThenInclude(r => r.SurveyedBy)
        .Include(o => o.SurveyReports).ThenInclude(r => r.ReviewedBy)
        .Include(o => o.SurveyReports).ThenInclude(r => r.Materials)
        .Include(o => o.InstallationReports).ThenInclude(r => r.AssignedProduct)
        .Include(o => o.InstallationReports).ThenInclude(r => r.AttachmentDocument)
        .Include(o => o.InstallationReports).ThenInclude(r => r.InstalledBy)
        .Include(o => o.InstallationReports).ThenInclude(r => r.ReviewedBy)
        .Include(o => o.InstallationReports).ThenInclude(r => r.Materials);

    public Task<ServiceOrder?> FindWorkflowOrderAsync(OrderNumber number, bool tracking = true)
    {
        var query = WorkflowOrders();
        if (!tracking) query = query.AsNoTracking();
        return query.SingleOrDefaultAsync(o => o.Id == number.Serial && o.Request.Type == number.Type);
    }

    public async Task<IReadOnlyList<ServiceOrder>> ListOrdersByStatusesAsync(OrderStatus[] statuses, string? q = null)
    {
        var query = WorkflowOrders().AsNoTracking().Where(o => statuses.Contains(o.Status));
        if (!string.IsNullOrWhiteSpace(q))
        {
            var number = OrderNumber.Parse(q);
            if (number is { } n)
                query = query.Where(o => o.Id == n.Serial && o.Request.Type == n.Type);
            else
                query = query.Where(o =>
                    o.Request.Customer.SearchName.Contains(q.ToUpper()) ||
                    o.Request.Customer.Phone.Contains(q));
        }
        return await query.OrderByDescending(o => o.Id).Take(100).ToListAsync();
    }

    public Task<OrderStagePayment?> FindStagePaymentByOperationIdAsync(string operationId) =>
        db.OrderStagePayments.AsNoTracking().SingleOrDefaultAsync(p => p.OperationId == operationId);

    public Task<OrderStagePaymentRefund?> FindStagePaymentRefundByOperationIdAsync(string operationId) =>
        db.OrderStagePaymentRefunds.AsNoTracking().SingleOrDefaultAsync(r => r.OperationId == operationId);

    /// <summary>Persists workflow mutations while ensuring Order.Status participates in the optimistic concurrency check.</summary>
    public Task SaveWorkflowAsync(ServiceOrder order)
    {
        db.Entry(order).Property(o => o.Status).IsModified = true;
        return SaveChangesAsync();
    }
}
