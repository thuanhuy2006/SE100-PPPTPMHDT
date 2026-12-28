/**
 * Phân biệt lỗi mất kết nối / quá tải dịch vụ Supabase (trả 503)
 * với lỗi xác thực thực sự (sai mật khẩu / token hết hạn -> 401).
 */
export function isSupabaseConnectionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as Record<string, any>;
  if (e.name === 'AuthRetryableFetchError' || e.__isAuthError && e.status === 0) {
    return true;
  }
  if (typeof e.status === 'number' && e.status >= 500) {
    return true;
  }
  const msg = String(e.message || e.cause?.message || '').toLowerCase();
  const code = String(e.code || e.cause?.code || '').toUpperCase();
  if (
    ['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT'].includes(
      code,
    )
  ) {
    return true;
  }
  return (
    msg.includes('fetch failed') ||
    msg.includes('network') ||
    msg.includes('econnrefused') ||
    msg.includes('enotfound') ||
    msg.includes('etimedout') ||
    msg.includes('econnreset') ||
    msg.includes('socket hang up') ||
    msg.includes('service unavailable') ||
    msg.includes('bad gateway') ||
    msg.includes('gateway timeout')
  );
}
