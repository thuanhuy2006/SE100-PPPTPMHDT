import { ConflictException } from '@nestjs/common';

export const DUPLICATE_MESSAGES: Record<string, string> = {
  customers_phone_key: 'Số điện thoại này đã có trong hồ sơ của khách hàng khác',
  staffs_phone_key: 'Số điện thoại này đã được dùng cho nhân viên khác',
  staffs_email_key: 'Email này đã được dùng cho nhân viên khác',
  vehicles_license_plate_key: 'Biển số này đã có trong đội xe',
  promotions_code_key: 'Mã khuyến mãi này đã tồn tại',
};

/** Ghi trùng cột UNIQUE thì báo 409 bằng tiếng Việt thay vì để lộ lỗi gốc của database. */
export function throwIfDuplicate(error?: { code?: string; message?: string } | null): void {
  const constraint = error?.message?.match(/unique constraint "([^"]+)"/)?.[1];
  const message = constraint && DUPLICATE_MESSAGES[constraint];
  if (message) throw new ConflictException(message);
}
