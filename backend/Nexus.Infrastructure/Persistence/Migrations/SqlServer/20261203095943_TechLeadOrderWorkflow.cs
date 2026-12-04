using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Nexus.Infrastructure.Persistence.Migrations.SqlServer
{
    /// <inheritdoc />
    public partial class TechLeadOrderWorkflow : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "RequestedProductId",
                table: "Requests",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "AdditionalChargePaid",
                table: "Orders",
                type: "decimal(12,2)",
                precision: 12,
                scale: 2,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<decimal>(
                name: "AdditionalChargeRefunded",
                table: "Orders",
                type: "decimal(12,2)",
                precision: 12,
                scale: 2,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<decimal>(
                name: "AdditionalChargeSubtotal",
                table: "Orders",
                type: "decimal(12,2)",
                precision: 12,
                scale: 2,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<decimal>(
                name: "AdditionalChargeTax",
                table: "Orders",
                type: "decimal(12,2)",
                precision: 12,
                scale: 2,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<decimal>(
                name: "AdditionalChargeTotal",
                table: "Orders",
                type: "decimal(12,2)",
                precision: 12,
                scale: 2,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.CreateTable(
                name: "InstallationReports",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    OrderId = table.Column<long>(type: "bigint", nullable: false),
                    Version = table.Column<int>(type: "int", nullable: false),
                    AssignedProductId = table.Column<int>(type: "int", nullable: true),
                    SerialNumber = table.Column<string>(type: "nvarchar(80)", maxLength: 80, nullable: true),
                    EquipmentQuantity = table.Column<int>(type: "int", nullable: false),
                    PortOrLineCode = table.Column<string>(type: "nvarchar(80)", maxLength: 80, nullable: true),
                    SignalTestPassed = table.Column<bool>(type: "bit", nullable: false),
                    MeasuredSpeedKbps = table.Column<int>(type: "int", nullable: true),
                    SignalNote = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: false),
                    CustomerRepresentative = table.Column<string>(type: "nvarchar(120)", maxLength: 120, nullable: false),
                    CustomerAccepted = table.Column<bool>(type: "bit", nullable: false),
                    HandoverNote = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: false),
                    AttachmentDocumentId = table.Column<int>(type: "int", nullable: true),
                    InstalledById = table.Column<int>(type: "int", nullable: false),
                    InstalledAt = table.Column<DateTime>(type: "datetime2", nullable: false),
                    Decision = table.Column<string>(type: "nvarchar(30)", maxLength: 30, nullable: false),
                    ReviewedById = table.Column<int>(type: "int", nullable: true),
                    ReviewedAt = table.Column<DateTime>(type: "datetime2", nullable: true),
                    ReviewNote = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_InstallationReports", x => x.Id);
                    table.ForeignKey(
                        name: "FK_InstallationReports_CustomerDocuments_AttachmentDocumentId",
                        column: x => x.AttachmentDocumentId,
                        principalTable: "CustomerDocuments",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_InstallationReports_Employees_InstalledById",
                        column: x => x.InstalledById,
                        principalTable: "Employees",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_InstallationReports_Employees_ReviewedById",
                        column: x => x.ReviewedById,
                        principalTable: "Employees",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_InstallationReports_Orders_OrderId",
                        column: x => x.OrderId,
                        principalTable: "Orders",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_InstallationReports_Products_AssignedProductId",
                        column: x => x.AssignedProductId,
                        principalTable: "Products",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "OrderStagePayments",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    OrderId = table.Column<long>(type: "bigint", nullable: false),
                    Stage = table.Column<string>(type: "nvarchar(40)", maxLength: 40, nullable: false),
                    Status = table.Column<string>(type: "nvarchar(30)", maxLength: 30, nullable: false),
                    OperationId = table.Column<string>(type: "nvarchar(80)", maxLength: 80, nullable: false),
                    Amount = table.Column<decimal>(type: "decimal(12,2)", precision: 12, scale: 2, nullable: false),
                    Method = table.Column<string>(type: "nvarchar(30)", maxLength: 30, nullable: false),
                    Reference = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    Note = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: false),
                    SubmittedById = table.Column<int>(type: "int", nullable: false),
                    SubmittedAt = table.Column<DateTime>(type: "datetime2", nullable: false),
                    RetailShopId = table.Column<int>(type: "int", nullable: true),
                    ConfirmedById = table.Column<int>(type: "int", nullable: true),
                    ConfirmedAt = table.Column<DateTime>(type: "datetime2", nullable: true),
                    RejectionReason = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: true),
                    RefundedAmount = table.Column<decimal>(type: "decimal(12,2)", precision: 12, scale: 2, nullable: false),
                    RefundedAt = table.Column<DateTime>(type: "datetime2", nullable: true),
                    RefundedById = table.Column<int>(type: "int", nullable: true),
                    RefundReference = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    RefundNote = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_OrderStagePayments", x => x.Id);
                    table.ForeignKey(
                        name: "FK_OrderStagePayments_Employees_ConfirmedById",
                        column: x => x.ConfirmedById,
                        principalTable: "Employees",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_OrderStagePayments_Employees_RefundedById",
                        column: x => x.RefundedById,
                        principalTable: "Employees",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_OrderStagePayments_Employees_SubmittedById",
                        column: x => x.SubmittedById,
                        principalTable: "Employees",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_OrderStagePayments_Orders_OrderId",
                        column: x => x.OrderId,
                        principalTable: "Orders",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_OrderStagePayments_RetailShops_RetailShopId",
                        column: x => x.RetailShopId,
                        principalTable: "RetailShops",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "SurveyReports",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    OrderId = table.Column<long>(type: "bigint", nullable: false),
                    Version = table.Column<int>(type: "int", nullable: false),
                    DistanceMeters = table.Column<decimal>(type: "decimal(10,2)", precision: 10, scale: 2, nullable: true),
                    DistanceOk = table.Column<bool>(type: "bit", nullable: false),
                    ServerAvailable = table.Column<bool>(type: "bit", nullable: false),
                    LandlineFeasible = table.Column<bool>(type: "bit", nullable: true),
                    RecommendedProductId = table.Column<int>(type: "int", nullable: true),
                    ProposedEquipmentFee = table.Column<decimal>(type: "decimal(12,2)", precision: 12, scale: 2, nullable: false),
                    ProposedInstallationFee = table.Column<decimal>(type: "decimal(12,2)", precision: 12, scale: 2, nullable: false),
                    SiteNotes = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: false),
                    AttachmentDocumentId = table.Column<int>(type: "int", nullable: true),
                    SurveyedById = table.Column<int>(type: "int", nullable: false),
                    SurveyedAt = table.Column<DateTime>(type: "datetime2", nullable: false),
                    Decision = table.Column<string>(type: "nvarchar(30)", maxLength: 30, nullable: false),
                    ReviewedById = table.Column<int>(type: "int", nullable: true),
                    ReviewedAt = table.Column<DateTime>(type: "datetime2", nullable: true),
                    ReviewNote = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    ApprovedEquipmentFee = table.Column<decimal>(type: "decimal(12,2)", precision: 12, scale: 2, nullable: false),
                    ApprovedMaterialFee = table.Column<decimal>(type: "decimal(12,2)", precision: 12, scale: 2, nullable: false),
                    ApprovedInstallationFee = table.Column<decimal>(type: "decimal(12,2)", precision: 12, scale: 2, nullable: false),
                    ApprovedSubtotal = table.Column<decimal>(type: "decimal(12,2)", precision: 12, scale: 2, nullable: false),
                    TaxRate = table.Column<decimal>(type: "decimal(6,4)", precision: 6, scale: 4, nullable: false),
                    TaxAmount = table.Column<decimal>(type: "decimal(12,2)", precision: 12, scale: 2, nullable: false),
                    ApprovedAdditionalTotal = table.Column<decimal>(type: "decimal(12,2)", precision: 12, scale: 2, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_SurveyReports", x => x.Id);
                    table.ForeignKey(
                        name: "FK_SurveyReports_CustomerDocuments_AttachmentDocumentId",
                        column: x => x.AttachmentDocumentId,
                        principalTable: "CustomerDocuments",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_SurveyReports_Employees_ReviewedById",
                        column: x => x.ReviewedById,
                        principalTable: "Employees",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_SurveyReports_Employees_SurveyedById",
                        column: x => x.SurveyedById,
                        principalTable: "Employees",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_SurveyReports_Orders_OrderId",
                        column: x => x.OrderId,
                        principalTable: "Orders",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_SurveyReports_Products_RecommendedProductId",
                        column: x => x.RecommendedProductId,
                        principalTable: "Products",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "InstallationMaterialItems",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    InstallationReportId = table.Column<long>(type: "bigint", nullable: false),
                    ItemName = table.Column<string>(type: "nvarchar(160)", maxLength: 160, nullable: false),
                    Unit = table.Column<string>(type: "nvarchar(30)", maxLength: 30, nullable: false),
                    Quantity = table.Column<decimal>(type: "decimal(10,2)", precision: 10, scale: 2, nullable: false),
                    Note = table.Column<string>(type: "nvarchar(300)", maxLength: 300, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_InstallationMaterialItems", x => x.Id);
                    table.ForeignKey(
                        name: "FK_InstallationMaterialItems_InstallationReports_InstallationReportId",
                        column: x => x.InstallationReportId,
                        principalTable: "InstallationReports",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "SurveyMaterialItems",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    SurveyReportId = table.Column<long>(type: "bigint", nullable: false),
                    ItemName = table.Column<string>(type: "nvarchar(160)", maxLength: 160, nullable: false),
                    Unit = table.Column<string>(type: "nvarchar(30)", maxLength: 30, nullable: false),
                    Quantity = table.Column<decimal>(type: "decimal(10,2)", precision: 10, scale: 2, nullable: false),
                    UnitPrice = table.Column<decimal>(type: "decimal(12,2)", precision: 12, scale: 2, nullable: false),
                    ApprovedQuantity = table.Column<decimal>(type: "decimal(10,2)", precision: 10, scale: 2, nullable: false),
                    ApprovedUnitPrice = table.Column<decimal>(type: "decimal(12,2)", precision: 12, scale: 2, nullable: false),
                    Note = table.Column<string>(type: "nvarchar(300)", maxLength: 300, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_SurveyMaterialItems", x => x.Id);
                    table.ForeignKey(
                        name: "FK_SurveyMaterialItems_SurveyReports_SurveyReportId",
                        column: x => x.SurveyReportId,
                        principalTable: "SurveyReports",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Requests_RequestedProductId",
                table: "Requests",
                column: "RequestedProductId");

            migrationBuilder.CreateIndex(
                name: "IX_InstallationMaterialItems_InstallationReportId",
                table: "InstallationMaterialItems",
                column: "InstallationReportId");

            migrationBuilder.CreateIndex(
                name: "IX_InstallationReports_AssignedProductId",
                table: "InstallationReports",
                column: "AssignedProductId");

            migrationBuilder.CreateIndex(
                name: "IX_InstallationReports_AttachmentDocumentId",
                table: "InstallationReports",
                column: "AttachmentDocumentId");

            migrationBuilder.CreateIndex(
                name: "IX_InstallationReports_InstalledById",
                table: "InstallationReports",
                column: "InstalledById");

            migrationBuilder.CreateIndex(
                name: "IX_InstallationReports_OrderId_Version",
                table: "InstallationReports",
                columns: new[] { "OrderId", "Version" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_InstallationReports_ReviewedById",
                table: "InstallationReports",
                column: "ReviewedById");

            migrationBuilder.CreateIndex(
                name: "IX_OrderStagePayments_ConfirmedById",
                table: "OrderStagePayments",
                column: "ConfirmedById");

            migrationBuilder.CreateIndex(
                name: "IX_OrderStagePayments_OperationId",
                table: "OrderStagePayments",
                column: "OperationId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_OrderStagePayments_OrderId_Stage_Status",
                table: "OrderStagePayments",
                columns: new[] { "OrderId", "Stage", "Status" });

            migrationBuilder.CreateIndex(
                name: "IX_OrderStagePayments_RefundedById",
                table: "OrderStagePayments",
                column: "RefundedById");

            migrationBuilder.CreateIndex(
                name: "IX_OrderStagePayments_RetailShopId",
                table: "OrderStagePayments",
                column: "RetailShopId");

            migrationBuilder.CreateIndex(
                name: "IX_OrderStagePayments_SubmittedById",
                table: "OrderStagePayments",
                column: "SubmittedById");

            migrationBuilder.CreateIndex(
                name: "IX_SurveyMaterialItems_SurveyReportId",
                table: "SurveyMaterialItems",
                column: "SurveyReportId");

            migrationBuilder.CreateIndex(
                name: "IX_SurveyReports_AttachmentDocumentId",
                table: "SurveyReports",
                column: "AttachmentDocumentId");

            migrationBuilder.CreateIndex(
                name: "IX_SurveyReports_OrderId_Version",
                table: "SurveyReports",
                columns: new[] { "OrderId", "Version" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_SurveyReports_RecommendedProductId",
                table: "SurveyReports",
                column: "RecommendedProductId");

            migrationBuilder.CreateIndex(
                name: "IX_SurveyReports_ReviewedById",
                table: "SurveyReports",
                column: "ReviewedById");

            migrationBuilder.CreateIndex(
                name: "IX_SurveyReports_SurveyedById",
                table: "SurveyReports",
                column: "SurveyedById");

            migrationBuilder.AddForeignKey(
                name: "FK_Requests_Products_RequestedProductId",
                table: "Requests",
                column: "RequestedProductId",
                principalTable: "Products",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_Requests_Products_RequestedProductId",
                table: "Requests");

            migrationBuilder.DropTable(
                name: "InstallationMaterialItems");

            migrationBuilder.DropTable(
                name: "OrderStagePayments");

            migrationBuilder.DropTable(
                name: "SurveyMaterialItems");

            migrationBuilder.DropTable(
                name: "InstallationReports");

            migrationBuilder.DropTable(
                name: "SurveyReports");

            migrationBuilder.DropIndex(
                name: "IX_Requests_RequestedProductId",
                table: "Requests");

            migrationBuilder.DropColumn(
                name: "RequestedProductId",
                table: "Requests");

            migrationBuilder.DropColumn(
                name: "AdditionalChargePaid",
                table: "Orders");

            migrationBuilder.DropColumn(
                name: "AdditionalChargeRefunded",
                table: "Orders");

            migrationBuilder.DropColumn(
                name: "AdditionalChargeSubtotal",
                table: "Orders");

            migrationBuilder.DropColumn(
                name: "AdditionalChargeTax",
                table: "Orders");

            migrationBuilder.DropColumn(
                name: "AdditionalChargeTotal",
                table: "Orders");
        }
    }
}
