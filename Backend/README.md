# Backend Architecture & Team Task Allocation

Thư mục `Backend/` chứa toàn bộ dịch vụ RESTful API được xây dựng trên nền tảng **NestJS**, **TypeScript** và **Supabase / PostgreSQL**, phục vụ cho cả Client Web và Admin Portal.

* **Cổng mặc định**: `http://localhost:5000/api/v1`
* **Swagger API Documentation**: `http://localhost:5000/api/docs`

---

## 🏛 1. Kiến trúc Modular & Cấu trúc Thư mục

Backend tuân thủ tiêu chuẩn **Modular Architecture** của NestJS, phân tách thành 3 nhóm:
1. **`core/`**: Hạ tầng cốt lõi (kết nối Supabase Service Client, Auth JWT Guard, Phân quyền RBAC qua `@Roles`).
2. **`modules/`**: Các module nghiệp vụ độc lập theo từng Domain.
3. **`jobs/`**: Tác vụ chạy ngầm định kỳ (Background Cron Jobs quét hủy đơn quá hạn, cảnh báo bảo trì ODO và bảo hiểm).

```text
Backend/src/
├── core/
│   ├── supabase/                        # Supabase Service Client (Service Role Key)
│   │   ├── supabase.service.ts
│   │   ├── storage.service.ts           # Cấp link tải lên / xem ảnh cho các module (inject)
│   │   ├── storage.helper.ts            # Hàm xử lý đường dẫn và gọi Storage dùng chung
│   │   └── supabase.module.ts
│   └── auth/                            # Xác thực & Phân quyền RBAC
│       ├── decorators/                  # @Roles(), @CurrentUser()
│       ├── guards/                      # JwtAuthGuard, RolesGuard
│       ├── auth.service.ts              # Xử lý Profile & phân loại Staff / Customer
│       ├── auth.controller.ts           # Endpoint /auth/* (giới hạn lượt gọi theo IP)
│       └── auth.module.ts
│
├── modules/
│   ├── branches/                        # Quản lý chi nhánh & sức chứa bãi xe
│   ├── vehicle-models/                  # Danh mục dòng xe (Vision, Air Blade...) & Bảng giá ngày
│   ├── vehicles/                        # Đội xe vật lý (Biển số xe, ODO, Trạng thái, Bảo hiểm)
│   ├── customers/                       # Quản lý khách hàng, CCCD/GPLX, Chặn nợ xấu
│   ├── staffs/                          # Quản lý nhân viên chi nhánh, phân quyền chức vụ
│   ├── promotions/                      # Mã giảm giá (Voucher % hoặc tiền cố định)
│   ├── rental-agreements/               # 🔥 [CỐT LÕI 1] Đặt xe, thuật toán lịch trống, cọc 15p, gán xe
│   ├── operations/                      # Vận hành thực địa: Check-out giao xe, Check-in nhận xe
│   ├── payments/                        # Dòng tiền (Cọc, Thuê, Hoàn tiền, Cổng thanh toán VNPAY)
│   ├── debts/                           # Công nợ phải thu: Bồi thường hư hại, mất đồ, phạt nguội
│   ├── transfer-orders/                 # 🔥 [CỐT LÕI 2] Điều chuyển xe, CHẶN vượt max_capacity trạm
│   └── reports/                         # Báo cáo doanh thu theo trạm, tỷ lệ lấp đầy & khai thác xe
│
├── jobs/
    └── scheduler/                       # Background Job: Quét 60s tự hủy đơn quá 15 phút chưa cọc
│
├── app.controller.ts
├── app.service.ts
├── app.module.ts                        # Module gốc đăng ký toàn bộ module con
└── main.ts                              # Điểm khởi chạy hệ thống, cấu hình CORS, ValidationPipe, Swagger
```

---

## 👥 2. Bảng Phân Chia Công Việc Chi Tiết Cho 3 Thành Viên

Khối lượng công việc đã được cân đối kỹ lưỡng giữa độ phức tạp thuật toán và số lượng module:

