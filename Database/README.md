# Database Schema & Migration Guide

Thư mục `Database/` chứa toàn bộ cấu trúc cơ sở dữ liệu quan hệ (PostgreSQL / Supabase) phục vụ cho **Hệ thống Dịch vụ Cho Thuê Xe Máy (SE100)**.

Toàn bộ cấu trúc bảng, chỉ mục (Index), Triggers tự động và chính sách bảo mật hàng (Row Level Security - RLS) được lưu trữ tại:
* 📄 **File Schema hoàn chỉnh**: [`Database/Initial.sql`](file:///d:/Workspace/SE100_DichVuThueXe/Database/Initial.sql)
* 🗂 **Thư mục Migrations**: [`Database/migrations/001_initial_schema.sql`](file:///d:/Workspace/SE100_DichVuThueXe/Database/migrations/001_initial_schema.sql)

---

## 📊 1. Danh sách 12 Bảng Dữ Liệu (Entity Relationship Overview)


### Chi tiết các bảng:
1. **`branches`**: Danh sách chi nhánh/điểm thuê xe, theo dõi công suất sức chứa tối đa (`max_capacity`) và tỷ lệ mục tiêu (`target_capacity_rate`).
2. **`customers`**: Hồ sơ khách hàng, liên kết với tài khoản Supabase Auth (`user_id`), lưu thông tin CCCD/Passport, bằng lái xe, trạng thái tín nhiệm (`is_restricted`).
3. **`staffs`**: Nhân viên vận hành trực thuộc từng trạm (`branch_id`), phân cấp quyền hạn (`ADMIN`, `MANAGER`, `STAFF`).
4. **`vehicle_models`**: Danh mục các dòng xe (Vision, Air Blade, Exciter...), loại xe (`SCOOTER`, `SEMI_AUTOMATIC`, `MANUAL_CLUTCH`, `ELECTRIC`), đơn giá thuê theo ngày (`daily_rent_price`).
5. **`vehicles`**: Từng chiếc xe vật lý cụ thể (biển số xe, số km ODO hiện tại, hạn bảo hiểm TNDS, trạm hiện tại, trạng thái: `AVAILABLE`, `RESERVED`, `RENTED`, `MAINTENANCE`, `IN_TRANSIT`, `CLEANING`, `DECOMMISSIONED`).
6. **`promotions`**: Mã giảm giá, voucher khuyến mãi (giảm theo `%` hoặc số tiền cố định, đơn tối thiểu, giới hạn lượt dùng).
7. **`rental_agreements`**: Hợp đồng thuê xe, trạm nhận/trả, thời gian thuê, tính toán tiền cọc 30%, thời hạn thanh toán cọc 15 phút (`booking_expires_at`), trạng thái đơn (`PENDING_DEPOSIT`, `CONFIRMED`, `CHECKED_OUT`, `COMPLETED`, `CANCELLED`).
8. **`rental_agreement_items`**: Chi tiết từng xe thuê trong hợp đồng, phụ kiện đi kèm (mũ bảo hiểm, áo mưa, giá đỡ điện thoại), ODO nhận/trả, ảnh kiểm tra 4 góc xe, phí phạt phát sinh (`penalty_amount`).
9. **`receivable_debts`**: Công nợ phải thu của khách hàng (bồi thường hư hỏng, mất phụ kiện, trễ hạn, phạt nguội giao thông).
10. **`payment_transactions`**: Giao dịch dòng tiền (Cọc, Thanh toán tiền thuê, Phụ thu, Trả nợ, Hoàn tiền; qua Tiền mặt, Chuyển khoản, VNPAY).
11. **`transfer_orders`**: Lệnh điều chuyển xe giữa các chi nhánh (`PENDING`, `APPROVED`, `IN_TRANSIT`, `COMPLETED`, `CANCELLED`).
12. **`transfer_order_items`**: Danh sách các xe cụ thể trong lệnh điều chuyển, ghi nhận ODO lúc xuất bến và ODO lúc nhập bến.

---

## ⚡ 2. Database Triggers Tự Động Hóa Nghiệp Vụ

Hệ thống tích hợp sẵn các Triggers cấp Database để đảm bảo dữ liệu luôn đồng bộ:

1. **`update_updated_at_column()`**:
   * Tự động cập nhật cột `updated_at = CURRENT_TIMESTAMP` cho toàn bộ các bảng trước khi bản ghi được `UPDATE`.
2. **`trg_auto_update_vehicle_location`** (Trigger trả xe):
   * Khi `rental_agreements.status` chuyển sang `COMPLETED`:
   * Tự động dời vị trí của tất cả các xe trong hợp đồng sang trạm trả (`current_branch_id = return_branch_id`) và chuyển trạng thái xe sang `CLEANING` (Chờ vệ sinh/kiểm tra).
3. **`trg_auto_update_vehicle_transfer`** (Trigger điều chuyển xe):
   * Khi `transfer_orders.status` chuyển sang `COMPLETED`:
   * Tự động dời vị trí các xe điều chuyển sang trạm đích (`current_branch_id = to_branch_id`) và chuyển trạng thái xe về `AVAILABLE` để sẵn sàng cho thuê.

---

## 🔒 3. Bảo Mật Cấp Hàng (Row Level Security - RLS)

Toàn bộ 12 bảng dữ liệu đều đã được kích hoạt tính năng **Row Level Security (RLS)**:
* **Quyền đọc công khai (Public Read)**: Khách chưa đăng nhập vẫn có thể xem danh sách chi nhánh hoạt động (`branches`), danh mục dòng xe (`vehicle_models`), xe sẵn sàng (`vehicles`) và mã khuyến mãi còn hạn (`promotions`).
* **Quyền riêng tư khách hàng (Supabase Auth)**: Khách hàng chỉ có thể xem và cập nhật hồ sơ cá nhân, hợp đồng thuê xe, giao dịch và công nợ gắn liền với `auth.uid() = user_id`.
* **Backend Quyền Quản trị**: Backend NestJS sử dụng `SUPABASE_SERVICE_ROLE_KEY` thông qua `SupabaseService` để xử lý các nghiệp vụ nội bộ của nhân viên và quản lý trạm.

---

## 🛠 4. Quy tắc Quản lý Migrations

1. **Đặt tên file migration**:
   * Tuân theo định dạng: `[Số thứ tự]_[Tên mô tả].sql`.
   * Ví dụ: `001_initial_schema.sql`, `002_add_feedback_table.sql`.
2. **Nguyên tắc bất biến (Immutability)**:
   * **Tuyệt đối không sửa đổi** nội dung của các file migration đã được chạy lên môi trường chung (Production / Remote Supabase).
   * Mọi thay đổi về cấu trúc bảng (thêm cột, sửa kiểu dữ liệu) phải được viết trong một file migration mới tiếp theo.
3. **Cách áp dụng migration & seed vào Supabase**:
   * Mở giao diện **Supabase Dashboard** $\rightarrow$ **SQL Editor**.
   * Nếu database của bạn đã chạy `001`–`003` và cần đồng bộ lên `011` + nạp dữ liệu mẫu một lần: mở [`Database/supabase_sync_and_seed.sql`](file:///c:/Github/SE100-PPPTPMHDT/Database/supabase_sync_and_seed.sql), dán toàn bộ vào SQL Editor và nhấn **RUN** (script hoàn toàn idempotent, chạy lại trên DB đã có `011` cũng an toàn).
   * Hoặc chạy tuần tự các file trong `Database/migrations/` (`001` đến `011`, theo thứ tự ở mục 4 bên dưới) rồi chạy [`Database/seed.sql`](file:///c:/Github/SE100-PPPTPMHDT/Database/seed.sql).
4. **Thứ tự migration hiện có và hai file số `010`**:
   * Thứ tự chạy: `001` → `009` → `010_vehicle_gps_revoke_public_read.sql` → `010_maintenance_vehicle_sync_trigger.sql` → `011_atomic_write_plan.sql`.
   * Có **hai file cùng số `010`** do hai PR được gộp song song. Hai file không phụ thuộc nhau (một file thu hồi quyền đọc GPS công khai, một file tạo trigger bảo dưỡng cần bảng của `009`), đều idempotent nên chạy theo thứ tự nào cũng được.
   * **Không đổi tên** hai file này: cả hai đã được chạy tay trên Supabase chung, repo không có bảng theo dõi phiên bản migration, và theo nguyên tắc bất biến ở trên thì file đã chạy giữ nguyên. Migration tiếp theo dùng số **`012`**.
   * `016_operations_payments_scheduler_hardening.sql` (*đã chạy trên Supabase chung ngày 23/12/2026*) (TRẠNG — `BE2-11`, `BE2-13`, `BE2-15`, `BE2-18`): tạo bucket riêng tư `inspection-photos`, tách cột phí (`late_fee`, `damage_fee`, `accessory_fee`, `cleaning_fee`), thêm 4 cột chữ ký giao/nhận trên `rental_agreements`, thêm `expires_at` + unique index hoàn tiền trên `payment_transactions`, và cập nhật lý do `DEPOSIT_EXPIRED` cho đơn hết hạn cọc.
5. **Migration của BE1 (THUẬN): `013`, `014`** (*đã chạy trên Supabase chung ngày 23/12/2026*):
   * `013_transfer_orders_write_plan.sql` (BE1-12): cho `fn_apply_write_plan` ghi `transfer_orders`, `transfer_order_items`. Chạy sau `011_atomic_write_plan.sql`. **Phải chạy trước khi deploy backend có BE1-12**, nếu không mọi thao tác điều chuyển trả lỗi `table transfer_orders is not allowed`.
   * `014_booking_locked_create.sql` (BE1-09): hàm `fn_create_booking_locked`, tạo đơn có khóa theo (chi nhánh, dòng xe). Chạy sau `013`. Chưa chạy thì backend vẫn tạo đơn nguyên tử nhưng không có khóa chống hai khách giành chiếc xe cuối.
   * Cả hai chỉ dùng `CREATE OR REPLACE FUNCTION`, chạy lại an toàn. Migration tiếp theo theo bảng phân công trong `docs/backend-task-allocation.md` (mục 7).
