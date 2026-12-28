/**
 * [BE1-20] Mô tả cố định của hồ sơ sự cố tự tạo khi xe quá hạn trả quá số giờ trong cấu hình.
 * Giữ nguyên chuỗi: lúc nhận xe trả, hồ sơ OPEN có đúng mô tả này được đóng tự động.
 */
export const AUTO_OVERDUE_INCIDENT_DESCRIPTION =
  '[Tự động] Quá hạn trả xe, chưa thu hồi được xe. Nhân viên liên hệ khách; chỉ xác nhận mất xe (VEHICLE_LOST) khi đã chắc chắn.';

/** [NV-06] Câu mới và câu cũ (ghi cứng 24 giờ), để hồ sơ mở trước khi đổi câu vẫn được nhận ra. */
export const AUTO_OVERDUE_INCIDENT_DESCRIPTIONS = [
  AUTO_OVERDUE_INCIDENT_DESCRIPTION,
  '[Tự động] Quá hạn trả xe hơn 24 giờ, chưa thu hồi được xe. Nhân viên liên hệ khách; chỉ xác nhận mất xe (VEHICLE_LOST) khi đã chắc chắn.',
];
