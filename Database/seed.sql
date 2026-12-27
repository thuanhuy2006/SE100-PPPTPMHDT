-- ============================================================================
-- SE100 - DỮ LIỆU MẪU BAN ĐẦU (SEED DATA IDEMPOTENT - VALID RFC 4122 UUIDs)
-- ============================================================================
-- Phạm vi: Chuỗi 3 trạm tại TP. Đà Lạt (Lâm Đồng), 5 dòng xe, 11 xe vật lý,
-- 2 khách hàng KYC chuẩn 2025, 2 khuyến mãi, 8 chính sách phụ thu và 11 bản ghi GPS.
-- ============================================================================

-- 1. CHI NHÁNH / ĐIỂM THUÊ XE (3 trạm TP. Đà Lạt)
INSERT INTO "branches" ("branch_id", "branch_name", "address", "phone", "max_capacity", "target_capacity_rate", "status")
VALUES
  ('10000000-0000-4000-8000-000000000001', 'Trạm Bến xe Liên tỉnh Đà Lạt', '01 Tô Hiến Thành, Phường 3, TP. Đà Lạt, Lâm Đồng', '02633821122', 30, 85.00, 'ACTIVE'),
  ('10000000-0000-4000-8000-000000000002', 'Trạm Chợ Đêm - Trung tâm Đà Lạt', '18 Nguyễn Thị Minh Khai, Phường 1, TP. Đà Lạt, Lâm Đồng', '02633768899', 25, 85.00, 'ACTIVE'),
  ('10000000-0000-4000-8000-000000000003', 'Trạm Khu du lịch Hồ Tuyền Lâm', 'Đường Hoa Phượng Tím, Phường 4, TP. Đà Lạt, Lâm Đồng', '02633554433', 20, 80.00, 'ACTIVE')
ON CONFLICT ("branch_id") DO UPDATE SET
  "branch_name" = EXCLUDED."branch_name",
  "address" = EXCLUDED."address",
  "phone" = EXCLUDED."phone",
  "max_capacity" = EXCLUDED."max_capacity",
  "target_capacity_rate" = EXCLUDED."target_capacity_rate",
  "status" = EXCLUDED."status";

-- 2. KHÁCH HÀNG MẪU (Đủ KYC & thông tin GPLX theo chuẩn 2025)
INSERT INTO "customers" (
  "customer_id", "full_name", "phone", "email", "address",
  "date_of_birth", "nationality", "id_type", "id_number",
  "license_number", "license_class", "license_issue_date", "license_expiry_date",
  "kyc_status", "is_restricted"
)
VALUES
  (
    '20000000-0000-4000-8000-000000000001',
    'Nguyễn Văn Thuận', '0987654321', 'thuan.nguyen@example.com',
    'Khu phố 6, Linh Trung, Thủ Đức, TP.HCM',
    '2000-05-10', 'VN', 'CCCD', '079200000123',
    '790120008899', 'A', '2025-02-15', '2035-02-15',
    'ORIGINAL_VERIFIED', false
  ),
  (
    '20000000-0000-4000-8000-000000000002',
    'Lê Văn Trạng', '0912345678', 'trang.le@example.com',
    'Phường 1, TP. Đà Lạt, Lâm Đồng',
    '1999-08-20', 'VN', 'CCCD', '068199000456',
    '680119007788', 'A1', '2023-06-01', '2033-06-01',
    'ORIGINAL_VERIFIED', false
  )
ON CONFLICT ("customer_id") DO UPDATE SET
  "full_name" = EXCLUDED."full_name",
  "phone" = EXCLUDED."phone",
  "email" = EXCLUDED."email",
  "date_of_birth" = EXCLUDED."date_of_birth",
  "nationality" = EXCLUDED."nationality",
  "license_class" = EXCLUDED."license_class",
  "license_issue_date" = EXCLUDED."license_issue_date",
  "license_expiry_date" = EXCLUDED."license_expiry_date",
  "kyc_status" = EXCLUDED."kyc_status";

