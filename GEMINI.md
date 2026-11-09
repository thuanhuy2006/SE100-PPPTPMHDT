# GEMINI.md - SE100 Hệ Thống Quản Lý Dịch Vụ Thuê Xe Máy (Monorepo)

> **Dự án**: SE100 - Thiết Kế Phần Mềm Hướng Đối Tượng (UIT - ĐHQG-HCM)  
> **Mô hình nghiệp vụ**: Dịch vụ cho thuê xe máy kết hợp Cẩm nang du lịch (Hình mẫu thực tế từ **Motogo**)  
> **Kiến trúc kỹ thuật**: Monorepo gồm NestJS RESTful API, Next.js 14 App Router (Client & Admin), Supabase PostgreSQL, và Thư viện Types dùng chung (@shared/types).  
> **Mục tiêu tài liệu**: Tài liệu quy chuẩn kỹ thuật và tiền đề nền tảng cho **AI Coding Agents** (Gemini Code Assist, Google Antigravity,...) thực hiện phân tích, sinh mã, kiểm thử và bảo trì hệ thống.

---

## 🏛 1. Kiến Trúc Hệ Thống & Cấu Trúc Monorepo

### Sơ đồ luồng dữ liệu (Architecture Overview)

```mermaid
graph TD
    subgraph Frontend["Frontend Layer (Next.js 14 App Router)"]
        ClientWeb["Client Web (Port 3000)<br/>Phong cách Clean Tech Minimalist"]
        AdminWeb["Admin Portal (Port 3001)<br/>Modern Enterprise / Stepper Wizard"]
    end

    subgraph Shared["Shared Workspace Layer"]
        OpenAPI["API Contract (OpenAPI 3.0.3)<br/>Shared/api-contract/openapi.yaml"]
        SharedTypes["TypeScript Types (@shared/types)<br/>Shared/types/src/index.ts"]
    end

    subgraph Backend["Backend Layer (NestJS Port 5000)"]
        NestApp["NestJS RESTful API<br/>Swagger Docs: /api/docs"]
        CoreAuth["Core Auth & RBAC Guards"]
        RentalEngine["Rental Engine & 15m Lock"]
        TransferEngine["Transfer Engine & Capacity Guard"]
        CronScheduler["Background Cron Scheduler (60s)"]
    end

    subgraph Database["Database & Identity Layer"]
        SupaDB[("Supabase PostgreSQL<br/>12 Tables, RLS, Triggers")]
        SupaAuth["Supabase Auth (JWT)"]
    end

    ClientWeb -->|Import Types| SharedTypes
    AdminWeb -->|Import Types| SharedTypes
    NestApp -->|Import Types| SharedTypes

    ClientWeb -->|REST API Calls| NestApp
    AdminWeb -->|REST API Calls| NestApp

    NestApp -->|Verify JWT| SupaAuth
    NestApp -->|SQL Queries via Service Role| SupaDB
```

### Cấu trúc thư mục Monorepo

```text
SE100_DichVuThueXe/
├── Frontend/                    # Tầng giao diện người dùng (Next.js 14, React 18, Tailwind CSS)
│   ├── client/                  # Client Web cho khách thuê xe (Port 3000)
│   └── admin/                   # Admin & Branch Portal cho nhân viên trạm (Port 3001)
│
├── Backend/                     # RESTful API Backend (NestJS, TypeScript, Port 5000)
│   ├── src/
│   │   ├── core/                # Kết nối Supabase Service Client, Auth JWT & RBAC Guards
│   │   ├── modules/             # 12 Modules nghiệp vụ độc lập
│   │   └── jobs/                # Background Cron Scheduler (quét 60s tự hủy đơn quá hạn)
│   └── package.json
│
├── Database/                    # Cơ sở dữ liệu (Supabase / PostgreSQL 15)
│   ├── Initial.sql              # Master DDL Schema 12 bảng, Triggers, RLS Policies
│   └── migrations/              # Lịch sử migration bất biến (001_initial_schema.sql, ...)
│
├── Shared/                      # Nguồn Chân Lý Duy Nhất (Single Source of Truth)
│   ├── api-contract/            # Hợp đồng API chuẩn OpenAPI 3.0.3 (openapi.yaml)
│   └── types/                   # Gói thư viện @shared/types (Models, Enums, DTOs)
│
├── .agents/                     # Cấu hình Agents, Security Hooks & Skills
│   ├── hooks.json               # Hook bảo mật (chặn tuyệt đối đọc trộm file .env)
│   ├── scripts/                 # Scripts phụ trợ cho hooks
│   └── skills/                  # Kỹ năng hỗ trợ (Ponytail YAGNI coding assistant)
│
├── .env.example                 # Mẫu khai báo biến môi trường chuẩn
├── package.json                 # Cấu hình Monorepo Workspaces (npm workspaces)
└── pnpm-workspace.yaml          # Tương thích cấu hình pnpm
```

