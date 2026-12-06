using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Nexus.Infrastructure.Persistence.Migrations.SqlServer
{
    /// <inheritdoc />
    public partial class HardeningAndAuditSafety : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_PlanChangeRequests_ConnectionId",
                table: "PlanChangeRequests");

            migrationBuilder.DropIndex(
                name: "IX_EquipmentAssignments_SerialNumber",
                table: "EquipmentAssignments");

            migrationBuilder.AddColumn<long>(
                name: "Version",
                table: "PurchaseOrders",
                type: "bigint",
                nullable: false,
                defaultValue: 0L);

            migrationBuilder.CreateTable(
                name: "OrderStagePaymentRefunds",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    OrderId = table.Column<long>(type: "bigint", nullable: false),
                    StagePaymentId = table.Column<long>(type: "bigint", nullable: false),
                    OperationId = table.Column<string>(type: "nvarchar(80)", maxLength: 80, nullable: false),
                    Amount = table.Column<decimal>(type: "decimal(12,2)", precision: 12, scale: 2, nullable: false),
                    Method = table.Column<string>(type: "nvarchar(30)", maxLength: 30, nullable: false),
                    Reference = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    Note = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: false),
                    RefundedAt = table.Column<DateTime>(type: "datetime2", nullable: false),
                    RefundedById = table.Column<int>(type: "int", nullable: false),
                    RefundedAfter = table.Column<decimal>(type: "decimal(12,2)", precision: 12, scale: 2, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_OrderStagePaymentRefunds", x => x.Id);
                    table.ForeignKey(
                        name: "FK_OrderStagePaymentRefunds_Employees_RefundedById",
                        column: x => x.RefundedById,
                        principalTable: "Employees",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_OrderStagePaymentRefunds_OrderStagePayments_StagePaymentId",
                        column: x => x.StagePaymentId,
                        principalTable: "OrderStagePayments",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_OrderStagePaymentRefunds_Orders_OrderId",
                        column: x => x.OrderId,
                        principalTable: "Orders",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_PlanChangeRequests_ConnectionId_Pending",
                table: "PlanChangeRequests",
                column: "ConnectionId",
                unique: true,
                filter: "Status = 'Pending'");

            migrationBuilder.CreateIndex(
                name: "IX_OrderStagePayments_OrderId_Stage_PendingBilling",
                table: "OrderStagePayments",
                columns: new[] { "OrderId", "Stage" },
                unique: true,
                filter: "Status = 'PendingBilling'");

            migrationBuilder.CreateIndex(
                name: "IX_EquipmentAssignments_ActiveSerial",
                table: "EquipmentAssignments",
                column: "SerialNumber",
                unique: true,
                filter: "Status = 'Assigned' AND SerialNumber IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_OrderStagePaymentRefunds_OperationId",
                table: "OrderStagePaymentRefunds",
                column: "OperationId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_OrderStagePaymentRefunds_OrderId",
                table: "OrderStagePaymentRefunds",
                column: "OrderId");

            migrationBuilder.CreateIndex(
                name: "IX_OrderStagePaymentRefunds_RefundedById",
                table: "OrderStagePaymentRefunds",
                column: "RefundedById");

            migrationBuilder.CreateIndex(
                name: "IX_OrderStagePaymentRefunds_StagePaymentId",
                table: "OrderStagePaymentRefunds",
                column: "StagePaymentId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "OrderStagePaymentRefunds");

            migrationBuilder.DropIndex(
                name: "IX_PlanChangeRequests_ConnectionId_Pending",
                table: "PlanChangeRequests");

            migrationBuilder.DropIndex(
                name: "IX_OrderStagePayments_OrderId_Stage_PendingBilling",
                table: "OrderStagePayments");

            migrationBuilder.DropIndex(
                name: "IX_EquipmentAssignments_ActiveSerial",
                table: "EquipmentAssignments");

            migrationBuilder.DropColumn(
                name: "Version",
                table: "PurchaseOrders");

            migrationBuilder.CreateIndex(
                name: "IX_PlanChangeRequests_ConnectionId",
                table: "PlanChangeRequests",
                column: "ConnectionId");

            migrationBuilder.CreateIndex(
                name: "IX_EquipmentAssignments_SerialNumber",
                table: "EquipmentAssignments",
                column: "SerialNumber");
        }
    }
}
