/**
 * Đường dẫn quay lại sau khi đăng nhập / đăng ký (`?next=` hoặc `?redirect=`).
 * Chỉ nhận đường dẫn trong chính trang web. Trình duyệt đọc `/\evil.com`, `/%09/evil.com`
 * hay `//evil.com` thành địa chỉ trang khác, nên các dạng này đều quay về trang chủ.
 */
export function safeRedirectPath(target: string | null | undefined, fallback = '/'): string {
  if (typeof target !== 'string' || target === '') return fallback;
  // Chỉ nhận đường dẫn bắt đầu bằng một dấu "/", không có "\" và không có ký tự điều khiển (tab, xuống dòng...)
  if (!target.startsWith('/') || target.startsWith('//')) return fallback;
  if (/[\\\u0000-\u001f\u007f]/.test(target)) return fallback;
  try {
    const base = 'http://same-origin.invalid';
    const url = new URL(target, base);
    if (url.origin !== base) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