### Thông số cổng & Dịch vụ

| Dịch vụ | Cổng (Port) | Địa chỉ URL | Ghi chú |
| :--- | :--- | :--- | :--- |
| **Backend REST API** | `5000` | `http://localhost:5000/api/v1` | Swagger API Docs tại `http://localhost:5000/api/docs` |
| **Client Web** | `3000` | `http://localhost:3000` | Cổng khách hàng (Đặt xe & Cẩm nang du lịch) |
| **Admin Portal** | `3001` | `http://localhost:3001` | Cổng điều hành trạm & quản trị hệ thống |
| **Supabase PostgreSQL** | Cloud / Local | Cấu hình qua `.env` | Kết nối qua `SupabaseService` (Service Role Key) |

---

## ⚡ 2. Quy Chuẩn Lệnh Thực Thi (Commands)

Tất cả lệnh đều có thể chạy từ **thư mục gốc repository**:

### Cài đặt & Khởi tạo dự án
```bash
# 1. Cài đặt toàn bộ dependencies cho tất cả workspaces
npm install

# 2. Cấu hình biến môi trường từ file mẫu
cp .env.example .env

# 3. BẮT BUỘC: Biên dịch thư viện Types dùng chung trước khi khởi chạy các dịch vụ
npm --prefix Shared/types run build
```

### Chạy môi trường phát triển (Development)
```bash
# Khởi chạy Backend NestJS (chế độ watch, reload khi code đổi)
npm run dev:backend

# Khởi chạy Client Web (Port 3000)
npm run dev:client

# Khởi chạy Admin Portal (Port 3001)
npm run dev:admin

# Khởi chạy đồng thời tất cả dịch vụ (nếu cần)
npm run dev:all
```

### Biên dịch & Kiểm tra kiểu (Build & Typecheck)
```bash
# Build thư viện shared types
npm --prefix Shared/types run build

# Build Backend NestJS
npm --prefix Backend run build

# Build Client Web
npm --prefix Frontend/client run build

# Build Admin Portal
npm --prefix Frontend/admin run build

# Build toàn bộ monorepo
npm run build
```

### Kiểm thử & Đo độ bao phủ mã nguồn (Testing & Coverage)
```bash
# Chạy Unit Tests Backend
npm run test:backend

# Chạy kiểm thử và xuất báo cáo độ bao phủ Code Coverage
npm run test:cov
```

### Kiểm tra cú pháp & Dọn dẹp (Lint & Clean)
```bash
# Lint toàn bộ dự án
npm run lint

# Format & Lint riêng cho Backend
npm --prefix Backend run format
npm --prefix Backend run lint

# Dọn dẹp thư mục build
npm run clean
```

---

## 📦 3. Nguồn Chân Lý Duy Nhất (Single Source of Truth): `@shared/types` & OpenAPI

### ⚠️ Quy tắc nghiêm ngặt: Tuyệt đối không tái định nghĩa Type/DTO
* **Cấm định nghĩa thủ công** lại các Database Entities, Enums, Request DTOs bên trong `Frontend/` hoặc `Backend/`.
* Mọi tầng phải import trực tiếp từ package `@shared/types`:
  ```typescript
  import {
    RentalAgreement,
    CreateBookingDto,
    VehicleStatus,
    TransferOrder,
    BranchCapacityResponse,
  } from '@shared/types';
  ```
* Cả `Frontend/client`, `Frontend/admin`, và `Backend` đều đã cấu hình TypeScript Path Alias `@shared/types`.

### 🔄 Quy trình 4 bước khi thay đổi Schema (Schema Change Workflow)
1. **Cập nhật Types**: Bổ sung/sửa đổi interface, type hoặc enum trong `Shared/types/src/index.ts`.
2. **Build Types**: Chạy `npm --prefix Shared/types run build` để sinh ra JavaScript và file `.d.ts`.
3. **Cập nhật API Contract**: Cập nhật file `Shared/api-contract/openapi.yaml` (OpenAPI 3.0.3, đồng bộ Endpoint/Schema).
4. **Triển khai Code**: Cập nhật logic trong NestJS Services/Controllers và Next.js UI Components.

