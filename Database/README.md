# Database Schema & Migration Guide

Thư mục `Database/` chứa toàn bộ cấu trúc cơ sở dữ liệu quan hệ (PostgreSQL / Supabase) phục vụ cho **Hệ thống Dịch vụ Cho Thuê Xe Máy (SE100)**.

Toàn bộ cấu trúc bảng, chỉ mục (Index), Triggers tự động và chính sách bảo mật hàng (Row Level Security - RLS) được lưu trữ tại:
* 🗂 **Thư mục Migrations (schema đầy đủ, mới nhất)**: [`Database/migrations/`](migrations/). Database mới thì chạy lần lượt các file theo thứ tự ở mục 4.
* 📄 [`Database/Initial.sql`](Initial.sql): schema ban đầu, chỉ để tham khảo. File này **đã cũ** (thiếu nhiều bảng và cột), không dùng để tạo database và không chạy được `seed.sql` sau nó.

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
   * Tự động dời các xe còn ở ngoài (hạng mục đang `CHECKED_OUT`) sang trạm trả (`current_branch_id = return_branch_id`) và chuyển trạng thái xe sang `CLEANING` (Chờ vệ sinh/kiểm tra). Xe đã trả trước đó không bị đụng tới.
3. **`trg_auto_update_vehicle_transfer`** (Trigger điều chuyển xe):
   * Khi `transfer_orders.status` chuyển sang `COMPLETED`:
   * Tự động dời vị trí các xe điều chuyển sang trạm đích (`current_branch_id = to_branch_id`) và chuyển trạng thái xe về `AVAILABLE` để sẵn sàng cho thuê.

---

## 🔒 3. Bảo Mật Cấp Hàng (Row Level Security - RLS)

Toàn bộ 12 bảng dữ liệu đều đã được kích hoạt tính năng **Row Level Security (RLS)**:
* **Quyền đọc công khai (Public Read)**: Khách chưa đăng nhập vẫn có thể xem danh sách chi nhánh hoạt động (`branches`), danh mục dòng xe (`vehicle_models`), xe sẵn sàng (`vehicles`) và mã khuyến mãi còn hạn (`promotions`).
* **Quyền riêng tư khách hàng (Supabase Auth)**: Khách hàng chỉ có thể xem hồ sơ cá nhân, hợp đồng thuê xe, giao dịch và công nợ gắn liền với `auth.uid() = user_id`. Khách sửa hồ sơ qua Backend, không ghi thẳng vào bảng `customers` (migration `022`).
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
   * Nếu database của bạn đã chạy `001`–`003` và cần đồng bộ lên mới nhất + nạp dữ liệu mẫu một lần: mở `Database/supabase_sync_and_seed.sql`, dán toàn bộ vào SQL Editor và nhấn **RUN** (script idempotent, chạy lại nhiều lần vẫn an toàn: phần dữ liệu mẫu chỉ thêm dòng còn thiếu, không ghi đè dữ liệu đang có).
   * Hoặc chạy tuần tự các file trong `Database/migrations/` (theo thứ tự ở mục 4 bên dưới) rồi chạy `Database/seed.sql`.
   * Trước buổi báo cáo: chạy thêm `Database/demo_data.sql` để danh sách, báo cáo và bản đồ GPS có số liệu mẫu. Chạy đúng ngày báo cáo vì giờ hẹn tính từ lúc chạy.
