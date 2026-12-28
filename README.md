# SE100 - Hệ Thống Quản Lý Dịch Vụ Thuê Xe Máy (Monorepo)

Hệ thống phần mềm quản lý và vận hành dịch vụ cho thuê xe máy chuyên nghiệp, được phát triển theo mô hình **Monorepo** phục vụ đồ án môn học **SE100**. 

Dự án lấy hình mẫu nghiệp vụ thực tế từ **Motogo** (mô hình kết hợp Cẩm nang du lịch & Đặt xe trực tuyến), bao gồm cổng khách hàng, cổng quản trị chi nhánh thực địa, dịch vụ Backend RESTful API và cơ sở dữ liệu quan hệ Supabase / PostgreSQL.

---

## 🏛 1. Kiến Trúc Tổng Quan (System Architecture)

```mermaid
graph TD
    subgraph Frontend["Frontend Layer (Next.js 14 App Router)"]
        ClientWeb["Client Web (Port 3000)<br/>Clean Tech Minimalist / Motogo Style"]
        AdminWeb["Admin Portal (Port 3001)<br/>Modern Enterprise / Stepper Wizard"]
    end

    subgraph Shared["Shared Workspace Layer"]
        OpenAPI["API Contract (OpenAPI 3.0.3)<br/>Shared/api-contract/openapi.yaml"]
        SharedTypes["TypeScript Types (@shared/types)<br/>Shared/types/src/index.ts"]
    end

    subgraph Backend["Backend Layer (NestJS Port 5000)"]
        NestApp["NestJS REST API<br/>Swagger Docs: /api/docs"]
        CoreAuth["Core Auth & RBAC Guards"]
        RentalEngine["Rental Engine & 15m Lock"]
        TransferEngine["Transfer Engine & Capacity Guard"]
        CronScheduler["Background Cron Scheduler"]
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

---

## 📁 2. Cấu Trúc Thư Mục Monorepo

```text
SE100_DichVuThueXe/
├── Frontend/                    # Ứng dụng Giao diện (Next.js 14, React 18, Tailwind CSS)
│   ├── client/                  # Client Web cho khách thuê xe (Port 3000)
│   ├── admin/                   # Admin & Branch Portal cho nhân viên trạm (Port 3001)
│   └── README.md                # 📖 Quy chuẩn thiết kế, bảng màu & quy chuẩn đặt tên route
│
├── Backend/                     # RESTful API Backend (NestJS, TypeScript, Port 5000)
│   ├── src/                     # 14 Modules nghiệp vụ & Cron Scheduler
│   └── README.md                # 📖 Kiến trúc Modular & bảng phân chia công việc (Thuận, Trạng, Sang)
│
├── Database/                    # Cơ sở dữ liệu (Supabase / PostgreSQL)
│   ├── Initial.sql              # Schema ban đầu (đã cũ), schema mới nhất nằm ở migrations/
│   ├── migrations/              # Lịch sử các bản migration theo thứ tự thời gian
│   └── README.md                # 📖 Mô hình quan hệ ERD, Triggers & Hướng dẫn Migration
│
├── Shared/                      # Nguồn Chân Lý Duy Nhất (Single Source of Truth)
│   ├── api-contract/            # Hợp đồng API chuẩn OpenAPI 3.0.3 (openapi.yaml)
│   ├── types/                   # Gói thư viện @shared/types (Models, Enums, DTOs)
│   └── README.md                # 📖 Hướng dẫn sử dụng Contract & Đồng bộ Schema
│
├── agents/skills                # Skills cho AI agents
│
├── .env.example                 # Mẫu cấu hình biến môi trường
├── package.json                 # Cấu hình npm workspaces
└── README.md                    # 📖 Tài liệu hướng dẫn tổng thể dự án
```

---

## 🛠 3. Công Nghệ Sử Dụng (Tech Stack)

* **Backend**: NestJS, TypeScript, Class-Validator, Swagger OpenAPI.
* **Database & Identity**: Supabase (PostgreSQL 15), Row Level Security (RLS), Supabase Auth JWT.
* **Frontend Client & Admin**: Next.js 14 (App Router), React 18, Tailwind CSS, Lucide Icons.
* **Monorepo Manager**: npm workspaces (tương thích pnpm / yarn).
* **Payment Gateway**: Tích hợp thanh toán trực tuyến VNPAY (mã hóa HMAC-SHA512).

---

## 👥 4. Phân Chia Trách Nhiệm Backend (Team Allocation)

| Thành viên | Phụ trách chính | Các nghiệp vụ trọng tâm |
| :--- | :--- | :--- |
| **THUẬN** | **Nghiệp vụ Cốt lõi & Thuật toán** | • `rental-agreements`: Thuật toán kiểm tra xe trống theo ngày, Khóa giữ chỗ 15 phút, Gán xe vật lý.<br>• `transfer-orders`: Điều chuyển xe giữa các trạm, **chặn cứng nếu vượt `max_capacity` trạm đích**. |
| **TRẠNG** | **Vận hành thực địa & Dòng tiền** | • `operations`: Check-out bàn giao xe (4 ảnh, ODO), Check-in nhận xe (phạt hư hỏng/trễ giờ).<br>• `payments` & `debts`: Tích hợp VNPAY, Xử lý Webhook IPN, Quản lý nợ phạt.<br>• `scheduler`: Cron job 60s tự hủy đơn quá 15 phút chưa cọc. |
| **SANG** | **Hạ tầng, Master Data & Báo cáo** | • `auth` & `guards`: Xác thực JWT, phân quyền RBAC (`ADMIN`, `MANAGER`, `STAFF`, `CUSTOMER`).<br>• Master Data: `branches`, `vehicle-models`, `vehicles`, `customers`, `staffs`, `promotions`.<br>• `reports`: Dashboard thống kê KPI & Doanh thu theo trạm. |

---

## 🚀 5. Hướng Dẫn Cài Đặt & Khởi Chạy

### Bước 1: Cài đặt toàn bộ dependencies
Tại thư mục gốc dự án:
```bash
npm install
```

### Bước 2: Cấu hình biến môi trường
Sao chép `.env.example` thành `.env` và điền thông tin Supabase của bạn:
```bash
cp .env.example .env
```

### Bước 3: Biên dịch thư viện Types dùng chung
```bash
npm --prefix Shared/types run build
```

### Bước 4: Khởi chạy các dịch vụ

| Dịch vụ | Lệnh khởi chạy | Địa chỉ truy cập |
| :--- | :--- | :--- |
| **Backend REST API** | `npm run dev:backend` | `http://localhost:5000/api/v1` *(Docs: `/api/docs`)* |
| **Client Web** (Khách hàng) | `npm run dev:client` | `http://localhost:3000` |
| **Admin Portal** (Quản trị) | `npm run dev:admin` | `http://localhost:3001` |

