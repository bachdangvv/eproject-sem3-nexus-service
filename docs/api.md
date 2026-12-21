# API contract Nexus Review 1, Financial Billing Engine, Inventory Management & Customer Portal

Các route dùng tiền tố `/api`, JSON camelCase và xác thực bằng cookie phiên (`Nexus.Session`). Lấy `csrfToken` từ `GET /session`, gửi trong header `X-CSRF-Token` khi gọi POST, PUT hoặc DELETE. Đọc lại `GET /session` sau `POST /login` hoặc `POST /logout` để dùng token của phiên hiện tại. Thời gian trong API trả về theo UTC.

## Phiên và danh mục

| Method và đường dẫn | Quyền | Request và response |
| --- | --- | --- |
| `GET /session` | Công khai | `{ csrfToken, username, displayName, role, customerId, customerCode }`. Năm trường sau `csrfToken` là `null` trước khi đăng nhập; `customerId` (`int?`) và `customerCode` (`CUS-000001` hoặc `null`) là `null` với nhân viên (`Roles.Staff`) và có giá trị với tài khoản `Customer`. |
| `POST /login` | Công khai | `{ username, password }` → `204` và cookie phiên `Nexus.Session`. Áp dụng giới hạn tần suất `"login"` (`12` req/phút/IP → `429`) và kiểm tra CSRF (`400`). Sai thông tin đăng nhập hoặc nhân viên bị vô hiệu hóa (`active = false`) trả `401` ProblemDetails (`"Invalid username or password."`). Tài khoản `Customer` bị vô hiệu hóa trả `403` ProblemDetails (`"Customer login is deactivated."`), hoặc hồ sơ `Customer` liên kết ở trạng thái `SUSPENDED`/thiếu trả `403` ProblemDetails (`"Customer account is suspended."`). |
| `POST /logout` | Đã đăng nhập (bao gồm `Customer`) | `204` |
| `GET /cities` | Đã đăng nhập (bao gồm `Customer`) | Danh sách `{ code, name }` |
| `POST /cities` | Admin | `{ code, name }` → 201. Mã thành phố có ba chữ số. |
| `PUT /cities/{code}` | Admin | `{ name }` → 200. Cập nhật tên hiển thị thành phố theo mã 3 chữ số. |
| `GET /plans` | Đã đăng nhập (bao gồm `Customer`) | Danh sách `{ id, name, type, description, price, active, localCallRate, stdCallRate, mobileMsgRate, validityMonths, hoursAllowance, speedKbps }`. Chỉ Admin thấy cả gói ngừng dùng (`active = false`). |
| `POST /plans`, `PUT /plans/{id}` | Admin | `{ name, type, description, price, active, localCallRate, stdCallRate, mobileMsgRate, validityMonths, hoursAllowance?, speedKbps? }` → bản ghi 201 hoặc 200. `type` thuộc `D/B/T`, `validityMonths` thuộc `{1, 3, 6, 12}`. Giá USD với tối đa hai chữ số thập phân. |
| `DELETE /plans/{id}` | Admin | 204, chuyển sang ngừng dùng |
| `GET /products` | Technical, TechLead, Admin | Danh sách `{ id, name, description, active, quantityInStock, replacementPrice }` |
| `POST /products`, `PUT /products/{id}` | Technical, TechLead, Admin | `{ name, description, active, quantityInStock, replacementPrice }` (`quantityInStock >= 0`) → bản ghi 201 hoặc 200. Riêng `PUT` đặt `active = false` trả `409 Conflict` nếu thiết bị đang có đơn/yêu cầu chưa kích hoạt tham chiếu (`committed > 0`). |
| `DELETE /products/{id}` | Admin | 204, chuyển sang ngừng dùng (`active = false`). Trả `409 Conflict` nếu thiết bị đang có đơn/yêu cầu chưa kích hoạt tham chiếu (`committed > 0`). |
| `GET /employees` | Admin | Danh sách `{ id, username, displayName, role, active, retailShopId, customerId }` (bao gồm cả tài khoản `Customer` như `customer.demo`). |
| `POST /employees` | Admin | `{ username, displayName, role, password, retailShopId? }` → `201` `EmployeeView`. Chỉ chấp nhận `role` thuộc `Roles.Staff` (`Admin`, `Retail`, `Technical`, `TechLead`, `Billing`; từ chối `Customer` với `400`). Mật khẩu tối thiểu `12` ký tự (`12..128`), `username` (`^[a-zA-Z0-9._-]{3,40}$`) từ chối mẫu `^cus-[0-9]+$` (`400`), trùng username trả `409`. Tài khoản nhân viên `active = false` bị từ chối đăng nhập (`401`), còn tài khoản `Customer` bị vô hiệu hóa trả `403`. |
| `PUT /employees/{id}` | Admin | `{ displayName, role, password?, retailShopId?, active? }` → `200` `EmployeeView`. Hỗ trợ cập nhật `active` (`bool?`) để vô hiệu hóa/kích hoạt lại; chặn tự vô hiệu hóa chính mình (`409`) và chặn vô hiệu hóa hoặc hạ quyền `Admin` hoạt động cuối cùng (`409`). Với tài khoản `Customer`: bắt buộc giữ nguyên `role = "Customer"` (`400`) và `retailShopId = null` (`400`), đồng thời không cho đổi tài khoản nhân viên sang `Customer` (`400`). |
| `DELETE /employees/{id}` | Admin | `200` `EmployeeView` (`active = false`). Vô hiệu hóa mềm tài khoản (áp dụng cho cả nhân viên và `Customer`); trả `409` nếu tự vô hiệu hóa chính mình hoặc vô hiệu hóa `Admin` hoạt động cuối cùng. Với tài khoản `Customer`, mọi lần `/login` và đọc/ghi `/customer/*` sau đó đều bị chặn (`403`). |

## Khách hàng và xử lý đơn

