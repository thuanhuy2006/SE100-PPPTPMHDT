# Đặc Tả Nghiệp Vụ Cốt Lõi & Thuật Toán (Rental Agreements & Transfer Orders)

> **Phụ trách**: Thuận  
> **Cơ sở tài liệu**: Báo cáo tiến độ đợt 1 (SE100) + `GEMINI.md` + `README.md`  
> **Phạm vi**: Database Migration (`002_*.sql`), `@shared/types`, OpenAPI Contract (`openapi.yaml`), NestJS Modules (`rental-agreements`, `transfer-orders`) và Bộ Kiểm thử Tự động (`node:test`).

---

## 1. Mở Rộng Schema Cơ Sở Dữ Liệu (`002_core_algorithms_and_report_alignment.sql`)

Tuân thủ quy tắc **Immutable Migrations**, giữ nguyên 100% tương thích ngược với 12 bảng hiện tại (để không ảnh hưởng đến module của Trạng và Sang) và bổ sung các cột/ràng buộc từ Báo cáo tiến độ đợt 1:

1. **`customers` (Hồ sơ pháp lý & Quy tắc GPLX 01/01/2025 - Mục 6.1, 6.2, 7.3)**:
   - `date_of_birth` (`date`, nullable): Kiểm tra đủ 18 tuổi.
   - `nationality` (`varchar(80)`, default `'VN'`): Phân biệt khách trong nước và khách nước ngoài.
   - `license_class` (`varchar(20)`, default `'A1'`): Hạng bằng (`A1`, `A`, `A2`, `INTERNATIONAL`).
   - `license_issue_date` (`date`, nullable): Mốc cấp GPLX (trước hay từ `2025-01-01`).
   - `license_expiry_date` (`date`, nullable): Kiểm tra hiệu lực GPLX vượt qua ngày trả dự kiến.
   - `kyc_status` (`varchar(30)`, default `'PRE_VERIFIED'`): `PENDING`, `PRE_VERIFIED`, `ORIGINAL_VERIFIED`.
   - `refund_bank_account` (`text`, nullable): Tài khoản nhận hoàn tiền cọc/tiền thuê.

2. **`vehicles` (Bảo dưỡng định kỳ & Trạng thái Thất lạc - Mục 6.1, 6.7, 6.11, 6.12)**:
   - Mở rộng `status` CHECK constraint: bổ sung `'LOST'` (Thất lạc khi không thu hồi được).
   - `maintenance_interval_km` (`int`, default `5000`): Chu kỳ ODO bảo dưỡng định kỳ.
   - `last_maintenance_odo` (`int`, default `0`): ODO lần bảo dưỡng gần nhất (ngưỡng kế tiếp = `last_maintenance_odo + maintenance_interval_km`).

3. **`promotions` (Điều kiện khuyến mãi theo dòng xe, số ngày, chi nhánh - FR-28, Mục 6.13)**:
   - `min_rental_days` (`int`, default `1`): Số ngày thuê tối thiểu.
   - `applicable_model_ids` (`uuid[]`, nullable): Danh sách dòng xe áp dụng (`NULL` = tất cả).
   - `applicable_branch_ids` (`uuid[]`, nullable): Danh sách chi nhánh nhận áp dụng (`NULL` = tất cả).

4. **`rental_agreements` (Đa kênh Walk-in/Online, Sửa/Hủy, Quá hạn, Sự cố - Mục 6.1, 6.4–6.11)**:
   - Mở rộng `status` CHECK constraint: bổ sung `'INCIDENT_PROCESSING'` (Đang xử lý sự cố).
   - `rental_channel` (`varchar(20)`, default `'ONLINE'`): `'ONLINE' | 'WALK_IN'`.
   - `is_overdue` (`boolean`, default `false`): Cờ quá hạn khi quá mốc trả chuẩn (20:00 + ân hạn).
   - `overdue_flagged_at` (`timestamptz`, nullable): Thời điểm đánh dấu quá hạn (để tính 24h chuyển sang Sự cố).
   - `cancel_reason` (`varchar(40)`, nullable): `'CUSTOMER_CANCELLED' | 'NO_SHOW' | 'PAYMENT_FAILED' | 'CUSTOMER_FAULT' | 'COMPANY_FAULT'`.
   - `refund_amount` (`numeric(12,2)`, default `0`): Số tiền hoàn lại khi hủy hợp lệ hoặc dừng do lỗi doanh nghiệp.
   - `buffer_days` (`int`, default `1`): Số ngày đệm áp dụng cho hợp đồng.

