-- ============================================================================
-- MIGRATION 023: TÊN TRẠM, ĐỊA CHỈ VÀ MÔ TẢ XE BẰNG TIẾNG ANH (FE-WEB-03)
-- Web khách ở chế độ tiếng Anh đọc các cột *_en này; để trống thì hiện bản tiếng Việt.
-- Chạy trước khi cập nhật backend có FE-WEB-03. Backend cũ vẫn chạy đúng.
-- Idempotent: chỉ điền cho dữ liệu mẫu đang để trống, không đè nội dung nhóm đã nhập.
-- ============================================================================

ALTER TABLE public.branches ADD COLUMN IF NOT EXISTS branch_name_en varchar(150);
ALTER TABLE public.branches ADD COLUMN IF NOT EXISTS address_en text;
ALTER TABLE public.vehicle_models ADD COLUMN IF NOT EXISTS description_en text;

UPDATE public.branches b
SET branch_name_en = COALESCE(b.branch_name_en, v.name_en),
    address_en = COALESCE(b.address_en, v.address_en)
FROM (VALUES
  ('10000000-0000-4000-8000-000000000001'::uuid, 'Da Lat Intercity Bus Station', '01 To Hien Thanh, Ward 3, Da Lat, Lam Dong'),
  ('10000000-0000-4000-8000-000000000002'::uuid, 'Night Market - Da Lat Center', '18 Nguyen Thi Minh Khai, Ward 1, Da Lat, Lam Dong'),
  ('10000000-0000-4000-8000-000000000003'::uuid, 'Tuyen Lam Lake Tourist Area', 'Hoa Phuong Tim Street, Ward 4, Da Lat, Lam Dong')
) AS v(branch_id, name_en, address_en)
WHERE b.branch_id = v.branch_id;

UPDATE public.vehicle_models m
SET description_en = COALESCE(m.description_en, v.description_en)
FROM (VALUES
  ('30000000-0000-4000-8000-000000000001'::uuid, 'Vietnam''s most popular scooter: fuel-efficient, with roomy storage and a smart key.'),
  ('30000000-0000-4000-8000-000000000002'::uuid, 'Strong eSP+ engine and safe ABS brakes, comfortable on Da Lat''s slopes.'),
  ('30000000-0000-4000-8000-000000000003'::uuid, 'Sporty manual-clutch bike, great for cloud hunting in Cau Dat and climbing Ta Nung Pass.'),
  ('30000000-0000-4000-8000-000000000004'::uuid, 'Durable semi-automatic, easy on mountain passes and very fuel-efficient.'),
  ('30000000-0000-4000-8000-000000000005'::uuid, 'Premium electric scooter, smooth and quiet for rides around Xuan Huong Lake.')
) AS v(model_id, description_en)
WHERE m.model_id = v.model_id;

-- PostgREST nạp lại schema để thấy cột mới
NOTIFY pgrst, 'reload schema';
