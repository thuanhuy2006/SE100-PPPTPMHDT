import type { Lang } from '@/i18n/LanguageContext';

/**
 * Giá trị `<field>_en` từ CSDL khi đang ở tiếng Anh; chưa có hoặc để trống thì dùng `<field>`.
 * Vd: localized(branch, 'branch_name', lang) đọc `branch_name_en`.
 */
export function localized<T extends object, K extends keyof T & string>(row: T, field: K, lang: Lang): T[K];
export function localized<T extends object, K extends keyof T & string>(
  row: T | null | undefined,
  field: K,
  lang: Lang,
): T[K] | undefined;
export function localized(row: object | null | undefined, field: string, lang: Lang): unknown {
  if (!row) return undefined;
  const values = row as Record<string, unknown>;
  const en = lang === 'en' ? values[`${field}_en`] : undefined;
  return typeof en === 'string' && en.trim() ? en : values[field];
}
