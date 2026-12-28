# SE100 - Hệ Thống Quản Lý Dịch Vụ Thuê Xe Máy (Monorepo)

Hệ thống phần mềm quản lý và vận hành dịch vụ cho thuê xe máy nhiều trạm, phát triển theo mô hình **Monorepo** cho đồ án môn **SE100 - Phương pháp Phát triển Phần mềm Hướng đối tượng** (UIT - ĐHQG-HCM).

---

## 🎯 1. Giới Thiệu Đề Tài

### Bài toán

Một doanh nghiệp cho thuê xe máy du lịch (lấy hình mẫu nghiệp vụ từ **Motogo**) có nhiều trạm giao nhận xe. Dữ liệu mẫu là 3 trạm ở Đà Lạt: Bến xe liên tỉnh, Chợ đêm trung tâm và Khu du lịch hồ Tuyền Lâm. Khách đặt xe trên web, đặt cọc trực tuyến, nhận xe ở một trạm và trả xe ở trạm bất kỳ. Nhân viên trạm cần quản lý đội xe, giao nhận xe, thu tiền, xử lý sự cố và điều chuyển xe giữa các trạm để trạm nào cũng đủ xe.

### Mục tiêu

* **Đặt xe không trùng:** kiểm tra xe trống theo ngày, giữ chỗ có thời hạn, hai khách không lấy được cùng một chiếc xe cuối.
* **Tiền đúng và truy vết được:** cọc, tiền thuê, phụ thu, công nợ, hoàn tiền và đảo giao dịch đều có bản ghi; thao tác nhiều bảng ghi trong một transaction.
* **Vận hành nhiều trạm:** mỗi quản lý và nhân viên chỉ thấy dữ liệu chi nhánh mình; điều chuyển xe không vượt sức chứa trạm đích.
* **Tự động hóa:** job định kỳ hủy đơn quá hạn cọc, phát hiện xe quá hạn trả, cảnh báo bảo hiểm và bảo dưỡng, quét phạt nguội.

### Người dùng và phạm vi

| Vai trò | Dùng ứng dụng | Việc chính |
| :--- | :--- | :--- |
| **CUSTOMER** (khách thuê) | Web khách (cổng 3000) | Đăng ký bằng OTP email, nộp giấy tờ KYC, tìm và đặt xe, đặt cọc VNPAY, sửa hoặc hủy đơn, xem đơn và công nợ |
| **STAFF** (nhân viên trạm) | Admin (cổng 3001) | Tạo đơn tại quầy, đối chiếu giấy tờ gốc, giao xe, nhận xe, lập biên bản sự cố, thu tiền mặt |
| **MANAGER** (quản lý trạm) | Admin | Như STAFF, thêm duyệt điều chuyển, quản lý nhân viên, bảo dưỡng, phụ thu và báo cáo của trạm mình |
| **ADMIN** (quản trị) | Admin | Toàn hệ thống: chi nhánh, dòng xe, khuyến mãi, cấu hình nghiệp vụ, nhật ký thao tác, tài khoản quản lý |

Các tham số nghiệp vụ chỉnh được trong **Cấu hình hệ thống** (bảng `system_settings`). Giá trị mặc định: cọc 30%, giữ chỗ 15 phút, đệm 1 ngày giữa hai lượt thuê, ân hạn trả trễ 2 giờ, quá hạn 24 giờ thì tự lập hồ sơ sự cố, công nợ có hạn 7 ngày.

---

## 🔄 2. Các Luồng Nghiệp Vụ

### 2.1. Vòng đời hợp đồng thuê

```mermaid
stateDiagram-v2
    [*] --> PENDING_DEPOSIT: Khách đặt online
    [*] --> CONFIRMED: Nhân viên tạo đơn tại quầy
    PENDING_DEPOSIT --> CONFIRMED: Đặt cọc thành công (VNPAY hoặc tại quầy)
    PENDING_DEPOSIT --> CANCELLED: Quá hạn giữ chỗ (job 1 phút) / khách hủy
    CONFIRMED --> CANCELLED: Hủy trước giờ nhận / không đến nhận (NO_SHOW)
    CONFIRMED --> CHECKED_OUT: Giao xe (ảnh hiện trạng, chữ ký, ODO)
    CHECKED_OUT --> INCIDENT_PROCESSING: Lập biên bản sự cố / quá hạn trả
    INCIDENT_PROCESSING --> CHECKED_OUT: Xử lý xong, khách đi tiếp hoặc đổi xe
    CHECKED_OUT --> COMPLETED: Nhận lại xe cuối cùng
    INCIDENT_PROCESSING --> COMPLETED: Dừng chuyến / chốt mất xe cho xe cuối cùng
    COMPLETED --> [*]
    CANCELLED --> [*]
```

