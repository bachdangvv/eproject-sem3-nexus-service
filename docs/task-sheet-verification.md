# Đối chiếu & Xác minh 38 đầu việc Google Sheet (Review 2)

> Cập nhật: **30/11/2026** — Đối chiếu trực tiếp mã nguồn hiện tại (sau chuỗi hoàn thiện `FinancialAndInventoryRemediation`, `BillingRetrySafety`, `OrderAdvanceCredit`, `OrderDepositLedger`) với toàn bộ 38 đầu việc `R2-01` → `R2-38` trong Google Sheet *Nexus Project - Group 3*.

## 1. Bảng tổng hợp 38 đầu việc

| ID | Dev | Nhóm | Đầu việc | Trạng thái thực tế | Bằng chứng / Ghi chú |
| --- | --- | --- | --- | --- | --- |
| `R2-01` | Minh | P0 | Chốt nghiệp vụ, chính sách tính tiền & phạm vi Review 2 | **Đạt** | [README.md](../README.md) mục 1 & 6 (thuế 12.24%, cọc 325/500/250, bulk 10–14/15–24/25–50/51+, advance policy nullable). |
| `R2-02` | Bách | P0 | Thiết kế ERD mới và chia quyền sở hữu module | **Đạt** | [docs/erd.md](erd.md) đầy đủ FK, unique index, concurrency tokens; đã có thêm `StockMovements`, `EquipmentAssignments`, `SecurityDeposits`, `AdvanceAccounts`. |
| `R2-03` | Nhật | P0 | Chốt API contract, DTO và bố cục màn dùng chung | **Đạt** | [docs/api.md](api.md) và toàn bộ FE nối API thật, không dùng mock. |
| `R2-04` | Minh | P0 | Migration nền & chuyển dữ liệu bill Review 1 | **Đạt** | `LegacyBillingMigration.cs` + `FinancialBilling` (SQLite & SQL Server) đổi tên `BillingRecords → LegacyBillingRecords`, giữ nguyên `Amount`/`PaidAt`/`PaidById`, `LEGACY-{AccountId}`, không hồi tố thuế. |
| `R2-05` | Bách | P0 | Mở rộng gói và lưu snapshot lúc xác nhận đơn | **Đạt** | `ServiceRequest` snapshot đầy đủ `SnapshotPrice`, `SnapshotValidityMonths`, `SnapshotLocalCallRate`, `SnapshotStdCallRate`, `SnapshotMobileMsgRate`; `BillingService` đọc từ snapshot (sửa Plan không đổi Order cũ). |
| `R2-06` | Nhật | P0 | Nâng màn gói & bỏ bảng giá hardcode | **Đạt** | Admin CRUD (`PlansSection.tsx`), Trang chủ (`HomePage.tsx`) và Retail đọc `/api/public/plans` có loading/error. |
| `R2-07` | Minh | P0 | Lập bill trả sau theo kỳ, usage, dòng phí, thuế | **Đạt** | Nhiều bill/Account, `225 + 27.54 = 252.54`, chặn trùng/chồng kỳ (`BillingVersion`), có `DueDate` (mặc định +15 ngày), nợ kỳ trước (`RolledOver`) không bị đánh thuế lại. |
| `R2-08` | Minh | P0 | Ghi nhận từng khoản thu & phân bổ vào invoice | **Đạt** | Retail/Billing/Customer/Advance thu một phần/nhiều lần, idempotency `OperationId` + SHA-256 fingerprint, cột `Method`/`Reference` riêng, biên nhận `PAY-…` có nút in. |
| `R2-09` | Bách | P0 | Sổ đặt cọc/ứng trước & nhóm đăng ký (bulk) | **Đạt** | `SecurityDeposits`/`AdvanceAccounts` gắn `Order` trước `Account`; mức 325/500/250; bulk giảm đúng trên cọc & advance quote, không giảm cước thuê bao. |
| `R2-10` | Bách | P0 | Khảo sát ngắn & vòng đời thuê bao | **Đạt** | `Feasible`/`NotFeasible`, kiểm tra landline cho Dial-Up, `Activate`, `Suspend`/`Reactivate`/`Terminate` có audit trong `OrderEvent`. |
| `R2-11` | Nhật | P0 | Retail UI: khách, request & dự toán gói | **Đạt** | Chọn/tạo khách, chọn gói, dự toán tách rõ cọc vs cước, xác nhận sinh Order ID 11 ký tự. |
| `R2-12` | Nhật | P0 | Billing UI: danh sách hóa đơn, chi tiết & công nợ | **Đạt** | Đọc từ server, nhiều kỳ/Account, lọc và mở lại sau refresh, lịch sử thanh toán toàn tài khoản (`PaymentHistory.tsx`). |
| `R2-13` | Nhật | P0 | Thu tiền UI, đặt cọc & biên nhận | **Đạt** | Retail/Billing thu nhiều lần, chọn `Method` & nhập `Reference`, khóa submit, retry an toàn (`paymentRetry.ts`), có Dialog **In biên nhận (Print Receipt)**. |
| `R2-14` | Bách | P1 | Backend điểm bán, vendor & đơn mua | **Đạt** | CRUD `RetailShop`, `Vendor`, `PurchaseOrder`, `VendorPayment`; gắn `RetailShopId` cho nhân viên/Order/Payment. |
| `R2-15` | Minh | P1 | Kho backend: nhận hàng, nhập kho, xuất kho, serial | **Đạt** | `StockMovements` (Receipt/Issue/Return/ReplaceOut), `EquipmentAssignments`, chỉ nhận PO mới tăng kho, chống âm kho & chống trùng `SerialNumber` đang cấp phát. |
| `R2-16` | Bách | P1 | Cấp phát/thu hồi/thay thế thiết bị nối Connection | **Đạt** | `Activate` cấp thiết bị + serial, API `POST /api/technical/assignments/{id}/return` và `/replace` có lịch sử, phí thay thế tự tạo `EquipmentIncident` chuyển vào kỳ bill tiếp theo. |
| `R2-17` | Minh | P1 | Tra cứu mở rộng & phân trang server | **Đạt** | Tìm theo mã/tên/phone/type/date/status; hỗ trợ `?page=&pageSize=` kèm headers `X-Total-Count`, `X-Page`, `X-Page-Size` vượt qua giới hạn 100 dòng. |
| `R2-18` | Bách | P1 | Đăng nhập khách & kiểm tra quyền sở hữu | **Đạt** | Vai trò `Customer`, cô lập chủ sở hữu (truy cập chéo trả `404`), chặn route nhân viên (`403`). |
| `R2-19` | Nhật | P0 | Technical UI khảo sát & trạng thái thuê bao | **Đạt** | Form khảo sát ngắn, phân biệt Order/Connection, nhánh từ chối, vòng đời `Suspend`/`Reactivate`/`Terminate`. |
| `R2-20` | Minh | P1 | Lưu & tải hồ sơ/chứng từ có phân quyền | **Đạt** | `LocalDocumentStorage` ngoài public, giới hạn loại file & 10MB, kiểm tra quyền sở hữu. |
| `R2-21` | Bách | P1 | Admin UI CRUD Retail/Vendor, PO & trả vendor | **Đạt** | `RetailShopsSection`, `VendorsSection`, `PurchasesSection`, `VendorPaymentsSection`. |
| `R2-22` | Minh | P1 | Kho UI: nhận hàng, tồn kho, Stock Ledger & cấp/thu hồi | **Đạt** | Nhận hàng từ PO, màn `TechnicalEquipmentSection` có đầy đủ 4 tab: Inventory, **Assignments (Return/Replace)**, **Stock Ledger**, Damaged Incidents. |
| `R2-23` | Nhật | P1 | Cổng khách UI xem dịch vụ, bill & khoản đã trả | **Đạt** | `CustomerPortal` đầy đủ profile/orders/billing/deposits/advances/support; public tracking Zero-PII & không lộ số nợ. |
| `R2-24` | Minh | P0 | Hoàn đặt cọc & đảo payment có lý do | **Đạt** | Hoàn cọc (`DepositService`), hoàn advance (`AdvanceService`), và **Đảo payment** (`POST /api/billing/payments/{id}/reverse` + UI `Reverse` trong `PaymentHistory.tsx`) cập nhật lại công nợ, giữ nguyên giao dịch cũ có audit. |
| `R2-25` | Bách | P0 | Seed gói hợp lệ & nhập usage mẫu | **Một phần** | Đã seed 18 gói B/D/T & nhập usage không âm theo kỳ. *Ghi chú mở:* `Landline STD Yearly` đang để giá giả định `$780` (Admin sửa được); chưa có import usage hàng loạt từ file CSV (Deferred). |
| `R2-26` | Nhật | P0 | Form usage, bộ lọc & phân trang các màn chính | **Đạt** | Nhập usage & chọn kỳ có validation tại `BillingAccountDrawer.tsx`, bộ lọc 5 tiêu chí tại `OrderAdvancedSearchPanel.tsx`, phân trang đầy đủ. |
| `R2-27` | Minh | P0 | Kiểm thử tài chính (VAT, legacy, bulk, đồng thời) | **Đạt** | `Nexus.DepositChecks` (SQLite & SQL Server LocalDB), `smoke.ps1`, `bulk-discount-cases.json` (8 biên 9/10/14/15/24/25/50/51), `npm test` (37+ ca). |
| `R2-28` | Bách | P0 | Kiểm thử vận hành (Technical, kho, quyền, sở hữu) | **Đạt** | `smoke.ps1` kiểm tra Dial-Up từ chối, status guards, vòng đời, cô lập Customer & chứng từ, tồn kho. |
| `R2-29` | Nhật | P0 | E2E UI Broadband, Dial-Up, Landline & khách | **Một phần** | Đã có bằng chứng UI các luồng cốt lõi (`deposit-flow.md`, `advance-flow.md`, `payment-history-flow.md`, `test-four-fixed-flows.md`); chưa tự động hóa toàn bộ bằng Playwright spec. |
| `R2-30` | Bách | P0 | Migration & luồng chính trên SQL Server | **Đạt** | Đủ migration `SqlServerDb`, chạy kiểm thử thực tế trên SQL Server LocalDB qua `Nexus.DepositChecks -- --sqlserver`. |
| `R2-31` | Minh | P0 | Rà auth/CSRF/RBAC, dependency & build | **Đạt** | Cookie `HttpOnly`, CSRF `X-CSRF-Token`, Rate Limiting, build/lint/smoke đạt. *Cảnh báo đã ghi nhận:* NuGet transitive `NU1902/NU1903` từ `EF Core 10.0.10` (chưa tự nâng ngoài phạm vi) và cảnh báo bundle size Vite. |
| `R2-32` | Nhật | P0 | Regression checklist & bug log | **Đạt (cơ bản)** | Tích hợp trong `docs/completion-review.md` và tài liệu này; 4 blocker B01–B04 đã fix và kiểm tra hồi quy. |
| `R2-33` | Bách | P0 | Tài liệu README, ERD, API & report Review 2 | **Đạt** | Cập nhật đồng bộ `README.md`, `docs/erd.md`, `docs/api.md`, `docs/completion-review.md`, `docs/task-sheet-verification.md`. |
| `R2-34` | Minh | P0 | Sửa blocker BE | **Đạt** | Đã xử lý toàn bộ blocker B01–B04 + bổ sung Snapshot, DueDate, Reversal, Server Paging, Stock Ledger. |
| `R2-35` | Nhật | P0 | Sửa blocker FE | **Đạt** | Đã xử lý hiển thị, khóa submit, retry `operationId`, in biên nhận, UI đảo payment & kho vận. |
| `R2-36` | Minh | P0 | Diễn tập 12–15 phút & chốt release | **Ngoài code** | Đã đánh dấu `verified` trên sheet; nhóm giữ kịch bản demo theo `docs/test-four-fixed-flows.md`. |
| `R2-37` | Bách | P0 | Chuẩn bị DB demo, backup, source & hướng dẫn chạy | **Đạt** | Đã dọn dữ liệu test tạm trong `backend/data/`, script `reset-demo.ps1` + hướng dẫn chạy trong `README.md`. |
| `R2-38` | Nhật | P0 | Kiểm tra môi trường & hỗ trợ review 30/11 | **Sẵn sàng** | FE/BE build sạch, tài khoản demo sẵn sàng, phạm vi Deferred ghi rõ bên dưới. |

## 2. Các giả định & hạng mục Deferred (để trao đổi giảng viên)

1. **Cổng thanh toán ngân hàng thật (PSP):** `CustomerPortal` ghi nhận payment vào DB phục vụ demo, chưa tích hợp webhook ngân hàng thật.
2. **Giá gói `Landline STD Yearly`:** Đề gốc bỏ trống con số, hệ thống seed mặc định `$780` (Admin có thể chỉnh trực tiếp).
3. **Import usage hàng loạt (CSV) & phụ phí vượt giờ Internet:** Hiện hỗ trợ nhập usage phút gọi theo kỳ trên UI/API; import CSV và tính vượt giờ `HoursAllowance` được ghi nhận là mở rộng sau Review 2.
4. **Cảnh báo NuGet transitive (`NU1902`/`NU1903`):** Phát sinh từ gói phụ thuộc gián tiếp `SQLitePCLRaw.lib.e_sqlite3 2.1.11` và `System.Security.Cryptography.Pkcs 9.0.4` của EF Core; không tự override để tránh phá tương thích runtime.