---

## 🛠 4. Quy Chuẩn Backend (NestJS)

### Cấu trúc hạ tầng
1. **Thao tác Cơ sở dữ liệu (Supabase)**:
   * Luôn truy cập cơ sở dữ liệu qua `this.supabaseService.getClient()`.
   * Client sử dụng `SUPABASE_SERVICE_ROLE_KEY` để thực hiện thao tác server-side và bypass RLS an toàn.
2. **Xác thực DTO đầu vào**:
   * Tất cả Request DTO sử dụng decorators của `class-validator` và `class-transformer`.
   * NestJS `ValidationPipe` được kích hoạt toàn cục với cấu hình `{ whitelist: true, transform: true }`.
3. **Xử lý ngoại lệ chuẩn HTTP (HTTP Exceptions)**:
   * Không tìm thấy bản ghi: `throw new NotFoundException(...)` (404).
   * Dữ liệu đầu vào không hợp lệ hoặc vi phạm điều kiện nghiệp vụ: `throw new BadRequestException(...)` (400).
   * Xung đột tài nguyên (quá tải sức chứa bãi xe, hết xe): `throw new ConflictException(...)` (409).
   * Chưa xác thực / Token không hợp lệ: `throw new UnauthorizedException(...)` (401).
   * Không đủ thẩm quyền RBAC: `throw new ForbiddenException(...)` (403).
4. **Xác thực & Phân quyền (Auth & RBAC)**:
   * Sử dụng decorator `@Roles('ADMIN', 'MANAGER', 'STAFF', 'CUSTOMER')` trên Controller methods.
   * Lấy thông tin người dùng đăng nhập qua decorator `@CurrentUser()`.

---

## 📋 5. Danh Mục Modules Nghiệp Vụ & Quy Tắc Cốt Lõi (Business Domains)

Toàn bộ 12 business modules và cron jobs được phân định theo 3 miền nghiệp vụ chính:

### Miền 1: Đặt Xe Cốt Lõi & Điều Phối Đội Xe (Core Rental & Fleet Balancing)

* **Module `rental-agreements`**:
  * `[AGREEMENT-ALGO-01]` **Thuật toán kiểm tra lịch xe trống theo thời gian thực**: Khách hàng đặt xe theo **dòng xe** (`model_id`), không chọn biển số cụ thể lúc đặt. Thuật toán kiểm tra số lượng xe khả dụng tại trạm nhận trừ đi các đơn thuê đang hoạt động trùng khoảng thời gian `[pickup_at, return_at]`.
  * `[AGREEMENT-01]` **Tạo hợp đồng & Khóa giữ chỗ 15 phút**: Đơn mới tạo có `status = 'PENDING_DEPOSIT'` và `booking_expires_at = now() + 15 phút`. Tiền cọc được tính bằng **30%** tổng giá trị thuê xe.
  * `[AGREEMENT-02]` **Gán biển số xe vật lý**: Nhân viên trạm thực hiện gán xe vật lý (`status = 'AVAILABLE'`) phù hợp với `model_id` trước giờ bàn giao.
  * `[AGREEMENT-03]` & `[AGREEMENT-04]`: Xác nhận đã cọc (`CONFIRMED`) và hủy đơn (`CANCELLED`).

* **Module `transfer-orders`**:
  * `[TRANSFER-01]`: Khởi tạo lệnh điều chuyển xe giữa các chi nhánh để cân bằng đội xe.
  * `[TRANSFER-02]` **Duyệt lệnh & Chặn cứng vượt sức chứa (`max_capacity`)**: Trước khi duyệt lệnh, bắt buộc kiểm tra `checkBranchCapacity(to_branch_id, incoming_count)`. Nếu `current_count + incoming_count > max_capacity`, **bắt buộc ném `ConflictException`**.
  * `[TRANSFER-03]` & `[TRANSFER-04]`: Ghi nhận ODO xuất bến (chuyển xe sang `IN_TRANSIT`) và ODO nhập bến khi đến trạm đích (tự động chuyển trạng thái xe sang `AVAILABLE`).

### Miền 2: Vận Hành Thực Địa, Dòng Tiền & Tự Động Hóa (Field Operations & Finance)