### 2.2. Đặt xe và đặt cọc trực tuyến

```mermaid
sequenceDiagram
    autonumber
    actor K as Khách hàng
    participant W as Web khách
    participant B as Backend NestJS
    participant DB as Supabase PostgreSQL
    participant V as VNPAY
    participant J as Job định kỳ

    K->>W: Chọn trạm nhận, trạm trả, ngày giờ, dòng xe
    W->>B: GET lịch xe trống
    B->>DB: Đếm xe theo dòng và trạm, trừ đơn đang giữ chỗ (đệm 1 ngày)
    K->>W: Xác nhận đơn, có thể nhập mã khuyến mãi
    W->>B: POST /rental-agreements/booking
    B->>B: Kiểm tra KYC, hạng bằng lái theo phân khối, mã khuyến mãi
    B->>DB: fn_create_booking_locked (khóa theo trạm và dòng xe)
    Note over B,DB: Hết xe thì trả 409, không ghi gì
    B-->>W: Đơn PENDING_DEPOSIT, cọc 30%, giữ chỗ 15 phút
    W->>B: Tạo link cọc VNPAY (số tiền do server tính)
    B-->>K: Chuyển sang cổng VNPAY
    K->>V: Thanh toán
    V->>B: IPN (kiểm tra chữ ký và số tiền)
    alt Đơn còn chờ cọc và số tiền khớp
        B->>DB: Giao dịch SUCCESS + đơn CONFIRMED (một transaction)
    else Đơn đã hủy hoặc số tiền cọc đã đổi
        B->>DB: Giao dịch SUCCESS + phiếu hoàn tiền PENDING
    end
    J->>DB: Mỗi phút hủy đơn PENDING_DEPOSIT đã quá hạn (DEPOSIT_EXPIRED)
```

Đơn tại quầy (`WALK_IN`) do nhân viên tạo ở chính trạm của mình và vào thẳng `CONFIRMED`. Khách sửa đơn (đổi xe, đổi giờ) khi đơn còn `PENDING_DEPOSIT` hoặc `CONFIRMED`: giá tăng thì phần chênh thu lúc giao xe, giá giảm thì tạo phiếu hoàn phần trả dư. Hủy đơn: khách tự hủy trước giờ nhận được hoàn đủ, hủy sau giờ nhận tính là không đến nhận (mất cọc). Mọi khoản hoàn ghi `PENDING` cho đến khi nhân viên hoàn qua VNPAY hoặc xác nhận đã chuyển khoản.

### 2.3. Giao xe và trả xe

```mermaid
flowchart TD
    A[Đơn CONFIRMED] --> B[Gán xe vật lý đúng dòng xe, đúng trạm, còn bảo hiểm]
    B --> C{Giấy tờ gốc đã đối chiếu?}
    C -- Chưa --> C1[Nhân viên đối chiếu CCCD, GPLX bản gốc] --> D
    C -- Rồi --> D[Giao xe: tối thiểu 4 ảnh hiện trạng, ODO, phụ kiện, chữ ký hai bên]
    D --> E[Hợp đồng CHECKED_OUT, xe RENTED]
    E --> F[Khách trả từng xe ở trạm bất kỳ]
    F --> G[Xem trước: phí trễ theo giờ, phụ thu theo biểu phí của trạm nhận]
    G --> H{Xe có hư hại?}
    H -- Có --> H1[Xe vào MAINTENANCE. Hư hại nặng: lập biên bản sự cố kèm ảnh]
    H -- Không --> I[Xe về CLEANING tại trạm nhận]
    H1 --> J
    I --> J{Còn xe nào ở ngoài?}
    J -- Còn --> E
    J -- Hết --> K{Còn nợ tiền thuê?}
    K -- Thu ngay --> L[Ghi giao dịch thu]
    K -- Ghi nợ --> M[Công nợ UNPAID_RENTAL, khách bị khóa đặt xe đến khi trả]
    L --> N[Hợp đồng COMPLETED]
    M --> N
```

Phí trễ: trong ân hạn thì không tính, quá ân hạn đến 6 giờ tính nửa ngày, quá 6 giờ tính theo số ngày làm tròn lên. Xe đang có biên bản sự cố mở thì tính như lúc xử lý sự cố: lỗi kỹ thuật của xe không tính trễ, lỗi khác dừng đồng hồ ở lúc xảy ra sự cố. Phí trễ và phụ thu ghi thành công nợ theo từng xe.