5. **`transfer_orders` & `transfer_order_items` (Xe tải điều chuyển & Kiểm đếm trạm đích - Mục 6.10, FR-22, FR-23)**:
   - Trên `transfer_orders`:
     - `truck_license_plate` (`varchar(30)`, nullable): Biển số xe tải chuyên dụng.
     - `driver_name` (`varchar(150)`, nullable): Tên tài xế xe tải.
     - `driver_phone` (`varchar(20)`, nullable): SĐT tài xế.
     - `expected_departure_at` (`timestamptz`, nullable): Thời gian xuất phát dự kiến.
     - `expected_arrival_at` (`timestamptz`, nullable): Thời gian đến dự kiến.
   - Trên `transfer_order_items`:
     - Mở rộng `status` CHECK constraint: bổ sung `'DAMAGED'`, `'MISSING'`.
     - `condition_note` (`text`, nullable): Ghi chú hiện trạng khi bốc/nhận xe.

---

## 2. Thuật Toán & Quy Tắc Nghiệp Vụ Trong `rental-agreements`

### 2.1. Thuật toán Kiểm tra Lịch xe trống & Vị trí dự kiến (`[AGREEMENT-ALGO-01]`)
Với yêu cầu tra cứu tại chi nhánh nhận $C$, dòng xe $M$, khoảng thời gian $[N_1, N_2]$, số lượng yêu cầu $Q$, số ngày đệm $B$ (mặc định $B = 1$ ngày):
1. **Lọc tập xe ứng viên thuộc dòng xe $M$**:
   - Trạng thái xe không thuộc nhóm loại trừ vĩnh viễn/khóa cứng (`status NOT IN ('DECOMMISSIONED', 'LOST', 'MAINTENANCE')`).
   - Bảo hiểm TNDS bắt buộc còn hiệu lực qua $N_2$: `insurance_expiry_date IS NULL OR insurance_expiry_date > N2::date`.
   - Chưa chạm ngưỡng bảo dưỡng bắt buộc: `odometer < (last_maintenance_odo + maintenance_interval_km)`.
2. **Xác định Lịch biểu bận (Vehicle Schedule) của từng xe vật lý $v$**:
   - Các khoảng bận đã gán xe cụ thể (`vehicle_id = v.vehicle_id`) từ:
     - Hợp đồng đang hoạt động (`status IN ('CONFIRMED', 'CHECKED_OUT', 'INCIDENT_PROCESSING')` hoặc `status = 'PENDING_DEPOSIT' AND booking_expires_at > now()`, loại trừ `excludeAgreementId` nếu đang sửa đặt chỗ) có mở rộng khoảng đệm $[pickup - B\text{ ngày}, return + B\text{ ngày}]$.
     - Lệnh điều chuyển đang mở (`status IN ('PENDING', 'APPROVED', 'IN_TRANSIT')`) có khoảng $[expected\_departure, expected\_arrival]$.
   - Kiểm tra **không trùng lịch**: Nếu bất kỳ khoảng bận (đã cộng ngày đệm $B$) nào của xe $v$ giao với $[N_1, N_2]$ thì xe $v$ không khả dụng.
   - Kiểm tra **Vị trí dự kiến của xe $v$ vào thời điểm $N_1$**:
     - Lấy khoảng bận cuối cùng của xe $v$ kết thúc trước hoặc tại $N_1 - B\text{ ngày}$:
       - Nếu là hợp đồng thuê xe: vị trí dự kiến = `return_branch_id`.
       - Nếu là lệnh điều chuyển: vị trí dự kiến = `to_branch_id`.
       - Nếu không có khoảng bận nào kết thúc trước $N_1$: vị trí dự kiến = `v.current_branch_id` (nhưng nếu `v.status = 'IN_TRANSIT'` mà không tìm thấy lệnh kết thúc trước $N_1$ thì loại).
     - Xe $v$ hợp lệ khi và chỉ khi `expectedBranchAt(v, N1) === C`.
   - Tổng số xe vật lý thỏa mãn = `physicalSupplyAtBranch`.