* **Module `operations`**:
  * `[OPERATIONS-01]` **Quy trình Check-out (Bàn giao xe)**: Xác thực hợp đồng ở trạng thái `CONFIRMED`, ghi nhận ODO ban đầu, bắt buộc lưu ảnh chụp 4 góc xe, kiểm tra bàn giao phụ kiện (mũ bảo hiểm, áo mưa, giá đỡ điện thoại). Cập nhật trạng thái xe thành `RENTED`, đơn thành `CHECKED_OUT`.
  * `[OPERATIONS-02]` **Quy trình Check-in (Nhận lại xe)**: Ghi nhận ODO khi trả, tính phụ phí trễ hạn nếu trả muộn, đánh giá tổn hại/mất mát và tính phí phạt phát sinh (`penalty_amount`), chuyển đơn sang `COMPLETED`. Database trigger sẽ tự động dời xe về trạm trả và đặt trạng thái xe thành `CLEANING`.

* **Module `payments`**:
  * `[PAYMENT-01]`: Khởi tạo giao dịch thanh toán (Cọc 30%, Thanh toán nốt tiền thuê, Phụ thu tổn hại, Trả nợ) qua các phương thức `CASH`, `BANK_TRANSFER`, `VNPAY`.
  * `[PAYMENT-02]`: Khởi tạo liên kết thanh toán cổng VNPAY có mã hóa chữ ký bảo mật **HMAC-SHA512**.
  * `[PAYMENT-03]`: Xử lý Webhook / IPN Callback từ VNPAY, kiểm tra tính toàn vẹn của chữ ký checksum và cập nhật trạng thái giao dịch tương ứng.

* **Module `debts`**:
  * `[DEBT-01]` -> `[DEBT-04]` **Quản lý công nợ phải thu**: Ghi nhận nợ khi khách có phát sinh hư hỏng hoặc vi phạm chưa thanh toán. Tự động đánh dấu khách hàng bị hạn chế (`is_restricted = true`) khi có nợ quá hạn; tự động mở khóa khi khách hàng thanh toán hết công nợ.

* **Module `jobs/scheduler`**:
  * `[CRON-01]` **Background Cron Job (Chu kỳ quét 60s)**: Tự động quét toàn bộ hợp đồng có trạng thái `PENDING_DEPOSIT` mà `booking_expires_at < now()`, tự động chuyển trạng thái đơn sang `CANCELLED` để giải phóng lượng xe trống cho khách hàng khác.

### Miền 3: Hạ Tầng Cốt Lõi, Dữ Liệu Nền & Báo Cáo (Master Data & Infrastructure)

* **Module `core/auth`**:
  * `[AUTH-01]`, `[AUTH-02]`: Xác thực Supabase JWT, trích xuất `user_id`, phân định hồ sơ giữa `STAFF` (gắn liền với `branch_id` và chức vụ) và `CUSTOMER`.
  * `[GUARD-01]`, `[GUARD-02]`: Bộ đôi `JwtAuthGuard` và `RolesGuard` đảm bảo phân quyền chặt chẽ theo vai trò (`ADMIN`, `MANAGER`, `STAFF`, `CUSTOMER`).

* **Master Data Modules**:
  * `branches`: Quản lý danh mục trạm thuê xe, địa chỉ, công suất tối đa (`max_capacity`), tỷ lệ khai thác mục tiêu (`target_capacity_rate`).
  * `vehicle-models`: Danh mục dòng xe (Vision, Air Blade, Exciter...) phân theo 4 phân khúc (`SCOOTER`, `SEMI_AUTOMATIC`, `MANUAL_CLUTCH`, `ELECTRIC`), cấu hình đơn giá thuê theo ngày (`daily_rent_price`).
  * `vehicles`: Đội xe vật lý cụ thể (biển số xe, số ODO hiện tại, hạn bảo hiểm TNDS, trạng thái xe).
  * `customers`: Quản lý thông tin định danh KYC khách hàng (CCCD/Passport, bằng lái GPLX), hàm `checkEligibility` kiểm tra quyền được phép thuê xe.
  * `staffs`: Danh sách nhân viên trạm, phân cấp quyền hạn theo từng chi nhánh.
  * `promotions`: Quản lý voucher khuyến mãi (giảm theo % hoặc số tiền cố định, giới hạn giá trị đơn và số lượt dùng).

* **Module `reports`**:
  * `[REPORT-01]`, `[REPORT-02]`: Báo cáo chỉ số KPI tổng quan, thống kê doanh thu theo chi nhánh, tỷ lệ lấp đầy bãi xe và tỷ lệ khai thác đội xe theo thời gian thực.

---

## 🎨 6. Quy Chuẩn Frontend (Next.js 14 App Router)

### Hệ thống thiết kế (Design Systems)

