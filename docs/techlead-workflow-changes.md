# So sánh & Tổng hợp Thay đổi: Luồng 8 Bước `TechLead` (`06f4f18`) vs Bản `origin/main` (`9ffef1d`)

Tài liệu này tổng hợp đầy đủ các thay đổi về nghiệp vụ, kỹ thuật, cơ sở dữ liệu, API và giao diện của phiên bản **Luồng 8 bước Tech Lead + Nâng cấp Mức 2** (`commit 06f4f18`) so với phiên bản trước đó của đồng nghiệp trên `origin/main` (`commit 9ffef1d`).

---

## 1. Tổng quan Luồng xử lý đơn hàng 8 bước

```mermaid
flowchart LR
    S1["1. Retail\nTạo & Xác nhận đơn\n(Pending)"] --> S2["2. Retail\nThu cọc đợt 1\n(PendingInitialBilling)"]
    S2 --> S3["3. Billing\nXác nhận cọc đợt 1\n(SurveyPending)"]
    S3 -. "Reject" .-> S1
    S3 --> S4["4. Technical\nKhảo sát & Nộp Biên bản\n(SurveySubmitted)"]
    S4 --> S5["5. Tech Lead\nThẩm định kỹ thuật khảo sát\n(PendingFinalBilling)"]
    S5 -. "Re-Survey" .-> S3
    S5 -. "NotFeasible\n(Mở hoàn cọc)" .-> NF["NotFeasible"]
    S5 --> S6["6. Retail / Billing\nThu & Xác nhận đợt 2\n(ReadyForInstallation)"]
    S6 --> S7["7. Technical\nLắp đặt & Nộp Biên bản\n(InstallationSubmitted)"]
    S7 --> S8["8. Tech Lead\nNghiệm thu & Kích hoạt\n(Connected · Account ID 16 ký tự)"]
    S8 -. "Rework" .-> S6
```

---

## 2. Bảng so sánh chi tiết 2 phiên bản

| Hạng mục | Bản đồng nghiệp (`origin/main` · `9ffef1d`) | Bản mới (`06f4f18` — Luồng 8 bước) |
| --- | --- | --- |
| **Thanh toán đợt 1** | Retail thu gộp Upfront (`Cọc + Cước gói + Thuế 12.24%`) và đẩy thẳng sang Technical, **không qua Billing xác nhận**. | Retail thu đúng **Tiền đặt cọc** theo đề bài (`$500 / $325 / $250`, miễn `$0` cho đơn 51+ line) → **Billing xác nhận** (`PendingInitialBilling` → `SurveyPending`) mới mở khảo sát. |
| **Từ chối chứng từ đợt 1** | Không hỗ trợ. | Billing có thể **Reject** chứng từ đợt 1 và trả đơn về `Pending` để Retail nộp lại. |
| **Biên bản khảo sát** | Quan hệ **1–1** (`OrderSurvey` duy nhất); chỉ chọn bậc kéo dây + 1 ô phí vật tư tổng. | Hỗ trợ **nhiều phiên bản (`SurveyReport` v1, v2...)** + bảng chi tiết từng vật tư (`SurveyMaterialItem`) + đính kèm ảnh/PDF tự lưu vào `CustomerDocuments`. |
| **Tech Lead duyệt khảo sát** | Chỉ có `Approve` hoặc `Reject` thẳng sang `NotFeasible` (đóng chết đơn). | 3 quyết định thẩm định kỹ thuật (**không chỉnh đơn giá trên UI**): **Approve & Send to Billing** (chốt các phí phát sinh đã khai báo/tự tính theo khoảng cách cáp > `100 m` miễn phí ở mức `$0.10/m` + **thuế dịch vụ 12.24%** → `PendingFinalBilling`), **Trả khảo sát lại (`SurveyPending`)**, hoặc **`NotFeasible`** (mở hoàn cọc đợt 1). |
| **Thanh toán đợt 2 (Phát sinh)** | Technical đi lắp trước, Billing thu sau rồi mới chặn ở bước kích hoạt. | Retail hoặc Billing nộp thanh toán đợt 2 → **Billing xác nhận** (hoặc xác nhận 1 chạm nếu `$0`) → mới chuyển `ReadyForInstallation` để đi lắp (hỗ trợ **Reject** & **Hoàn tiền đợt 2** nếu đơn hủy). |
| **Biên bản lắp đặt & bàn giao** | Quan hệ **1–1** (`OrderInstallation` duy nhất); không cho yêu cầu làm lại. | Hỗ trợ **nhiều phiên bản (`InstallationReport` v1, v2...)** + danh mục vật tư bàn giao khách (`InstallationMaterialItem`) + serial + đo tín hiệu + Tech Lead có thể **trả thi công lại (`Rework`)**. |
| **Thời điểm trừ kho thiết bị** | Trừ kho sớm lúc duyệt khảo sát (Bước 3), nhưng chưa hoàn kho khi hủy đơn. | Trừ kho nguyên tử đúng lúc **Tech Lead kích hoạt** (Bước 8), đồng thời tạo `EquipmentAssignment` + `StockMovement(Issue)` + Account ID 16 ký tự trong cùng giao dịch DB. |

