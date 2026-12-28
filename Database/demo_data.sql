-- ============================================================================
-- DỮ LIỆU MẪU CHO BUỔI BÁO CÁO
-- Toàn bộ khách, đơn và giao dịch dưới đây là dữ liệu bịa để danh sách và báo cáo có số liệu.
--
-- Khi nào chạy: SAU mọi migration và seed.sql, vào đúng ngày báo cáo (giờ hẹn tính từ lúc chạy).
-- Chạy lại được: chỉ thêm dòng còn thiếu, không sửa đơn nào đang có. Riêng tín hiệu GPS được làm mới
-- mỗi lần chạy; quá 30 phút không có bản tin mới thì admin lại báo mất tín hiệu.
--
-- Mọi dòng thêm vào có mã bắt đầu bằng d0000000-0000-4000-8000-.
-- Không dùng hai xe Vision ở trạm Bến xe, để dành cho đơn đặt trực tiếp lúc trình bày.
-- ============================================================================

BEGIN;

-- 1. KHÁCH HÀNG (không có tài khoản đăng nhập)
INSERT INTO public.customers (
  customer_id, full_name, phone, email, address, date_of_birth, id_type, id_number,
  license_number, license_class, license_issue_date, license_expiry_date, kyc_status
)
SELECT ('d0000000-0000-4000-8000-0000000000' || c.so)::uuid, c.ten, '09000010' || c.so,
       'khach' || c.so || '@example.com', c.dia_chi, c.ngay_sinh::date, 'CCCD', '0000000010' || c.so,
       '0000000020' || c.so, c.hang, c.ngay_cap::date, (c.ngay_cap::date + interval '10 years')::date, c.kyc
FROM (VALUES
  ('01', 'Khách Mẫu An',   'Phường 1, TP. Đà Lạt',      '1998-03-12', 'A1', '2020-05-10', 'ORIGINAL_VERIFIED'),
  ('02', 'Khách Mẫu Bình', 'Quận 3, TP. Hồ Chí Minh',   '1995-07-25', 'A',  '2025-03-01', 'ORIGINAL_VERIFIED'),
  ('03', 'Khách Mẫu Chi',  'TP. Nha Trang, Khánh Hòa',  '2001-11-08', 'A1', '2022-08-15', 'ORIGINAL_VERIFIED'),
  ('04', 'Khách Mẫu Dũng', 'TP. Biên Hòa, Đồng Nai',    '1992-01-30', 'A',  '2025-06-20', 'ORIGINAL_VERIFIED'),
  ('05', 'Khách Mẫu Giang','Quận Cầu Giấy, Hà Nội',     '1999-09-17', 'A1', '2021-02-02', 'PRE_VERIFIED')
) AS c(so, ten, dia_chi, ngay_sinh, hang, ngay_cap, kyc)
ON CONFLICT DO NOTHING;

-- 2. ĐƠN THUÊ: 8 đơn đã xong trong 30 ngày qua, 1 đơn đang thuê, 1 đơn chờ giao ngày mai
CREATE TEMP TABLE demo_orders ON COMMIT DROP AS
SELECT ('d0000000-0000-4000-8000-0000000001' || o.so)::uuid AS agreement_id,
       ('d0000000-0000-4000-8000-0000000002' || o.so)::uuid AS item_id,
       o.so,
       ('d0000000-0000-4000-8000-0000000000' || o.khach)::uuid AS customer_id,
       v.vehicle_id, v.model_id, v.odometer,
       ('10000000-0000-4000-8000-00000000000' || o.tram)::uuid AS branch_id,
       m.daily_rent_price AS gia, o.ngay, o.kenh, o.cach_tra, o.trang_thai, o.ve_sinh,
       date_trunc('hour', now()) + make_interval(hours => o.lech_gio) AS nhan_luc,
       m.daily_rent_price * o.ngay AS tong,
       round(m.daily_rent_price * o.ngay * 0.3) AS coc
