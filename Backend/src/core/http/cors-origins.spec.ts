import { resolveCorsOrigins } from './cors-origins';

describe('resolveCorsOrigins', () => {
  it('chỉ cho phép web khách và admin trên localhost khi chưa cấu hình', () => {
    expect(resolveCorsOrigins({})).toEqual(['http://localhost:3000', 'http://localhost:3001']);
  });

  it('dùng CLIENT_WEB_URL, ADMIN_WEB_URL và CORS_ORIGINS, bỏ dấu / cuối và trùng lặp', () => {
    expect(
      resolveCorsOrigins({
        CLIENT_WEB_URL: 'https://thuexe.example.com/',
        ADMIN_WEB_URL: 'https://admin.example.com',
        CORS_ORIGINS: ' https://preview.example.com , https://thuexe.example.com,,',
      }),
    ).toEqual([
      'https://thuexe.example.com',
      'https://admin.example.com',
      'https://preview.example.com',
    ]);
  });

  it('không bao giờ trả về true (mọi nguồn) hay "*"', () => {
    const origins = resolveCorsOrigins({ CORS_ORIGINS: '' });
    expect(origins).not.toContain('*');
    expect(origins.every((o) => typeof o === 'string')).toBe(true);
  });
});