3. **Trừ số suất đặt trước chưa gán xe cụ thể (`vehicle_id IS NULL`) của dòng xe $M$**:
   - Xét các mục hợp đồng đặt trước (`vehicle_id IS NULL`, `model_id = M`, hợp đồng ở trạng thái hoạt động, loại trừ `excludeAgreementId`):
     - **Trường hợp 1 (Chồng lấn khoảng thuê có tính ngày đệm)**: `pickup_branch_id = C` và khoảng $[expected\_pickup\_at - B, expected\_return\_at + B]$ giao với $[N_1, N_2]$.
     - **Trường hợp 2 (Đơn 1 chiều rút xe khỏi trạm $C$ trước $N_1$)**: `pickup_branch_id = C` và `return_branch_id != C` và `expected_pickup_at <= N1` (vì đơn này chưa gán xe vật lý nên sẽ rút 1 xe bất kỳ từ nguồn cung của trạm $C$ sang trạm khác mà chưa được phản ánh vào lịch xe cụ thể).
     - *(Lưu ý chuẩn Mục 6.1: Hợp đồng đặt trước chưa gán xe trả về $C$ không được tính là nguồn cung tại $C$).*
   - Tổng số suất bị chiếm bởi đơn chưa gán xe = `unassignedDemandAtBranch`.
4. **Kết quả Suất trống & Đề xuất thay thế (FR-04, Mục 6.3)**:
   - `remainingSlots = Math.max(0, physicalSupplyAtBranch - unassignedDemandAtBranch)`.
   - `available = remainingSlots >= Q`.
   - Nếu `available === false`, tự động tìm và trả về `alternatives`:
     - `alternativeModels`: Các dòng xe cùng `vehicle_type` (hoặc phân khối tương đương) tại chi nhánh $C$ có `remainingSlots >= Q`.
     - `alternativeBranches`: Các chi nhánh đang hoạt động khác có `remainingSlots >= Q` cho đúng dòng xe $M$.

### 2.2. Kiểm tra Pháp lý & Hạng bằng lái xe 01/01/2025 (FR-06, Mục 7.3)
- Khách hàng không bị khóa (`is_restricted === false`) và không có `receivable_debts` trạng thái `UNPAID` quá hạn (`due_date < current_date` hoặc bất kỳ nợ `UNPAID`).
- Nếu có `date_of_birth`: tuổi tại ngày nhận xe $\ge 18$.
- Nếu có `license_expiry_date`: `license_expiry_date >= expected_return_at::date`.
- Kiểm tra hạng bằng (`license_class`, `license_issue_date`) với phân khối xe (`displacement`, `vehicle_type`):
  - Xe điện (`ELECTRIC`) hoặc `displacement <= 50`: hợp lệ với mọi bằng `A1`, `A`, `A2`, `INTERNATIONAL`.
  - Nếu `license_class === 'A1'`:
    - Cấp trước `2025-01-01`: cho phép `displacement < 175`. Nếu `displacement >= 175` $\rightarrow$ ném `BadRequestException`.
    - Cấp từ `2025-01-01` trở đi (hoặc không rõ ngày cấp): cho phép `displacement <= 125`. Nếu `displacement > 125` $\rightarrow$ ném `BadRequestException`.
  - Nếu `license_class IN ('A', 'A2', 'INTERNATIONAL')`: cho phép mọi phân khối.