| Thành viên | Trách nhiệm | Danh sách Module & File phân công |
| :--- | :--- | :--- |
| **THUẬN** | **Nghiệp vụ Cốt lõi & Thuật toán phức tạp** *(2 Modules)* | • `modules/rental-agreements/rental-agreements.service.ts`<br>  - `[AGREEMENT-ALGO-01]`: Thuật toán kiểm tra xe trống theo khoảng ngày<br>  - `[AGREEMENT-01]`: Tạo đơn, khóa giữ chỗ 15 phút (`booking_expires_at`)<br>  - `[AGREEMENT-02]`: Gán biển số xe vật lý trước giờ giao<br>  - `[AGREEMENT-03]` -> `[AGREEMENT-04]`: Xác nhận cọc, Hủy đơn<br>• `modules/transfer-orders/transfer-orders.service.ts`<br>  - `[TRANSFER-01]`: Tạo lệnh điều chuyển<br>  - `[TRANSFER-02]`: Duyệt lệnh (**Bắt buộc chặn nếu vượt max_capacity trạm nhận**)<br>  - `[TRANSFER-03]` -> `[TRANSFER-04]`: Ghi nhận ODO xuất bến & nhập bến |
| **TRẠNG** | **Vận hành thực địa, Dòng tiền & Tự động hóa** *(4 Modules)* | • `modules/operations/operations.service.ts`<br>  - `[OPERATIONS-01]`: Check-out (ODO đi, ảnh 4 góc xe, phụ kiện)<br>  - `[OPERATIONS-02]`: Check-in (ODO về, kiểm tra trễ hạn, tính phạt hư hỏng)<br>• `modules/payments/payments.service.ts`<br>  - `[PAYMENT-01]`: Khởi tạo thanh toán (Tiền mặt, Chuyển khoản, VNPAY)<br>  - `[PAYMENT-02]`: Sinh URL VNPAY (mã hóa HMAC-SHA512)<br>  - `[PAYMENT-03]`: Xử lý Webhook / IPN VNPAY Callback<br>• `modules/debts/debts.service.ts`<br>  - `[DEBT-01]` -> `[DEBT-04]`: Quản lý nợ phạt, tự động mở khóa khách khi trả hết nợ<br>• `jobs/scheduler/scheduler.service.ts`<br>  - `[CRON-01]`: Quét 60s tự hủy đơn quá hạn 15 phút chưa cọc |
| **SANG** | **Hạ tầng, Dữ liệu nền & Báo cáo** *(8 Modules)* | • `core/auth/auth.service.ts` & Guards: `[AUTH-01]`, `[AUTH-02]`, `[GUARD-01]`, `[GUARD-02]`<br>• `modules/branches/branches.service.ts`: CRUD + hàm kiểm tra sức chứa `checkBranchCapacity`<br>• `modules/vehicle-models/vehicle-models.service.ts`: Danh mục dòng xe & giá<br>• `modules/vehicles/vehicles.service.ts`: Quản lý biển số xe, ODO, bảo hiểm<br>• `modules/customers/customers.service.ts`: KYC CCCD/GPLX, hàm `checkEligibility`<br>• `modules/staffs/staffs.service.ts`: Nhân viên chi nhánh, phân quyền chức vụ<br>• `modules/promotions/promotions.service.ts`: Tính tiền giảm giá voucher<br>• `modules/reports/reports.service.ts`: Dashboard KPI & Doanh thu theo trạm |

---

## ⚙️ 3. Quy chuẩn Code & Triển khai

> [!NOTE]
> Các service đã được cài đặt đầy đủ, không còn khung rỗng. Lỗi còn lại và người phụ trách nằm ở [docs/ke-hoach-hoan-thien.md](../docs/ke-hoach-hoan-thien.md).

### Nguyên tắc bắt buộc:
1. **Kiểm tra tính hợp lệ dữ liệu (Validation)**:
   * Toàn bộ tham số đầu vào được validate qua DTO (`class-validator`, `class-transformer`).
2. **Ném lỗi chuẩn HTTP Exceptions**:
   * Không tìm thấy bản ghi: `throw new NotFoundException(...)`.
   * Vi phạm điều kiện nghiệp vụ: `throw new BadRequestException(...)`.
   * Trùng lặp hoặc xung đột tài nguyên (quá tải trạm bãi, hết xe): `throw new ConflictException(...)`.
   * Chưa đăng nhập / Sai token: `throw new UnauthorizedException(...)`.
   * Không đủ quyền: `throw new ForbiddenException(...)`.
3. **Thao tác Database qua Supabase Client**:
   * Luôn sử dụng client từ `this.supabaseService.getClient()` để đảm bảo toàn vẹn phân quyền Service Role.

---

## 🚀 4. Hướng dẫn Khởi chạy & Kiểm thử

Tại thư mục gốc dự án:
```bash
# Khởi chạy Backend với chế độ Watch (tự động reload khi code thay đổi)
npm run dev:backend

# Kiểm tra biên dịch TypeScript
npm --prefix Backend run build

# Lint và test (GitHub Actions chạy các lệnh này trên mỗi PR)
npm run lint --workspace=Backend
npm run test --workspace=Backend
```

Sau khi khởi chạy, truy cập tài liệu Swagger tại: **`http://localhost:5000/api/docs`** để kiểm thử các Endpoint trực tiếp.
