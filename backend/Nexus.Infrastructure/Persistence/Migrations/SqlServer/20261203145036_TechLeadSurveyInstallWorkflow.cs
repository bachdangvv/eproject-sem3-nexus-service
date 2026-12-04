using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Nexus.Infrastructure.Persistence.Migrations.SqlServer
{
    /// <inheritdoc />
    public partial class TechLeadSurveyInstallWorkflow : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "SurchargePaid",
                table: "Orders",
                type: "bit",
                nullable: false,
                defaultValue: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "SurchargePaidAt",
                table: "Orders",
                type: "datetime2",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "SurchargePaidById",
                table: "Orders",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "SurchargePaymentMethod",
                table: "Orders",
                type: "nvarchar(30)",
                maxLength: 30,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "SurchargePaymentReference",
                table: "Orders",
                type: "nvarchar(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "SurchargeSubtotal",
                table: "Orders",
                type: "decimal(12,2)",
                precision: 12,
                scale: 2,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<decimal>(
                name: "SurchargeTaxAmount",
                table: "Orders",
                type: "decimal(12,2)",
                precision: 12,
                scale: 2,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<decimal>(
                name: "SurchargeTotalAmount",
                table: "Orders",
                type: "decimal(12,2)",
                precision: 12,
                scale: 2,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<decimal>(
                name: "UpfrontDepositAmount",
                table: "Orders",
                type: "decimal(12,2)",
                precision: 12,
                scale: 2,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<bool>(
                name: "UpfrontPaid",
                table: "Orders",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<DateTime>(
                name: "UpfrontPaidAt",
                table: "Orders",
                type: "datetime2",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "UpfrontPaidById",
                table: "Orders",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "UpfrontPaymentMethod",
                table: "Orders",
                type: "nvarchar(30)",
                maxLength: 30,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "UpfrontPaymentReference",
                table: "Orders",
                type: "nvarchar(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "UpfrontRentalAmount",
                table: "Orders",
                type: "decimal(12,2)",
                precision: 12,
                scale: 2,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<decimal>(
                name: "UpfrontTaxAmount",
                table: "Orders",
                type: "decimal(12,2)",
                precision: 12,
                scale: 2,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<decimal>(
                name: "UpfrontTotalAmount",
                table: "Orders",
                type: "decimal(12,2)",
                precision: 12,
                scale: 2,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.CreateTable(
                name: "OrderInstallations",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    OrderId = table.Column<long>(type: "bigint", nullable: false),
                    ReportCode = table.Column<string>(type: "nvarchar(40)", maxLength: 40, nullable: false),
                    InstalledById = table.Column<int>(type: "int", nullable: false),
                    InstalledAt = table.Column<DateTime>(type: "datetime2", nullable: false),
                    ActualCableMeters = table.Column<int>(type: "int", nullable: false),
                    AllocatedProductId = table.Column<int>(type: "int", nullable: true),
                    AllocatedSerialNumber = table.Column<string>(type: "nvarchar(80)", maxLength: 80, nullable: true),
                    SignalTestResult = table.Column<string>(type: "nvarchar(300)", maxLength: 300, nullable: false),
                    CustomerHandoverName = table.Column<string>(type: "nvarchar(120)", maxLength: 120, nullable: false),
                    InstallationNotes = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: false),
                    EvidenceImagePath = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: true),
                    EvidenceFileName = table.Column<string>(type: "nvarchar(255)", maxLength: 255, nullable: true),
                    EvidenceContentType = table.Column<string>(type: "nvarchar(120)", maxLength: 120, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_OrderInstallations", x => x.Id);
                    table.ForeignKey(
                        name: "FK_OrderInstallations_Employees_InstalledById",
                        column: x => x.InstalledById,
                        principalTable: "Employees",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_OrderInstallations_Orders_OrderId",
                        column: x => x.OrderId,
                        principalTable: "Orders",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_OrderInstallations_Products_AllocatedProductId",
                        column: x => x.AllocatedProductId,
                        principalTable: "Products",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "OrderSurveys",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    OrderId = table.Column<long>(type: "bigint", nullable: false),
                    ReportCode = table.Column<string>(type: "nvarchar(40)", maxLength: 40, nullable: false),
                    SurveyedById = table.Column<int>(type: "int", nullable: false),
                    SurveyedAt = table.Column<DateTime>(type: "datetime2", nullable: false),
                    DistanceOk = table.Column<bool>(type: "bit", nullable: false),
                    ServerAvailable = table.Column<bool>(type: "bit", nullable: false),
                    LandlineFeasible = table.Column<bool>(type: "bit", nullable: true),
                    IsSiteSuitable = table.Column<bool>(type: "bit", nullable: false),
                    NeedsExtraCable = table.Column<bool>(type: "bit", nullable: false),
                    CableDistanceTier = table.Column<string>(type: "nvarchar(30)", maxLength: 30, nullable: false),
                    EstimatedCableMeters = table.Column<int>(type: "int", nullable: false),
                    ProposedCableFee = table.Column<decimal>(type: "decimal(12,2)", precision: 12, scale: 2, nullable: false),
                    EvidenceImagePath = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: true),
                    EvidenceFileName = table.Column<string>(type: "nvarchar(255)", maxLength: 255, nullable: true),
                    EvidenceContentType = table.Column<string>(type: "nvarchar(120)", maxLength: 120, nullable: true),
                    SurveyNotes = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: false),
                    ReviewStatus = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: false),
                    ReviewedById = table.Column<int>(type: "int", nullable: true),
                    ReviewedAt = table.Column<DateTime>(type: "datetime2", nullable: true),
                    ReviewNotes = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    ConfirmedCableTier = table.Column<string>(type: "nvarchar(30)", maxLength: 30, nullable: true),
                    ConfirmedCableFee = table.Column<decimal>(type: "decimal(12,2)", precision: 12, scale: 2, nullable: false),
                    AdditionalMaterialFee = table.Column<decimal>(type: "decimal(12,2)", precision: 12, scale: 2, nullable: false),
                    SurchargeTaxAmount = table.Column<decimal>(type: "decimal(12,2)", precision: 12, scale: 2, nullable: false),
                    SurchargeTotalAmount = table.Column<decimal>(type: "decimal(12,2)", precision: 12, scale: 2, nullable: false),
                    AllocatedProductId = table.Column<int>(type: "int", nullable: true),
                    AllocatedSerialNumber = table.Column<string>(type: "nvarchar(80)", maxLength: 80, nullable: true),
                    EquipmentIssuedAt = table.Column<DateTime>(type: "datetime2", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_OrderSurveys", x => x.Id);
                    table.ForeignKey(
                        name: "FK_OrderSurveys_Employees_ReviewedById",
                        column: x => x.ReviewedById,
                        principalTable: "Employees",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_OrderSurveys_Employees_SurveyedById",
                        column: x => x.SurveyedById,
                        principalTable: "Employees",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_OrderSurveys_Orders_OrderId",
                        column: x => x.OrderId,
                        principalTable: "Orders",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_OrderSurveys_Products_AllocatedProductId",
                        column: x => x.AllocatedProductId,
                        principalTable: "Products",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_OrderInstallations_AllocatedProductId",
                table: "OrderInstallations",
                column: "AllocatedProductId");

            migrationBuilder.CreateIndex(
                name: "IX_OrderInstallations_InstalledById",
                table: "OrderInstallations",
                column: "InstalledById");

            migrationBuilder.CreateIndex(
                name: "IX_OrderInstallations_OrderId",
                table: "OrderInstallations",
                column: "OrderId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_OrderInstallations_ReportCode",
                table: "OrderInstallations",
                column: "ReportCode",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_OrderSurveys_AllocatedProductId",
                table: "OrderSurveys",
                column: "AllocatedProductId");

            migrationBuilder.CreateIndex(
                name: "IX_OrderSurveys_OrderId",
                table: "OrderSurveys",
                column: "OrderId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_OrderSurveys_ReportCode",
                table: "OrderSurveys",
                column: "ReportCode",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_OrderSurveys_ReviewedById",
                table: "OrderSurveys",
                column: "ReviewedById");

            migrationBuilder.CreateIndex(
                name: "IX_OrderSurveys_SurveyedById",
                table: "OrderSurveys",
                column: "SurveyedById");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "OrderInstallations");

            migrationBuilder.DropTable(
                name: "OrderSurveys");

            migrationBuilder.DropColumn(
                name: "SurchargePaid",
                table: "Orders");

            migrationBuilder.DropColumn(
                name: "SurchargePaidAt",
                table: "Orders");

            migrationBuilder.DropColumn(
                name: "SurchargePaidById",
                table: "Orders");

            migrationBuilder.DropColumn(
                name: "SurchargePaymentMethod",
                table: "Orders");

            migrationBuilder.DropColumn(
                name: "SurchargePaymentReference",
                table: "Orders");

            migrationBuilder.DropColumn(
                name: "SurchargeSubtotal",
                table: "Orders");

            migrationBuilder.DropColumn(
                name: "SurchargeTaxAmount",
                table: "Orders");

            migrationBuilder.DropColumn(
                name: "SurchargeTotalAmount",
                table: "Orders");

            migrationBuilder.DropColumn(
                name: "UpfrontDepositAmount",
                table: "Orders");

            migrationBuilder.DropColumn(
                name: "UpfrontPaid",
                table: "Orders");

            migrationBuilder.DropColumn(
                name: "UpfrontPaidAt",
                table: "Orders");

            migrationBuilder.DropColumn(
                name: "UpfrontPaidById",
                table: "Orders");

            migrationBuilder.DropColumn(
                name: "UpfrontPaymentMethod",
                table: "Orders");

            migrationBuilder.DropColumn(
                name: "UpfrontPaymentReference",
                table: "Orders");

            migrationBuilder.DropColumn(
                name: "UpfrontRentalAmount",
                table: "Orders");

            migrationBuilder.DropColumn(
                name: "UpfrontTaxAmount",
                table: "Orders");

            migrationBuilder.DropColumn(
                name: "UpfrontTotalAmount",
                table: "Orders");
        }
    }
}