-- 3. CÁC DÒNG XE MÁY (VEHICLE MODELS)
INSERT INTO "vehicle_models" ("model_id", "model_name", "brand", "vehicle_type", "displacement", "daily_rent_price", "thumbnail_url", "description", "status")
VALUES
  ('30000000-0000-4000-8000-000000000001', 'Honda Vision 2024 Smartkey', 'Honda', 'SCOOTER', 110, 150000, 'https://images.unsplash.com/photo-1558981403-c5f9899a28bc?w=500&auto=format&fit=crop&q=60', 'Xe tay ga quốc dân tiết kiệm xăng, cốp rộng, khóa thông minh smartkey.', 'ACTIVE'),
  ('30000000-0000-4000-8000-000000000002', 'Honda Air Blade 125cc', 'Honda', 'SCOOTER', 125, 180000, 'https://images.unsplash.com/photo-1568772585407-9361f9bf3a87?w=500&auto=format&fit=crop&q=60', 'Động cơ eSP+ mạnh mẽ, phanh ABS an toàn, leo dốc Đà Lạt khỏe.', 'ACTIVE'),
  ('30000000-0000-4000-8000-000000000003', 'Yamaha Exciter 155 VVA', 'Yamaha', 'MANUAL_CLUTCH', 155, 200000, 'https://images.unsplash.com/photo-1609630875171-b1321377ee65?w=500&auto=format&fit=crop&q=60', 'Xe côn tay thể thao, thích hợp săn mây Cầu Đất, leo đèo Tà Nung.', 'ACTIVE'),
  ('30000000-0000-4000-8000-000000000004', 'Honda Wave Alpha 110', 'Honda', 'SEMI_AUTOMATIC', 110, 100000, 'https://images.unsplash.com/photo-1591637333184-19aa84b3e01f?w=500&auto=format&fit=crop&q=60', 'Xe số bền bỉ, dễ đi dốc đèo, tiết kiệm nhiên liệu tối đa.', 'ACTIVE'),
  ('30000000-0000-4000-8000-000000000005', 'VinFast Feliz S Smart Electric', 'VinFast', 'ELECTRIC', 0, 160000, 'https://images.unsplash.com/photo-1571188654248-7a89213915f7?w=500&auto=format&fit=crop&q=60', 'Xe máy điện cao cấp, vận hành êm ái quanh Hồ Xuân Hương.', 'ACTIVE')
ON CONFLICT ("model_id") DO UPDATE SET
  "model_name" = EXCLUDED."model_name",
  "daily_rent_price" = EXCLUDED."daily_rent_price",
  "description" = EXCLUDED."description",
  "status" = EXCLUDED."status";

