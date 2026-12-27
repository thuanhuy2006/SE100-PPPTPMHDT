/**
 * [BE1-20] Mô tả cố định của hồ sơ sự cố tự tạo khi xe quá hạn trả hơn 24 giờ.
 * Giữ nguyên chuỗi: lúc nhận xe trả, hồ sơ OPEN có đúng mô tả này được đóng tự động.
 */
export const AUTO_OVERDUE_INCIDENT_DESCRIPTION =
  '[Tự động] Quá hạn trả xe hơn 24 giờ, chưa thu hồi được xe. Nhân viên liên hệ khách; chỉ xác nhận mất xe (VEHICLE_LOST) khi đã chắc chắn.';
