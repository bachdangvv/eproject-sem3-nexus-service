using Microsoft.EntityFrameworkCore;
using Nexus.Domain;

namespace Nexus.Infrastructure.Persistence;

public abstract partial class NexusDb
{
    /// <summary>Configures column lengths, decimal precisions, defaults, and optimistic concurrency tokens.</summary>
    private static void ConfigureProperties(ModelBuilder model)
    {
        model.Entity<Employee>(entity =>
        {
            entity.Property(user => user.Username).HasMaxLength(40);
            entity.Property(user => user.DisplayName).HasMaxLength(100);
            entity.Property(user => user.Role).HasMaxLength(20);
            entity.Property(user => user.PasswordHash).HasMaxLength(512);
            entity.Property(user => user.Active).HasDefaultValue(true);
        });

        model.Entity<City>(entity =>
        {
            entity.HasKey(city => city.Code);
            entity.Property(city => city.Code).HasMaxLength(3);
            entity.Property(city => city.Name).HasMaxLength(100);
        });

        model.Entity<Customer>(entity =>
        {
            entity.Ignore(customer => customer.Code);
            entity.Ignore(customer => customer.IsSuspended);
            entity.Property(customer => customer.Name).HasMaxLength(120);
            entity.Property(customer => customer.SearchName).HasMaxLength(120);
            entity.Property(customer => customer.Phone).HasMaxLength(16);
            entity.Property(customer => customer.Address).HasMaxLength(240);
            entity.Property(customer => customer.CityCode).HasMaxLength(3);
            entity.Property(customer => customer.TaxId).HasMaxLength(32);
            entity.Property(customer => customer.Email).HasMaxLength(160);
            entity.Property(customer => customer.ContactPerson).HasMaxLength(120);
            entity.Property(customer => customer.CustomerType).HasMaxLength(40);
            entity.Property(customer => customer.Status).HasMaxLength(40);
        });

        model.Entity<ServicePlan>(entity =>
        {
            entity.Property(plan => plan.Name).HasMaxLength(100);
            entity.Property(plan => plan.Type).HasMaxLength(1);
            entity.Property(plan => plan.Description).HasMaxLength(240);
            entity.Property(plan => plan.ValidityMonths).HasDefaultValue(1);
        });

        model.Entity<Product>(entity =>
        {
            entity.Property(product => product.Name).HasMaxLength(100);
            entity.Property(product => product.Description).HasMaxLength(240);
            entity.Property(product => product.QuantityInStock).IsConcurrencyToken();
            entity.Property(product => product.ReplacementPrice).HasPrecision(12, 2);
        });

        model.Entity<RetailShop>(entity =>
        {
            entity.Property(s => s.Code).HasMaxLength(30);
            entity.Property(s => s.Name).HasMaxLength(120);
            entity.Property(s => s.CityCode).HasMaxLength(3);
            entity.Property(s => s.Address).HasMaxLength(240);
            entity.Property(s => s.Phone).HasMaxLength(20);
        });

        model.Entity<Vendor>(entity =>
        {
            entity.Property(v => v.Code).HasMaxLength(30);
            entity.Property(v => v.Name).HasMaxLength(120);
            entity.Property(v => v.ContactPerson).HasMaxLength(120);
            entity.Property(v => v.Phone).HasMaxLength(20);
            entity.Property(v => v.Email).HasMaxLength(160);
            entity.Property(v => v.Address).HasMaxLength(240);
        });

        model.Entity<PurchaseOrder>(entity =>
        {
            entity.Property(p => p.OrderNumber).HasMaxLength(30);
            entity.Property(p => p.Status).HasMaxLength(20).IsConcurrencyToken();
            entity.Property(p => p.UnitPrice).HasPrecision(12, 2);
            entity.Property(p => p.TotalAmount).HasPrecision(12, 2);
            entity.Property(p => p.Note).HasMaxLength(500);
        });

        model.Entity<VendorPayment>(entity =>
        {
            entity.Property(p => p.PaymentNumber).HasMaxLength(30);
            entity.Property(p => p.Amount).HasPrecision(12, 2);
            entity.Property(p => p.Method).HasMaxLength(30);
            entity.Property(p => p.Reference).HasMaxLength(100);
            entity.Property(p => p.Note).HasMaxLength(500);
        });

        model.Entity<EquipmentIncident>(entity =>
        {
            entity.Property(i => i.Description).HasMaxLength(500);
            entity.Property(i => i.ReplacementFee).HasPrecision(12, 2);
        });

        model.Entity<ServiceRequest>(entity =>
        {
            entity.Property(request => request.PlanName).HasMaxLength(100);
            entity.Property(request => request.Type).HasMaxLength(1);
            entity.Property(request => request.CityCode).HasMaxLength(3);
            entity.Property(request => request.Address).HasMaxLength(240);
            entity.Property(request => request.Confirmed).IsConcurrencyToken();
        });

        model.Entity<ServiceOrder>(entity =>
        {
            entity.Ignore(order => order.Code);
            entity.Property(order => order.Status).IsConcurrencyToken();
            entity.Property(order => order.UpfrontPaymentMethod).HasMaxLength(30);
            entity.Property(order => order.UpfrontPaymentReference).HasMaxLength(100);
            entity.Property(order => order.SurchargePaymentMethod).HasMaxLength(30);
            entity.Property(order => order.SurchargePaymentReference).HasMaxLength(100);
        });

        model.Entity<OrderSurvey>(entity =>
        {
            entity.Property(s => s.ReportCode).HasMaxLength(40);
            entity.Property(s => s.CableDistanceTier).HasMaxLength(30);
            entity.Property(s => s.EvidenceImagePath).HasMaxLength(500);
            entity.Property(s => s.EvidenceFileName).HasMaxLength(255);
            entity.Property(s => s.EvidenceContentType).HasMaxLength(120);
            entity.Property(s => s.SurveyNotes).HasMaxLength(1000);
            entity.Property(s => s.ReviewStatus).HasMaxLength(20);
            entity.Property(s => s.ReviewNotes).HasMaxLength(1000);
            entity.Property(s => s.ConfirmedCableTier).HasMaxLength(30);
            entity.Property(s => s.AllocatedSerialNumber).HasMaxLength(80);
        });

        model.Entity<OrderInstallation>(entity =>
        {
            entity.Property(i => i.ReportCode).HasMaxLength(40);
            entity.Property(i => i.AllocatedSerialNumber).HasMaxLength(80);
            entity.Property(i => i.SignalTestResult).HasMaxLength(300);
            entity.Property(i => i.CustomerHandoverName).HasMaxLength(120);
            entity.Property(i => i.InstallationNotes).HasMaxLength(1000);
            entity.Property(i => i.EvidenceImagePath).HasMaxLength(500);
            entity.Property(i => i.EvidenceFileName).HasMaxLength(255);
            entity.Property(i => i.EvidenceContentType).HasMaxLength(120);
        });

        model.Entity<OrderEvent>().Property(entry => entry.Note).HasMaxLength(500);

        model.Entity<Connection>(entity =>
        {
            entity.Property(connection => connection.BillingVersion).IsConcurrencyToken();
            entity.Ignore(connection => connection.AccountId);
            entity.Property(connection => connection.Type).HasMaxLength(1);
            entity.Property(connection => connection.CityCode).HasMaxLength(3);
            entity.Property(connection => connection.Status).HasMaxLength(30).HasDefaultValue("Active").IsConcurrencyToken();
            entity.Property(connection => connection.SuspendReason).HasMaxLength(500);
            entity.Property(connection => connection.RefundStatus).HasMaxLength(30);
            entity.Property(connection => connection.RefundAmount).HasPrecision(12, 2);
            entity.Property(connection => connection.RefundNote).HasMaxLength(500);
        });

        model.Entity<CustomerDocument>(entity =>
        {
            entity.Property(doc => doc.DocumentType).HasMaxLength(40);
            entity.Property(doc => doc.Title).HasMaxLength(200);
            entity.Property(doc => doc.FilePathOrUrl).HasMaxLength(500);
            entity.Property(doc => doc.OriginalFileName).HasMaxLength(255);
            entity.Property(doc => doc.ContentType).HasMaxLength(120);
            entity.Property(doc => doc.CityCode).HasMaxLength(3);
        });

        model.Entity<PlanChangeRequest>(entity =>
        {
            entity.Property(req => req.Status).HasMaxLength(20);
            entity.Property(req => req.Note).HasMaxLength(500);
        });

        model.Entity<CustomerQuery>(entity =>
        {
            entity.Property(query => query.Subject).HasMaxLength(200);
            entity.Property(query => query.Category).HasMaxLength(40);
            entity.Property(query => query.Question).HasMaxLength(1000);
            entity.Property(query => query.Answer).HasMaxLength(2000);
            entity.Property(query => query.Status).HasMaxLength(20);
        });

        model.Entity<Invoice>(entity =>
        {
            entity.Property(invoice => invoice.InvoiceNumber).HasMaxLength(60);
            entity.Property(invoice => invoice.Status).HasMaxLength(20).IsConcurrencyToken();
        });

        model.Entity<PaymentTransaction>(entity =>
        {
            entity.Property(payment => payment.OperationId).HasMaxLength(64);
            entity.Property(payment => payment.RequestFingerprint).HasMaxLength(64);
            entity.HasIndex(payment => payment.OperationId).IsUnique();
            entity.Property(payment => payment.Channel).HasMaxLength(30);
            entity.Property(payment => payment.Method).HasMaxLength(30).HasDefaultValue("Cash");
            entity.Property(payment => payment.Reference).HasMaxLength(100);
            entity.Property(payment => payment.Note).HasMaxLength(250);
            entity.Property(payment => payment.ReversedAt).IsConcurrencyToken();
            entity.Property(payment => payment.ReversalReason).HasMaxLength(250);
        });

        model.Entity<StockMovement>(entity =>
        {
            entity.Property(m => m.MovementType).HasMaxLength(20);
            entity.Property(m => m.ReferenceType).HasMaxLength(30);
            entity.Property(m => m.ReferenceId).HasMaxLength(60);
            entity.Property(m => m.SerialNumber).HasMaxLength(80);
            entity.Property(m => m.Note).HasMaxLength(500);
        });

        model.Entity<EquipmentAssignment>(entity =>
        {
            entity.Property(a => a.SerialNumber).HasMaxLength(80);
            entity.Property(a => a.Status).HasMaxLength(20).HasDefaultValue("Assigned").IsConcurrencyToken();
            entity.Property(a => a.Note).HasMaxLength(500);
        });

        model.Entity<ServiceFeedback>().Property(entry => entry.Comment).HasMaxLength(600);
    }
}
