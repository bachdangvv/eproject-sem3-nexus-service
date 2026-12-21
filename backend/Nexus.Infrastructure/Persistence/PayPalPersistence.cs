using Microsoft.EntityFrameworkCore;
using Nexus.Application;
using Nexus.Domain;

namespace Nexus.Infrastructure.Persistence;

public abstract partial class NexusDb
{
    public DbSet<PayPalCheckoutOrder> PayPalCheckoutOrders => Set<PayPalCheckoutOrder>();

    /// <summary>Configures PayPal checkout order audit and idempotency storage for SQLite and SQL Server.</summary>
    private static void ConfigurePayPalCheckoutOrders(ModelBuilder model)
    {
        model.Entity<PayPalCheckoutOrder>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.Property(x => x.PayPalOrderId).HasMaxLength(64).IsRequired();
            entity.Property(x => x.AccountId).HasMaxLength(32).IsRequired();
            entity.Property(x => x.Amount).HasPrecision(18, 2);
            entity.Property(x => x.Currency).HasMaxLength(3).IsRequired();
            entity.Property(x => x.Note).HasMaxLength(250);
            entity.Property(x => x.Status).HasMaxLength(32).IsRequired().IsConcurrencyToken();
            entity.Property(x => x.CaptureId).HasMaxLength(64);
            entity.Property(x => x.PayerEmail).HasMaxLength(160);
            entity.Property(x => x.FailureReason).HasMaxLength(500);

            entity.HasIndex(x => x.PayPalOrderId)
                .HasDatabaseName("IX_PayPalCheckoutOrders_PayPalOrderId")
                .IsUnique();
            entity.HasIndex(x => x.CustomerId);
            entity.HasIndex(x => x.InvoiceId);
            entity.HasIndex(x => x.PaymentId)
                .IsUnique();

            entity.HasOne(x => x.Customer).WithMany()
                .HasForeignKey(x => x.CustomerId).OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(x => x.Actor).WithMany()
                .HasForeignKey(x => x.ActorId).OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(x => x.Connection).WithMany()
                .HasForeignKey(x => x.ConnectionId).OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(x => x.Invoice).WithMany()
                .HasForeignKey(x => x.InvoiceId).OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(x => x.Payment).WithOne()
                .HasForeignKey<PayPalCheckoutOrder>(x => x.PaymentId).OnDelete(DeleteBehavior.Restrict);
        });
    }
}

public sealed partial class EfNexusStore : IPayPalCheckoutStore
{
    public Task<PayPalCheckoutOrder?> FindByPayPalOrderIdAsync(
        string payPalOrderId,
        bool tracking = false,
        CancellationToken cancellationToken = default)
    {
        var query = tracking
            ? db.PayPalCheckoutOrders
            : db.PayPalCheckoutOrders.AsNoTracking();
        return query.SingleOrDefaultAsync(x => x.PayPalOrderId == payPalOrderId, cancellationToken);
    }

    public void Add(PayPalCheckoutOrder checkoutOrder) => db.PayPalCheckoutOrders.Add(checkoutOrder);

    public async Task SaveChangesAsync(CancellationToken cancellationToken = default)
    {
        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateConcurrencyException ex)
        {
            throw new StoreWriteException(true, ex);
        }
        catch (DbUpdateException ex)
        {
            throw new StoreWriteException(false, ex);
        }
    }
}
