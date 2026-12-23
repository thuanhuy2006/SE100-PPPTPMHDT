/**
 * Bọc một giá trị trong dấu nháy kép để đặt an toàn vào chuỗi filter PostgREST
 * của `.or()` (supabase-js không tự làm việc này). Dấu phẩy, ngoặc, dấu chấm trong
 * giá trị người dùng nhập vì vậy không thể đổi hoặc thêm điều kiện lọc.
 */
export function pgrstQuote(value: string | number): string {
  return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}
