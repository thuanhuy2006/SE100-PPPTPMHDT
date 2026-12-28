/** Luật nhập liệu dùng chung cho các form quản trị. Backend vẫn kiểm tra lại. */

/** Dùng cho thuộc tính `pattern`: 9-15 chữ số, có thể có dấu + ở đầu và dấu cách, chấm, gạch ở giữa. */
export const PHONE_PATTERN = '\\s*\\+?(?:[\\s.\\-]*[0-9]){9,15}\\s*';
export const PHONE_TITLE = 'Số điện thoại gồm 9-15 chữ số, có thể bắt đầu bằng +';
export const normalizePhone = (value: string) => value.replace(/[\s.-]/g, '');
/** Bỏ ngay ký tự không thể có trong số điện thoại khi đang gõ. */
export const phoneChars = (value: string) => value.replace(/[^\d+\s.-]/g, '');

// Tên không lọc khi đang gõ: bộ gõ tiếng Việt kiểu VNI dùng chữ số để bỏ dấu.
export const NAME_PATTERN = "(?=.*\\p{L})[\\p{L}\\p{M}\\s.'’\\-]+";
export const NAME_TITLE = 'Họ tên chỉ gồm chữ cái và dấu cách';

export const EMAIL_PATTERN = '[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}';
export const EMAIL_TITLE = 'Email dạng ten@example.com';

/** Dùng cho ô chữ bắt buộc: chỉ gõ dấu cách thì vẫn là trống. */
export const NOT_BLANK_PATTERN = '.*\\S.*';
export const NOT_BLANK_TITLE = 'Không được chỉ gồm dấu cách';

export const IMAGE_URL_PATTERN = '(https?://|/)\\S+';
export const IMAGE_URL_TITLE = 'Đường dẫn ảnh bắt đầu bằng https://';

/** Cùng quy tắc với hồ sơ KYC của web khách. */
export const ID_RULES = {
  CCCD: { pattern: '[0-9]{12}', title: 'Số CCCD gồm đúng 12 chữ số' },
  PASSPORT: { pattern: '[A-Za-z0-9]{6,9}', title: 'Số hộ chiếu gồm 6-9 chữ cái hoặc chữ số' },
};
export const idNumberChars = (type: 'CCCD' | 'PASSPORT', value: string) =>
  type === 'CCCD'
    ? value.replace(/\D/g, '').slice(0, 12)
    : value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 9);

export const LICENSE_PATTERN = '(?=.*[0-9])[A-Za-z0-9]{6,20}';
export const LICENSE_TITLE = 'Số bằng lái gồm 6-20 chữ số hoặc chữ cái, không có dấu';
export const licenseChars = (value: string) =>
  value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);

/** Mã khuyến mãi, mã phụ thu: chữ hoa không dấu ("giảm" → "GIAM"), chữ số, gạch ngang, gạch dưới. */
export const codeChars = (value: string) =>
  value.normalize('NFD').toUpperCase().replace(/Đ/g, 'D').replace(/[^A-Z0-9_-]/g, '');

export const PLATE_PATTERN =
  '\\s*[0-9]{2}[\\s\\-]?[A-Za-zĐđ][A-Za-zĐđ0-9]{0,2}[\\s\\-]?(?:[0-9]{3}[.\\s]?[0-9]{2}|[0-9]{4})\\s*';
export const PLATE_TITLE = 'Biển số dạng 49-B1 888.99 hoặc 51C-123.45';
export const plateChars = (value: string) => value.toUpperCase().replace(/[^A-ZĐ0-9\s.-]/g, '');

/** Cột tiền trong database là numeric(12,2). */
export const MAX_MONEY = 9_999_999_999;
export const MAX_ODOMETER = 999_999;

/** 150000 → "150.000". */
export const formatNumber = (value: number | undefined) => value?.toLocaleString('vi-VN') ?? '';

/** Chỉ lấy chữ số; 12 chữ số là quá đủ cho mọi ô tiền. */
export function parseNumber(text: string): number | undefined {
  const digits = text.replace(/\D/g, '').slice(0, 12);
  return digits ? Number(digits) : undefined;
}

/** Vị trí con trỏ sao cho số chữ số nằm sau nó không đổi khi ô tự thêm dấu chấm. */
export function caretAfterFormat(text: string, digitsAfter: number, skipSeparator = false): number {
  let pos = text.length;
  for (let left = digitsAfter; left > 0 && pos > 0; ) if (/\d/.test(text[--pos])) left--;
  if (!skipSeparator) while (pos > 0 && !/\d/.test(text[pos - 1])) pos--;
  return pos;
}

/** Dán "1.500.000 đ" thì lấy 1500000; số âm, số lẻ hay chữ thì trả `null` để bỏ qua. */
export function cleanPastedNumber(text: string): string | null {
  const value = text.trim().replace(/\s*(đ|₫|vnd|vnđ|km)$/i, '');
  return /^\d+$|^\d{1,3}(([.,\s])\d{3})(\2\d{3})*$/.test(value) ? value.replace(/\D/g, '') : null;
}

export function numberError(
  value: number | undefined,
  { min, max, step, required }: { min?: number; max?: number; step?: number; required?: boolean },
): string {
  if (value === undefined) return required ? 'Vui lòng nhập số.' : '';
  if (!Number.isInteger(value)) return 'Chỉ nhập số nguyên.';
  if (min !== undefined && value < min) return `Nhập số từ ${formatNumber(min)} trở lên.`;
  if (max !== undefined && value > max) return `Nhập số tối đa ${formatNumber(max)}.`;
  if (step && value % step !== 0) return `Nhập bội số của ${formatNumber(step)}.`;
  return '';
}

export function odometerError(odo: number | undefined, min: number): string | null {
  if (odo === undefined || Number.isNaN(odo)) return 'Nhập số km trên đồng hồ xe.';
  if (!Number.isInteger(odo)) return 'Số km phải là số nguyên.';
  if (odo < min) return `Số km không được nhỏ hơn số đã ghi (${min.toLocaleString('vi-VN')} km).`;
  if (odo > MAX_ODOMETER) return `Số km quá lớn (tối đa ${MAX_ODOMETER.toLocaleString('vi-VN')} km).`;
  return null;
}

/** ODO không giảm lại được, nên tăng quá 1.000 km khi xe không cho thuê thì phải hỏi lại. */
export const isOdometerJump = (odo: number, previous: number) => odo - previous > 1000;

/** Giá trị cho ô `datetime-local`, theo giờ trên máy. */
export const toLocalInput = (d: Date) =>
  new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export const todayInput = () => toLocalInput(new Date()).slice(0, 10);

/** Ngày sinh muộn nhất của người đã đủ 18 tuổi. */
export const latestAdultBirthDate = (now = new Date()) =>
  toLocalInput(new Date(now.getFullYear() - 18, now.getMonth(), now.getDate())).slice(0, 10);