---

## 3. Các vấn đề / lỗ hổng đã được xử lý triệt để

1. **Khắc phục lỗ hổng kế toán khi hủy đơn / `NotFeasible`:**
   - Ở bản cũ, thu gộp cước kỳ đầu + thuế (`$252.54`) ở Bước 1 chỉ lưu cờ `UpfrontPaid = true`, không có sổ hay API hoàn tiền nếu đơn bị từ chối khảo sát (`NotFeasible`) hoặc bị hủy (chỉ hoàn được mỗi cọc `$500`).
   - Bản mới tách bạch sổ **Tiền cọc đợt 1 (`SecurityDeposits`)** và **Thanh toán theo đợt (`OrderStagePayments`)**, hỗ trợ hoàn đủ tiền cọc khi `NotFeasible`/`Cancelled` và hoàn tiền đợt 2 (`POST /api/orders/{code}/final-payment/refund`) nếu đơn hủy sau khi đã thanh toán đợt 2.
2. **Không lệch tồn kho khi hủy đơn trước kích hoạt:**
   - Do tồn kho chỉ trừ nguyên tử khi Tech Lead kích hoạt thành công ở Bước 8, việc hủy đơn ở bất kỳ trạng thái trung gian nào không bao giờ gây thiếu hụt kho.
3. **Chặn trùng Serial Number & chống gửi lặp giao dịch (`operationId`):**
   - Kiểm tra trùng Serial Number đồng bộ ngay tại thời điểm ghi `EquipmentAssignment`.
   - Mọi API nộp/hoàn thanh toán đợt 1 và đợt 2 bắt buộc khóa `operationId` unique, chống bấm đúp hoặc lỗi mạng gửi lại.
4. **Tự động lưu trữ chứng từ biên bản đúng chuẩn đề bài:**
   - Tệp ảnh/PDF đính kèm từ Bước 4 (khảo sát) và Bước 7 (lắp đặt) được tự động lưu vào `CustomerDocuments` (`DocumentType = SurveyReport | InstallationReport`), lập chỉ mục theo `Year` và `CityCode`, và toàn bộ 5 vai trò Staff đều xem/tải được qua `/api/documents/{id}/download?inline=true`.

---

## 4. Tính năng mới bổ sung thêm (Bám sát đề bài — Mức 2)

- **Chọn thiết bị (Modem / Router) ngay lúc đặt đơn:**
  - Bổ sung endpoint công khai `GET /api/public/equipment` (chỉ lộ cờ boolean `inStock`) và cột `ServiceRequest.RequestedProductId`. Trên UI quầy Retail (`Create Service Order` → `POST /api/orders`), chọn Modem/Router còn hàng là bắt buộc, kiểm tra tồn kho khả dụng (`QuantityInStock - Committed >= ConnectionCount`) và **khóa cứng thiết bị cùng số lượng** xuyên suốt bước khảo sát và lắp đặt.
- **Bảng đối chiếu Nhu cầu thiết bị vs Tồn kho (Admin):**
  - Bổ sung `GET /api/admin/equipment-demand` và khối **Equipment Demand vs Stock** tại `/admin/purchases`, hiển thị tồn kho, nhu cầu từ các đơn chưa kích hoạt, PO đang nhập, số lượng thiếu hụt và nút tạo nhanh **Purchase Order** bù thiếu.
- **Nhận diện & lọc thuê bao nợ quá hạn (`Overdue Only`):**
  - Bổ sung `isOverdue`, `overdueAmount` và bộ lọc `?overdueOnly=true` trên `GET /api/connections`, kèm nút bật/tắt **Overdue Only** trên giao diện Connection Lifecycle của Tech Lead và Technical.
- **In riêng từng biên bản:**
  - Nút **Print Survey Report** và **Print Installation Report** trong `OrderWorkflowDrawer` và hàng chờ Tech Lead (xuất trang HTML chuẩn in / Save as PDF).

---

## 5. Cải thiện Frontend & UX

- **100% tiếng Anh ngắn gọn, loại bỏ văn bản dài dòng:**
  - Xóa toàn bộ 11 chuỗi tiếng Việt còn sót trong bản đồng nghiệp (`Biên bản Khảo sát`, `Biên bản Lắp đặt`...).
  - Gỡ bỏ các subtitle giải thích quy trình 2 dòng trên header các portal, bỏ các nhãn `Step 4/5/7/8` và badge đếm bị lặp; rút gọn empty state xuống 3–4 từ; ẩn mã enum thô (`PendingInitialBilling`, `ReadyForInstallation`...) trong lịch sử trạng thái.
  - Chuẩn hóa hiển thị tiền tệ có dấu phẩy ngăn cách hàng nghìn (`$4,090.00`) và đồng bộ giao diện 6 nút điền nhanh tài khoản demo ở `/login`.