### Demo thanh toán khi không có tài khoản VNPAY

Backend có sẵn một cổng thanh toán **mô phỏng**, không phải VNPAY. Cổng này nhận và trả dữ liệu theo đúng tài liệu VNPAY nên phần thanh toán, kiểm tra chữ ký và hoàn tiền chạy như thật, nhưng không chứng minh được VNPAY thật sẽ chấp nhận.

Điền vào file `.env` mà Backend đang dùng rồi khởi động lại Backend:

```bash
VNPAY_MOCK=true
VNP_TMN_CODE=<tự đặt, ví dụ MOCKSHOP>
VNP_HASH_SECRET=<tự đặt một chuỗi bất kỳ>
VNP_URL=http://localhost:5000/api/v1/vnpay-mock/pay
VNP_API_URL=http://localhost:5000/api/v1/vnpay-mock/transaction
VNP_RETURN_URL=http://localhost:3000/booking/vnpay-return
```

* Khách bấm thanh toán trên web, chọn một tài khoản thử in sẵn trên trang, nhập OTP `123456`.
* Muốn thử hoàn tiền bị từ chối, đang xử lý hoặc không trả lời: mở `http://localhost:5000/api/v1/vnpay-mock` và chọn kết quả.
* **Không bật khi thu tiền thật:** ai có link cũng trả được bằng tài khoản thử. Có tài khoản VNPAY thì xóa `VNPAY_MOCK` và điền lại các giá trị `VNP_*` theo `.env.example`.

### Bước 5: Kiểm tra biên dịch toàn bộ dự án
```bash
npm run build
```

---

## 📚 6. Liên Kết Tài Liệu Chuyên Sâu

* 📖 [Tài liệu Kiến trúc & Thiết kế Frontend](Frontend/README.md)
* 📖 [Tài liệu Nghiệp vụ & Hướng dẫn Code Backend](Backend/README.md)
* 📖 [Tài liệu Schema & Trigger Database](Database/README.md)
* 📖 [Tài liệu API Contract & Types Dùng Chung](Shared/README.md)
