# Shared Workspace & API Contract

Thư mục `Shared/` đóng vai trò là **Nguồn Chân Lý Duy Nhất (Single Source of Truth)** của toàn bộ hệ thống Monorepo, giúp đồng bộ hóa 100% hợp đồng dữ liệu giữa **Frontend (Next.js)** và **Backend (NestJS)**.

Thư mục bao gồm 2 phần cốt lõi:
1. **`api-contract/`**: Chứa file hợp đồng API theo chuẩn quốc tế **OpenAPI Specification v3.0.3**.
2. **`types/`**: Thư viện TypeScript dùng chung (`@shared/types`) đóng gói toàn bộ Data Models, Enums, Request DTOs và Response Payloads.

---

## 📄 1. File Hợp Đồng API Contract (`api-contract/openapi.yaml`)

File contract [`Shared/api-contract/openapi.yaml`](file:///d:/Workspace/SE100_DichVuThueXe/Shared/api-contract/openapi.yaml) định nghĩa toàn bộ giao thức truyền thông của hệ thống:
* **Phiên bản chuẩn**: OpenAPI 3.0.3.
* **Số lượng Endpoints**: **32 RESTful APIs** chia làm 13 nhóm chức năng nghiệp vụ.
* **Mô tả chi tiết**: Từng endpoint đều có đầy đủ Method, Path Parameters, Query Parameters, Request Body Schema, ví dụ mẫu (Examples), và các mã phản hồi lỗi HTTP chuẩn (`400`, `401`, `403`, `404`, `409 Conflict`).
* **Tối ưu cho Coding Agent & Tự động hóa**: Cấu trúc YAML chặt chẽ cho phép các AI Coding Agent và công cụ sinh mã (Swagger Codegen, Orval, Postman) dễ dàng phân tích và mock dữ liệu không lỗi.

---

## 📦 2. Thư viện Kiểu Dữ Liệu Dùng Chung (`@shared/types`)

Được đặt tại `Shared/types/`, thư viện này được biên dịch trực tiếp sang JavaScript và Type Definitions (`.d.ts`):

### Các nhóm dữ liệu chính trong `Shared/types/src/index.ts`:
1. **Database Entities**:
   * `Branch`, `VehicleModel`, `Vehicle`, `Customer`, `Staff`, `Promotion`, `RentalAgreement`, `RentalAgreementItem`, `ReceivableDebt`, `PaymentTransaction`, `TransferOrder`, `TransferOrderItem`.
2. **Enums & Trạng thái nghiệp vụ**:
   * `UserRole`: `'ADMIN' | 'MANAGER' | 'STAFF' | 'CUSTOMER'`
   * `VehicleType`: `'SCOOTER' | 'SEMI_AUTOMATIC' | 'MANUAL_CLUTCH' | 'ELECTRIC'`
   * `VehicleStatus`: `'AVAILABLE' | 'RESERVED' | 'RENTED' | 'MAINTENANCE' | 'IN_TRANSIT' | 'CLEANING' | 'DECOMMISSIONED'`
   * `AgreementStatus`: `'PENDING_DEPOSIT' | 'CONFIRMED' | 'CHECKED_OUT' | 'COMPLETED' | 'CANCELLED'`
   * `PaymentStatus`: `'UNPAID' | 'DEPOSITED' | 'FULLY_PAID'`
   * `TransferOrderStatus`: `'PENDING' | 'APPROVED' | 'IN_TRANSIT' | 'COMPLETED' | 'CANCELLED'`
   * `PaymentMethod`: `'CASH' | 'BANK_TRANSFER' | 'VNPAY'`
3. **Toàn bộ Request DTOs (Dành cho Form Input & API Mutations)**:
   * `CreateBookingDto`, `BookingItemDto`, `AssignVehicleDto`, `QueryAgreementDto`
   * `CreateBranchDto`, `UpdateBranchDto`
   * `CreateVehicleModelDto`, `UpdateVehicleModelDto`
   * `CreateVehicleDto`, `UpdateVehicleDto`, `QueryVehicleDto`
   * `CreateCustomerDto`, `UpdateCustomerDto`
   * `CreateStaffDto`, `UpdateStaffDto`
   * `CreatePromotionDto`, `ApplyPromotionDto`
   * `CheckoutAgreementDto`, `CheckoutItemDto`, `CheckinAgreementDto`, `CheckinItemDto`
   * `CreatePaymentDto`, `VnPayCallbackDto`
   * `CreateDebtDto`, `UpdateDebtDto`
   * `CreateTransferOrderDto`, `DispatchTransferOrderDto`, `ReceiveTransferOrderDto`
4. **Response Payloads**:
   * `BookingResponse` (tiền cọc 30%, thời hạn 15 phút `booking_expires_at`), `AvailabilityCheckResponse`, `BranchCapacityResponse`, `CustomerEligibilityResponse`, `DashboardSummaryResponse`, `RevenueByBranchResponse`.

---

## 💻 3. Hướng Dẫn Sử Dụng Trong Frontend & Backend

Cả `Frontend/client`, `Frontend/admin` và `Backend` đều đã được liên kết với `@shared/types`. Khi lập trình, luôn import trực tiếp từ thư viện:

```typescript
// Trong React Component hoặc NestJS Service:
import {
  RentalAgreement,
  CreateBookingDto,
  VehicleStatus,
  TransferOrder,
} from '@shared/types';
```

---

## 🔄 4. Quy Trình Cập Nhật Schema (Ngăn Chặn Schema Drift)

Khi cần thay đổi một trường dữ liệu hoặc thêm một DTO mới:
1. **Bước 1**: Cập nhật định nghĩa trong `Shared/types/src/index.ts`.
2. **Bước 2**: Chạy lệnh build thư viện types:
   ```bash
   npm --prefix Shared/types run build
   ```
3. **Bước 3**: Cập nhật mô tả tương ứng trong `Shared/api-contract/openapi.yaml`.
4. **Bước 4**: Cả Frontend và Backend sẽ lập tức nhận được kiểu dữ liệu mới thông qua TypeScript IntelliSense.