### 2.3. Tính Giá, Tự động chọn Khuyến mãi cao nhất & Đặt xe Online / Walk-in (`[AGREEMENT-01]`, FR-05, FR-28, Mục 6.4, 6.5)
- Số ngày thuê: `rentalDays = Math.max(1, Math.ceil((returnAt - pickupAt) / 86_400_000))`.
- Tổng tiền thuê gốc: `total_rental_amount = sum(daily_rent_price * rentalDays)`.
- **Khuyến mãi**:
  - Nếu truyền `promotion_code`: kiểm tra tính hợp lệ (thời gian, `min_rental_amount`, `min_rental_days`, `applicable_model_ids`, `applicable_branch_ids`, `used_count < usage_limit`).
  - Nếu không truyền `promotion_code`: tự động quét tất cả chương trình `ACTIVE` hợp lệ trong dịp lễ và chọn chương trình có `discount_amount` **cao nhất** (FR-28).
- **Chế độ Đặt trước (`ONLINE` hoặc Walk-in hẹn nhận sau)**:
  - `deposit_amount = Math.round((total_rental_amount - discount_amount) * depositRate)` (mặc định `depositRate = 0.3`).
  - `remaining_amount = total_rental_amount - discount_amount - deposit_amount`.
  - `status = 'PENDING_DEPOSIT'`, `booking_expires_at = now() + 15 phút`.
- **Chế độ Thuê trực tiếp nhận ngay tại quầy (`WALK_IN` với `immediate_checkout = true`)**:
  - Không qua khóa giữ chỗ 15 phút (`booking_expires_at = null`).
  - Không tách thu cọc riêng (`deposit_amount = 0`, `remaining_amount = total_rental_amount - discount_amount`).
  - `status = 'CONFIRMED'`. Nếu truyền kèm `vehicle_id` trong từng item thì gán xe vật lý luôn trong cùng luồng.

### 2.4. Sửa đặt chỗ (`modifyBooking` - FR-08, Mục 6.6)
- Chỉ cho phép sửa khi hợp đồng ở trạng thái `PENDING_DEPOSIT` hoặc `CONFIRMED` và trước ngày nhận xe.
- Kiểm tra lại suất trống với `excludeAgreementId = agreementId`.
- Kiểm tra lại khuyến mãi: nếu hợp đồng cũ có `promotion_id` và thông tin mới vẫn thỏa điều kiện của khuyến mãi đó thì giữ nguyên công thức ưu đãi của chương trình đó; ngược lại tự động tính theo chương trình hợp lệ mới tốt nhất.
- **Quy tắc tiền cọc khi sửa**:
  - Gọi `paidDeposit` là số tiền cọc khách đã thực đóng (`payment_status === 'DEPOSITED' ? old.deposit_amount : 0`).
  - Gọi `standardNewDeposit = Math.round(newNetAmount * 0.3)`.
  - Nếu `newNetAmount > oldNetAmount` (tăng giá): `newDepositAmount = standardNewDeposit`, số cọc cần thu thêm `additional_deposit_required = Math.max(0, newDepositAmount - paidDeposit)`.
  - Nếu `newNetAmount <= oldNetAmount` (giảm hoặc bằng giá): **giữ nguyên số cọc đã đóng** (`newDepositAmount = paidDeposit > 0 ? paidDeposit : standardNewDeposit`), `additional_deposit_required = 0`, toàn bộ `paidDeposit` được cấn trừ vào `remaining_amount = Math.max(0, newNetAmount - newDepositAmount)`.

