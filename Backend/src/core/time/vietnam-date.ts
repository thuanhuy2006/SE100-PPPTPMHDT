const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Ngày YYYY-MM-DD theo giờ Việt Nam (GMT+7), không phụ thuộc múi giờ của máy chủ. */
export function toVietnamDateKey(value: string | Date = new Date()): string {
  const ts = new Date(value).getTime();
  if (Number.isNaN(ts)) return String(value).slice(0, 10);
  return new Date(ts + VN_OFFSET_MS).toISOString().slice(0, 10);
}