FROM (VALUES
  ('01', '01', '49-B1 333.33', 1, -29 * 24, 2, 'ONLINE',  'BANK_TRANSFER', 'COMPLETED',   0),
  ('02', '02', '49-B1 444.44', 1, -26 * 24, 3, 'ONLINE',  'CASH',          'COMPLETED',   0),
  ('03', '03', '49-B1 777.77', 2, -22 * 24, 1, 'WALK_IN', 'CASH',          'COMPLETED',   0),
  ('04', '04', '49-B1 888.88', 2, -18 * 24, 2, 'ONLINE',  'BANK_TRANSFER', 'COMPLETED',   70000),
  ('05', '01', '49-B1 123.45', 3, -15 * 24, 4, 'ONLINE',  'CASH',          'COMPLETED',   0),
  ('06', '03', '49-B1 678.90', 3, -11 * 24, 2, 'WALK_IN', 'CASH',          'COMPLETED',   0),
  ('07', '02', '49-B1 999.99', 2, -8 * 24,  3, 'ONLINE',  'BANK_TRANSFER', 'COMPLETED',   0),
  ('08', '04', '49-MD1 666.66', 1, -4 * 24, 1, 'WALK_IN', 'CASH',          'COMPLETED',   0),
  ('09', '02', '49-B1 999.99', 2, -20,      2, 'ONLINE',  'CASH',          'CHECKED_OUT', 0),
  ('10', '03', '49-B1 888.88', 2, 24,       2, 'ONLINE',  'BANK_TRANSFER', 'CONFIRMED',   0)
) AS o(so, khach, bien_so, tram, lech_gio, ngay, kenh, cach_tra, trang_thai, ve_sinh)
JOIN public.vehicles v ON v.license_plate = o.bien_so
JOIN public.vehicle_models m ON m.model_id = v.model_id
-- Đơn đã thêm ở lần chạy trước thì bỏ qua hoàn toàn
WHERE NOT EXISTS (
  SELECT 1 FROM public.rental_agreements a
  WHERE a.agreement_id = ('d0000000-0000-4000-8000-0000000001' || o.so)::uuid
)
-- Xe đang bận việc khác thì không ghi đơn đang thuê cho xe đó
AND (o.trang_thai <> 'CHECKED_OUT' OR (v.status = 'AVAILABLE'
     AND v.current_branch_id = ('10000000-0000-4000-8000-00000000000' || o.tram)::uuid));

INSERT INTO public.rental_agreements (
  agreement_id, customer_id, pickup_branch_id, return_branch_id, expected_pickup_at, expected_return_at,
  total_rental_amount, deposit_amount, remaining_amount, payment_status, status, rental_channel,
  originals_verified_at, note, created_at
)
SELECT agreement_id, customer_id, branch_id, branch_id, nhan_luc, nhan_luc + make_interval(days => ngay),
       tong, coc,
       CASE WHEN trang_thai = 'CONFIRMED' THEN tong - coc ELSE 0 END,
       CASE WHEN trang_thai = 'CONFIRMED' THEN 'DEPOSITED' ELSE 'FULLY_PAID' END,
       trang_thai, kenh,
       CASE WHEN trang_thai <> 'CONFIRMED' THEN nhan_luc END,
       'Dữ liệu mẫu cho buổi báo cáo', LEAST(nhan_luc - interval '3 hours', now())
FROM demo_orders;

INSERT INTO public.rental_agreement_items (
  item_id, agreement_id, model_id, vehicle_id, daily_price, rental_days, status,
  checkout_odometer, checkin_odometer, checkout_condition, actual_pickup_at, actual_return_at,
  actual_return_branch_id, cleaning_fee, penalty_amount, created_at
)
SELECT item_id, agreement_id, model_id,
       CASE WHEN trang_thai <> 'CONFIRMED' THEN vehicle_id END,
       gia, ngay,
       CASE trang_thai WHEN 'COMPLETED' THEN 'CHECKED_IN' WHEN 'CHECKED_OUT' THEN 'CHECKED_OUT' ELSE 'RESERVED' END,
       CASE trang_thai WHEN 'COMPLETED' THEN GREATEST(odometer - 300, 0) WHEN 'CHECKED_OUT' THEN odometer END,
       CASE WHEN trang_thai = 'COMPLETED' THEN GREATEST(odometer - 300, 0) + 60 * ngay END,
       CASE WHEN trang_thai <> 'CONFIRMED' THEN 'Xe sạch, không trầy xước.' END,
       CASE WHEN trang_thai <> 'CONFIRMED' THEN nhan_luc END,
       CASE WHEN trang_thai = 'COMPLETED' THEN nhan_luc + make_interval(days => ngay) END,
       CASE WHEN trang_thai = 'COMPLETED' THEN branch_id END,
       ve_sinh, ve_sinh, LEAST(nhan_luc - interval '3 hours', now())
