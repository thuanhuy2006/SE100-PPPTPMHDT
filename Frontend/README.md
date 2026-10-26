# Frontend Architecture & Conventions

Thư mục `Frontend/` chứa toàn bộ mã nguồn giao diện người dùng của dự án **Hệ thống Dịch vụ Cho Thuê Xe Máy (SE100)**, được phát triển theo mô hình **Next.js 14 App Router**, **TypeScript** và **Tailwind CSS**.

Hệ thống được chia thành 2 ứng dụng độc lập:
1. **`client/`** (Port 3000): Ứng dụng Web dành cho Khách hàng thuê xe (mô hình Hybrid: Cẩm nang du lịch & Đặt xe trực tuyến theo benchmark **Motogo**).
2. **`admin/`** (Port 3001): Cổng Thông tin Quản trị & Vận hành thực địa dành cho Quản lý và Nhân viên chi nhánh.

---

## 🎨 1. Quy chuẩn Phong cách Thiết kế (Design Systems)

### A. Client Web (`client/`) - Phong cách Clean Tech Minimalist
* **Triết lý**: Tối giản, Hiện đại & Công nghệ (tương tự phong cách Apple / Tesla), tạo sự an tâm và tin cậy cao cho khách du lịch khi đặt cọc online.
* **Bảng màu chủ đạo**:
  * Nền: Trắng tinh khôi (`bg-white`) và Xám Slate nhạt (`bg-slate-50`).
  * Màu thương hiệu & Điểm nhấn: Xanh Indigo (`text-indigo-600`, `bg-indigo-600`).
  * Chữ: Slate tối đậm (`text-slate-900`) với độ tương phản cao, dễ đọc trên thiết bị di động.
* **Trải nghiệm trang chủ**:
  * **Floating Booking Bar**: Thanh tìm kiếm nổi bật ngay trung tâm Hero Banner để khách chọn nhanh Chi nhánh nhận/trả và Khung giờ thuê xe.
  * **Cam kết dịch vụ & Bảng giá niêm yết**: Minh bạch 100%, tặng kèm 2 mũ bảo hiểm đạt chuẩn, áo mưa, giá đỡ điện thoại.
  * **Blog / Cẩm nang du lịch**: Tích hợp các bài viết chia sẻ kinh nghiệm phượt và cẩm nang thuê xe an toàn, cuối bài gắn Banner đặt xe ngay.

### B. Admin Portal (`admin/`) - Phong cách Modern Enterprise
* **Triết lý**: Bố cục chuyên nghiệp, đậm chất vận hành hệ thống, tối ưu hóa thao tác tại quầy của nhân viên.
* **Bố cục**:
  * **Sidebar cố định bên trái**: Màu Slate tối sang trọng (`bg-slate-950`), phân nhóm rõ ràng: *Vận hành thực địa*, *Đội xe & Chi nhánh*, *Tài chính & Khuyến mãi*.
  * **Khu vực làm việc chính**: Nền sáng sạch sẽ (`bg-slate-100`), thẻ KPI viền mảnh tinh tế.
* **Hệ thống màu chỉ báo trạng thái (Status Badges)**:
  * 🟢 **Xanh lá (`bg-emerald-100 text-emerald-800`)**: Sẵn sàng (`AVAILABLE`), Hoàn thành (`COMPLETED`).
  * 🟡 **Vàng (`bg-amber-100 text-amber-800`)**: Chờ duyệt (`PENDING`), Chờ cọc (`PENDING_DEPOSIT`), Vệ sinh (`CLEANING`).
  * 🔵 **Xanh dương (`bg-blue-100 text-blue-800`)**: Đang thuê (`RENTED`), Đang chuyển (`IN_TRANSIT`).
  * 🔴 **Đỏ (`bg-rose-100 text-rose-800`)**: Nợ vi phạm / Hư hại (`UNPAID`), Khách bị hạn chế (`is_restricted`), Bảo dưỡng (`MAINTENANCE`).
* **Trải nghiệm nghiệp vụ thực địa (Giao nhận xe & Điều chuyển)**:
  * Áp dụng **Quy trình từng bước dạng Stepper / Wizard (4 bước)**: 1. Tìm đơn $\rightarrow$ 2. Gán xe & ODO $\rightarrow$ 3. Chụp 4 góc ảnh & Phụ kiện $\rightarrow$ 4. Ký biên bản bàn giao.

---

## 🔤 2. Quy chuẩn Đặt tên Route (Route Naming Conventions)

Để đảm bảo không bị xung đột khi nhiều thành viên cùng làm việc, toàn bộ URL phải tuân theo quy tắc sau:

| Thành phần | Quy tắc | Ví dụ hợp lệ | Tránh dùng |
| :--- | :--- | :--- | :--- |
| **Ký tự URL** | Kebab-case (chữ thường, nối dấu gạch ngang) | `/my-rentals`, `/vehicle-models` | `/myRentals`, `/dat_xe` |
| **Dynamic Segment** | Đặt trong ngoặc vuông `[id]` hoặc `[slug]` | `/vehicles/[id]`, `/blog/[slug]` | `/vehicles/:id`, `/vehicles/detail` |
| **Route lồng nhau** | Resource chính đi trước, hành động thực hiện đi sau | `/operations/checkout`, `/transfers/create` | `/checkout-op`, `/createTransfer` |
| **Tiến trình theo luồng**| Đi theo cấu trúc cha-con | `/booking/[id]/payment` | `/payment-page?id=...` |