* **Client Web (`Frontend/client/`, Port 3000)**:
  * **Phong cách**: Clean Tech Minimalist (ảnh hưởng thiết kế tối giản, công nghệ từ Apple / Tesla).
  * **Màu sắc chủ đạo**: Nền trắng (`bg-white`) và xám nhạt (`bg-slate-50`), màu thương hiệu Indigo (`text-indigo-600`, `bg-indigo-600`), chữ đậm tương phản cao (`text-slate-900`).
  * **Trải nghiệm chính**: Floating Booking Bar tại Hero Section, Danh mục xe hiển thị giá trọn gói minh bạch, Blog Cẩm nang du lịch phượt tích hợp nút đặt xe trực tiếp, Trang KYC upload ảnh CCCD và GPLX.

* **Admin Portal (`Frontend/admin/`, Port 3001)**:
  * **Phong cách**: Modern Enterprise Dashboard tối ưu hóa thao tác nghiệp vụ tại quầy.
  * **Bố cục**: Sidebar cố định màu tối (`bg-slate-950`), khu vực nội dung sáng sạch sẽ (`bg-slate-100`).
  * **Quy chuẩn mã màu trạng thái (Status Badges)**:
    * 🟢 **Xanh lá (`bg-emerald-100 text-emerald-800`)**: Sẵn sàng (`AVAILABLE`), Hoàn thành (`COMPLETED`).
    * 🟡 **Vàng (`bg-amber-100 text-amber-800`)**: Chờ duyệt (`PENDING`), Chờ cọc (`PENDING_DEPOSIT`), Chờ vệ sinh (`CLEANING`).
    * 🔵 **Xanh dương (`bg-blue-100 text-blue-800`)**: Đang thuê (`RENTED`), Đang chuyển trạm (`IN_TRANSIT`).
    * 🔴 **Đỏ (`bg-rose-100 text-rose-800`)**: Nợ vi phạm (`UNPAID`), Đang bảo dưỡng (`MAINTENANCE`), Bị khóa (`is_restricted`).
  * **Quy trình bàn giao tại quầy**: Bắt buộc sử dụng giao diện **4-Step Stepper Wizard** (1. Tìm hợp đồng $\rightarrow$ 2. Gán xe & ODO $\rightarrow$ 3. Chụp 4 góc ảnh & Phụ kiện $\rightarrow$ 4. Ký biên bản).

### Quy chuẩn đặt tên Route (Route Naming Conventions)
* Sử dụng **kebab-case** cho toàn bộ phân đoạn URL: `/my-rentals`, `/vehicle-models`.
* Dynamic Route Parameters sử dụng ngoặc vuông: `[id]`, `[slug]`.
* Route lồng nhau tuân thủ cấu trúc tài nguyên trước, hành động sau: `/operations/checkout`, `/transfers/create`.

### Giao tiếp API qua `apiClient`
* Mọi tương tác REST API sử dụng wrapper `apiClient<T>(endpoint, options)` tại `src/services/api-client.ts`.
* Tự động đính kèm Supabase JWT Bearer Token khi người dùng đã đăng nhập.
* Địa chỉ gốc API mặc định: `http://localhost:5000/api/v1`.

---

## 🗄 7. Quy Chuẩn Database & Supabase

### 12 Bảng Dữ Liệu Quan Hệ
1. `branches`: Chi nhánh trạm xe, công suất `max_capacity`, tỷ lệ mục tiêu `target_capacity_rate`.
2. `customers`: Khách hàng, liên kết `user_id` với Supabase Auth, số CCCD/GPLX, cờ hạn chế `is_restricted`.
3. `staffs`: Nhân viên trạm (`ADMIN`, `MANAGER`, `STAFF`) gắn với `branch_id`.
4. `vehicle_models`: Dòng xe (`SCOOTER`, `SEMI_AUTOMATIC`, `MANUAL_CLUTCH`, `ELECTRIC`), đơn giá `daily_rent_price`.
5. `vehicles`: Xe vật lý, biển số xe, chỉ số `odometer`, hạn bảo hiểm, trạng thái `VehicleStatus`.
6. `promotions`: Mã voucher giảm giá (% hoặc số tiền cố định), điều kiện đơn tối thiểu.
7. `rental_agreements`: Hợp đồng thuê xe chính, trạm nhận/trả, cọc 30%, hạn cọc `booking_expires_at`.
8. `rental_agreement_items`: Chi tiết xe thuê cụ thể, phụ kiện, ODO nhận/trả, ảnh 4 góc xe, tiền phạt.
9. `receivable_debts`: Khoản nợ bồi thường hư hại, trễ hạn, phạt nguội của khách hàng.
10. `payment_transactions`: Nhật ký giao dịch dòng tiền (Tiền mặt, Chuyển khoản, VNPAY HMAC-SHA512).
11. `transfer_orders`: Lệnh điều phối chuyển xe giữa các chi nhánh (`PENDING` $\rightarrow$ `COMPLETED`).
12. `transfer_order_items`: Chi tiết từng xe trong lệnh điều chuyển kèm ODO xuất/nhập bến.