4. **Thứ tự migration hiện có**:
   * `001_initial_schema.sql` → `009_maintenance_records.sql`
   * `010_vehicle_gps_revoke_public_read.sql` và `010_maintenance_vehicle_sync_trigger.sql` (hai file cùng số `010` do hai PR gộp song song, không phụ thuộc nhau và đều idempotent; **không đổi tên** vì đã chạy trên Supabase chung)
   * `011_atomic_write_plan.sql` và `011_kyc_documents_storage.sql` (hai file cùng số `011`, độc lập nhau)
   * `012_email_otps.sql` (bảng mã OTP xác thực email khi đăng ký & quên mật khẩu)
   * `013_transfer_orders_write_plan.sql` (*đã chạy trên Supabase chung ngày 23/12/2026*) (THUẬN — BE1-12): cho `fn_apply_write_plan` ghi `transfer_orders`, `transfer_order_items`. Chạy sau `011_atomic_write_plan.sql`.
   * `014_booking_locked_create.sql` (*đã chạy trên Supabase chung ngày 23/12/2026*) (THUẬN — BE1-09): hàm `fn_create_booking_locked`, tạo đơn có khóa theo (chi nhánh, dòng xe). Chạy sau `013`.
   * `015_nullable_kyc_and_storage_buckets.sql` (*đã chạy trên Supabase chung ngày 24/12/2026*) (SANG — BE3-10, BE3-11): cho phép `customers.id_number` để trống, xóa số CCCD/GPLX giả, tạo 3 bucket private `inspection-photos`, `incident-photos`, `evidence-photos`.
   * `016_operations_payments_scheduler_hardening.sql` (*đã chạy trên Supabase chung ngày 23/12/2026*) (TRẠNG — `BE2-11`, `BE2-13`, `BE2-15`, `BE2-18`): tạo bucket riêng tư `inspection-photos`, tách cột phí (`late_fee`, `damage_fee`, `accessory_fee`, `cleaning_fee`), thêm 4 cột chữ ký giao/nhận trên `rental_agreements`, thêm `expires_at` + unique index hoàn tiền trên `payment_transactions`, và cập nhật lý do `DEPOSIT_EXPIRED` cho đơn hết hạn cọc.
   * `017_security_advisor_hardening.sql` (*đã chạy trên Supabase chung ngày 24/12/2026*) (SANG — BE3-19): cố định `search_path = public` cho các hàm trigger, thu hồi quyền `EXECUTE` trên `public.rls_auto_enable()` khỏi `PUBLIC, anon, authenticated` và đảm bảo bật RLS toàn bộ bảng.
   * `018_maintenance_previous_vehicle_status.sql` (*đã chạy trên Supabase chung ngày 27/12/2026*) (SANG — BE3-24): lưu trạng thái xe trước khi vào gara để hủy phiếu bảo dưỡng thì trả xe về đúng trạng thái đó. Chạy sau `010_maintenance_vehicle_sync_trigger` và `017`.
   * `019_rental_item_vehicle_history.sql` (*đã chạy trên Supabase chung ngày 27/12/2026*) (THUẬN — BE1-24): bảng `rental_item_vehicle_history` lưu đoạn khách giữ từng xe khi đổi xe giữa chuyến (để tra phạt nguội của xe cũ), và cho `fn_apply_write_plan` ghi bảng này. Chạy sau `013`. Backend vẫn chạy khi chưa có 019 (bỏ qua bước ghi lịch sử).
   * `020_per_vehicle_return.sql` (*đã chạy trên Supabase chung ngày 28/12/2026*) (SINH — NV-01): trả xe từng chiếc ở trạm bất kỳ (`lock_version`, `actual_return_branch_id`, chữ ký theo xe), công nợ `UNPAID_RENTAL` và cột `source`, biểu phí theo loại và theo trạm, các cột cho hoàn tiền VNPAY; `fn_create_booking_locked` ghi được khoản chờ hoàn và không tính xe đã trả; trigger trả xe chỉ đụng tới xe còn ở ngoài; công nợ trả trễ có từ trước chuyển thành `source = RULE`. Chạy sau `019` và **trước khi** cập nhật backend có NV-01 (backend cũ vẫn chạy đúng khi đã có 020).
   * `021_system_settings_and_audit_logs.sql` (*đã chạy trên Supabase chung ngày 28/12/2026*) (SINH — NV-06): bảng `system_settings` (một dòng, 7 tham số nghiệp vụ), bảng `audit_logs` (chỉ thêm và đọc, không sửa hay xóa), `rental_agreements.late_grace_hours`, `customers.id_expiry_date`, `receivable_debts.incident_id` (công nợ sinh từ biên bản sự cố nào), và cho `fn_apply_write_plan` ghi thêm `vehicle_models`, `surcharge_policies`, `system_settings`, `audit_logs`. Chạy sau `020` và **trước khi** cập nhật backend có NV-06: thiếu `021` thì nhận trả xe, công nợ và đổi giá sẽ báo lỗi (backend cũ vẫn chạy đúng khi đã có 021).
   * `022_customers_revoke_direct_update.sql` (*đã có trên Supabase chung, kiểm tra ngày 28/12/2026*) (SANG): bỏ policy cho khách sửa thẳng bảng `customers`, vì khách tự mở khóa tài khoản và tự duyệt KYC được bằng cách gọi thẳng Supabase. Không phụ thuộc `020`, `021` hay phiên bản backend.
   * `023_english_display_fields.sql` (*đã có trên Supabase chung, kiểm tra ngày 28/12/2026*) (SINH — FE-WEB-03): cột tiếng Anh cho tên trạm, địa chỉ và mô tả xe, điền sẵn cho dữ liệu mẫu. Chạy **trước khi** cập nhật backend có FE-WEB-03, nếu không thì thêm hoặc sửa trạm và dòng xe sẽ báo lỗi.
   * `024_vehicle_images_bucket.sql` (*đã có trên Supabase chung, kiểm tra ngày 28/12/2026*) (SINH): kho công khai `vehicle-images` cho ảnh dòng xe tải lên từ admin. Supabase chung đã có sẵn kho này nên chưa chạy vẫn tải ảnh được; `024` chỉ thêm giới hạn 10 MB và loại file ảnh.
