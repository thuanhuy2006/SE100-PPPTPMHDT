-- ============================================================================
-- SE100 - DỮ LIỆU MẪU BAN ĐẦU (SEED DATA CHO DEMO & BÁO CÁO GIỮA KỲ)
-- ============================================================================

-- 1. CHI NHÁNH / ĐIỂM THUÊ XE
INSERT INTO "branches" ("branch_id", "branch_name", "address", "phone", "max_capacity", "target_capacity_rate", "status")
VALUES
  ('b0000000-0000-0000-0000-000000000001', 'Chi nhánh Bến Thành - Quận 1', '120 Lê Lợi, Phường Bến Thành, Quận 1, TP. Hồ Chí Minh', '02838221122', 30, 85.00, 'ACTIVE'),
  ('b0000000-0000-0000-0000-000000000002', 'Chi nhánh Cầu Giấy - Hà Nội', '86 Xuân Thủy, Dịch Vọng Hậu, Cầu Giấy, Hà Nội', '02437689988', 25, 80.00, 'ACTIVE'),
  ('b0000000-0000-0000-0000-000000000003', 'Chi nhánh Hải Châu - Đà Nẵng', '45 Nguyễn Văn Linh, Nam Dương, Hải Châu, Đà Nẵng', '02363554433', 20, 80.00, 'ACTIVE')
ON CONFLICT ("branch_id") DO UPDATE SET 
  "branch_name" = EXCLUDED."branch_name",
  "address" = EXCLUDED."address",
  "max_capacity" = EXCLUDED."max_capacity",
  "status" = EXCLUDED."status";

-- 2. KHÁCH HÀNG MẪU (Không bắt buộc user_id để tiện test nhanh)
INSERT INTO "customers" ("customer_id", "full_name", "phone", "email", "address", "id_type", "id_number", "license_number", "is_restricted")
VALUES
  ('c0000000-0000-0000-0000-000000000001', 'Nguyễn Văn Thuận', '0987654321', 'thuan.nguyen@example.com', 'Khu phố 6, Linh Trung, Thủ Đức, TP.HCM', 'CCCD', '079201000123', 'A1-8899123', false),
  ('c0000000-0000-0000-0000-000000000002', 'Lê Văn Trạng', '0912345678', 'trang.le@example.com', 'Quận Cầu Giấy, Hà Nội', 'CCCD', '001201000456', 'A1-7788456', false)
ON CONFLICT ("customer_id") DO UPDATE SET
  "full_name" = EXCLUDED."full_name",
  "phone" = EXCLUDED."phone";

-- 3. CÁC DÒNG XE MÁY (VEHICLE MODELS)
INSERT INTO "vehicle_models" ("model_id", "model_name", "brand", "vehicle_type", "displacement", "daily_rent_price", "thumbnail_url", "description", "status")
VALUES
  ('m0000000-0000-0000-0000-000000000001', 'Honda Vision 2024 Smartkey', 'Honda', 'SCOOTER', 110, 150000, 'https://images.unsplash.com/photo-1558981403-c5f9899a28bc?w=500&auto=format&fit=crop&q=60', 'Xe tay ga quốc dân tiết kiệm xăng, cốp rộng, khóa thông minh smartkey.', 'ACTIVE'),
  ('m0000000-0000-0000-0000-000000000002', 'Honda Air Blade 125cc', 'Honda', 'SCOOTER', 125, 180000, 'https://images.unsplash.com/photo-1568772585407-9361f9bf3a87?w=500&auto=format&fit=crop&q=60', 'Động cơ eSP+ mạnh mẽ, phanh ABS an toàn, thích hợp di chuyển nội thành và ngoại ô.', 'ACTIVE'),
  ('m0000000-0000-0000-0000-000000000003', 'Yamaha Exciter 155 VVA', 'Yamaha', 'MANUAL_CLUTCH', 155, 200000, 'https://images.unsplash.com/photo-1609630875171-b1321377ee65?w=500&auto=format&fit=crop&q=60', 'Xe côn tay thể thao, động cơ van biến thiên VVA thích hợp đi tour, leo đèo phượt.', 'ACTIVE'),
  ('m0000000-0000-0000-0000-000000000004', 'Honda Wave Alpha 110', 'Honda', 'SEMI_AUTOMATIC', 110, 100000, 'https://images.unsplash.com/photo-1591637333184-19aa84b3e01f?w=500&auto=format&fit=crop&q=60', 'Xe số bền bỉ, tiết kiệm nhiên liệu tối đa, vận hành êm ái trên mọi cung đường.', 'ACTIVE'),
  ('m0000000-0000-0000-0000-000000000005', 'VinFast Feliz S Smart Electric', 'VinFast', 'ELECTRIC', 0, 160000, 'https://images.unsplash.com/photo-1571188654248-7a89213915f7?w=500&auto=format&fit=crop&q=60', 'Xe máy điện cao cấp, quãng đường 198km/lần sạc, cốp 25L, êm ái thân thiện môi trường.', 'ACTIVE')
