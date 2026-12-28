/** Luật nhập liệu dùng chung cho các form. Backend vẫn kiểm tra lại. */

/** Khách hay gõ "0912 345 678": bỏ dấu cách, chấm, gạch trước khi gửi vì backend chỉ nhận chữ số. */
export const normalizePhone = (value: string) => value.replace(/[\s.-]/g, '');

/** Cùng quy tắc với RegisterCustomerDto.phone ở backend. */
export const isPhone = (value: string) => /^\+?\d{9,15}$/.test(normalizePhone(value));

/** Bỏ ngay ký tự không thể có trong số điện thoại khi đang gõ. */
export const phoneChars = (value: string) => value.replace(/[^\d+\s.-]/g, '');

/** Backend từ chối email thiếu tên miền, ví dụ `a@b`. */
export const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());

/** Tên không lọc khi đang gõ: bộ gõ tiếng Việt kiểu VNI dùng chữ số để bỏ dấu. */
const PERSON_NAME = new RegExp("^(?=.*\\p{L})[\\p{L}\\p{M}\\s.'’-]+$", 'u');
export const isPersonName = (value: string) => PERSON_NAME.test(value);

export const idNumberChars = (type: 'CCCD' | 'PASSPORT', value: string) =>
  type === 'CCCD'
    ? value.replace(/\D/g, '').slice(0, 12)
    : value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 9);

/** Ô đăng ký dùng chung cho cả hai loại: CCCD 12 chữ số hoặc hộ chiếu 6-9 ký tự. */
export const isIdNumber = (value: string) => /^(\d{12}|(?=.*\d)[A-Z0-9]{6,9})$/.test(value);

export const isLicenseNumber = (value: string) => /^(?=.*\d)[A-Za-z0-9]{6,20}$/.test(value);
export const licenseChars = (value: string) =>
  value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);

/** Kho ảnh giấy tờ chỉ nhận ba loại này. */
export const KYC_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** Số xe tối đa mỗi dòng xe trong một đơn. */
export const MAX_BIKES_PER_MODEL = 10;

/** Giá trị cho ô `datetime-local`, theo giờ trên máy. */
export const toLocalInput = (d: Date) =>
  new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

/** Giờ nhận sớm nhất nên gợi ý: đặt trước tối thiểu 1 tiếng, thêm 10 phút để kịp điền form, tròn 30 phút. */
export function earliestPickup(now = new Date()): string {
  const d = new Date(now.getTime() + 70 * 60 * 1000);
  d.setMinutes(Math.ceil(d.getMinutes() / 30) * 30, 0, 0);
  return toLocalInput(d);
}

/** Ngày sinh muộn nhất của người đã đủ 18 tuổi. */
export const latestAdultBirthDate = (now = new Date()) =>
  toLocalInput(new Date(now.getFullYear() - 18, now.getMonth(), now.getDate())).slice(0, 10);