### 2.4. Sự cố giữa chuyến

```mermaid
flowchart LR
    A[Xe đang thuê] --> B[Nhân viên lập biên bản: mô tả, ảnh, bên có lỗi]
    A --> A1[Quá hạn trả quá 24 giờ: job tự lập hồ sơ]
    A1 --> B
    B --> C[Hợp đồng INCIDENT_PROCESSING]
    C --> D{Cách xử lý}
    D -- CONTINUE --> E[Khách đi tiếp]
    D -- SWAP_VEHICLE --> F[Đổi sang xe cùng trạm, lưu lịch sử đổi xe để tra phạt nguội]
    D -- TERMINATE_TRIP --> G[Dừng chuyến xe đó. Lỗi kỹ thuật: hoàn tiền thuê chưa dùng]
    D -- VEHICLE_LOST --> H[Xe LOST, ghi công nợ bồi thường]
    E --> I[Hợp đồng về CHECKED_OUT hoặc COMPLETED]
    F --> I
    G --> I
    H --> I
```

Xe chỉ chuyển sang `LOST` khi nhân viên xác nhận, hệ thống không tự đánh dấu mất xe.

### 2.5. Điều chuyển xe giữa các trạm

```mermaid
stateDiagram-v2
    [*] --> PENDING: Tạo lệnh với xe AVAILABLE, kiểm tra sức chứa trạm đích (tính cả xe đang tới)
    PENDING --> APPROVED: Quản lý duyệt, xe giữ chỗ RESERVED
    PENDING --> CANCELLED: Hủy
    APPROVED --> CANCELLED: Hủy, xe về AVAILABLE
    APPROVED --> IN_TRANSIT: Xuất bến, xe IN_TRANSIT, ghi ODO đi
    IN_TRANSIT --> COMPLETED: Nhận ở trạm đích
    COMPLETED --> [*]
    CANCELLED --> [*]
```

Lúc nhận phải khai đủ mọi xe đã xuất bến: xe tốt về `AVAILABLE` tại trạm đích, xe hư vào `MAINTENANCE`, xe không tới ghi `MISSING` và xe chuyển `LOST`. Mỗi bước ghi trong một transaction có kiểm tra trạng thái xe, nên một xe vừa được giao cho khách không bị lệnh điều chuyển ghi đè.

### 2.6. Thanh toán, công nợ và hoàn tiền

* **Thu tiền:** cọc, tiền thuê, phụ thu và thu nợ qua VNPAY (IPN có kiểm tra chữ ký và số tiền) hoặc tiền mặt tại quầy. Số tiền cọc và thu nợ do server tính, khách không tự nhập.
* **Công nợ:** trả trễ, hư hại, mất phụ kiện, phạt nguội, tiền thuê chưa thu, bồi thường sự cố. Khách còn nợ thì bị khóa đặt xe, trả hết thì tự mở khóa.
* **Hoàn tiền và đảo giao dịch:** hoàn tiền chia theo nguồn đã thu (từng giao dịch VNPAY và tiền mặt); quản lý đảo được một giao dịch sai đúng một lần.
* **Báo cáo:** doanh thu theo trạm và theo ngày, tổng hợp tài chính có trừ khoản hoàn và khoản đảo.

### 2.7. Bảo dưỡng và job định kỳ

* **Bảo dưỡng:** phiếu bảo dưỡng đưa xe vào `MAINTENANCE`; hoàn tất thì cập nhật ODO bảo dưỡng và trả xe về trạng thái trước đó (trigger trong database).
* **Mỗi 1 phút:** hủy đơn quá hạn giữ chỗ chưa cọc.
* **Mỗi 10 phút:** xét khách không đến nhận xe, xe quá hạn trả, xe mất tín hiệu GPS, đóng giao dịch VNPAY đã hết hạn link.
* **Hằng ngày 08:00 giờ Việt Nam (và chạy bù khi khởi động):** cảnh báo hết hạn bảo hiểm, đến hạn bảo dưỡng theo ODO, khóa khách có nợ quá hạn, quét phạt nguội (chỉ khi đã cấu hình `TRAFFIC_FINE_API_URL`).

---

## 🏛 3. Sơ Đồ Kiến Trúc