### 2.5. Hủy đặt xe & Chính sách Hoàn/Mất cọc (`cancelBooking` - `[AGREEMENT-04]`, FR-08, Mục 6.6, Kịch bản 1, 2, 3)
- Giải phóng mọi xe vật lý đã gán (`status = 'AVAILABLE'`), chuyển items sang `CANCELLED` và hợp đồng sang `CANCELLED`.
- Phân loại lý do hủy (`cancel_reason`):
  - `CUSTOMER_CANCELLED` (Khách chủ động hủy trước mốc không đến nhận xe) hoặc `COMPANY_FAULT` (Lỗi doanh nghiệp: xe hỏng, hết xe tương đương): Nếu đã đóng cọc (`payment_status IN ('DEPOSITED', 'FULLY_PAID')`), tính `refund_amount = deposit_amount` (100% cọc) và ghi nhận giao dịch `REFUND`.
  - `NO_SHOW` (Quá mốc không đến nhận xe), `CUSTOMER_FAULT` (Từ chối giao xe do lỗi giấy tờ/thanh toán của khách), hoặc `PAYMENT_FAILED` (Quá 15 phút): Khách mất 100% cọc (`refund_amount = 0`).

### 2.6. Gia hạn khi đang thuê, Đổi xe tương đương & Quá hạn / Sự cố (FR-12, FR-17, FR-30, Mục 6.7, 6.11)
- **Gia hạn (`extendRental`)**:
  - Hợp đồng phải đang `CHECKED_OUT`.
  - Kiểm tra từng xe đang thuê: bảo hiểm TNDS còn hạn qua `new_expected_return_at` VÀ `odometer < last_maintenance_odo + maintenance_interval_km`. Nếu vi phạm $\rightarrow$ ném `ConflictException` yêu cầu mang xe về trạm đổi xe (Kịch bản 10).
  - Tính tiền thuê bổ sung `additionalAmount = sum(daily_price * extraDays)`, cộng vào `total_rental_amount` và `remaining_amount`.
  - Kiểm tra suất trống tại trạm trả sau khi gia hạn: nếu việc gia hạn làm âm suất trống cho các đặt chỗ sắp tới thì trả về `shortageWarning: true` để cảnh báo Quản lý điều phối.
- **Đổi xe tương đương (`swapVehicle` - Kịch bản 3, 5)**:
  - Cho phép đổi xe trên mục hợp đồng (`CONFIRMED`, `CHECKED_OUT`, `INCIDENT_PROCESSING`) sang xe mới `AVAILABLE` có cùng dòng xe hoặc dòng xe tương đương/cao hơn (`daily_rent_price >= item.daily_price`), **giữ nguyên đơn giá thuê ban đầu trên hợp đồng** (không tăng giá khách). Xe cũ chuyển sang `MAINTENANCE` (nếu đổi do hỏng/sự cố) hoặc `AVAILABLE`.
- **Quá hạn & Sự cố (`evaluateOverdueAndIncidents` - FR-17, Kịch bản 12)**:
  - Mốc trả chuẩn: 20:00 tối ngày trả dự kiến + thời gian ân hạn (mặc định 2 giờ).
  - Nếu `status = 'CHECKED_OUT'` và đã qua mốc trả chuẩn + ân hạn: bật `is_overdue = true`, tính số ngày trễ `lateDays = Math.ceil(overdueHours / 24)` và tiền thuê trễ dự kiến.
  - Nếu quá 24 giờ kể từ mốc quá hạn mà chưa liên lạc/thu hồi được: chuyển hợp đồng sang `INCIDENT_PROCESSING`, chuyển xe sang `LOST` (Thất lạc), khóa lịch xe và tạo khoản `receivable_debts` cho tiền thuê quá hạn + bồi thường.

---

## 3. Thuật Toán & Quy Tắc Nghiệp Vụ Trong `transfer-orders`

1. **Cảnh báo Ngưỡng báo động & Thiếu suất (`getBranchBalancingAlerts` - FR-21, Mục 6.10)**:
   - Quét các chi nhánh hoạt động:
     - **Cảnh báo gần đầy (`NEAR_FULL`)**: Khi `currentVehicleCount / max_capacity * 100 >= target_capacity_rate` (mặc định 85%).
     - **Cảnh báo thiếu suất (`MODEL_SHORTAGE`)**: Khi một dòng xe tại chi nhánh có `remainingSlots <= 1` (hoặc thiếu suất cho đặt chỗ trong 3 ngày tới).