FROM demo_orders;

-- Xe của đơn đang thuê
UPDATE public.vehicles v SET status = 'RENTED'
FROM demo_orders o WHERE o.vehicle_id = v.vehicle_id AND o.trang_thai = 'CHECKED_OUT';

-- 3. CÔNG NỢ: phí vệ sinh đã thu của đơn 04
INSERT INTO public.receivable_debts (
  debt_id, customer_id, agreement_id, item_id, branch_id, debt_type, amount, due_date, description,
  status, source, created_at
)
SELECT ('d0000000-0000-4000-8000-0000000003' || so)::uuid, customer_id, agreement_id, item_id, branch_id,
       'OTHER', ve_sinh, (nhan_luc + make_interval(days => ngay))::date, 'Vệ sinh xe khi trả',
       'PAID', 'RULE', nhan_luc + make_interval(days => ngay)
FROM demo_orders WHERE ve_sinh > 0;

-- 4. GIAO DỊCH: cọc, tiền thuê còn lại, phụ thu
INSERT INTO public.payment_transactions (
  transaction_id, agreement_id, debt_id, branch_id, transaction_type, payment_method, amount, status, created_at
)
SELECT ('d0000000-0000-4000-8000-0000000004' || so)::uuid, agreement_id, NULL::uuid, branch_id,
       'DEPOSIT', cach_tra, coc, 'SUCCESS', LEAST(nhan_luc - interval '3 hours', now())
FROM demo_orders
UNION ALL
SELECT ('d0000000-0000-4000-8000-0000000005' || so)::uuid, agreement_id, NULL::uuid, branch_id,
       'RENTAL_PAYMENT', 'CASH', tong - coc, 'SUCCESS', nhan_luc
FROM demo_orders WHERE trang_thai <> 'CONFIRMED'
UNION ALL
SELECT ('d0000000-0000-4000-8000-0000000006' || so)::uuid, agreement_id,
       ('d0000000-0000-4000-8000-0000000003' || so)::uuid, branch_id,
       'SURCHARGE', 'CASH', ve_sinh, 'SUCCESS', nhan_luc + make_interval(days => ngay)
FROM demo_orders WHERE ve_sinh > 0;

-- 5. GPS: không có thiết bị thật, nên coi như mọi xe mẫu vừa gửi bản tin
UPDATE public.vehicle_gps
SET last_ping_at = now(),
    gps_status = CASE WHEN gps_status = 'SIGNAL_LOST' THEN 'ONLINE' ELSE gps_status END
WHERE vehicle_id::text LIKE '40000000-0000-4000-8000-%';

-- 6. ẢNH DÒNG XE: thay ảnh cũ sai mẫu bằng ảnh tách nền theo kiểu trang Motogo.
-- Ảnh Vision, Air Blade, Feliz lấy từ motogo.vn (ảnh Feliz là bản Feliz II); Exciter 155 từ Yamaha
-- Việt Nam, Wave Alpha từ Honda Việt Nam, vì Motogo không cho thuê hai mẫu này. Chỉ là đường dẫn, cần mạng.
-- Chỉ đổi khi dòng xe vẫn dùng ảnh cũ; đổi ảnh khác được ở trang Dòng xe của admin.
UPDATE public.vehicle_models m SET thumbnail_url = a.url
FROM (VALUES
  ('30000000-0000-4000-8000-000000000001'::uuid, 'https://motogo.vn/wp-content/uploads/2026/08/honda-vision.png'),
  ('30000000-0000-4000-8000-000000000002'::uuid, 'https://motogo.vn/wp-content/uploads/2026/08/honda-airblade-1.png'),
  ('30000000-0000-4000-8000-000000000003'::uuid, 'https://yamaha-motor.com.vn/wp/wp-content/uploads/2025/04/Exciter-155VVA-STD-Mat-Blue-004-768x576.png'),
  ('30000000-0000-4000-8000-000000000004'::uuid, 'https://cdn.honda.com.vn/motorbike-versions/Image360/August2024/1725011319/7.png'),
  ('30000000-0000-4000-8000-000000000005'::uuid, 'https://motogo.vn/wp-content/uploads/2026/08/vf-feliz-1.png')
) AS a(model_id, url)
WHERE m.model_id = a.model_id AND m.thumbnail_url LIKE 'https://images.unsplash.com/%';

COMMIT;
