# Nexus Service Marketing System — Frontend

Giao diện người dùng của **Nexus Service Marketing System**, xây dựng bằng **React 19**, **TypeScript**, **Vite 8** và **Astryx Design System** cùng gói theme tùy biến `@nexus/theme-vercel` (`Geist` & `Geist Mono`).

## Cấu trúc thư mục

- `src/pages/HomePage.tsx` — Trang chủ công khai giới thiệu dịch vụ, bảng giá gói cước đang hoạt động, danh mục thiết bị và FAQ động (`/`).
- `src/App.tsx` — Điều hướng chính, màn hình đăng nhập chung (`/login`), hồ sơ tự phục vụ nhân viên (`/profile`) và bố cục `AppShell` + `SideNav` cho 5 cổng phòng ban & cổng khách hàng.
- `src/pages/admin/` — Cổng quản trị gói cước, thiết bị, thành phố, điểm bán, vendor, PO, nhân sự, khách hàng, chứng từ, đổi gói, vòng đời & hỏi đáp (`/admin/*`).
- `src/pages/retail/` — Cổng quầy giao dịch Retail: khách hàng, đơn lắp đặt 1 chạm, kết nối/yêu cầu vòng đời, đổi gói, thu cước tại quầy, tiền cọc & hỗ trợ (`/retail/*`).
- `src/pages/technical/` — Cổng vận hành hiện trường Technical: hàng chờ khảo sát/lắp đặt, kết nối/gửi yêu cầu vòng đời, đổi gói & thiết bị/sự cố (`/technical/*`).
- `src/pages/techlead/` — Cổng thẩm định kỹ thuật Tech Lead: duyệt khảo sát, nghiệm thu/kích hoạt kết nối, vận hành vòng đời & duyệt đổi gói (`/tech-lead/*`).
- `src/pages/billing/` — Cổng Phòng Cước: xác nhận thanh toán đợt 1 & đợt 2, lập hóa đơn, thu cước đủ 100%, đảo giao dịch & quản lý tiền cọc (`/billing/*`).
- `src/pages/customer/` — Cổng Khách Hàng: hồ sơ & đổi mật khẩu, theo dõi đơn hàng 8 bước & đánh giá, hóa đơn & thanh toán **PayPal Sandbox**, hỗ trợ & đổi gói (`/customer/*`).
- `src/services/` — Lớp gọi REST API kết nối trực tiếp tới Backend `.NET 10` kèm tự động đồng bộ Cookie Session & `X-CSRF-Token`.
- `themes/theme-vercel/` — Gói theme nội bộ `@nexus/theme-vercel`.

## Lệnh phát triển

```powershell
# Cài đặt dependencies
npm install

# Chạy dev server tại http://localhost:5173 (proxy /api -> http://127.0.0.1:5168)
npm run dev

# Kiểm tra kiểu TypeScript & đóng gói bản production
npm run build

# Kiểm tra quy tắc mã nguồn với Oxlint
npm run lint

# Kiểm thử dự toán (bulk deposit discount, phí kéo cáp >100m, password & retry)
npm test
```

`PaymentHistory` dùng chung trong drawer Billing/Retail/Customer: đọc toàn bộ `BillingView.payments` từ API, lọc invoice/kênh/từ khóa và phân trang, chỉ tính giao dịch thực lưu (chính sách thu đủ 100% số dư hóa đơn hiện tại). Hiển thị bill gốc, người ghi nhận, điểm bán, UTC và cảnh báo đối soát nếu có. Hướng dẫn: [payment-history-flow.md](../docs/payment-history-flow.md).