2. **Tạo lệnh điều chuyển xe tải (`createTransferOrder` - `[TRANSFER-01]`, FR-22, Mục 6.10)**:
   - Kiểm tra `from_branch_id !== to_branch_id`, danh sách `vehicle_ids` không rỗng.
   - Kiểm tra các xe đều ở `from_branch_id` và `status === 'AVAILABLE'`.
   - **Kiểm tra KHÔNG làm thiếu suất đặt trước tại trạm xuất phát (FR-22)**:
     - Nhóm `vehicle_ids` theo `model_id`. Với mỗi `model_id` có số xe rút đi là $K$, kiểm tra suất trống tại `from_branch_id` trong khoảng 7 ngày tới (hoặc khoảng điều chuyển): phải còn ít nhất $K$ suất trống (`remainingSlots >= K`). Nếu `remainingSlots < K` $\rightarrow$ ném `ConflictException('Removing selected vehicles would cause a shortage for upcoming bookings at source branch')`.
   - **Kiểm tra sức chứa tối đa tại trạm đích (`[TRANSFER-01]`)**:
     - Gọi kiểm tra sức chứa trạm đích (`currentCount + vehicle_ids.length <= max_capacity`). Nếu vượt `max_capacity` $\rightarrow$ ném `ConflictException`.
   - Lưu `transfer_orders` kèm thông tin xe tải (`truck_license_plate`, `driver_name`, `driver_phone`, `expected_departure_at`, `expected_arrival_at`) và `transfer_order_items`.
3. **Duyệt lệnh điều chuyển (`approveTransferOrder` - `[TRANSFER-02]`)**:
   - Kiểm tra trạng thái `PENDING`.
   - Kiểm tra cứng sức chứa trạm đích (`currentCount + itemsCount <= max_capacity`), nếu vượt ném `ConflictException`.
   - Kiểm tra lại không làm hụt suất đặt trước tại trạm nguồn.
   - Cập nhật `status = 'APPROVED'`, khóa các xe trong lệnh sang `status = 'RESERVED'`.
4. **Xuất bến (`dispatchTransfer` - `[TRANSFER-03]`, FR-23)**:
   - Kiểm tra trạng thái `APPROVED` và tính đơn điệu của ODO (`odometer_at_dispatch >= vehicle.odometer`).
   - Cập nhật từng xe sang `IN_TRANSIT`, lưu `odometer_at_dispatch`, `dispatched_at`, chuyển lệnh sang `IN_TRANSIT`.
5. **Tiếp nhận tại trạm đích & Xử lý xe hư hỏng/thiếu (`receiveTransfer` - `[TRANSFER-04]`, FR-23, Mục 6.10 Bước 4)**:
   - Kiểm tra trạng thái `IN_TRANSIT`.
   - Với từng xe trong lệnh:
     - Kiểm tra `odometer_at_receipt >= odometer_at_dispatch`.
     - Nếu xe tiếp nhận bình thường (`is_damaged = false/undefined`): chuyển `current_branch_id = order.to_branch_id`, `status = 'AVAILABLE'`, `item.status = 'RECEIVED'`.
     - Nếu xe bị hư hỏng trong quá trình vận chuyển (`is_damaged = true`): chuyển `current_branch_id = order.to_branch_id`, `status = 'MAINTENANCE'` (để sang luồng bảo dưỡng/sửa chữa theo Mục 6.10 Bước 4), `item.status = 'DAMAGED'`, lưu `condition_note`.
   - Cập nhật lệnh sang `COMPLETED` (`completed_at = now()`). Trigger DB chỉ chuyển `AVAILABLE` cho các xe có `transfer_order_items.status = 'RECEIVED'`.