| Method và đường dẫn | Quyền | Request và response |
| --- | --- | --- |
| `GET /customers?q=...` | Retail, Admin | Hỗ trợ phân trang server (`?page=1&pageSize=100`, tối đa `500`, kèm headers `X-Total-Count`, `X-Page`, `X-Page-Size`). Tìm theo mã, tên hoặc điện thoại. Trả mảng `CustomerView` (kèm `portalUsername` và `portalPasswordChangedByUser` nếu đã cấp login, không bao giờ trả `temporaryPassword`). |
| `POST /customers`, `PUT /customers/{id}` | Retail, Admin | `{ name, phone, address, cityCode }` và các trường tùy chọn (`taxId`, `email`, `contactPerson`, `customerType`, `status`: `"ACTIVE"` \| `"SUSPENDED"`, riêng `POST` hỗ trợ thêm `createPortalLogin?: bool` mặc định `false`) → `CustomerView`, `201` hoặc `200`. `customerType` chỉ chấp nhận danh sách chuẩn `Individual \| Corporate \| Enterprise \| Government` (không phân biệt hoa thường, tự chuẩn hóa; bỏ trống hoặc chỉ khoảng trắng coi như bỏ qua/giữ nguyên; giá trị khác trả `400`). Với khách hàng cá nhân (`customerType == "Individual"`), số điện thoại `phone` là **duy nhất giữa các hồ sơ `Individual`** và được bảo vệ ở cả tầng service lẫn chỉ mục unique có lọc ở cơ sở dữ liệu (trả `409 Conflict` nếu trùng khi tạo mới, sửa SĐT hoặc đổi loại sang `Individual`; khách `Corporate`/`Enterprise`/`Government` vẫn được dùng chung số tổng đài). Khi `POST` có `createPortalLogin: true`, hệ thống tạo nguyên tử tài khoản `Customer` liên kết (`Role = "Customer"`, `Active = true`, `PasswordChangedByUser = false`) với tên đăng nhập ASCII tự sinh không trùng (`^[a-z0-9._-]{3,40}$`, không khớp `^cus-[0-9]+$`) và mật khẩu tạm 14 ký tự ngẫu nhiên trả về **một lần duy nhất** trong `temporaryPassword` (từ chối nếu `status == "SUSPENDED"`; không lưu plaintext và không bao giờ trả lại trên `GET`/`PUT`). Khi đặt `status: "SUSPENDED"`, tài khoản `Customer` liên kết bị chặn đăng nhập (`403`) và bị chặn mọi thao tác ghi trên `/customer/*` (`403`). |
| `POST /customers/{id}/portal-login` | Retail, Admin | Body trống *(yêu cầu `X-CSRF-Token`)* → `201 CustomerPortalLoginView` (`{ customerId, customerCode, username, temporaryPassword }`). Cấp tài khoản đăng nhập khách hàng 1 chạm (*"Create Login"* trên UI) cho khách hàng `ACTIVE` chưa có tài khoản đăng nhập liên kết (`PasswordChangedByUser = false`, mật khẩu tạm chỉ hiển thị một lần). Trả `404` nếu không tìm thấy khách hàng, `409` nếu hồ sơ đang `SUSPENDED` hoặc đã có tài khoản đăng nhập. |
| `POST /customers/{id}/portal-login/reset-password` | Retail, Admin | Body trống *(yêu cầu `X-CSRF-Token`)* → `200 CustomerPortalLoginView` (`{ customerId, customerCode, username, temporaryPassword }`). Thao tác *"Reset Password"* trên UI cấp lại mật khẩu tạm 14 ký tự mới một lần duy nhất, hủy hiệu lực mật khẩu cũ, xoay vòng `SecurityStamp` để thu hồi mọi cookie phiên cũ (`401`), đặt `PasswordChangedByUser = false`, ngắt luồng SSE đang mở và xóa toàn bộ push device token của tài khoản khách hàng đó. **Retail** chỉ được phép gọi khi `portalPasswordChangedByUser == false` (trả `403 Forbidden` nếu khách đã tự đổi mật khẩu qua `POST /customer/password`); **Admin** luôn có quyền reset. Trả `404` nếu không tìm thấy khách/chưa có login, `409` nếu hồ sơ đang `SUSPENDED`, login bị vô hiệu hóa (`Active = false`), hoặc xung đột đồng thời. |
| `GET /requests` | Retail | Tối đa 100 Request chờ xác nhận |
| `POST /requests` | Retail | `{ customerId, planId, hasNexusLandline, connectionCount?, requestedProductId? }` → Request, 201. Gói phải đang hoạt động. `connectionCount` mặc định 1. Khi có `requestedProductId`, hệ thống kiểm tra tồn kho khả dụng (`QuantityInStock - Committed >= connectionCount`, trả `409 Conflict` nếu hết hàng hoặc không đủ số lượng) và **khóa cứng router lẫn số lượng theo `connectionCount`** xuyên suốt bước khảo sát và lắp đặt. |
| `DELETE /requests/{id}` | Retail | Body trống *(yêu cầu `X-CSRF-Token`)* → `204 No Content`. Xóa `ServiceRequest` chưa xác nhận để giải phóng giữ chỗ thiết bị (trả `404` nếu không tồn tại, `409 Conflict` nếu đã xác nhận thành Order). |
| `POST /requests/{id}/confirm` | Retail | Body trống → Order `Pending`, 201 (kiểm tra lại tồn kho khả dụng nếu có `requestedProductId`, trả `409` nếu không đủ). Lặp lại trả Order hiện có, 200. |
| `POST /orders` | Retail | `{ customerId, planId, hasNexusLandline, connectionCount?, requestedProductId? }` → `201 OrderView` (`Pending`). Tạo nguyên tử `ServiceRequest` + xác nhận thành `ServiceOrder` trong một giao dịch duy nhất (kiểm tra gói đang hoạt động, kiểm tra tồn kho khả dụng `QuantityInStock - Committed >= connectionCount` trả `409` nếu thiếu, không để lại Request mồ côi khi lỗi; dùng cho luồng `Create Service Order` 1 chạm tại quầy `/retail/orders`). |
| `GET /orders?code=...&status=...` | Retail, Technical, TechLead | Hỗ trợ phân trang server (`?page=1&pageSize=100`, tối đa `500`, kèm headers `X-Total-Count`, `X-Page`, `X-Page-Size`). Hai bộ lọc là tùy chọn. |
| `GET /orders/{code}` | Retail, Technical, TechLead | `{ order, history, feedback }` |
| `POST /orders/{code}/assessment` | Technical, TechLead *(ngừng dùng)* | **Đã ngừng dùng (`410 Gone`).** Thay bằng luồng khảo sát 8 bước `POST /orders/{code}/survey-report` và duyệt qua `POST /orders/{code}/survey-report/review`. |
| `POST /orders/{code}/connection` | TechLead | Route tương thích kích hoạt trực tiếp: body tùy chọn `{ productId?, serialNumber? }` → Order `Connected` với Account ID, 201 (kiểm tra tồn kho >= `connectionCount`, trừ `QuantityInStock`; 400 nếu thiếu kho, 409 nếu xung đột). Lặp lại trả Connection hiện có, 200. Luồng 8 bước tiêu chuẩn kích hoạt qua `POST /orders/{code}/installation-report/review`. |
| `POST /orders/{code}/feedback` | Retail | `{ rating, comment }` → phản hồi, 201. Rating 1–5 và Order phải ở `Connected`. |

```text
Customer { id, code, name, phone, address, cityCode, portalUsername?, portalPasswordChangedByUser?, temporaryPassword? }
CustomerPortalLoginView { customerId, customerCode, username, temporaryPassword }
Request  { id, customerId, customerName, planId, planName, type, cityCode,
           address, hasNexusLandline, price, createdAt, connectionCount, customerPhone,
           requestedProductId?, requestedProductName? }
Order    { code, requestId, status, request, createdAt, accountId, activatedAt,
           assignedProductId, deposit?, additionalChargeTotal, additionalChargePaid,
           hasPendingStage2Payment, customerName, type, serviceType, customerPhone }
History  { status, at, actor, note, distanceOk, serverAvailable, landlineFeasible }
Feedback { rating, comment, createdAt }
```

`accountId` và `activatedAt` là `null` cho tới khi cấp kết nối. `status` nhận một trong các trạng thái: `Pending`, `PendingInitialBilling`, `SurveyPending`, `SurveySubmitted`, `PendingFinalBilling`, `ReadyForInstallation`, `InstallationSubmitted`, `Feasible` *(legacy)*, `NotFeasible`, `Connected` hoặc `Cancelled`. Kết quả API dùng `NotFeasible`, còn giao diện hiển thị `Not Feasible`.

Customer có thêm các trường Review 1 tùy chọn: `taxId`, `email`, `contactPerson`, `customerType`, `status`, cùng `portalUsername` (tên đăng nhập tài khoản khách hàng liên kết nếu có), `portalPasswordChangedByUser` (`true` sau khi khách tự đổi mật khẩu qua `POST /customer/password`, khóa quyền reset của Retail và chỉ cho phép Admin reset) và `temporaryPassword` (chỉ có giá trị một lần trong phản hồi `201 Created` của `POST /customers` khi `createPortalLogin: true`, luôn `null` trên `GET`/`PUT`). FE dùng `id` số làm khóa API và `code` dạng `CUS-000001` để hiển thị.

## Quản lý Quầy Bán Lẻ (Retail Shops) & Nhà Cung Cấp (Vendors)

### Retail Shops

| Method và đường dẫn | Quyền | Request và response |
| --- | --- | --- |
| `GET /retail-shops?cityCode=...` | Staff (`Admin`, `Retail`, `Technical`, `TechLead`, `Billing`) | Danh sách `{ id, code, name, cityCode, cityName, address, phone, active }` (chỉ lấy điểm đang hoạt động). Vai trò `Customer` bị từ chối với `403 Forbidden`. |
| `GET /admin/retail-shops?cityCode=...` | Admin | Danh sách đầy đủ quầy giao dịch (kể cả inactive). Hỗ trợ lọc theo `cityCode`. |
| `POST /admin/retail-shops` | Admin | `{ code, name, cityCode, address, phone, active }` → 201 RetailShop. |
| `PUT /admin/retail-shops/{id}` | Admin | `{ code, name, cityCode, address, phone, active }` → 200 RetailShop. |
| `DELETE /admin/retail-shops/{id}` | Admin | 204 NoContent (chuyển sang không hoạt động). |

### Vendors (Nhà Cung Cấp Thiết Bị)

| Method và đường dẫn | Quyền | Request và response |
| --- | --- | --- |
| `GET /admin/vendors` | Admin | Danh sách vendors `{ id, code, name, contactPerson, phone, email, address, active }`. |
| `POST /admin/vendors` | Admin | `{ code, name, contactPerson, phone, email, address, active }` → 201 Vendor. |
| `PUT /admin/vendors/{id}` | Admin | `{ code, name, contactPerson, phone, email, address, active }` → 200 Vendor. |
| `DELETE /admin/vendors/{id}` | Admin | 204 NoContent (chuyển sang không hoạt động). |

## Đơn Hàng Mua Sắm (Purchase Orders) & Thanh Toán Vendor (Vendor Payments)

### Purchase Orders

| Method và đường dẫn | Quyền | Request và response |
| --- | --- | --- |
| `GET /admin/purchases?status=...` | Admin | Danh sách đơn mua sắm thiết bị. Lọc theo trạng thái `Ordered`, `Received`, `Cancelled`. |
| `POST /admin/purchases` | Admin | `{ vendorId, productId, quantity, unitPrice, note }` → 201 PurchaseOrder. Tự động tính `totalAmount = quantity * unitPrice`. |
| `POST /admin/purchases/{id}/receive` | Admin | 200 PurchaseOrder. Đánh dấu `Received`, ghi nhận `receivedAt`, tự động cộng dồn `quantity` vào `Product.QuantityInStock`. |
| `POST /admin/purchases/{id}/cancel` | Admin | 200 PurchaseOrder. Hủy đơn mua sắm chưa nhận hàng. |

### Vendor Payments

| Method và đường dẫn | Quyền | Request và response |
| --- | --- | --- |
| `GET /admin/vendor-payments?purchaseOrderId=...` | Admin | Danh sách các khoản thanh toán cho nhà cung cấp, hỗ trợ lọc theo đơn mua hàng. |
| `POST /admin/vendor-payments` | Admin | `{ purchaseOrderId, amount, method, reference, note }` → 201 VendorPayment (`method`: `BankTransfer`, `Cheque`, `Cash`). Trả 409 Conflict nếu đơn mua sắm đã ở trạng thái `Cancelled`. |

## Kỹ Thuật: Quản Lý Thiết Bị & Sự Cố Thiết Bị Hỏng (Technical Equipment & Incidents)