5. **Kiểm tra Supabase chung đã chạy đủ migration chưa** (BE3-20):
   * Dán `Database/check_shared_db.sql` vào SQL Editor và nhấn **RUN**. Script chỉ đọc, dòng nào `ok = false` thì làm theo cột `can_lam`.
   * Chạy xong migration nào thì ghi ngày chạy vào danh sách ở mục 4, giống `013`, `014`, `016`.

---

## 👤 5. Tạo tài khoản ADMIN đầu tiên trên Supabase

Sau khi chạy migration trên project Supabase mới, tạo tài khoản quản trị viên đầu tiên theo 2 bước:

1. **Tạo user trên Supabase Authentication**:
   * Vào **Supabase Dashboard** → **Authentication** → **Users** → **Add user** → **Create new user**.
   * Nhập email (vd. `admin@motogo.vn`) và mật khẩu, tick **Auto Confirm User**, rồi sao chép **User UID** (UUID).
2. **Liên kết hồ sơ ADMIN trong bảng `staffs`** (chạy trong **SQL Editor**, thay `<USER_UID>` bằng UUID vừa sao chép):
   ```sql
   INSERT INTO public.staffs (user_id, branch_id, full_name, phone, email, role, status)
   VALUES (
     '<USER_UID>',
     NULL,
     'Quản Trị Viên Hệ Thống',
     '0900000001',
     'admin@motogo.vn',
     'ADMIN',
     'ACTIVE'
   )
   ON CONFLICT (user_id) DO UPDATE
     SET role = 'ADMIN', status = 'ACTIVE';
   ```
3. **Bật bảo vệ mật khẩu đã lộ (Security Advisor)**:
   * Vào **Supabase Dashboard** → **Authentication** → **Attack Protection** (hoặc **Settings**) và bật **Prevent the use of leaked passwords**.
   * *Lưu ý*: Tính năng này yêu cầu **gói Supabase Pro** trở lên, chưa áp dụng được với **gói Free**.

## 👥 6. Tài khoản MANAGER và STAFF cho 3 chi nhánh mẫu

Làm sau khi đã có ADMIN (mục 5) và đã chạy `supabase_sync_and_seed.sql`:

1. Thêm `DEMO_ACCOUNT_PASSWORD=<mật khẩu tự chọn, tối thiểu 8 ký tự>` vào `.env` (không commit file này).
2. Xem trước: `npm run seed:accounts --workspace=Backend`. Lệnh này cũng báo cấu hình VNPAY sandbox và SMTP nào còn thiếu trong `.env`.
3. Tạo thật: `npm run seed:accounts --workspace=Backend -- --apply`. Chạy lại nhiều lần vẫn an toàn.

| Chi nhánh | MANAGER | STAFF |
|---|---|---|
| Trạm Bến xe Liên tỉnh | `manager.benxe@motogo.vn` | `staff.benxe@motogo.vn` |
| Trạm Chợ Đêm | `manager.chodem@motogo.vn` | `staff.chodem@motogo.vn` |
| Trạm Hồ Tuyền Lâm | `manager.tuyenlam@motogo.vn` | `staff.tuyenlam@motogo.vn` |

## ✉️ 7. Gửi OTP qua Supabase Edge Function `send-mail`

Dùng khi host của Backend chặn cổng SMTP (vd. Render Free). Mã nguồn: `supabase/functions/send-mail/index.ts`. Function gửi qua Gmail cổng 465 và chỉ nhận lời gọi có khóa `service_role` hoặc `secret` của project.

1. **Supabase Dashboard** → **Edge Functions** → **Secrets**: thêm `GMAIL_USER` (địa chỉ Gmail) và `GMAIL_APP_PASSWORD` (App Password 16 ký tự, không phải mật khẩu Gmail).
2. Đặt `MAIL_VIA_SUPABASE=true` cho Backend rồi khởi động lại. Các biến `SMTP_*` khi đó không được dùng.
3. Sửa function thì deploy lại: `npx supabase functions deploy send-mail`.
