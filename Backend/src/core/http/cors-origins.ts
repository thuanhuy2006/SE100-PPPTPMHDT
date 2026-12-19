/**
 * Danh sách nguồn (origin) được gọi API kèm cookie / Authorization từ trình duyệt.
 * Mặc định chỉ web khách (3000) và admin (3001); khi deploy đặt CLIENT_WEB_URL,
 * ADMIN_WEB_URL và (nếu cần thêm) CORS_ORIGINS="https://a.com,https://b.com".
 */
export function resolveCorsOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const origins = [
    env.CLIENT_WEB_URL || 'http://localhost:3000',
    env.ADMIN_WEB_URL || 'http://localhost:3001',
    ...(env.CORS_ORIGINS || '').split(','),
  ]
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  return Array.from(new Set(origins));
}