| Method và đường dẫn | Quyền | Request và response |
| --- | --- | --- |
| `GET /technical/equipment` | Technical, TechLead, Admin | Danh sách thiết bị và tồn kho `{ id, name, description, active, quantityInStock, replacementPrice, pendingAllocations, allocatedCount }` (`pendingAllocations` là 0 theo từng SKU). |
| `GET /technical/equipment/summary` | Technical, TechLead, Admin | Tổng hợp `{ pendingFeasibleOrders }` đếm số đơn `Feasible` chưa cấp phát kết nối. |
| `GET /technical/incidents?settled=...` | Technical, TechLead, Admin | Danh sách sự cố thiết bị hư hỏng `{ id, connectionId, accountId, customerName, customerPhone, productId, productName, incidentDate, description, replacementFee, recordedByUsername, settled }`. |
| `POST /technical/incidents` | Technical, TechLead | `{ accountId, productId, description, replacementFee }` → 201 EquipmentIncident. Ghi nhận sự cố hư hỏng thiết bị, chi phí thay thế sẽ được tính vào hóa đơn cước kỳ tiếp theo. |

## Billing và Payment (Phòng Cước & Quầy Bán Lẻ)

### Billing Department (Role = Billing)

| Method và đường dẫn | Quyền | Kết quả |
| --- | --- | --- |
| `GET /billing/accounts?q=...&status=...&cityCode=...` | Billing | Danh sách tài khoản kết nối kèm chi tiết hóa đơn mới nhất, danh sách `invoices`, `payments`, `connectionStatus`, `refundStatus`, `refundAmount`, `refundedAt`. Hỗ trợ lọc theo từ khóa, trạng thái hóa đơn (`NotBilled`, `Unpaid`, `PartiallyPaid`, `Paid`, `RolledOver`) và thành phố. |
| `GET /billing/accounts/{accountId}` | Billing | Tra cứu chi tiết tài khoản theo 16 ký tự Account ID, trả về đầy đủ các mục chi phí (tiền cước gói, cước gọi Local/STD/Mobile, phí thiết bị hỏng, chiết khấu bulk, thuế dịch vụ 12.24%, tiền cọc hoàn lại, dư nợ cũ, tổng nợ, đã trả, còn nợ), lịch sử `invoices`/`payments` và trạng thái hoàn cọc (`connectionStatus`, `refundStatus`, `refundAmount`, `refundedAt`). |
| `POST /billing/accounts/{accountId}` | Billing | Tạo hóa đơn chu kỳ mới hoặc lập hóa đơn ban đầu. Body tùy chọn: `{ localMinutes, stdMinutes, mobileMinutes, equipmentFee, includeDeposit, periodStart, periodEnd }`. Cộng dồn `equipmentFee + unsettledIncidentFee`, kết chuyển các hóa đơn mở trước đó sang `RolledOver` (`dueAmount = 0`, gộp vào `previousDueBalance`), tính `periodEnd` mặc định theo `plan.validityMonths` (`1/3/6/12`), tính đủ cước thuê bao và thuế dịch vụ 12.24%; cọc thu riêng theo Order, `includeDeposit: true` trả 400. Kỳ đã xác định trùng/chồng với bill hiện có trả 409; hai kỳ liền nhau được phép. BillingVersion bảo vệ write đồng thời kể cả account chưa có bill. |
| `POST /billing/accounts/{accountId}/payment` | Billing | Body bắt buộc có `{ operationId, amount?, note?, invoiceId? }`; bỏ amount để trả hết dư nợ. Mã operationId 16–64 ký tự chữ/số/gạch ngang, giữ nguyên khi retry. Cùng mã/nội dung trả kết quả đã lưu; khác nội dung trả 409. Thiếu mã trả 400; thu vượt nợ, bill Paid/RolledOver hoặc invoiceId không phải bill hiện tại trả 409; invoice ngoài account trả 404. Kênh CityOffice. |
| `POST /billing/accounts/{accountId}/refund` | Billing | Route cũ trả 409 và hướng dẫn dùng `/deposits/{orderId}/refunds` với chứng từ và khóa chống gửi trùng. Không giải ngân bằng route này. |

### Retail Outlet In-Store Billing & Payments (Role = Retail)

**Phạm vi lịch sử của BillingView:** `invoices` chứa tất cả bill của Account; `payments` chứa tất cả giao dịch thực lưu của các bill đó, gồm Paid/RolledOver, sắp `paidAt DESC, id DESC`. Các route Billing/Retail list/detail, Customer billing và response sau thu/lập bill có cùng phạm vi. `paidAmount`, `dueAmount`, `paidAt` ở cấp BillingView vẫn thuộc bill hiện tại, không phải tổng lịch sử. Để xem payment của riêng một bill, lọc theo `invoiceId`.

Payment trả `id`, `invoiceId`, `amount`, `paidAt` UTC, `paidByUsername` (username thực), `paidByDisplayName`, `channel`, `note`, `invoiceNumber`, `invoiceStatus`, `receiptCode`, `retailShopId`, `retailShopName`. `receiptCode` dạng `PAY-{id:D10}` là mã tra cứu từ payment đã lưu, không xác nhận thanh toán ngân hàng. Payment mới lưu RetailShopId của người ghi nhận; metadata lịch sử thiếu vẫn null/không ghi nhận, không gán ngược theo điểm bán hiện tại của nhân viên.

`paymentHistoryGaps` trả `{ invoiceId, invoiceNumber, recordedPaidAmount, recordedPaymentTotal }` khi PaidAmount của bill không khớp tổng payment. Không tự tạo payment từ Amount/PaidAt của bill để lấp thiếu. UI cảnh báo đối soát; tổng lịch sử chỉ tính payment thực. Payment lịch sử giữ OperationId và RequestFingerprint null; không tạo lại chứng từ để lấp thiếu.

Thu cước trực tiếp nhập lớn hơn Due trả 409, không tự giảm xuống Due. Payment lưu OperationId unique và fingerprint nội dung gồm account, actor, channel, invoiceId, amount và note; cùng mã/nội dung không thêm payment. Concurrent retry cùng mã trả giao dịch đã lưu; khoản thu khác tranh chấp chưa commit trả 409. Client giữ mã qua lỗi mạng/timeout và tải lại trang trong cùng tab nếu sessionStorage khả dụng. Gửi lại payment thành công sau khi chuyển kỳ vẫn trả lịch sử hiện tại, không thu thêm.

| Method và đường dẫn | Quyền | Kết quả |
| --- | --- | --- |
| `GET /retail/billing/accounts?q=...&status=...&cityCode=...` | Retail | Tra cứu danh sách tài khoản đã kết nối để phục vụ khách hàng thanh toán tại quầy bán lẻ. |
| `GET /retail/billing/accounts/{accountId}` | Retail | Xem chi tiết cước tính đến thời điểm hiện tại của thuê bao (till-date billing breakdown). |
| `POST /retail/billing/accounts/{accountId}/payment` | Retail | Body `{ operationId, amount?, note?, invoiceId? }`; quy tắc retry, lỗi và số tiền giống Billing. Kênh RetailOutlet và lưu điểm bán của người thu. |

### Sổ cọc theo Order

| Method và đường dẫn | Quyền | Kết quả |
| --- | --- | --- |
| `GET /deposits?q=...` | Staff (`Admin`, `Retail`, `Technical`, `TechLead`, `Billing`) | Tối đa 100 sổ gần nhất, tìm Order ID/tên/điện thoại. Có snapshot cọc gốc, mức bulk, cọc phải thu, thực thu, đã hoàn, số dư, trạng thái đối soát và lịch sử giao dịch. |
| `GET /deposits/{code}` | Staff (`Admin`, `Retail`, `Technical`, `TechLead`, `Billing`) | Sổ cọc của Order trước hoặc sau kích hoạt; Account ID có thể null. |
| `POST /deposits/{code}/collections` | Billing | `{ amount, operationId, method, reference, note }`. Số tiền dương, tối đa hai chữ số thập phân. Chỉ thu sau Feasible (hoặc đối soát/thu bổ sung hợp lệ trước kích hoạt), không vượt phần còn phải thu; 409 nếu chưa đủ điều kiện hoặc còn cần đối soát. (Trong luồng 8 bước, thu cọc đợt 1 qua `POST /orders/{code}/initial-payment` và Billing xác nhận tại `/initial-payment/confirm`.) |
| `POST /deposits/{code}/refunds` | Billing | Cùng payload tiền. Chỉ hoàn sau Cancelled/NotFeasible/PermanentlyInactive; không vượt số dư thực giữ. Không tự cấn trừ nợ hoặc phí hỏng thiết bị. |
| `POST /deposits/{code}/reconcile` | Billing | `{ collectedAmount, refundedAmount, operationId, reference, note }`. Chỉ đối soát hồ sơ Legacy chưa rõ. Ghi tổng có chứng từ, không thu/hoàn tiền lần nữa; không được giảm tổng đã xác minh hoặc ghi hoàn vượt thu. Thu thừa trong lịch sử chỉ ghi khi có chứng từ, không nới giới hạn thu mới. |
| `POST /orders/{code}/cancel` | Retail | `{ reason }`. Hủy đơn chưa kích hoạt; giữ snapshot và tiền cọc đã thu, chặn kích hoạt. Gửi lại đơn đã hủy không thêm lịch sử hủy. |
| `GET /customer/deposits` | Customer | Chỉ sổ cọc của khách đang đăng nhập, không nhận customerId từ caller. Tài khoản bị vô hiệu hóa trả 403; khách không được gọi API giao dịch nhân viên. |