---

## 📁 3. Cấu trúc Thư mục Chi tiết

```text
Frontend/
├── client/                              # Ứng dụng Khách hàng (Port 3000)
│   ├── src/
│   │   ├── services/                    # Tầng gọi API qua fetch wrapper
│   │   │   └── api-client.ts
│   │   ├── data/                        # Dữ liệu tĩnh Cẩm nang du lịch (Motogo Style)
│   │   │   └── blogs.ts
│   │   └── app/
│   │       ├── layout.tsx               # Root layout
│   │       ├── page.tsx                 # [Trang chủ] Hero, Booking Bar, Cam kết xe, FAQ
│   │       ├── vehicles/
│   │       │   ├── page.tsx             # [Catalog xe] Lọc theo loại xe, giá ngày
│   │       │   └── [id]/page.tsx        # [Chi tiết xe] Thông số kỹ thuật, chính sách cọc
│   │       ├── booking/
│   │       │   ├── page.tsx             # [Tạo đơn] Chọn trạm, phụ kiện, voucher
│   │       │   └── [id]/payment/page.tsx# [Thanh toán cọc] Đếm ngược 15 phút, QR / VNPAY
│   │       ├── my-rentals/
│   │       │   ├── page.tsx             # [Lịch sử thuê] Danh sách đơn đã đặt
│   │       │   └── [id]/page.tsx        # [Chi tiết đơn] Xe được gán, biên bản bàn giao
│   │       ├── blog/
│   │       │   ├── page.tsx             # [Danh sách bài viết] Cẩm nang phượt & thuê xe
│   │       │   └── [slug]/page.tsx      # [Chi tiết bài viết] Banner tích hợp đặt xe
│   │       └── profile/
│   │           └── kyc/page.tsx         # [Định danh] Upload ảnh CCCD 2 mặt & Bằng lái
│   ├── package.json
│   └── tsconfig.json
│
└── admin/                               # Cổng Quản trị & Vận hành (Port 3001)
    ├── src/
    │   ├── services/
    │   │   └── api-client.ts            # Tầng gọi API dành cho Admin & Nhân viên
    │   └── app/
    │       ├── layout.tsx               # Sidebar Shell tối màu + Header
    │       ├── page.tsx                 # [Dashboard] KPI tổng quan, cảnh báo quá tải trạm
    │       ├── operations/
    │       │   ├── checkout/page.tsx    # [Wizard] Bàn giao xe (ODO đi, ảnh 4 góc xe)
    │       │   └── checkin/page.tsx     # [Wizard] Nhận lại xe (ODO về, phạt hư hỏng)
    │       ├── rentals/
    │       │   └── page.tsx             # [Quản lý đơn] Danh sách hợp đồng, gán biển số
    │       ├── fleet/
    │       │   ├── vehicles/page.tsx    # [Đội xe] Biển số, ODO, Hạn bảo hiểm, Trạng thái
    │       │   └── branches/page.tsx    # [Chi nhánh] Giám sát sức chứa bãi đỗ (max_capacity)
    │       ├── transfers/
    │       │   ├── page.tsx             # [Lệnh điều chuyển] Danh sách lệnh luân chuyển xe
    │       │   ├── create/page.tsx      # [Tạo lệnh] Chọn xe chuyển (Chặn vượt sức chứa)
    │       │   └── [id]/page.tsx        # [Thực thi] Nút Duyệt, ODO xuất bến, ODO nhập bến
    │       ├── debts/
    │       │   └── page.tsx             # [Công nợ] Thu tiền bồi thường, tự động mở khóa
    │       └── promotions/
    │           └── page.tsx             # [Khuyến mãi] Tạo voucher, theo dõi lượt sử dụng
    ├── package.json
    └── tsconfig.json
```

---

## 🔗 4. Sử dụng Types Dùng Chung từ `@shared/types`

Cả 2 ứng dụng Frontend đều đã được cấu hình đường dẫn alias `@shared/types` trong file `tsconfig.json`. Khi gọi API hoặc khai báo State/Props, luôn import trực tiếp từ thư viện dùng chung:

```typescript
import {
  RentalAgreement,
  CreateBookingDto,
  VehicleStatus,
  TransferOrder,
} from '@shared/types';
```

> [!TIP]
> Không tự ý định nghĩa lại các kiểu dữ liệu đã có sẵn trong `@shared/types`. Nếu cần bổ sung trường dữ liệu mới, hãy cập nhật tại `Shared/types/src/index.ts` và chạy `npm --prefix Shared/types run build`.

---

## 🚀 5. Hướng dẫn Khởi chạy

Tại thư mục gốc dự án:
```bash
# Khởi chạy Client Web (Port 3000)
npm run dev:client

# Khởi chạy Admin Portal (Port 3001)
npm run dev:admin
```