- **Kế thừa các điểm mạnh từ bản đồng nghiệp:**
  - Áp dụng **`ActionIconButton`** (nút icon gọn có tooltip) cho các bảng nhiều cột trên Retail, Technical, Tech Lead và Admin Purchases để tránh tràn bảng ngang.
  - Tích hợp **xem trước ảnh đính kèm trực tiếp (`WorkflowAttachmentPreview`)** ngay trong hộp thoại duyệt của Tech Lead và `OrderWorkflowDrawer`.

---

## 6. Thay đổi kỹ thuật (DB, API, Route, Kiểm thử & Tài liệu)

### Cơ sở dữ liệu & Migrations (đồng bộ SQLite `DemoDb` + SQL Server `SqlServerDb`)
- Thay migration `TechLeadSurveyInstallWorkflow` (2 bảng) bằng `TechLeadOrderWorkflow` (**5 bảng mới**):
  - `OrderStagePayments`
  - `SurveyReports` & `SurveyMaterialItems`
  - `InstallationReports` & `InstallationMaterialItems`
- Mở rộng `ServiceRequests.RequestedProductId`, các cột chi phí phát sinh + thuế 12.24% trên `ServiceOrders`, và enum `OrderStatus` (`Pending`, `PendingInitialBilling`, `SurveyPending`, `SurveySubmitted`, `PendingFinalBilling`, `ReadyForInstallation`, `InstallationSubmitted`, `Connected`, `NotFeasible`, `Cancelled`).

### Routes Frontend
- **Tech Lead:** `/tech-lead/surveys`, `/tech-lead/activations`, `/tech-lead/lifecycle`, `/tech-lead/orders`, `/tech-lead/plan-changes`
- **Billing:** bổ sung `/billing/confirmations` (xác nhận thanh toán đợt 1 & đợt 2)

### Kiểm thử & Tài liệu đã xác minh
- `dotnet build backend/Nexus.slnx`: **0 errors**
- `dotnet-ef migrations has-pending-model-changes` (`DemoDb` & `SqlServerDb`): **0 pending changes**
- `dotnet run --project backend/Nexus.DepositChecks`: **100% PASS** (gồm 18 kịch bản mới `W01a`–`W01m`, `W02a`–`W02b`, `W04a`–`W04b`, `W06` trong `TechLeadWorkflowChecks.cs`)
- `.\backend\scripts\smoke.ps1`: **100% PASS** (gồm các kịch bản HTTP end-to-end `TL01`–`TL19`, gồm `TL05b`, `TL10b`, `TL17b` và kiểm tra khóa cứng router/số lượng trong `techlead-workflow-scenarios.ps1`; đã bỏ `TL08`)
- Frontend: `npx tsc -b --force` (**0 errors**), `npm run lint` (**0 errors**), `npm test` (**47/47 passed**), `npm run build` (**thành công**)
- Cập nhật đầy đủ tài liệu [docs/erd.md](erd.md) và [docs/api.md](api.md).

---

## 7. Hướng dẫn trải nghiệm nhanh với tài khoản Demo (`--demo`)

Mật khẩu chung cho tất cả tài khoản demo: `Nexus-Demo-2026!`

1. **`retail.demo`:** Vào `/retail/orders` bấm **Create Order** (chọn/tạo khách, gói cước, Modem/Router) → đơn vào thẳng `Pending` → bấm nộp cọc đợt 1 (**Submit Stage 1 Deposit**).
2. **`billing.demo`:** Vào `/billing/confirmations` → bấm **Confirm Deposit** để xác nhận cọc đợt 1 và đẩy sang khảo sát.
3. **`technical.demo`:** Vào `/technical/assessments` → bấm **Submit Survey** (nhập đo đạc, vật tư, đính kèm ảnh/PDF).
4. **`techlead.demo`:** Vào `/tech-lead/surveys` (mục **Survey Reviews**) → bấm **Review** (xem đo đạc, vật tư, phí phát sinh + thuế `12.24%` và ảnh đính kèm trực tiếp; không chỉnh đơn giá) → bấm **Approve & Send to Billing** (có thể bấm **Print** để xuất biên bản).
5. **`billing.demo` (hoặc `retail.demo`):** Vào `/billing/confirmations` → thu & xác nhận thanh toán đợt 2 (**Collect & Confirm** hoặc **Confirm $0**).
6. **`technical.demo`:** Vào `/technical/connections` → bấm **Submit Installation** (chọn thiết bị, nhập Serial, kết quả test tín hiệu, vật tư giao khách, đại diện khách hàng, đính kèm ảnh/PDF).
7. **`techlead.demo`:** Vào `/tech-lead/activations` → bấm **Review & Activate** → kích hoạt sinh Account ID 16 ký tự và tự trừ tồn kho.
8. **Xem & In biên bản:** Vào `/tech-lead/orders` hoặc `/retail/orders` → bấm nút **Workflow & Reports** để xem toàn bộ lịch sử, ảnh đính kèm và bấm **Print Survey Report** / **Print Installation Report**.