`method` của giao dịch mới thuộc `Cash`, `BankTransfer`, `Cheque`. `reference` và `note` bắt buộc; `operationId` dài 16–64 ký tự chữ/số/gạch ngang (UUID phù hợp). Gửi lại cùng ID/nội dung trả cùng kết quả, không ghi thêm giao dịch; đổi nội dung trên ID cũ trả 409. Biên nhận cùng Order/loại giao dịch không được ghi hai lần. Version của sổ cọc và trạng thái Order/Connection được kiểm tra trong cùng giao dịch DB để chặn ghi tiền dựa trên trạng thái đã lỗi thời.

Trạng thái sổ: `Uncollected`, `PartiallyCollected`, `Collected`, `Waived`, `RefundPending`, `Refunded`, `Closed`, `NeedsReconciliation`. `balance = collectedAmount - refundedAmount`; `refundableAmount` chỉ bằng số dư khi đã đóng và không cần đối soát. `remainingToCollect` bằng 0 với đơn đóng hoặc cần đối soát. `origin` là `Order` hoặc `Legacy`. Lịch sử có người thao tác, điểm bán, thời gian UTC, mã biên nhận và các tổng sau bản ghi; `sourceInvoiceId` đánh dấu phân bổ từ bill cũ.

**Chính sách hóa đơn cước mới:** `rentalAmount = snapshotPrice × connectionCount`; `subtotal = rentalAmount + callUsageAmount + equipmentFee`; `taxAmount = round(subtotal × 0.1224, 2)`; `totalAmount = subtotal + taxAmount + previousDueBalance`. `depositAmount`, `discountAmount`, `discountPercent` bằng 0 cho bill mới. Không giảm cước theo bulk. `includeDeposit` chỉ còn để trả lỗi rõ cho client cũ: true trả 400; false hoặc bỏ qua đều không cộng cọc.

Ví dụ 10 đường BB Basic: sổ cọc riêng gốc 5.000, giảm 25% là 1.250, phải thu 3.750 USD; hóa đơn cước là 2.525,40 USD. Nếu gói có policy advance, thu/phân bổ theo sổ riêng bên dưới; không cộng advance thành phụ phí. Thuế cọc vẫn là giả định cần xác nhận; luồng hiện tại không tính thuế cọc.

Đọc/thu tiền trên hóa đơn cũ sử dụng số tiền đã lưu, không tính lại theo chính sách mới. Những bill này có thể còn `depositAmount` hoặc giảm cước lịch sử; nhãn hiển thị là `Recorded Discount` và `Deposit included in this invoice`. Backfill chỉ ghi tiền cọc đã thu khi có chứng từ thanh toán đầy đủ khớp một bill; các trường hợp còn lại cần đối soát. `refundStatus`/`refundAmount` của tài khoản là thông tin tương thích suy ra từ sổ cọc; `NeedsReconciliation` có số có thể hoàn bằng 0. Sau hoàn hết, `refundAmount` hiển thị tổng đã hoàn; khi còn chờ hoàn nó hiển thị số dư còn có thể hoàn.

Luồng diễn tập và kiểm thử: [Thu và hoàn tiền đặt cọc](deposit-flow.md).

Các POST thanh toán cước trực tiếp hỗ trợ gửi kèm body JSON hoặc body trống (mặc định lấy toàn bộ số dư còn nợ). Trạng thái hóa đơn chuyển từ `NotBilled → Unpaid / PartiallyPaid → Paid` (hoặc `RolledOver` khi phát hành kỳ mới). Ngoài `"CityOffice"` và `"RetailOutlet"`, thanh toán trực tuyến từ Customer Portal (`POST /customer/billing/{accountId}/payments`) ghi nhận `PaymentTransaction.Channel = "CustomerPortal"`; phân bổ advance dùng `"Advance"`.

### Sổ advance và phân bổ thanh toán

Đề không cung cấp mức advance gốc. Chính sách nhóm: Admin cấu hình `advancePerConnection` nullable trên payload tạo/sửa Plan; GET plans và public/plans trả cùng trường. Null/bỏ qua = chưa có policy, 0 = không yêu cầu, số dương = mức tùy chọn mỗi đường trước bulk (tối đa 999.999,99 USD, hai chữ số thập phân). Khi PUT cần gửi lại policy muốn giữ. Seed để null; xác nhận Request chốt snapshot trên Order, không hồi tố theo thay đổi gói.

| Method và đường dẫn | Quyền | Request và kết quả |
| --- | --- | --- |
| `GET /advances?q=...` | Staff (`Admin`, `Retail`, `Technical`, `TechLead`, `Billing`) | Tối đa 100 sổ gần nhất; tìm Order/Account/tên/điện thoại; snapshot báo giá, thực nhận, đã phân bổ, đã hoàn, số dư, bill mở và lịch sử |
| `GET /advances/{code}` | Staff (`Admin`, `Retail`, `Technical`, `TechLead`, `Billing`) | Chi tiết sổ theo Order ID, Account có thể null |
| `POST /advances/{code}/collections` | Retail, Billing | `{ amount, operationId, method, reference, note }`. Nhận thực tế sau Feasible hoặc Connected, trước đóng; không vượt báo giá còn chưa thu. Không bắt buộc để kích hoạt; có thể thu phần còn lại sau kích hoạt |
| `POST /advances/{code}/allocations` | Billing | `{ invoiceId, amount, operationId, reference, note }`. Chọn bill Unpaid/PartiallyPaid của chính Account; số tiền không vượt credit thực còn và Due. Ghi payment Channel Advance cùng giao dịch ledger, cập nhật Paid/Due/status; giữ nguyên phí, thuế và total |
| `POST /advances/{code}/refunds` | Billing | Payload giống collections. Hoàn tối đa số dư thực chưa dùng sau Cancelled/NotFeasible/PermanentlyInactive; không hoàn phần đã phân bổ, không tự trừ nợ hoặc sửa cọc |
| `GET /customer/advances` | Customer | Chỉ sổ của khách đang đăng nhập, không nhận customerId; khách chỉ đọc, không được gọi giao dịch nhân viên |

Thu/hoàn dùng `Cash | BankTransfer | Cheque`; allocation ghi phương thức `AdvanceCredit`. Tất cả POST sổ advance bắt buộc amount dương hai chữ số thập phân, operationId, reference và note; quy tắc ID/chứng từ giống sổ cọc. Cùng ID/cùng nội dung/cùng actor trả sổ mới nhất mà không thêm payment hoặc tiền; khác nội dung trả 409. Không có API khách tự nạp advance hoặc tự xác nhận đã trả tiền.

`AdvanceView` gồm `orderId`, `accountId`, `customerName`, `orderStatus`, `connectionStatus`, `perConnectionAmount`, `grossAmount`, `discountPercent`, `quotedAmount`, `receivedAmount`, `allocatedAmount`, `refundedAmount`, `availableAmount`, `remainingToCollect`, `refundableAmount`, `status`, `origin`, `openInvoices`, `transactions`. `availableAmount = receivedAmount - allocatedAmount - refundedAmount`; refundable chỉ mở sau đóng, remainingToCollect bằng 0 khi đóng. `openInvoices` có id/number/totalAmount/dueAmount/status; transaction lưu actor, shop, UTC, reference/note/method, số dư sau giao dịch và invoiceId/paymentId nếu là allocation.

Trạng thái: `NotConfigured`, `NotRequired`, `Waived`, `Uncollected`, `PartiallyCollected`, `Available`, `FullyAllocated`, `RefundPending`, `Refunded`, `Closed`. Miễn 100% tạo quote 0 và credit 0, không miễn rental. Không tự dùng credit khi lập bill; nếu chuyển kỳ chỉ kết chuyển Due còn lại, không dùng lại payment Advance của bill cũ. Bill RolledOver/Paid hoặc vượt số dư trả 409; bill khác Account trả 404.

Save nguyên tử và concurrency kiểm tra version sổ, trạng thái Order/Connection, Invoice.Status/PaidAt/PaidAmount/DueAmount. Allocation cạnh tranh refund/payment trực tiếp/chuyển kỳ không thể làm mất tiền hoặc thêm payment khi ledger không commit. Legacy chỉ tạo sổ policy null, các tổng 0; không tự chuyển cọc hoặc payment bill thành advance. [Luồng và 14 bước test](advance-flow.md).

## Vòng Đời Kết Nối & Tìm Kiếm Nâng Cao 5 Tiêu Chí (Group 3)

