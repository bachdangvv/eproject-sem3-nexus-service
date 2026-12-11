using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Nexus.Infrastructure.Persistence.Migrations.SqlServer
{
    /// <inheritdoc />
    public partial class RoleNotifications : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "RoleNotifications",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    TargetRole = table.Column<string>(type: "nvarchar(30)", maxLength: 30, nullable: false),
                    TargetCustomerId = table.Column<int>(type: "int", nullable: true),
                    Title = table.Column<string>(type: "nvarchar(140)", maxLength: 140, nullable: false),
                    Body = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: false),
                    Route = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: true),
                    OrderCode = table.Column<string>(type: "nvarchar(30)", maxLength: 30, nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_RoleNotifications", x => x.Id);
                    table.CheckConstraint("CK_RoleNotifications_CustomerScope", "(TargetRole = 'Customer' AND TargetCustomerId IS NOT NULL) OR (TargetRole <> 'Customer' AND TargetCustomerId IS NULL)");
                    table.ForeignKey(
                        name: "FK_RoleNotifications_Customers_TargetCustomerId",
                        column: x => x.TargetCustomerId,
                        principalTable: "Customers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "RoleNotificationReads",
                columns: table => new
                {
                    NotificationId = table.Column<long>(type: "bigint", nullable: false),
                    EmployeeId = table.Column<int>(type: "int", nullable: false),
                    ReadAt = table.Column<DateTime>(type: "datetime2", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_RoleNotificationReads", x => new { x.NotificationId, x.EmployeeId });
                    table.ForeignKey(
                        name: "FK_RoleNotificationReads_Employees_EmployeeId",
                        column: x => x.EmployeeId,
                        principalTable: "Employees",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_RoleNotificationReads_RoleNotifications_NotificationId",
                        column: x => x.NotificationId,
                        principalTable: "RoleNotifications",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_RoleNotificationReads_EmployeeId",
                table: "RoleNotificationReads",
                column: "EmployeeId");

            migrationBuilder.CreateIndex(
                name: "IX_RoleNotifications_TargetCustomerId",
                table: "RoleNotifications",
                column: "TargetCustomerId");

            migrationBuilder.CreateIndex(
                name: "IX_RoleNotifications_TargetRole_TargetCustomerId_Id",
                table: "RoleNotifications",
                columns: new[] { "TargetRole", "TargetCustomerId", "Id" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "RoleNotificationReads");

            migrationBuilder.DropTable(
                name: "RoleNotifications");
        }
    }
}