```mermaid
graph TD
    subgraph Users["Người dùng"]
        Customer(["Khách hàng"])
        Staff(["Nhân viên / Quản lý / Admin"])
    end

    subgraph Frontend["Frontend (Next.js 14 App Router)"]
        ClientWeb["Web khách - cổng 3000<br/>Đặt xe, đặt cọc, KYC, đơn của tôi"]
        AdminWeb["Admin - cổng 3001<br/>Giao nhận, sự cố, điều chuyển, báo cáo"]
    end

    subgraph Shared["Shared"]
        SharedTypes["@shared/types<br/>Model, enum, DTO dùng chung"]
        OpenAPI["openapi.yaml<br/>Hợp đồng API"]
    end

    subgraph Backend["Backend NestJS - cổng 5000, tiền tố /api/v1, Swagger /api/docs"]
        Guards["JWT Guard + Roles Guard<br/>Phạm vi chi nhánh"]
        AuthMod["Đăng nhập, đăng ký OTP,<br/>quên mật khẩu<br/>auth"]
        Booking["Đặt xe & hợp đồng<br/>rental-agreements"]
        Ops["Giao nhận xe<br/>operations"]
        Incidents["Sự cố<br/>incidents"]
        Transfers["Điều chuyển<br/>transfer-orders"]
        Money["Thanh toán, công nợ<br/>payments, debts"]
        Master["Dữ liệu nền<br/>branches, vehicles, vehicle-models,<br/>customers, staffs, promotions,<br/>surcharge-policies, maintenance-records"]
        Admin["Báo cáo, cấu hình, nhật ký<br/>reports, system-settings, audit-logs"]
        Jobs["Job định kỳ<br/>1 phút / 10 phút / hằng ngày"]
    end

    subgraph Supabase["Supabase"]
        Auth["Supabase Auth<br/>JWT"]
        DB[("PostgreSQL<br/>20 bảng, RLS, trigger,<br/>fn_create_booking_locked,<br/>fn_apply_write_plan")]
        Storage["Storage<br/>ảnh KYC, giao nhận, sự cố, ảnh xe"]
    end

    subgraph External["Dịch vụ ngoài"]
        VNPAY["VNPAY<br/>hoặc cổng mô phỏng"]
        SMTP["SMTP<br/>OTP email"]
        OCR["OCR giấy tờ<br/>FPT.AI / Tesseract"]
        Fines["Nguồn phạt nguội<br/>(tùy chọn)"]
    end

    Customer --> ClientWeb
    Staff --> AdminWeb
    ClientWeb -->|REST + JWT| Guards
    AdminWeb -->|REST + JWT| Guards
    ClientWeb -.->|import| SharedTypes
    AdminWeb -.->|import| SharedTypes
    Backend -.->|import| SharedTypes
    ClientWeb -->|đăng nhập| AuthMod
    AdminWeb -->|đăng nhập| AuthMod
    AuthMod --> Auth
    Guards --> Booking & Ops & Incidents & Transfers & Money & Master & Admin
    Guards -->|xác thực token| Auth
    Booking & Ops & Incidents & Transfers & Money & Master & Admin & Jobs -->|service role| DB
    Ops & Incidents & Master -->|link ký có thời hạn| Storage
    ClientWeb -->|tải ảnh bằng link đã ký| Storage
    AdminWeb -->|tải ảnh bằng link đã ký| Storage
    Money <-->|tạo link, IPN, hoàn tiền| VNPAY
    AuthMod --> SMTP
    Master --> OCR
    Jobs --> Fines
```

**Nguyên tắc kiến trúc:**

* **Frontend không đọc ghi thẳng database.** Hai web gọi REST API của backend; backend dùng service role key của Supabase, kiểm tra quyền bằng JWT Guard, Roles Guard và phạm vi chi nhánh. RLS bật trên mọi bảng để chặn truy cập trực tiếp.
* **Ghi nhiều bảng trong một transaction.** Các thao tác như hủy đơn, giao nhận, xử lý sự cố, điều chuyển gửi một "write plan" tới hàm `fn_apply_write_plan`; mỗi bước có điều kiện trạng thái, sai một bước thì cả kế hoạch không ghi. Tạo đơn dùng `fn_create_booking_locked` có khóa theo trạm và dòng xe.
* **Một nguồn kiểu dữ liệu.** Đổi API thì sửa `@shared/types`, build lại, cập nhật `openapi.yaml`, rồi mới sửa code backend và frontend.
* **Ảnh lưu ở Supabase Storage.** Backend chỉ cấp link tải lên và link xem có thời hạn; kho ảnh giấy tờ và ảnh giao nhận là riêng tư, chỉ kho ảnh dòng xe công khai.

---

## 📁 4. Cấu Trúc Thư Mục Monorepo