| Method và đường dẫn | Quyền | Request và response |
| --- | --- | --- |
| `GET /connections?q=...&code=...&customerName=...&serviceType=...&phone=...&fromDate=...&toDate=...&status=...&cityCode=...&overdueOnly=...&page=...&pageSize=...` | Retail, Technical, TechLead, Admin | Danh sách kết nối có phân trang server (`X-Total-Count`, `X-Page`, `X-Page-Size`, mặc định `page=1`, `pageSize=100`, tối đa `500`), kèm trạng thái vòng đời (`Active`, `TemporarilyInactive`, `PermanentlyInactive`), `isOverdue`/`overdueAmount`, thông tin hoàn cọc và tìm kiếm kết hợp 5 tiêu chí (`q` tìm theo Order ID, Account ID, tên khách, SĐT, mã vùng, tên gói hoặc lý do tạm ngừng; `serviceType` hỗ trợ `D/B/T` hoặc tên dịch vụ; `fromDate`/`toDate` chuẩn UTC nửa mở `[fromUtc, toExclusiveUtc)`). |
| `GET /connections/{accountId}` | Retail, Technical, TechLead, Admin | Chi tiết kết nối theo 16 ký tự Account ID, bao gồm lịch sử trạng thái, gói cước, thiết bị cấp phát và thông tin hoàn cọc. |
| `POST /technical/connections/{accountId}/suspend` | Technical, TechLead | `{ reason }` → 200 Connection. Chuyển trạng thái từ `Active` sang `TemporarilyInactive`. |
| `POST /technical/connections/{accountId}/reactivate` | Technical, TechLead | Body trống → 200 Connection. Khôi phục kết nối từ `TemporarilyInactive` về `Active`. |
| `POST /technical/connections/{accountId}/terminate` | Technical, TechLead | `{ note }` → PermanentlyInactive; số dư cọc thực giữ trở thành có thể hoàn nếu đã đối soát. Không giải ngân và không tự trừ nợ/phí hỏng; Billing hoàn qua sổ cọc. |
| `GET /orders/search?code=...&customerName=...&serviceType=...&phone=...&fromDate=...&toDate=...&status=...` | Retail, Technical, TechLead, Admin | Tìm kiếm đơn hàng nâng cao kết hợp 5 tiêu chí (Mã Order ID/Account ID, Tên khách hàng, Loại dịch vụ `D/B/T` hoặc tên dịch vụ, Khoảng ngày UTC `fromDate`–`toDate`, Số điện thoại), hỗ trợ phân trang server (`X-Total-Count`, `X-Page`, `X-Page-Size`). |

## Hồ Sơ Chứng Từ Khách Hàng, Đổi Gói Cước & Hỏi Đáp / FAQ Động (Group 4)

### Lưu Trữ Hồ Sơ Chứng Từ Khách Hàng (Customer Documents)

| Method và đường dẫn | Quyền | Request và response |
| --- | --- | --- |
| `GET /documents?year=...&cityCode=...&customerId=...&documentType=...` | Retail, Admin | Danh sách chứng từ lưu trữ được lập chỉ mục theo Năm (`year`), Khu vực (`cityCode`), Khách hàng và Loại chứng từ (`AddressProof`, `RegistrationForm`, `PaymentReceipt`, `Other`). |
| `POST /documents` | Retail, Admin | Hỗ trợ `multipart/form-data` (`file`, `customerId`, `documentType`, `title`, `year`, `cityCode`) lưu tệp vật lý trên đĩa cục bộ hoặc JSON `{ customerId, documentType, title, filePathOrUrl, year, cityCode }` (`filePathOrUrl` bắt buộc là URL `http(s)://` hợp lệ hoặc đường dẫn tương đối an toàn có đuôi tệp thuộc danh sách cho phép) → 201 CustomerDocument. |
| `GET /documents/{id}/download?inline=...` | Staff (`Admin`, `Retail`, `Technical`, `TechLead`, `Billing`) | Tải xuống hoặc xem trực tiếp (`inline=true`) tệp chứng từ vật lý đã lưu trữ. |

### Yêu Cầu Đổi Gói Cước (Plan Change Requests)

| Method và đường dẫn | Quyền | Request và response |
| --- | --- | --- |
| `GET /plan-changes?status=...&connectionId=...` | Retail, Technical, TechLead, Admin | Danh sách yêu cầu đổi gói cước (`Pending`, `Approved`, `Rejected`), kèm `requestedById` (bao gồm cả yêu cầu do khách hàng gửi từ `/customer/plan-changes` với `requestedById` là `Employee.Id` của tài khoản `Customer`). |
| `POST /plan-changes` | Retail, Admin | `{ connectionId, targetPlanId, note }` → 201 PlanChangeRequest (kèm `requestedById`). Chỉ cho phép kết nối đang `Active` đổi sang gói mới cùng loại dịch vụ (`D/B/T`, trả 400 nếu khác loại) và chặn trùng yêu cầu `Pending` (409). |
| `POST /plan-changes/{id}/approve` | Admin, Technical, TechLead | Body trống → 200 PlanChangeRequest. Kiểm tra lại kết nối vẫn `Active` (409), gói đích vẫn `Active` (409) và cùng loại dịch vụ (400), sau đó cập nhật gói cước hiệu lực của thuê bao. |
| `POST /plan-changes/{id}/reject` | Admin, Technical, TechLead | Body tùy chọn `{ note }` → 200 PlanChangeRequest. Từ chối yêu cầu đổi gói cước. |

### Hỏi Đáp Khách Hàng & Danh Mục FAQ Động (Customer Queries & FAQ)

| Method và đường dẫn | Quyền | Request và response |
| --- | --- | --- |
| `GET /queries?status=...&category=...&customerId=...` | Retail, Admin | Danh sách câu hỏi/thắc mắc của khách hàng (`Open`, `Answered`, `Closed`) theo danh mục (`Billing`, `Technical`, `Plan`, `General`), kèm `createdById`, `closedAt`, `closedById` (bao gồm cả câu hỏi do khách hàng gửi từ `/customer/queries` với `createdById` là `Employee.Id` của tài khoản `Customer`). |
| `POST /queries` | Retail, Admin | `{ customerId, subject, category, question }` → 201 CustomerQuery (lưu `createdById`). |
| `POST /queries/{id}/answer` | Retail, Admin | `{ answer, isFaq }` → 200 CustomerQuery. Trả lời thắc mắc và tùy chọn xuất bản lên danh mục FAQ động (`isFaq: true`). |
| `POST /queries/{id}/close` | Retail, Admin | Body trống → 200 CustomerQuery. Đóng yêu cầu hỗ trợ và ghi nhận `closedById`, `closedAt`. |
| `GET /faq?category=...` | Công khai / Đã đăng nhập (bao gồm `Customer`) | Danh sách các câu hỏi thường gặp (FAQ) đã được trả lời và gắn cờ `isFaq = true`. |

## Cổng Thông Tin Khách Hàng (Customer Portal — Role = `Customer`)

Nhóm route `/customer/*` yêu cầu phiên đã đăng nhập với vai trò `Customer` (`Roles.Customer`, nhân viên `Roles.Staff` nhận `403`). Mọi request đều đi qua kiểm tra cơ sở dữ liệu trực tiếp (`RequireCustomerActorAsync`):

- Thiếu phiên hợp lệ, không phải vai trò `Customer` hoặc chưa liên kết `CustomerId` → `401 Unauthorized`.
- Tài khoản đăng nhập bị vô hiệu hóa (`Employee.Active == false`) → `403 Forbidden` ProblemDetails (`"Customer login is deactivated."`) cho **cả GET (đọc) lẫn PUT/POST (ghi)**.
- Hồ sơ khách hàng bị tạm ngưng (`Customer.Status == "SUSPENDED"`) → **`200 OK` cho các lệnh `GET`** (trả về `status: "SUSPENDED"` trong `CustomerProfileView`) và **`403 Forbidden` ProblemDetails (`"Customer account is suspended."`) cho mọi lệnh `PUT`/`POST`**.
- Cô lập dữ liệu theo chủ sở hữu (IDOR protection): truy cập `orderCode`, `connectionId`, `accountId` hoặc `invoiceId` không thuộc khách hàng hiện tại trả **`404 Not Found`**.
- Mọi request `PUT`/`POST` bắt buộc kèm header `X-CSRF-Token` hợp lệ (`400` nếu thiếu/sai).

