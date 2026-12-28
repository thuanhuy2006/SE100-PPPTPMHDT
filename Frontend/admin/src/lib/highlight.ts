/** Mẫu của thông tin quan trọng trong câu. Tên người không đoán được nên đánh dấu bằng **...**. */
const IMPORTANT = new RegExp(
  [
    '\\*\\*[^*]+\\*\\*',
    // Mã đơn, biển số
    '#[0-9A-F]{8}(?![0-9A-Za-z])',
    '\\d{2}[-\\s]?[A-ZĐ][A-ZĐ0-9]{0,2}[-\\s]\\d{3}\\.?\\d{2}(?!\\d)',
    // Ngày giờ
    '(?:\\d{1,2}:\\d{2}(?::\\d{2})?\\s)?\\d{1,2}/\\d{1,2}/\\d{4}(?:,?\\s\\d{1,2}:\\d{2}(?::\\d{2})?)?',
    '\\d{1,2}:\\d{2}(?::\\d{2})?',
    // Số có đơn vị: tiền, km, phần trăm, số lượng, thời lượng
    '(?:\\d+/)?\\d[\\d.,]*\\s?(?:đ|₫|VNĐ|VND|km|cc|%|xe|chỗ|ảnh|ngày|giờ|tiếng|phút|(?:bike|vehicle|day|hour|minute)(?:s|\\(s\\))?)(?![A-Za-zÀ-ỹ])',
  ].join('|'),
  'g',
);

export interface TextPart {
  text: string;
  important: boolean;
}

export function splitImportant(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  text.replace(IMPORTANT, (match: string, index: number) => {
    if (index > last) parts.push({ text: text.slice(last, index), important: false });
    parts.push({ text: match.replace(/^\*\*|\*\*$/g, ''), important: true });
    last = index + match.length;
    return match;
  });
  if (last < text.length) parts.push({ text: text.slice(last), important: false });
  return parts;
}
