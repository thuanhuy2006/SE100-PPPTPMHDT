import * as crypto from 'crypto';

/** Quy ước VNPAY bản 2.1.0, dùng chung cho thanh toán, hoàn tiền và cổng mô phỏng. */

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

export function formatVnPayDateGmt7(date: Date): string {
  const vn = new Date(date.getTime() + VN_OFFSET_MS);
  const pad = (n: number) => n.toString().padStart(2, '0');
  return (
    `${vn.getUTCFullYear()}${pad(vn.getUTCMonth() + 1)}${pad(vn.getUTCDate())}` +
    `${pad(vn.getUTCHours())}${pad(vn.getUTCMinutes())}${pad(vn.getUTCSeconds())}`
  );
}

export function vnPayHash(secretKey: string, data: string): string {
  return crypto.createHmac('sha512', secretKey).update(Buffer.from(data, 'utf-8')).digest('hex');
}

/** Chuỗi truy vấn để ký và gắn vào link: bỏ giá trị trống, xếp khóa theo bảng chữ cái, dấu cách là `+`. */
export function vnPayQuery(params: Record<string, any>): string {
  return Object.keys(params)
    .filter((key) => params[key] !== undefined && params[key] !== null && params[key] !== '')
    .sort()
    .map((key) => `${key}=${encodeURIComponent(String(params[key])).replace(/%20/g, '+')}`)
    .join('&');
}

/** So chữ ký nhận được với chữ ký tính lại, thời gian so không phụ thuộc nội dung. */
export function isSameVnPayHash(expected: string, received: unknown): boolean {
  const a = Buffer.from(expected.toLowerCase(), 'utf-8');
  const b = Buffer.from(String(received ?? '').toLowerCase(), 'utf-8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function isValidVnPayQuery(secretKey: string, query: Record<string, any>): boolean {
  const { vnp_SecureHash, vnp_SecureHashType: _type, ...params } = query;
  return isSameVnPayHash(vnPayHash(secretKey, vnPayQuery(params)), vnp_SecureHash);
}

/** Thứ tự trường khi ký lệnh hoàn tiền, nối bằng `|`. */
export const REFUND_REQUEST_FIELDS = [
  'vnp_RequestId',
  'vnp_Version',
  'vnp_Command',
  'vnp_TmnCode',
  'vnp_TransactionType',
  'vnp_TxnRef',
  'vnp_Amount',
  'vnp_TransactionNo',
  'vnp_TransactionDate',
  'vnp_CreateBy',
  'vnp_CreateDate',
  'vnp_IpAddr',
  'vnp_OrderInfo',
] as const;

/** Thứ tự trường khi ký kết quả hoàn tiền VNPAY trả về. */
export const REFUND_RESPONSE_FIELDS = [
  'vnp_ResponseId',
  'vnp_Command',
  'vnp_ResponseCode',
  'vnp_Message',
  'vnp_TmnCode',
  'vnp_TxnRef',
  'vnp_Amount',
  'vnp_BankCode',
  'vnp_PayDate',
  'vnp_TransactionNo',
  'vnp_TransactionType',
  'vnp_TransactionStatus',
  'vnp_OrderInfo',
] as const;

export function vnPayRefundHash(secretKey: string, fields: readonly string[], body: Record<string, any>): string {
  return vnPayHash(secretKey, fields.map((field) => body[field] ?? '').join('|'));
}