-- 4. DANH SÁCH XE VẬT LÝ TẠI 3 TRẠM ĐÀ LẠT (11 XE)
INSERT INTO "vehicles" (
  "vehicle_id", "model_id", "current_branch_id", "license_plate",
  "odometer", "insurance_expiry_date", "maintenance_interval_km", "last_maintenance_odo", "status"
)
VALUES
  -- Trạm Bến xe Liên tỉnh Đà Lạt (6 xe)
  ('40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '49-B1 111.11', 1200, '2027-12-31', 2000, 1000, 'AVAILABLE'),
  ('40000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '49-B1 222.22', 3400, '2027-12-31', 2000, 2500, 'AVAILABLE'),
  ('40000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', '49-B1 333.33', 4200, '2027-12-31', 2000, 3000, 'AVAILABLE'),
  ('40000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', '49-B1 444.44', 8900, '2027-12-31', 2000, 8000, 'AVAILABLE'),
  ('40000000-0000-4000-8000-000000000005', '30000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000001', '49-B1 555.55', 11000, '2027-12-31', 2000, 10000, 'AVAILABLE'),
  ('40000000-0000-4000-8000-000000000006', '30000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000001', '49-MD1 666.66', 950, '2027-12-31', 2000, 0, 'AVAILABLE'),

  -- Trạm Chợ Đêm - Trung tâm Đà Lạt (3 xe)
  ('40000000-0000-4000-8000-000000000007', '30000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', '49-B1 777.77', 2300, '2027-12-31', 2000, 2000, 'AVAILABLE'),
  ('40000000-0000-4000-8000-000000000008', '30000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', '49-B1 888.88', 4500, '2027-12-31', 2000, 4000, 'AVAILABLE'),
  ('40000000-0000-4000-8000-000000000009', '30000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000002', '49-B1 999.99', 6100, '2027-12-31', 2000, 5000, 'AVAILABLE'),

  -- Trạm Khu du lịch Hồ Tuyền Lâm (2 xe)
  ('40000000-0000-4000-8000-000000000010', '30000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003', '49-B1 123.45', 1500, '2027-12-31', 2000, 1000, 'AVAILABLE'),
  ('40000000-0000-4000-8000-000000000011', '30000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000003', '49-B1 678.90', 3100, '2027-12-31', 2000, 2000, 'AVAILABLE')
ON CONFLICT ("vehicle_id") DO UPDATE SET
  "model_id" = EXCLUDED."model_id",
  "current_branch_id" = EXCLUDED."current_branch_id",
  "odometer" = EXCLUDED."odometer",
  "insurance_expiry_date" = EXCLUDED."insurance_expiry_date",
  "maintenance_interval_km" = EXCLUDED."maintenance_interval_km",
  "last_maintenance_odo" = EXCLUDED."last_maintenance_odo",
  "status" = EXCLUDED."status";

-- 5. KHUYẾN MÃI (PROMOTIONS)
INSERT INTO "promotions" (
  "promotion_id", "code", "discount_type", "discount_value", "max_discount_amount",
  "min_rental_amount", "min_rental_days", "usage_limit", "used_count", "start_date", "end_date", "status"
)
VALUES
  ('50000000-0000-4000-8000-000000000001', 'CHAOHANHTRINH', 'PERCENTAGE', 10.00, 50000.00, 100000.00, 1, 1000, 12, '2025-01-01', '2027-12-31', 'ACTIVE'),
  ('50000000-0000-4000-8000-000000000002', 'SE100DEMO', 'FIXED_AMOUNT', 30000.00, 30000.00, 150000.00, 1, 500, 5, '2025-01-01', '2027-12-31', 'ACTIVE')
ON CONFLICT ("promotion_id") DO UPDATE SET
  "code" = EXCLUDED."code",
  "discount_type" = EXCLUDED."discount_type",
  "discount_value" = EXCLUDED."discount_value",
  "max_discount_amount" = EXCLUDED."max_discount_amount",
  "min_rental_amount" = EXCLUDED."min_rental_amount",
  "start_date" = EXCLUDED."start_date",
  "end_date" = EXCLUDED."end_date",
  "status" = EXCLUDED."status";

-- 6. CHÍNH SÁCH PHỤ THU (SURCHARGE POLICIES)
INSERT INTO "surcharge_policies" ("policy_id", "policy_code", "policy_name", "category", "charge_type", "amount", "branch_id", "is_active", "description")
VALUES
  ('60000000-0000-4000-8000-000000000001', 'HELMET_LOST', 'Mất / Hư hỏng Mũ bảo hiểm đạt chuẩn CR', 'ACCESSORY', 'FIXED_AMOUNT', 150000.00, NULL, true, 'Áp dụng cho mỗi chiếc mũ bảo hiểm bị mất hoặc nứt vỡ khi trả xe.'),
  ('60000000-0000-4000-8000-000000000002', 'RAINCOAT_LOST', 'Mất Áo mưa thương hiệu MotoRental', 'ACCESSORY', 'FIXED_AMOUNT', 50000.00, NULL, true, 'Phí bồi thường áo mưa cánh dơi.'),
  ('60000000-0000-4000-8000-000000000003', 'PHONE_HOLDER_LOST', 'Mất / Gãy Giá đỡ điện thoại hợp kim', 'ACCESSORY', 'FIXED_AMOUNT', 100000.00, NULL, true, 'Phí bồi thường giá đỡ điện thoại gắn chân gương.'),
  ('60000000-0000-4000-8000-000000000004', 'HEAVY_DIRT_CLEANING', 'Phí vệ sinh chuyên sâu (bùn đất nặng / đi đèo)', 'CLEANING', 'FIXED_AMOUNT', 70000.00, NULL, true, 'Áp dụng khi xe bám bùn đất dày cần rửa gầm & xích chuyên sâu.'),
  ('60000000-0000-4000-8000-000000000005', 'KEY_LOST', 'Mất chìa khóa xe', 'DAMAGE', 'FIXED_AMOUNT', 300000.00, NULL, true, 'Giá tạm, ADMIN chỉnh lại. Làm lại chìa khóa hoặc remote cho một xe.'),
  ('60000000-0000-4000-8000-000000000006', 'VEHICLE_PAPER_LOST', 'Mất giấy tờ xe', 'DAMAGE', 'FIXED_AMOUNT', 500000.00, NULL, true, 'Giá tạm, ADMIN chỉnh lại. Chi phí làm lại giấy tờ của một xe.'),
  ('60000000-0000-4000-8000-000000000007', 'MIRROR_BROKEN', 'Gãy / vỡ gương chiếu hậu', 'DAMAGE', 'FIXED_AMOUNT', 100000.00, NULL, true, 'Giá tạm, ADMIN chỉnh lại. Tính cho mỗi chiếc gương.'),
  ('60000000-0000-4000-8000-000000000008', 'LIGHT_SCRATCH', 'Trầy xước nhẹ', 'DAMAGE', 'FIXED_AMOUNT', 100000.00, NULL, true, 'Giá tạm, ADMIN chỉnh lại. Tính cho mỗi vết trầy nhẹ trên dàn áo.')
ON CONFLICT ("policy_id") DO UPDATE SET
  "policy_code" = EXCLUDED."policy_code",
  "policy_name" = EXCLUDED."policy_name",
  "category" = EXCLUDED."category",
  "charge_type" = EXCLUDED."charge_type",
  "amount" = EXCLUDED."amount",
  "is_active" = EXCLUDED."is_active",
  "description" = EXCLUDED."description";

-- 7. THIẾT BỊ ĐỊNH VỊ GPS XE (VEHICLE GPS)
INSERT INTO "vehicle_gps" ("vehicle_id", "lat", "lng", "speed_kmh", "battery_pct", "location_label", "gps_status", "last_ping_at")
VALUES
  ('40000000-0000-4000-8000-000000000001', 11.9404, 108.4583, 0, 95, 'Trạm Tô Hiến Thành, TP. Đà Lạt', 'ONLINE', now()),
  ('40000000-0000-4000-8000-000000000002', 11.9425, 108.4368, 28, 88, 'Khu vực Chợ Đêm Đà Lạt', 'ONLINE', now()),
  ('40000000-0000-4000-8000-000000000003', 11.8970, 108.4310, 35, 76, 'Đường ven Hồ Tuyền Lâm, Đà Lạt', 'ONLINE', now()),
  ('40000000-0000-4000-8000-000000000004', 11.9482, 108.4451, 0, 91, 'Đường Bùi Thị Xuân, Đà Lạt', 'ONLINE', now()),
  ('40000000-0000-4000-8000-000000000005', 11.8710, 108.5320, 42, 64, 'Khu vực Đồi chè Cầu Đất, Đà Lạt', 'ONLINE', now()),
  ('40000000-0000-4000-8000-000000000006', 11.7340, 108.3740, 56, 52, 'Quốc lộ 20 - Đức Trọng (Ngoài vùng 18km)', 'OUT_OF_ZONE', now()),
  ('40000000-0000-4000-8000-000000000007', 11.9331, 108.4412, 0, 18, 'Đường Trần Phú, TP. Đà Lạt (Pin yếu)', 'SIGNAL_LOST', now() - interval '45 minutes'),
  ('40000000-0000-4000-8000-000000000008', 11.9395, 108.4601, 0, 99, 'Trạm Tô Hiến Thành, TP. Đà Lạt', 'ONLINE', now()),
  ('40000000-0000-4000-8000-000000000009', 11.9440, 108.4380, 18, 84, 'Đường Nguyễn Thị Minh Khai, Đà Lạt', 'ONLINE', now()),
  ('40000000-0000-4000-8000-000000000010', 11.9510, 108.4490, 0, 79, 'Khu vực Đại học Đà Lạt', 'ONLINE', now()),
  ('40000000-0000-4000-8000-000000000011', 11.9220, 108.4550, 0, 92, 'Trung tâm TP. Đà Lạt', 'ONLINE', now())
ON CONFLICT ("vehicle_id") DO UPDATE SET
  "lat" = EXCLUDED."lat",
  "lng" = EXCLUDED."lng",
  "speed_kmh" = EXCLUDED."speed_kmh",
  "battery_pct" = EXCLUDED."battery_pct",
  "location_label" = EXCLUDED."location_label",
  "gps_status" = EXCLUDED."gps_status",
  "last_ping_at" = EXCLUDED."last_ping_at";