| Method và đường dẫn | Quyền | Request, validation và response |
| --- | --- | --- |
| `GET /customer/profile` | Customer | `200 CustomerProfileView` (`{ id, code, name, phone, address, cityCode, taxId, email, contactPerson, customerType, status, username, active }`). `401`, `403` nếu `!employee.Active`. |
| `PUT /customer/profile` | Customer | `{ name, phone, address, cityCode, email?, contactPerson?, taxId? }` (`name` ≤ 120 không rỗng, `phone` `^\+?[0-9]{7,15}$`, `address` ≤ 240 không rỗng, `cityCode` `^[0-9]{3}$` tồn tại, `email` ≤ 160, `contactPerson` ≤ 120, `taxId` ≤ 32). Giữ nguyên `status` và **chỉ đọc `customerType`** (backend luôn giữ nguyên `customer.CustomerType` hiện có, bỏ qua nếu payload gửi kèm để chặn khách tự đổi loại nhằm né kiểm tra trùng SĐT), kiểm tra không trùng SĐT với khách hàng `Individual` khác (`409` nếu trùng khi hồ sơ là `Individual`), đồng bộ `employee.DisplayName` (cắt tối đa 100 ký tự) → `200 CustomerProfileView` (`400`, `401`, `403`, `409`). |
| `POST /customer/password` | Customer | `{ currentPassword, newPassword }` (`newPassword` `12..128` ký tự không toàn khoảng trắng, bắt buộc khác `currentPassword`, xác thực `currentPassword` hiện tại) → `204 No Content`. Áp dụng giới hạn tần suất `"password-change"` (`20` req/phút/actor → `429`), đánh dấu `Employee.PasswordChangedByUser = true` (từ thời điểm này Retail không còn được reset mật khẩu tạm của khách; chỉ Admin mới có thể reset), xoay vòng `SecurityStamp` (thu hồi cookie `Nexus.Session` ở các phiên khác với `401` đồng thời cấp lại cookie mới cho phiên gọi hiện tại), ngắt luồng SSE đang mở và xóa toàn bộ FCM device token của tài khoản. Trả `400` nếu sai mật khẩu hiện tại, trùng mật khẩu cũ, toàn khoảng trắng hoặc ngoài `12..128` ký tự; `401` nếu chưa đăng nhập/cookie lỗi thời; `403` nếu hồ sơ đang `SUSPENDED` hoặc tài khoản bị vô hiệu hóa; `429` nếu vượt giới hạn tần suất. |
| `GET /customer/orders` | Customer | `200 OrderView[]` tối đa 100 đơn hàng của khách hàng hiện tại. `401`, `403` nếu `!employee.Active`. |
| `GET /customer/orders/{code}` | Customer | `200 OrderDetailView` (`{ order, history, feedback, planId, planName, snapshotPrice }`). `401`, `403` nếu `!employee.Active`, `404` nếu mã không hợp lệ hoặc đơn thuộc khách khác. |
| `POST /customer/orders/{code}/feedback` | Customer | `{ rating, comment }` (`rating` `1..5`, `comment` bắt buộc không rỗng ≤ 600) → `201 CreatedFeedback` (`{ id, rating, comment, createdAt }`). Trả `400` nếu dữ liệu không hợp lệ/comment rỗng, `404` nếu không tìm thấy/thuộc khách khác, `409` nếu đơn chưa `Connected` hoặc đã có phản hồi trước đó. |
| `GET /customer/connections` | Customer | `200 ConnectionLifecycleView[]` tối đa 100 kết nối của khách hàng hiện tại. `401`, `403` nếu `!employee.Active`. |
| `GET /customer/billing` | Customer | `200 BillingView[]` cho các đơn `Connected` của khách hàng hiện tại, gồm chi tiết thuế/chiết khấu/đặt cọc, danh sách `invoices[]`, `payments[]`, `connectionStatus`, `refundStatus`, `refundAmount`, `refundedAt`. `401`, `403` nếu `!employee.Active`. |
| `GET /customer/billing/paypal-config` | Customer | `200 PayPalConfigView` (`{ enabled, clientId, environment, currency }`). Trả cấu hình PayPal Sandbox công khai (`clientId` khi `PayPal:Enabled=true`, không bao giờ trả `clientSecret`). `401`, `403` nếu `!employee.Active`. |
| `POST /customer/billing/{accountId}/paypal/orders` | Customer | Body tùy chọn `{ invoiceId?, amount?, note? }` → `201 PayPalCreatedOrderView` (`{ payPalOrderId, accountId, invoiceId, invoiceNumber, amount, currency, status }`). Tạo PayPal Orders v2 (`intent = CAPTURE`, `USD`) và lưu bản ghi `PayPalCheckoutOrders` (`Status = Created`). Chặn IDOR (`404`), `SUSPENDED`/`Active=false` (`403`), hóa đơn không mở/vượt dư nợ (`409`). |
| `POST /customer/billing/{accountId}/paypal/orders/{payPalOrderId}/capture` | Customer | Body trống *(yêu cầu `X-CSRF-Token`)* → `200 BillingView`. Kiểm tra lại hóa đơn mở & `amount <= dueAmount` **trước** khi gọi PayPal Capture (tránh trừ tiền khi hóa đơn đã đổi trạng thái), xác minh `COMPLETED` + `USD`, ghi nhận thanh toán `Channel = CustomerPortal`, `Method = PayPal`, `Reference = captureId`, `OperationId = paypal-{payPalOrderId}` (idempotent). Nếu PayPal đã capture nhưng ghi DB gặp xung đột đồng thời, lưu `Status = ReconciliationRequired` + `CaptureId` và thông báo `Billing`. |
| `POST /customer/billing/{accountId}/paypal/orders/{payPalOrderId}/cancel` | Customer | Body trống *(yêu cầu `X-CSRF-Token`)* → `204 No Content`. Đánh dấu `PayPalCheckoutOrders.Status = Cancelled` khi khách hủy popup PayPal (`404` nếu không thuộc chủ phiên, `409` nếu đã capture). |
| `POST /customer/billing/{accountId}/payments` | Customer | Body `{ operationId, invoiceId?, amount?, note? }` → 201 BillingView, kênh CustomerPortal. **Bị chặn với `409 Conflict` khi `PayPal:Enabled=true`** (bắt buộc thanh toán qua PayPal Sandbox); chỉ hoạt động khi `PayPal:Enabled=false` cho kiểm thử offline. Bỏ amount để trả hết dư nợ; vượt dư nợ trả 409. Chỉ account của chủ phiên, truy cập chéo trả 404. Quy tắc chống retry giống Billing, kể cả replay sau rollover. Thiếu operationId trả 400; khoản thu mới vào bill Paid/RolledOver hoặc không phải bill hiện tại trả 409. |
| `GET /customer/plan-changes` | Customer | `200 PlanChangeRequestView[]` tối đa 100 yêu cầu đổi gói của khách hàng hiện tại. `401`, `403` nếu `!employee.Active`. |
| `POST /customer/plan-changes` | Customer | `{ connectionId, targetPlanId, note? }` (`note` ≤ 500). Kiểm tra kết nối thuộc khách hàng (`404` nếu không), ủy quyền `OperationsService.SubmitPlanChangeAsync` với `requestedById = employee.Id` (kết nối phải `Active` → `409`, gói đích phải tồn tại `404` và `active = true` → `400`, cùng loại dịch vụ `D/B/T` → `400`, khác gói hiện tại → `400`, không trùng yêu cầu `Pending` → `409`) → `201 PlanChangeRequestView`. |
| `GET /customer/queries` | Customer | `200 CustomerQueryView[]` tối đa 100 câu hỏi hỗ trợ của khách hàng hiện tại. `401`, `403` nếu `!employee.Active`. |
| `POST /customer/queries` | Customer | `{ subject, category, question }` (`subject` ≤ 200 không rỗng, `category` thuộc `Billing \| Technical \| Plan \| General`, `question` ≤ 1000 không rỗng). Ủy quyền `OperationsService.CreateQueryAsync` gắn `customerId` của phiên và `createdById = employee.Id` → `201 CustomerQueryView` (`400`, `401`, `403`). |

```text
CustomerProfileView      { id, code, name, phone, address, cityCode, taxId, email,
                           contactPerson, customerType, status, username, active }
```

Các endpoint `/customer/*` tái sử dụng trực tiếp các DTO chuẩn của hệ thống (`OrderView`, `OrderDetailView`, `CreatedFeedback`, `ConnectionLifecycleView`, `BillingView` kèm `invoices[]`/`payments[]`, `PlanChangeRequestView`, `CustomerQueryView`). Các route cũ `/customer/requests` và `/public/track/*` đã bị gỡ bỏ (`404`).

## Public Catalog & Health

| Method và đường dẫn | Quyền | Request và response |
| --- | --- | --- |
| `GET /healthz` *(root, không có tiền tố `/api`)* | Công khai | Kiểm tra tình trạng tiến trình API phục vụ Docker healthcheck → `200 { status: "ok" }`. |
| `GET /public/plans` | Công khai | Danh sách `PlanView[]` các gói cước đang hoạt động (`active = true`) phục vụ trang chủ công khai. |
| `GET /public/cities` | Công khai | Danh sách `{ code, name }` các thành phố/mã vùng 3 chữ số đang phục vụ. |
| `GET /public/equipment` | Công khai | Danh sách thiết bị Modem/Router đang hoạt động (`active = true`) trả `{ id, name, description, replacementPrice, inStock }` — chỉ trả cờ boolean `inStock` (`QuantityInStock - Committed > 0`, sắp thiết bị còn hàng lên trước, không lộ số lượng tồn kho nội bộ). |

Khách hàng theo dõi tiến độ đơn hàng 8 bước và trạng thái thuê bao trực tiếp trong tài khoản đăng nhập của mình qua `/customer/orders`, `/customer/orders/{code}/workflow` và `/customer/connections`.

## Phân quyền tổng hợp, Tài khoản Demo & Mã lỗi

- **Phân tách vai trò (`Roles.Staff` vs `Roles.Customer`):**
  - `Roles.Staff` (`Admin`, `Retail`, `Technical`, `TechLead`, `Billing`): được truy cập các route nghiệp vụ nội bộ theo từng phòng ban (bao gồm `GET /retail-shops`), nhưng nhận `403` trên `/customer/*`. `TechLead` là cấp thẩm định kỹ thuật sau khảo sát và nghiệm thu/kích hoạt thuộc Phòng Kỹ thuật.
  - `Roles.Customer` (`Customer`): được truy cập `/session`, `/logout`, `/cities`, `/plans` (chỉ gói `active = true`), `/faq`, `/public/*` và toàn bộ `/customer/*`; bị chặn với `403 Forbidden` trên mọi route nhân viên (kể cả `GET /retail-shops`).