```text
SE100-PPPTPMHDT/
├── Frontend/                    # Ứng dụng giao diện (Next.js 14, React 18, Tailwind CSS)
│   ├── client/                  # Web khách thuê xe (cổng 3000)
│   ├── admin/                   # Admin cho nhân viên, quản lý trạm và quản trị (cổng 3001)
│   └── README.md                # Quy chuẩn thiết kế, bảng màu, cách đặt tên route
│
├── Backend/                     # REST API (NestJS, TypeScript, cổng 5000)
│   ├── src/core/                # Xác thực, guard, Supabase, mail, tiện ích thời gian
│   ├── src/modules/             # 18 module nghiệp vụ (kể cả cổng VNPAY mô phỏng)
│   ├── src/jobs/scheduler/      # Job định kỳ 1 phút / 10 phút / hằng ngày
│   └── README.md                # Kiến trúc module và hướng dẫn code backend
│
├── Database/                    # Supabase / PostgreSQL
│   ├── migrations/              # Migration theo thứ tự 001 → 024 (không sửa file đã chạy)
│   ├── seed.sql, demo_data.sql  # Dữ liệu mẫu và dữ liệu demo
│   ├── check_shared_db.sql      # Kiểm tra Supabase chung đã chạy đủ migration (chỉ đọc)
│   └── README.md                # ERD, trigger, thứ tự và ngày chạy migration
│
├── Shared/                      # Nguồn chuẩn dùng chung
│   ├── api-contract/            # openapi.yaml (OpenAPI 3.0.3)
│   ├── types/                   # Gói @shared/types (model, enum, DTO)
│   └── README.md                # Cách dùng contract và đồng bộ schema
│
├── docs/                        # Phân công và kế hoạch hoàn thiện
├── .github/workflows/ci.yml     # CI: lint, test, build backend và hai web
├── .env.example                 # Mẫu biến môi trường
└── package.json                 # npm workspaces
```

---

## 🛠 5. Công Nghệ Sử Dụng (Tech Stack)

* **Backend:** NestJS 10, TypeScript, class-validator, Swagger (OpenAPI), Jest.
* **Database & định danh:** Supabase PostgreSQL (RLS, trigger, hàm PL/pgSQL), Supabase Auth (JWT), Supabase Storage.
* **Frontend:** Next.js 14 (App Router), React 18, Tailwind CSS, Lucide Icons.
* **Tích hợp:** VNPAY (HMAC-SHA512, IPN, hoàn tiền), SMTP qua Nodemailer (OTP email), OCR giấy tờ (FPT.AI hoặc Tesseract.js).
* **Monorepo & CI:** npm workspaces, GitHub Actions.

---

## 👥 6. Phân Công

| Thành viên | Phụ trách | Phạm vi chính |
| :--- | :--- | :--- |
| **THUẬN** | Đặt xe, hợp đồng, sự cố, điều chuyển | `rental-agreements` (lịch xe trống, khóa giữ chỗ, sửa và hủy đơn, gán và đổi xe, quá hạn), `incidents`, `transfer-orders` (chặn vượt `max_capacity` trạm đích) |
| **TRẠNG** | Giao nhận xe, thanh toán, công nợ, job định kỳ | `operations` (giao xe, nhận xe), `payments` (VNPAY, IPN, hoàn tiền), `debts`, `scheduler` |
| **SANG** | Đăng nhập, dữ liệu nền, báo cáo, cấu hình Supabase | `auth` và guard (JWT, phân quyền `ADMIN`, `MANAGER`, `STAFF`, `CUSTOMER`), `branches`, `vehicle-models`, `vehicles`, `customers`, `staffs`, `promotions`, `reports`, Storage |
| **SINH** | Toàn bộ Frontend | Web khách và Admin |

Chi tiết từng việc và trạng thái: [docs/backend-task-allocation.md](docs/backend-task-allocation.md), [docs/ke-hoach-hoan-thien.md](docs/ke-hoach-hoan-thien.md).

---

## 🚀 7. Hướng Dẫn Cài Đặt & Khởi Chạy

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

## 📚 8. Liên Kết Tài Liệu Chuyên Sâu

* 📖 [Tài liệu Kiến trúc & Thiết kế Frontend](Frontend/README.md)
* 📖 [Tài liệu Nghiệp vụ & Hướng dẫn Code Backend](Backend/README.md)
* 📖 [Tài liệu Schema & Trigger Database](Database/README.md)
* 📖 [Tài liệu API Contract & Types Dùng Chung](Shared/README.md)
* 📖 [Kế hoạch hoàn thiện & nghiệm thu](docs/ke-hoach-hoan-thien.md)