ON CONFLICT ("model_id") DO UPDATE SET
  "model_name" = EXCLUDED."model_name",
  "daily_rent_price" = EXCLUDED."daily_rent_price",
  "status" = EXCLUDED."status";

-- 4. DANH SÁCH XE VẬT LÝ TẠI CÁC TRẠM (VEHICLES)
INSERT INTO "vehicles" ("vehicle_id", "model_id", "current_branch_id", "license_plate", "odometer", "status")
VALUES
  -- Chi nhánh Quận 1: 3 Vision, 2 Air Blade, 2 Exciter, 2 Wave Alpha, 1 Feliz S
  ('v0000000-0000-0000-0000-000000000001', 'm0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', '59-B1 111.11', 1200, 'AVAILABLE'),
  ('v0000000-0000-0000-0000-000000000002', 'm0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', '59-B1 222.22', 3400, 'AVAILABLE'),
  ('v0000000-0000-0000-0000-000000000003', 'm0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', '59-B1 333.33', 5600, 'AVAILABLE'),
  ('v0000000-0000-0000-0000-000000000004', 'm0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000001', '59-B1 444.44', 4200, 'AVAILABLE'),
  ('v0000000-0000-0000-0000-000000000005', 'm0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000001', '59-B1 555.55', 7800, 'AVAILABLE'),
  ('v0000000-0000-0000-0000-000000000006', 'm0000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000001', '59-B1 666.66', 8900, 'AVAILABLE'),
  ('v0000000-0000-0000-0000-000000000007', 'm0000000-0000-0000-0000-000000000004', 'b0000000-0000-0000-0000-000000000001', '59-B1 777.77', 11000, 'AVAILABLE'),
  ('v0000000-0000-0000-0000-000000000008', 'm0000000-0000-0000-0000-000000000005', 'b0000000-0000-0000-0000-000000000001', '59-MD1 888.88', 950, 'AVAILABLE'),
  
  -- Chi nhánh Cầu Giấy (Hà Nội):
  ('v0000000-0000-0000-0000-000000000009', 'm0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000002', '29-P1 123.45', 2300, 'AVAILABLE'),
  ('v0000000-0000-0000-0000-000000000010', 'm0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000002', '29-P1 678.90', 4500, 'AVAILABLE'),
  
  -- Chi nhánh Hải Châu (Đà Nẵng):
  ('v0000000-0000-0000-0000-000000000011', 'm0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000003', '43-C1 999.99', 1500, 'AVAILABLE')
ON CONFLICT ("vehicle_id") DO NOTHING;

-- 5. KHUYẾN MÃI (PROMOTIONS)
INSERT INTO "promotions" ("promotion_id", "code", "discount_type", "discount_value", "max_discount_amount", "min_rental_amount", "usage_limit", "used_count", "start_date", "end_date", "status")
VALUES
  ('p0000000-0000-0000-0000-000000000001', 'CHAOHANHTRINH', 'PERCENTAGE', 10.00, 50000.00, 100000.00, 1000, 12, '2025-01-01', '2027-12-31', 'ACTIVE'),
  ('p0000000-0000-0000-0000-000000000002', 'SE100DEMO', 'FIXED_AMOUNT', 30000.00, 30000.00, 150000.00, 500, 5, '2025-01-01', '2027-12-31', 'ACTIVE')
ON CONFLICT ("promotion_id") DO UPDATE SET
  "code" = EXCLUDED."code",
  "status" = EXCLUDED."status";