- **Tài khoản Demo mặc định (`--demo`, mật khẩu `Nexus-Demo-2026!`):** 5 tài khoản nhân viên (`admin.demo`, `retail.demo`, `technical.demo`, `techlead.demo`, `billing.demo`) và 1 tài khoản khách hàng (`customer.demo`, `role = "Customer"`, liên kết `CUS-000001` — `Trần Minh B`, `status = "ACTIVE"`).
- **Tổng hợp mã lỗi HTTP:**
  - `400`: Dữ liệu đầu vào không hợp lệ (bao gồm `POST /customer/password` sai mật khẩu hiện tại, trùng mật khẩu cũ, toàn khoảng trắng hoặc ngoài `12..128` ký tự), `username` trùng mẫu đặt trước `^cus-[0-9]+$`, thiếu/sai `X-CSRF-Token`, hoặc vi phạm bất biến `Customer` trên `PUT /employees/{id}`.
  - `401`: Chưa đăng nhập, sai thông tin đăng nhập, tài khoản nhân viên bị vô hiệu hóa (`active = false`), hoặc cookie `Nexus.Session` có `SecurityStamp` lỗi thời sau khi đổi/reset mật khẩu hay thay đổi quyền/trạng thái.
  - `403`: Sai vai trò (`Customer` gọi route nhân viên hoặc nhân viên gọi `/customer/*`), **Retail** gọi `POST /customers/{id}/portal-login/reset-password` sau khi khách hàng đã tự đổi mật khẩu (`PasswordChangedByUser = true`), hoặc ProblemDetails khi tài khoản `Customer` bị vô hiệu hóa (`"Customer login is deactivated."`) / hồ sơ `Customer` bị tạm ngưng (`"Customer account is suspended."`).
  - `404`: Không tìm thấy bản ghi, hoặc truy cập chéo tài nguyên của khách hàng khác trên `/customer/*` (IDOR).
  - `409`: Xung đột trạng thái/bước xử lý, trùng dữ liệu (`username`, SĐT khách hàng `Individual`, phản hồi đơn hàng thứ 2 trên `/customer/orders/{code}/feedback`), hết tồn kho khả dụng khi chọn router (`POST /requests`, `POST /orders`, `POST /requests/{id}/confirm`), xóa/vô hiệu hóa thiết bị đang có đơn/yêu cầu chưa kích hoạt tham chiếu (`DELETE /products/{id}`, `PUT /products/{id}` với `active = false`), xóa `ServiceRequest` đã xác nhận (`DELETE /requests/{id}`), thanh toán hóa đơn `RolledOver`/không phải kỳ mới nhất, tự vô hiệu hóa hoặc hạ quyền `Admin` cuối cùng, hay xung đột cập nhật đồng thời (bao gồm cạnh tranh `SecurityStamp` trên `Employee`).
  - `429`: Vượt giới hạn tần suất riêng theo từng nhóm: `"login"` (`12` yêu cầu/phút/IP trên `POST /login`) hoặc `"password-change"` (`20` yêu cầu/phút/actor trên `POST /customer/password`).

## Bổ sung Review 2 (Snapshot, DueDate, Đảo Payment, Phân trang Server & Kho vận)

| Method và đường dẫn | Quyền | Request và response |
| --- | --- | --- |
| `POST /billing/payments/{paymentId}/reverse` | Admin, Billing | `{ reason }` (bắt buộc ≤ 250) → `200 BillingView`. Đánh dấu `ReversedAt`/`ReversedById`/`ReversalReason` trên giao dịch gốc (không xóa), cập nhật lại `PaidAmount`/`DueAmount`/`Status` của hóa đơn hiện tại. Từ chối `409` nếu đã đảo, hóa đơn `RolledOver`, hoặc kênh `Advance`/`LegacyBilling`. |
| `GET /technical/stock-movements` | Technical, TechLead, Admin | `?productId=&movementType=&page=&pageSize=` → `200 StockMovementView[]` kèm header `X-Total-Count`, `X-Page`, `X-Page-Size`. Sổ biến động kho bất biến (`Receipt`, `Issue`, `Return`, `ReplaceOut`). |
| `GET /technical/assignments` | Technical, TechLead, Admin | `?accountId=&status=` → `200 EquipmentAssignmentView[]`. Danh sách thiết bị đã cấp phát theo `Connection` kèm `serialNumber`. |
| `POST /technical/assignments/{id}/return` | Technical, TechLead | `{ restock?, note? }` → `200 EquipmentAssignmentView`. Thu hồi thiết bị (`Returned`), nếu `restock = true` tự cộng lại kho và ghi `StockMovement` (`Return`). |
| `POST /technical/assignments/{id}/replace` | Technical, TechLead | `{ newProductId, newSerialNumber?, replacementFee?, restockOld?, note? }` → `200 EquipmentAssignmentView`. Đánh dấu bản ghi cũ `Replaced`, chống trùng `newSerialNumber` đang hoạt động (`409`), trừ kho thiết bị mới, ghi `StockMovement` (`ReplaceOut`), và nếu `replacementFee > 0` tự tạo `EquipmentIncident` chưa quyết toán để cộng vào kỳ bill kế tiếp. |

- **Phân trang phía server:** Các endpoint `GET /customers`, `GET /orders`, `GET /orders/search`, `GET /connections`, `GET /billing/accounts`, `GET /retail/billing/accounts`, `GET /technical/stock-movements` hỗ trợ `?page=1&pageSize=...` (tối đa `500`) và trả kèm HTTP headers `X-Total-Count`, `X-Page`, `X-Page-Size`.
- **Plan Snapshot & DueDate:** `ServiceRequest` lưu cố định `SnapshotValidityMonths`, `SnapshotLocalCallRate`, `SnapshotStdCallRate`, `SnapshotMobileMsgRate` lúc tạo yêu cầu; `Invoice` bổ sung `DueDate` (mặc định `BillingPeriodEnd + 15 ngày`, hỗ trợ ghi đè tùy chọn qua `CreateInvoiceInput.dueDate`); `PaymentTransaction` bổ sung `Method` (`Cash|BankTransfer|Cheque|Card|Online|Advance|Legacy`) và `Reference`.

## Luồng Xử Lý Đơn 8 Bước (Role `TechLead`), Biên Bản & Nâng Cấp Mức 2

Toàn bộ đơn hàng mới tuân thủ luồng 8 bước bắt buộc:
1. **Retail** tạo đơn lắp đặt nguyên tử qua `POST /orders` (hoặc `POST /requests` + `POST /requests/{id}/confirm`, chọn Modem/Router từ `GET /public/equipment` qua `requestedProductId`) → đơn ở trạng thái `Pending`.
2. **Retail** ghi nhận thanh toán đặt cọc đợt 1 (`InitialDeposit`, hoặc miễn `\$0` cho đơn 51+ kết nối) → `PendingInitialBilling`.
3. **Billing** xác nhận tiền cọc đợt 1 (ghi nguyên tử vào `SecurityDeposits` + `DepositTransactions`) → `SurveyPending` (hoặc từ chối trả về `Pending`).
4. **Technical** khảo sát hiện trường và nộp **Biên bản khảo sát** (`SurveyReport` + danh mục vật tư + tệp đính kèm tùy chọn gửi qua `multipart/form-data`, tự lưu vào `CustomerDocuments`) → `SurveySubmitted`.
5. **TechLead** thẩm định kỹ thuật Biên bản khảo sát (giao diện không chỉnh đơn giá; chốt các khoản phí đã khai báo + thuế dịch vụ 12.24% → `PendingFinalBilling`, hoặc `RejectedForResurvey` trả khảo sát lại `SurveyPending`, hoặc kết luận `NotFeasible` mở hoàn cọc đợt 1).
6. **Retail / Billing** ghi nhận thanh toán phí phát sinh đợt 2 (`InstallationAdjustment`) và **Billing** xác nhận (hoặc xác nhận 1 chạm nếu tổng đợt 2 = `\$0`) → `ReadyForInstallation` (hỗ trợ từ chối và hoàn tiền đợt 2 nếu đơn bị hủy/`NotFeasible` trước kích hoạt).
7. **Technical** thi công lắp đặt và nộp **Biên bản lắp đặt & bàn giao** (`InstallationReport` + serial + kết quả đo tín hiệu + vật tư giao khách + tệp đính kèm tùy chọn gửi qua `multipart/form-data`, tự lưu vào `CustomerDocuments`) → `InstallationSubmitted`.
8. **TechLead** nghiệm thu & **Kích hoạt** → `Connected` (cấp Account ID 16 ký tự, trừ tồn kho `Product.QuantityInStock`, ghi `EquipmentAssignment` + `StockMovement`), hoặc `RejectedForRework` trả thi công lại `ReadyForInstallation`.