### Database Triggers Tự Động
* `update_updated_at_column`: Tự động cập nhật `updated_at = CURRENT_TIMESTAMP` trước khi bản ghi bị thay đổi.
* `trg_auto_update_vehicle_location`: Khi `rental_agreements.status` chuyển thành `COMPLETED`, tự động cập nhật `current_branch_id = return_branch_id` và đặt trạng thái xe thành `CLEANING`.
* `trg_auto_update_vehicle_transfer`: Khi `transfer_orders.status` chuyển thành `COMPLETED`, tự động cập nhật vị trí xe sang `to_branch_id` và đưa trạng thái xe về `AVAILABLE`.

### Bảo mật cấp hàng (Row Level Security - RLS)
* **Public Read**: Cho phép xem công khai danh sách chi nhánh hoạt động (`branches`), danh mục xe (`vehicle_models`), xe sẵn sàng (`vehicles`), mã khuyến mãi còn hạn (`promotions`).
* **Customer Isolation**: Khách hàng chỉ truy cập được dữ liệu gắn với `auth.uid() = user_id`.
* **Backend Bypass**: Backend NestJS sử dụng `SUPABASE_SERVICE_ROLE_KEY` để thực hiện toàn bộ nghiệp vụ điều hành hệ thống.

### Quản lý Migration Bất Biến (Immutable Migrations)
* File migration đặt tại `Database/migrations/` theo cú pháp: `[Số thứ tự]_[Tên mô tả].sql`.
* **Tuyệt đối không chỉnh sửa** các file migration đã tồn tại. Mọi thay đổi schema đều phải tạo file migration mới với số thứ tự kế tiếp (`002_*.sql`, `003_*.sql`).

---

## 💡 8. Nguyên Tắc Hoạt Động & Bảo Mật Dành Cho AI Agents

Mọi AI Agent khi làm việc trong repository này bắt buộc phải tuân thủ các nguyên tắc sau:

1. **🔒 BẢO MẬT BIẾN MÔI TRƯỜNG - TUYỆT ĐỐI KHÔNG ĐỌC FILE `.env`**:
   * Hệ thống có cài đặt security hook (`.agents/hooks.json` & `.agents/scripts/prevent-env-read.js`) chủ động chặn mọi hành vi đọc file `.env` hoặc file chứa secrets.
   * Luôn tham chiếu file `.env.example` để biết tên biến môi trường và kiểu dữ liệu cấu hình.
2. **Triết lý YAGNI / Minimalist (Ponytail Principles)**:
   * Viết đoạn mã nhỏ nhất, tinh gọn nhất và sạch nhất để giải quyết triệt để yêu cầu.
   * Tuyệt đối không tạo abstraction dư thừa, helper bao bọc không cần thiết, hoặc viết trước các tính năng giả định trong tương lai.
   * Tái sử dụng tối đa các tiện ích có sẵn và hợp đồng dữ liệu từ `@shared/types`.
3. **TypeScript Chặt Chẽ (Strict TypeScript)**:
   * Tuyệt đối tránh sử dụng kiểu `any` khi đã có kiểu tương ứng trong `@shared/types`.
   * Đảm bảo kiểm tra null an toàn (null-safety) và kiểu dữ liệu chuẩn xác trên NestJS DTOs cũng như Next.js Props.
4. **Bảo toàn Chú thích & Hướng dẫn Kiến trúc**:
   * Giữ nguyên các khối chú thích TODO và mã định danh nghiệp vụ (`[AGREEMENT-ALGO-01]`, `[TRANSFER-02]`,...) trong mã nguồn khi triển khai method.
5. **Quy trình Tự kiểm tra (Verification Routine)**:
   * Sau khi thay đổi code, agent luôn thực hiện biên dịch types (`npm --prefix Shared/types run build`) và chạy build hoặc lint để đảm bảo không phát sinh lỗi biên dịch trước khi hoàn thành phiên làm việc.