| Method và đường dẫn | Quyền | Request và response |
| --- | --- | --- |
| `GET /admin/equipment-demand` | Admin, Technical, TechLead | Bảng đối chiếu **Nhu cầu thiết bị trước kích hoạt vs Tồn kho** (`productId`, `productName`, `quantityInStock`, `committedOrdersCount`, `committedQuantity`, `incomingPurchaseOrderQty`, `shortage`, `replacementPrice`) để tạo nhanh Purchase Order bù thiếu hụt. |
| `GET /connections?...&overdueOnly=true&page=...&pageSize=...` | Retail, Technical, TechLead, Admin | Bổ sung `isOverdue`, `overdueAmount`, bộ lọc `overdueOnly=true` nhận diện các thuê bao có hóa đơn quá `DueDate`, và phân trang server (`X-Total-Count`, `X-Page`, `X-Page-Size`). |
| `GET /orders/{code}/workflow` | Staff (`Admin`, `Retail`, `Technical`, `TechLead`, `Billing`) | Trả `OrderWorkflowView` đầy đủ: thông tin đơn, lịch sử sự kiện, tiền cọc, phí phát sinh + thuế 12.24%, danh sách `stagePayments`, `surveyReports` (kèm `materials`), `installationReports` (kèm `materials`). |
| `GET /customer/orders/{code}/workflow` | Customer | Xem tiến trình 8 bước và biên bản khảo sát/lắp đặt của chính đơn hàng thuộc khách hàng đăng nhập (chặn IDOR → `404`). |
| `GET /billing/workflow-confirmations?stage=...&q=...` | Billing | Hàng chờ xác nhận thanh toán đợt 1 (`initial`) và đợt 2 (`final`). |
| `GET /technical/workflow-queue?stage=...&q=...` | Technical, TechLead | Hàng chờ khảo sát (`stage=survey` → `SurveyPending`) và lắp đặt (`stage=installation`\|`install` → `ReadyForInstallation`). |
| `GET /tech-lead/workflow-queue?stage=...&q=...` | TechLead | Hàng chờ duyệt khảo sát (`stage=surveys`\|`survey` → `SurveySubmitted`) và nghiệm thu/kích hoạt (`stage=activations`\|`installation`\|`install` → `InstallationSubmitted`). |
| `POST /orders/{code}/initial-payment` | Retail | Bước 2 (`Stage = InitialDeposit`): `{ amount, operationId, method, reference, note }` → `200 OrderWorkflowView` (`PendingInitialBilling`). Hỗ trợ gửi lại an toàn theo `operationId`. |
| `POST /orders/{code}/initial-payment/confirm` | Billing | Bước 3: `{ note? }` → `200 OrderWorkflowView` (`SurveyPending`), ghi nhận nguyên tử vào sổ cọc `SecurityDeposits`. |
| `POST /orders/{code}/initial-payment/reject` | Billing | `{ reason }` → `200 OrderWorkflowView`, từ chối chứng từ đợt 1 và trả đơn về `Pending`. |
| `POST /orders/{code}/survey-report` | Technical | Bước 4: chấp nhận `application/json` (`{ distanceMeters, distanceOk, serverAvailable, landlineFeasible?, recommendedProductId?, proposedEquipmentFee, proposedInstallationFee, siteNotes?, materials[] }`) **hoặc** `multipart/form-data` (trường `payload` chứa JSON như trên + trường `file` PDF/JPG/PNG/WEBP ≤ 10 MB tự lưu vào `CustomerDocuments` với `DocumentType = SurveyReport` theo `Year` & `CityCode`) → `201 OrderWorkflowView` (`SurveySubmitted`). Nếu đơn đã khóa `RequestedProductId` từ quầy Retail, không được đổi sang thiết bị khác (`400`). |
| `POST /orders/{code}/survey-report/review` | TechLead | Bước 5: `{ decision: "Approved"\|"RejectedForResurvey"\|"NotFeasible", approvedEquipmentFee, approvedInstallationFee, reviewNote?, materials[] }` → `200 OrderWorkflowView`. Giao diện Tech Lead hoạt động ở chế độ thẩm định kỹ thuật không chỉnh giá (giữ nguyên phí từ biên bản khảo sát; API vẫn nhận các trường phí để tương thích ngược). Khi `Approved`: chốt `additionalChargeSubtotal`, cộng thuế 12.24% (`additionalChargeTax`, `additionalChargeTotal`) và chuyển `PendingFinalBilling`. |
| `POST /orders/{code}/final-payment` | Retail, Billing | Bước 6a (`Stage = InstallationAdjustment`): `{ amount, operationId, method, reference, note }` → `200 OrderWorkflowView`. Ghi nhận thanh toán phí phát sinh đợt 2 khớp `additionalChargeTotal`. |
| `POST /orders/{code}/final-payment/confirm` | Billing | Bước 6b: `{ note? }` → `200 OrderWorkflowView` (`ReadyForInstallation`). Cho phép xác nhận trực tiếp khi `additionalChargeTotal == 0`. |
| `POST /orders/{code}/final-payment/reject` | Billing | `{ reason }` → `200 OrderWorkflowView`, từ chối chứng từ đợt 2 và giữ ở `PendingFinalBilling` để nộp lại. |
| `POST /orders/{code}/final-payment/refund` | Billing | `{ amount, operationId, method, reference, note }` → `200 OrderWorkflowView`. Hoàn tiền đợt 2 đã xác nhận chỉ khi đơn ở trạng thái `Cancelled` hoặc `NotFeasible` **trước kích hoạt** (`Connection == null`; trả `409` nếu đã kích hoạt/chấm dứt). |
| `POST /orders/{code}/installation-report` | Technical | Bước 7: chấp nhận `application/json` (`{ assignedProductId?, serialNumber?, equipmentQuantity?, portOrLineCode?, signalTestPassed, measuredSpeedKbps?, signalNote?, customerRepresentative, customerAccepted, handoverNote?, materials[] }`) **hoặc** `multipart/form-data` (trường `payload` chứa JSON như trên + trường `file` PDF/JPG/PNG/WEBP ≤ 10 MB tự lưu vào `CustomerDocuments` với `DocumentType = InstallationReport` theo `Year` & `CityCode`) → `201 OrderWorkflowView` (`InstallationSubmitted`). Nếu đơn đã khóa `RequestedProductId` từ quầy Retail, không được đổi sang thiết bị khác hoặc đổi `equipmentQuantity` khác `connectionCount` (`400`). |
| `POST /orders/{code}/installation-report/review` | TechLead | Bước 8: `{ decision: "Approved"\|"RejectedForRework", reviewNote? }` → `200 OrderWorkflowView`. Khi `Approved`: kích hoạt kết nối (`Connected`, Account ID 16 ký tự), trừ tồn kho, ghi `EquipmentAssignment` + `StockMovement`. |
| `GET /documents/{id}/download?inline=true` | Staff (`Admin`, `Retail`, `Technical`, `TechLead`, `Billing`) | Tải/xem trực tiếp tệp đính kèm biên bản khảo sát/lắp đặt hoặc chứng từ đã lưu trong `CustomerDocuments`. |

## Thông báo theo vai trò & Real-Time SSE (`/notifications`)

| Endpoint | Quyền truy cập | Mô tả & contract |
| --- | --- | --- |
| `GET /notifications?limit=50` | Tất cả 6 vai trò đã đăng nhập (`Admin`, `Retail`, `Technical`, `TechLead`, `Billing`, `Customer`) | Trả `{ items, unreadCount }` (mới nhất trước, `limit` kẹp `1..100`). Cô lập nghiêm ngặt theo vai trò (nhân viên chỉ thấy `TargetCustomerId == null`) và theo chủ sở hữu `Customer` (`TargetCustomerId == customerId`). Mỗi phần tử gồm `{ id, role, title, body, createdAt, isRead, route, orderCode }`. |
| `POST /notifications/{id}/read` | Tất cả 6 vai trò đã đăng nhập *(yêu cầu CSRF)* | Ghi nhận đã đọc riêng cho tài khoản gọi (bảng `RoleNotificationReads`, idempotent) → `204 No Content`. Trả `404` nếu thông báo không tồn tại hoặc nằm ngoài phạm vi role/khách hàng. |
| `POST /notifications/read-all` | Tất cả 6 vai trò đã đăng nhập *(yêu cầu CSRF)* | Đánh dấu toàn bộ thông báo chưa đọc trong phạm vi của tài khoản gọi là đã đọc → `200 { markedCount }`. |
| `GET /notifications/stream` | Tất cả 6 vai trò đã đăng nhập | Kênh **Server-Sent Events** (`text/event-stream; charset=utf-8`, `retry: 5000`, keep-alive `: ping` mỗi 25s). Phát frame `event: notification` kèm JSON `NotificationView` theo thời gian thực. Giới hạn tối đa **8** kết nối đồng thời mỗi tài khoản (tự đóng kết nối cũ nhất khi vượt) và tự ngắt khi đăng xuất, đổi role hoặc bị vô hiệu hóa. |
| `POST /push-tokens` | Tất cả 6 vai trò đã đăng nhập *(yêu cầu CSRF)* | Đăng ký/cập nhật FCM device token cho tài khoản hiện tại: `{ "token": "<string>", "platform"?: "android"\|"ios"\|"web" }` (`token` bắt buộc, trim `20..512` ký tự không chứa khoảng trắng/ký tự điều khiển; `platform` mặc định `"android"`) → `204 No Content` (`400` nếu payload sai, `403` nếu `Customer` bị vô hiệu hóa). Upsert theo `Token` duy nhất (tự chuyển quyền sở hữu `EmployeeId`/`CustomerId` khi đổi tài khoản trên cùng thiết bị để chống rò rỉ push chéo khách hàng), giới hạn tối đa **10** token/tài khoản (tự cắt cũ nhất), gửi đơn tuyến (unicast) qua bảng `UserDeviceTokens` và tự dọn token `Unregistered` / `InvalidArgument` / `SenderIdMismatch`. |
| `POST /push-tokens/unregister` | Tất cả 6 vai trò đã đăng nhập *(yêu cầu CSRF)* | Gỡ FCM device token của tài khoản hiện tại: `{ "token": "<string>" }` (trim, trả `400` nếu rỗng; chỉ xóa bản ghi khớp `Token` và `EmployeeId` gọi, idempotent) → `204 No Content`. App mobile nên gọi trước `POST /logout` để tắt push trên thiết bị vừa đăng xuất mà không ảnh hưởng thiết bị khác; ngoài ra `DELETE /employees/{id}` và `PUT /employees/{id}` (khi vô hiệu hóa hoặc đổi vai trò) tự thu hồi toàn bộ token thiết bị của tài khoản đó. |
