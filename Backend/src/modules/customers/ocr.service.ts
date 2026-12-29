import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { lookup as dnsLookup, LookupAddress } from 'node:dns';
import * as http from 'node:http';
import * as https from 'node:https';
import { BlockList, isIP } from 'node:net';
import { LicenseClass, OcrDocumentType, OcrExtractResponse } from '@shared/types';

export interface UploadedImageFile {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

export interface OcrProviderInput {
  document_type: OcrDocumentType;
  file?: UploadedImageFile;
  image_base64?: string;
  image_url?: string;
  raw_text?: string;
}

export interface OcrRawResult {
  provider: string;
  full_name?: string | null;
  id_number?: string | null;
  date_of_birth?: string | null;
  nationality?: string | null;
  address?: string | null;
  license_number?: string | null;
  license_class?: string | null;
  issue_date?: string | null;
  expiry_date?: string | null;
  confidence?: number;
  raw_text?: string | null;
  warning?: string | null;
}

export interface OcrProvider {
  readonly name: string;
  extract(input: OcrProviderInput): Promise<OcrRawResult>;
}

const LOW_CONFIDENCE_THRESHOLD = 0.6;
const MIN_VALID_IMAGE_BYTES = 100;

const MONTH_MAP: Record<string, number> = {
  JAN: 1,
  FEB: 2,
  MAR: 3,
  APR: 4,
  MAY: 5,
  JUN: 6,
  JUL: 7,
  AUG: 8,
  SEP: 9,
  OCT: 10,
  NOV: 11,
  DEC: 12,
};

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2150 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function formatYmd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Bỏ dấu tiếng Việt và viết thường nhưng giữ nguyên độ dài, để vị trí khớp dùng được trên chuỗi gốc. */
function foldVietnamese(text: string): string {
  return text
    .replace(/[\u0080-\uffff]/g, (ch) => (ch === 'đ' || ch === 'Đ' ? 'd' : ch.normalize('NFD')[0]))
    .toLowerCase();
}

/**
 * Normalizes common OCR date formats (DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, YYYY-MM-DD, DD MMM YYYY,
 * "ngày/date DD tháng/month MM năm/year YYYY") into strict ISO date YYYY-MM-DD.
 * Returns null on invalid or non-calendar dates.
 */
export function normalizeOcrDate(raw?: string | null): string | null {
  if (!raw) return null;
  let cleaned = foldVietnamese(String(raw).normalize('NFC')).trim();
  if (!cleaned || /khong\s*thoi\s*han|no\s*expiry|unlimited/.test(cleaned)) {
    return null;
  }

  // Dòng "ngày/date 10 tháng/month 01 năm/year 2020" trên GPLX
  const written = cleaned.match(
    /(\d{1,2})\s*(?:thang|month)[^\d\n]{0,10}(\d{1,2})\s*(?:nam|year)[^\d\n]{0,8}(\d{4})/,
  );
  if (written) {
    const [d, mo, y] = [Number(written[1]), Number(written[2]), Number(written[3])];
    return isValidCalendarDate(y, mo, d) ? formatYmd(y, mo, d) : null;
  }

  // OCR hay chèn khoảng trắng vào giữa ngày: "20/1 1/1999"
  if (/^[\d\s./-]+$/.test(cleaned)) cleaned = cleaned.replace(/\s+/g, '');

  // YYYY-MM-DD or YYYY/MM/DD
  let m = cleaned.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return isValidCalendarDate(y, mo, d) ? formatYmd(y, mo, d) : null;
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  m = cleaned.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) {
    const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return isValidCalendarDate(y, mo, d) ? formatYmd(y, mo, d) : null;
  }

  // DD MMM YYYY (e.g. 15 AUG 1998 on passports)
  m = cleaned.match(/^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})$/);
  if (m) {
    const mo = MONTH_MAP[m[2].toUpperCase()];
    const [d, y] = [Number(m[1]), Number(m[3])];
    if (mo && isValidCalendarDate(y, mo, d)) {
      return formatYmd(y, mo, d);
    }
  }

  return null;
}

/**
 * Normalizes raw OCR driver license class into supported motorbike LicenseClass enum.
 */
export function normalizeLicenseClass(raw?: string | null): LicenseClass | null {
  if (!raw) return null;
  const upper = String(raw)
    .toUpperCase()
    .replace(/HẠNG|HANG|CLASS|GPLX|:/g, ' ')
    .replace(/\bA[LI|](?!\w)/, 'A1') // OCR hay đọc số 1 thành chữ l, I hoặc dấu |
    .trim();

  if (/\b(INTERNATIONAL|IDP|IAA|QUỐC\s*TẾ|QUOC\s*TE)\b/.test(upper)) {
    return 'INTERNATIONAL';
  }
  if (/\bA2\b/.test(upper)) return 'A2';
  if (/\bA1\b/.test(upper)) return 'A1';
  if (/\bA\b/.test(upper)) return 'A';
  return null;
}

type OcrLabelField =
  | 'name'
  | 'surname'
  | 'given_names'
  | 'number'
  | 'passport_number'
  | 'date_of_birth'
  | 'issue_date'
  | 'expiry_date'
  | 'sex'
  | 'nationality'
  | 'address'
  | 'license_class'
  | 'other';

// Nhãn in trên giấy tờ, viết không dấu để khớp cả khi OCR đọc sai dấu. Nhãn Việt và Anh dò riêng, nên hỏng
// một nửa vẫn nhận ra trường. Nguồn: GPLX (TT 35/2024/TT-BGTVT mẫu 01, TT 12/2025/TT-BCA), CCCD gắn chip
// (TT 06/2021/TT-BCA), thẻ Căn cước (TT 16/2024/TT-BCA), hộ chiếu Việt Nam.
const OCR_LABELS: ReadonlyArray<readonly [OcrLabelField, RegExp]> = [
  ['name', /\b(?:ho[^\w\n]{1,3}chu ?dem ?va ?ten(?: ?khai ?sinh)?|ho ?(?:va ?)?ten|full ?name|surname ?\/ ?given ?names?)\b/g],
  ['surname', /\b(?:ho ?\/ ?)?surname\b/g],
  ['given_names', /\b(?:chu ?dem ?va ?ten|given ?names?)\b/g],
  [
    'number',
    /\b(?:s\S{0,2} ?\/ ?no\b|so ?(?:gplx|cccd)\b|so ?dinh ?danh ?ca ?nhan\b|personal ?identification ?number\b|(?:licen[cs]e|id) ?no\b|no ?\.? ?:)/g,
  ],
  ['passport_number', /\b(?:so ?ho ?chieu\b|passport ?n[o°º])/g],
  ['date_of_birth', /\b(?:ngay ?sinh|ngay\W{1,3}thang\W{1,3}nam ?sinh|date ?of ?birth|dob)\b/g],
  [
    'issue_date',
    /\b(?:ngay ?cap|ngay\W{1,3}thang\W{1,3}nam ?(?:cap|\/ ?date\W{1,3}month\W{1,3}year)|date ?of ?issue|issued(?! ?by))\b/g,
  ],
  [
    'expiry_date',
    /\b(?:co ?gia ?tri ?d\w{0,3}|ngay ?het ?han|ngay\W{1,3}thang\W{1,3}nam ?het ?han|date ?of ?expiry|expir(?:y|es?|ation)(?: ?date)?)\b/g,
  ],
  ['sex', /\b(?:gioi ?tinh|sex)\b/g],
  ['nationality', /\b(?:quoc ?tich|nationality)\b/g],
  [
    'address',
    /\b(?:noi ?(?:thuong|cu) ?tru\W{1,4}[^\n:]{0,8} of ?residence|noi ?(?:thuong|cu) ?tru|(?:place ?of ?)?\w{0,2}esidence|address)\b/g,
  ],
  // "hang" không dấu trùng tên phố "Hàng ...", nên chỉ nhận khi theo sau là dấu phân cách hoặc hạng bằng
  ['license_class', /\b(?:hang(?= ?(?:[/:.|]|class|[a-d][1-4]?\b))|class\b|cla\w{0,2}(?=\W{1,3}a[12il|]?(?!\w)))/g],
  [
    'other',
    /\b(?:que ?quan|place ?of ?(?:origin|birth|issue)|noi ?(?:dang ?ky ?khai ?)?sinh|noi ?cap|co ?quan ?cap|issuing ?authority)\b/g,
  ],
];

// Dòng ngày ký trên GPLX không có nhãn riêng: "TP. Hồ Chí Minh, ngày/date 10 tháng/month 01 năm/year 2020"
const OCR_SIGNED_DATE_LINE = /^[^\n]*?\b(?:ngay ?\/ ?date\b(?! ?of)|(?:ngay|date) ?\d{1,2} ?(?:thang|month)|\/ ?(?:mo\w{2,4}|y?ear) ?\d)[^\n]*/gm;

// Cùng dòng đó khi chữ nhãn đọc sai và số 1 thành dấu | hoặc chữ i, l: "ngay/date | 6 théng/month 12 nim/year 2024".
// Thẻ in ngày và tháng đủ hai chữ số nên phải thấy đủ hai; thiếu một thì để trống còn hơn điền sai ngày.
const OCR_SIGNED_DATE =
  /([\d|!il]) ?(\d) ?th\w{2,3} ?\/ ?mo\w{2,4} ?([\d|!il]) ?(\d) ?[a-z]{2,3} ?\/ ?[a-z]{3,4} ?(\d{4})(?!\d)/;

const OCR_DATE_TOKEN =
  /(?<!\d)(?:\d ?\d? ?[./-] ?\d ?\d? ?[./-] ?\d ?\d ?\d ?\d|\d{4}[./-]\d{1,2}[./-]\d{1,2}|\d{1,2} [a-z]{3} \d{4}|\d{1,2} ?(?:thang|month)[^\d\n]{0,10}\d{1,2} ?(?:nam|year)[^\d\n]{0,8}\d{4})(?!\d)/g;

const OCR_DATE_FIELDS: readonly OcrLabelField[] = ['date_of_birth', 'issue_date', 'expiry_date'];

// Chữ trên một thẻ chỉ vài trăm ký tự; chặn raw_text quá dài làm biểu thức dò chạy lâu
const MAX_OCR_TEXT_LENGTH = 10_000;

interface OcrLabelledValue {
  /** Nhiều hơn một trường khi các nhãn đứng cùng một hàng và giá trị nằm ở hàng dưới (hộ chiếu, thẻ Căn cước). */
  fields: OcrLabelField[];
  lines: string[];
  belowLabels: boolean;
}

/** Tìm mọi nhãn trước, rồi lấy phần chữ nằm giữa hai nhãn làm giá trị. */
function readLabelledValues(text: string): OcrLabelledValue[] {
  const folded = foldVietnamese(text);
  const found: Array<{ field: OcrLabelField; start: number; end: number; valueStart: number }> = [];
  for (const [field, pattern] of OCR_LABELS) {
    for (const m of folded.matchAll(pattern)) {
      const end = m.index + m[0].length;
      found.push({ field, start: m.index, end, valueStart: end });
    }
  }
  for (const m of folded.matchAll(OCR_SIGNED_DATE_LINE)) {
    found.push({ field: 'issue_date', start: m.index, end: m.index + m[0].length, valueStart: m.index });
  }
  found.sort((a, b) => a.start - b.start || b.end - a.end);

  const labels: typeof found = [];
  for (const label of found) {
    if (labels.length === 0 || label.start >= labels[labels.length - 1].end) labels.push(label);
  }

  const values: OcrLabelledValue[] = [];
  let fields: OcrLabelField[] = [];
  labels.forEach((label, i) => {
    const next = labels[i + 1];
    // Bỏ nửa nhãn tiếng Anh đọc sai ngay sau nhãn này: "Họ và tên / Fu11 narne:"
    let value = text.slice(label.valueStart, next?.start).replace(/^ ?\/[^:\n]*:?/, '');
    // Bỏ nửa nhãn không nhận ra ngay trước nhãn kế tiếp: "Ho lôn/Full name:", "Date de naissance / Date of birth"
    if (next) value = value.replace(/\n[^\n]*\/ ?$|^[^\n\d]*\/ ?$/, '');
    const rows = value.split('\n').map((row) => row.replace(/^[\s|:;.,_-]+|[\s|:;,_/-]+$/g, ''));
    const lines = rows.filter(Boolean);

    if (!fields.includes(label.field)) fields.push(label.field);
    if (next && lines.length === 0 && rows.length === 1) return;
    values.push({ fields, lines, belowLabels: !rows[0] });
    fields = [];
  });
  return values;
}

/** Số kiểm tra trên dòng mã của giấy tờ (ICAO 9303): trọng số 7-3-1, lấy hàng đơn vị. */
function matchesCheckDigit(digits: string, check: string): boolean {
  const sum = [...digits].reduce((total, digit, i) => total + Number(digit) * [7, 3, 1][i % 3], 0);
  return sum % 10 === Number(check);
}

/** Số định danh 12 số tự chứa năm sinh: số thứ 4 là thế kỷ và giới tính, số thứ 5-6 là hai số cuối của năm. */
function birthYearOfIdNumber(idNumber: string | null): string | null {
  if (!idNumber || idNumber.length !== 12) return null;
  return `${19 + Math.floor(Number(idNumber[3]) / 2)}${idNumber.slice(4, 6)}`;
}

/** Ba dòng mã ở mặt sau CCCD gắn chip và thẻ Căn cước. Số nào không khớp số kiểm tra thì bỏ, vì chắc chắn đọc sai. */
function readIdCardCode(text: string): { id_number: string | null; date_of_birth: string | null; full_name: string | null } {
  const code = text.replace(/ /g, '');
  const number = code.match(/VNM(\d{9})(\d)(\d{12})/);
  const id_number =
    number && matchesCheckDigit(number[1], number[2]) && number[3].endsWith(number[1]) ? number[3] : null;

  const birth = code.match(/(\d{2})(\d{2})(\d{2})(\d)[MF]\d/);
  let date_of_birth: string | null = null;
  if (birth && matchesCheckDigit(birth.slice(1, 4).join(''), birth[4])) {
    const year =
      birthYearOfIdNumber(id_number) ?? `${Number(birth[1]) > new Date().getFullYear() % 100 ? 19 : 20}${birth[1]}`;
    date_of_birth = normalizeOcrDate(`${year}-${birth[2]}-${birth[3]}`);
  }

  const name = code.match(/^\W*([A-Z]+)<<([A-Z]+(?:<[A-Z]+)*)(?:<<|$)/m);
  return { id_number, date_of_birth, full_name: name ? `${name[1]} ${name[2].replace(/</g, ' ')}` : null };
}

// Họ tên trên giấy tờ in hoa toàn bộ, nhờ vậy tách được khỏi phần nhãn đọc sai còn sót lại
const OCR_UPPERCASE_NAME = /(?<!\p{L})\p{Lu}+(?: \p{Lu}+)+(?!\p{L})/u;

/**
 * Parses unstructured OCR text lines from Vietnamese CCCD, Passport, or Driver License.
 * Trường không đọc được trả null, không trả chữ của nhãn. Ngày đã ở dạng YYYY-MM-DD.
 */
export function parseRawOcrText(documentType: OcrDocumentType, rawText: string): Partial<OcrRawResult> {
  const text = rawText
    .slice(0, MAX_OCR_TEXT_LENGTH)
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ');
  const values = readLabelledValues(text);
  const valuesOf = (field: OcrLabelField) => values.filter((v) => v.fields.includes(field));

  const readText = (field: OcrLabelField): string | null => {
    for (const { fields, lines, belowLabels } of valuesOf(field)) {
      let line = lines[0] ?? '';
      if (fields.length > 1 && belowLabels) {
        // Hàng giá trị dùng chung: chỉ tách chắc chắn được cặp "Giới tính | Quốc tịch" -> "Nam Việt Nam"
        if (fields.length !== 2 || fields[0] !== 'sex') continue;
        line = line.replace(/^(?:nam|nữ|nu)(?: ?\/ ?[mf])? (?=\S)/i, '');
      } else if (fields[fields.length - 1] !== field) {
        continue;
      }
      if (/\p{L}/u.test(line)) return line;
    }
    return null;
  };

  const readDate = (field: OcrLabelField): string | null => {
    for (const { fields, lines } of valuesOf(field)) {
      const folded = foldVietnamese(lines.slice(0, 3).join('\n')).replace(/(?<!\d)\d ?(?=th\w{2,3} ?\/ ?mo)/g, '');
      const dates = (folded.match(OCR_DATE_TOKEN) ?? [])
        .map((token) => normalizeOcrDate(token))
        .filter(Boolean);
      // Hai nhãn ngày cùng hàng mà chỉ đọc được một ngày thì không biết là ngày nào: để trống
      const columns = fields.filter((f) => OCR_DATE_FIELDS.includes(f));
      if (dates.length >= columns.length) return dates[columns.indexOf(field)];
    }
    return null;
  };

  const readCode = (field: OcrLabelField, pattern: RegExp, fallback: RegExp): string | null => {
    for (const { lines } of valuesOf(field)) {
      const m = lines.join('\n').match(pattern);
      if (m) return m[0];
    }
    return text.match(fallback)?.[0] ?? null;
  };

  const readAddress = (): string | null => {
    const at = values.findIndex((v) => v.fields.length === 1 && v.fields[0] === 'address' && v.lines.length > 0);
    if (at < 0) return null;
    const lines = values[at].lines.slice(0, 3);
    // CCCD in "Có giá trị đến" ngang hàng với dòng địa chỉ thứ hai, OCR gộp thành một dòng
    const next = values[at + 1];
    if (documentType === 'CCCD' && next?.fields[0] === 'expiry_date' && !next.belowLabels) {
      const beside = next.lines[0] ?? '';
      const date = [...foldVietnamese(beside).matchAll(OCR_DATE_TOKEN)][0];
      const rest = beside.slice(date ? date.index + date[0].length : 0).trim();
      if (/\p{L}{2}/u.test(rest) && !/thoi ?han/.test(foldVietnamese(rest))) lines.push(rest);
    }
    return lines.map((line) => line.replace(/,$/, '')).join(', ');
  };

  const surname = readText('surname');
  const givenNames = readText('given_names');
  // Ảnh được đọc hai lần nên có thể thấy tên hai lần: OCR hay làm rơi dấu, nên giữ bản nhiều dấu nhất
  const labelledNames = valuesOf('name')
    .flatMap((v) => v.lines.slice(0, 2))
    .flatMap((line) => line.match(OCR_UPPERCASE_NAME)?.[0] ?? []);
  const labelledName = labelledNames
    .filter((name) => foldVietnamese(name) === foldVietnamese(labelledNames[0]))
    .sort((a, b) => b.normalize('NFD').length - a.normalize('NFD').length || Number(/Đ/.test(b)) - Number(/Đ/.test(a)))[0];
  const full_name = labelledName ?? readText('name') ?? (surname && givenNames ? `${surname} ${givenNames}` : null);
  const date_of_birth = readDate('date_of_birth');
  // Hộ chiếu in "VIỆT NAM / VIETNAMESE"
  const nationality = readText('nationality')?.split('/')[0].trim() || null;
  const address = readAddress();
  const signed = foldVietnamese(text).match(OCR_SIGNED_DATE);
  const signedDate = signed?.map((part) => part.replace(/[|!il]/, '1'));
  const issue_date =
    (signedDate && normalizeOcrDate(`${signedDate[1]}${signedDate[2]}/${signedDate[3]}${signedDate[4]}/${signedDate[5]}`)) ??
    readDate('issue_date');
  const expiry_date = readDate('expiry_date');

  if (documentType === 'DRIVER_LICENSE') {
    return {
      full_name,
      date_of_birth,
      nationality,
      address,
      license_number: readCode('number', /\b(?=[A-Z]*\d)[A-Z0-9]{8,15}\b/i, /\b\d{12}\b/),
      license_class: readText('license_class'),
      issue_date,
      expiry_date,
    };
  }

  if (documentType === 'PASSPORT') {
    return {
      full_name,
      id_number: readCode('passport_number', /\b(?=[A-Z]*\d)[A-Z0-9]{7,12}\b/i, /\b[A-Z]\d{7,8}\b/),
      date_of_birth,
      nationality,
      issue_date,
      expiry_date,
    };
  }

  // CCCD: mặt sau có dòng mã kèm số kiểm tra, đáng tin hơn chữ in trên nền hoa văn
  const code = readIdCardCode(text);
  const id_number = code.id_number ?? readCode('number', /\b\d{9,12}\b/, /\b\d{12}\b/);
  // Mất hẳn nhãn họ tên: tên là dòng in hoa đầu tiên bên dưới số định danh
  const nameBelowNumber =
    id_number && !code.id_number
      ? text.slice(text.indexOf(id_number) + id_number.length).match(OCR_UPPERCASE_NAME)?.[0]
      : null;
  // Mất nhãn ngày sinh: lấy ngày có năm trùng với năm sinh nằm trong số định danh
  const birthYear = birthYearOfIdNumber(id_number);
  const birthDateByYear = (foldVietnamese(text).match(OCR_DATE_TOKEN) ?? [])
    .map((token) => normalizeOcrDate(token))
    .find((date) => birthYear && date?.startsWith(birthYear));
  return {
    full_name: full_name ?? code.full_name ?? nameBelowNumber ?? null,
    id_number,
    date_of_birth: code.date_of_birth ?? date_of_birth ?? birthDateByYear ?? null,
    // CCCD chỉ cấp cho công dân Việt Nam, nên không lấy chữ OCR đọc được: hay dính nhãn và hoa văn nền
    nationality: 'Việt Nam',
    address,
    issue_date,
    expiry_date,
  };
}

/**
 * Mã QR in trên CCCD: "số|số CMND cũ|họ tên|ddmmyyyy sinh|giới tính|nơi thường trú|ddmmyyyy cấp", thẻ mới có thể
 * thêm trường ở cuối. Mã có sửa lỗi nên đọc được là đúng từng chữ, kể cả dấu. Không phải mã CCCD thì trả null.
 */
export function parseCccdQr(text: string): OcrRawResult | null {
  const m = text.match(/(?<!\d)(\d{12})\|\d*\|([^|\n]+)\|(\d{2})(\d{2})(\d{4})\|[^|\n]*\|([^|\n]*)\|(\d{2})(\d{2})(\d{4})(?!\d)/);
  const date_of_birth = m && normalizeOcrDate(`${m[3]}/${m[4]}/${m[5]}`);
  if (!m || !date_of_birth) return null;
  return {
    provider: 'cccd-qr',
    id_number: m[1],
    full_name: m[2].normalize('NFC').trim().toLocaleUpperCase('vi'),
    date_of_birth,
    nationality: 'Việt Nam',
    address: m[6].normalize('NFC').trim() || null,
    issue_date: normalizeOcrDate(`${m[7]}/${m[8]}/${m[9]}`),
    confidence: 1,
    raw_text: m[0],
  };
}

function cleanProviderField(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s || /^n\/?a$/i.test(s) || s === '-') return null;
  return s;
}

function parseProviderScore(raw: unknown, fallback = 0.9): number {
  if (raw === null || raw === undefined) return fallback;
  const cleaned = String(raw).replace('%', '').trim();
  const num = Number(cleaned);
  if (Number.isNaN(num)) return fallback;
  return num > 1 ? Math.min(1, Math.max(0, num / 100)) : Math.max(0, Math.min(1, num));
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

// ----------------------------------------------------------------------------
// Tải ảnh từ image_url an toàn (chống SSRF) cho OCR chạy trên máy chủ.
// Chỉ cho phép http/https cổng mặc định, chặn mọi địa chỉ nội bộ / loopback /
// link-local / private (kiểm tra cả IP literal lẫn IP sau khi phân giải DNS, ngay
// lúc kết nối để tránh DNS rebinding), giới hạn dung lượng, thời gian và số lần redirect.
// ----------------------------------------------------------------------------
const MAX_OCR_IMAGE_BYTES = 10 * 1024 * 1024;
const OCR_IMAGE_DOWNLOAD_TIMEOUT_MS = 10_000;
const MAX_OCR_IMAGE_REDIRECTS = 3;

const BLOCKED_IP_RANGES = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  BLOCKED_IP_RANGES.addSubnet(net, prefix, 'ipv4');
}
for (const [net, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['100::', 64],
  ['2001:db8::', 32],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  BLOCKED_IP_RANGES.addSubnet(net, prefix, 'ipv6');
}

/** true nếu địa chỉ IP là địa chỉ công khai trên Internet (không phải nội bộ / đặc biệt). */
export function isPublicIpAddress(address: string): boolean {
  const ip = address.replace(/^\[|\]$/g, '').split('%')[0];
  const family = isIP(ip);
  if (family === 4) {
    return !BLOCKED_IP_RANGES.check(ip, 'ipv4');
  }
  if (family === 6) {
    // IPv4-mapped / IPv4-compatible (::ffff:a.b.c.d, ::a.b.c.d) -> kiểm tra phần IPv4 bên trong
    const mapped = ip.match(/^::(?:ffff:)?(\d+\.\d+\.\d+\.\d+)$/i);
    if (mapped) return isPublicIpAddress(mapped[1]);
    const hexMapped = ip.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (hexMapped) {
      const hi = parseInt(hexMapped[1], 16);
      const lo = parseInt(hexMapped[2], 16);
      return isPublicIpAddress(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    return !BLOCKED_IP_RANGES.check(ip, 'ipv6');
  }
  return false;
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

/** DNS lookup dùng lúc mở kết nối: từ chối nếu tên miền phân giải ra địa chỉ nội bộ. */
function publicOnlyLookup(hostname: string, options: any, callback: LookupCallback): void {
  const wantAll = Boolean(options?.all);
  dnsLookup(hostname, { all: true, family: options?.family ?? 0 }, (err, addresses) => {
    if (err) return callback(err, wantAll ? [] : '');
    const list = addresses as LookupAddress[];
    const blocked = list.find((a) => !isPublicIpAddress(a.address));
    if (list.length === 0 || blocked) {
      const denied: NodeJS.ErrnoException = new Error(
        `Host '${hostname}' trỏ tới địa chỉ nội bộ hoặc không hợp lệ`,
      );
      denied.code = 'EOCR_BLOCKED_ADDRESS';
      return callback(denied, wantAll ? [] : '');
    }
    if (wantAll) return callback(null, list);
    return callback(null, list[0].address, list[0].family);
  });
}

export type ImageDownloadFn = (url: string) => Promise<Buffer>;

/**
 * Tải ảnh giấy tờ từ URL công khai về bộ nhớ để OCR cục bộ, không cho phép
 * máy chủ bị lợi dụng gọi tới mạng nội bộ (SSRF).
 */
export function downloadOcrImage(url: string, redirectsLeft = MAX_OCR_IMAGE_REDIRECTS): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return reject(new Error('URL ảnh không hợp lệ'));
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return reject(new Error('Chỉ hỗ trợ URL http/https'));
    }
    if (parsed.username || parsed.password) {
      return reject(new Error('URL ảnh không được chứa thông tin đăng nhập'));
    }
    if (parsed.port && !['80', '443'].includes(parsed.port)) {
      return reject(new Error('Chỉ hỗ trợ cổng mặc định 80/443'));
    }
    const host = parsed.hostname.replace(/^\[|\]$/g, '');
    if (isIP(host) && !isPublicIpAddress(host)) {
      return reject(new Error('URL ảnh trỏ tới địa chỉ nội bộ'));
    }

    const transport = parsed.protocol === 'https:' ? https : http;
    const req = transport.get(
      parsed,
      { lookup: publicOnlyLookup as any, timeout: OCR_IMAGE_DOWNLOAD_TIMEOUT_MS, headers: { Accept: 'image/*' } },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          if (redirectsLeft <= 0) return reject(new Error('Quá nhiều lần chuyển hướng'));
          let next: string;
          try {
            next = new URL(res.headers.location, parsed).toString();
          } catch {
            return reject(new Error('URL chuyển hướng không hợp lệ'));
          }
          return downloadOcrImage(next, redirectsLeft - 1).then(resolve, reject);
        }
        if (status < 200 || status >= 300) {
          res.resume();
          return reject(new Error(`Máy chủ ảnh trả về mã ${status}`));
        }
        const contentType = String(res.headers['content-type'] || '').toLowerCase();
        if (!contentType.startsWith('image/')) {
          res.resume();
          return reject(new Error('Nội dung tại URL không phải ảnh'));
        }
        const declared = Number(res.headers['content-length'] || 0);
        if (declared > MAX_OCR_IMAGE_BYTES) {
          res.resume();
          return reject(new Error('Ảnh vượt quá dung lượng cho phép (10MB)'));
        }

        const chunks: Buffer[] = [];
        let total = 0;
        res.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > MAX_OCR_IMAGE_BYTES) {
            req.destroy(new Error('Ảnh vượt quá dung lượng cho phép (10MB)'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(new Error('Hết thời gian tải ảnh')));
    req.on('error', reject);
  });
}

function decodeImageBase64(imageBase64: string): { buffer: Buffer; mimetype: string } {
  const mimeMatch = imageBase64.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
  const mimetype = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const stripped = imageBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '').trim();
  return { buffer: stripped ? Buffer.from(stripped, 'base64') : Buffer.alloc(0), mimetype };
}

// Quá thời gian này thì báo nhập tay, không để màn hình quét treo mãi
const FPT_AI_TIMEOUT_MS = 20_000;

const FPT_AI_ENDPOINTS: Record<OcrDocumentType, string> = {
  CCCD: 'idr/vnm',
  DRIVER_LICENSE: 'dlr/vnm',
  PASSPORT: 'passport/vnm',
};

/**
 * FPT.AI Vision eKYC adapter for Vietnamese CCCD (/idr/vnm), Driver License (/dlr/vnm),
 * and Passport (/passport/vnm). Configured via FPT_AI_API_KEY (and optional FPT_AI_BASE_URL).
 */
export class FptAiOcrProvider implements OcrProvider {
  readonly name = 'fpt-ai';
  private readonly baseUrl: string;

  constructor(
    private readonly apiKey: string,
    baseUrl = 'https://api.fpt.ai/vision',
  ) {
    // Strip specific document suffix if caller passed a full endpoint URL
    this.baseUrl = baseUrl
      .replace(/\/+$/, '')
      .replace(/\/(idr|dlr|passport)\/vnm$/i, '');
  }

  getEndpointUrl(documentType: OcrDocumentType): string {
    return `${this.baseUrl}/${FPT_AI_ENDPOINTS[documentType]}`;
  }

  async extract(input: OcrProviderInput): Promise<OcrRawResult> {
    const form = new FormData();

    if (input.file?.buffer) {
      if (input.file.buffer.length < MIN_VALID_IMAGE_BYTES) {
        return {
          provider: this.name,
          confidence: 0,
          warning: 'Ảnh tải lên quá nhỏ hoặc bị mờ không thể nhận dạng. Vui lòng chụp lại hoặc nhập tay.',
        };
      }
      form.append(
        'image',
        new Blob([new Uint8Array(input.file.buffer)], {
          type: input.file.mimetype || 'image/jpeg',
        }),
        input.file.originalname || 'document.jpg',
      );
    } else if (input.image_base64) {
      const { buffer, mimetype } = decodeImageBase64(input.image_base64);
      if (buffer.length < MIN_VALID_IMAGE_BYTES) {
        return {
          provider: this.name,
          confidence: 0,
          warning: 'Dữ liệu ảnh base64 không hợp lệ hoặc độ phân giải quá thấp. Vui lòng nhập tay.',
        };
      }
      form.append('image', new Blob([new Uint8Array(buffer)], { type: mimetype }), 'document.jpg');
    } else if (input.image_url) {
      if (!isSafeHttpUrl(input.image_url)) {
        return {
          provider: this.name,
          confidence: 0,
          warning: 'URL ảnh không hợp lệ (chỉ hỗ trợ http/https). Vui lòng kiểm tra lại hoặc nhập tay.',
        };
      }
      form.append('image_url', input.image_url);
    } else {
      return {
        provider: this.name,
        confidence: 0,
        warning: 'Thiếu ảnh giấy tờ đầu vào (file, image_base64 hoặc image_url). Vui lòng tải ảnh hoặc nhập tay.',
      };
    }

    const endpoint = this.getEndpointUrl(input.document_type);
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'api-key': this.apiKey },
      body: form,
      signal: AbortSignal.timeout(FPT_AI_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`FPT.AI Vision API responded ${res.status}`);
    }

    const payload: any = await res.json();
    if (payload?.errorCode !== undefined && Number(payload.errorCode) !== 0) {
      return {
        provider: this.name,
        confidence: 0,
        warning: `FPT.AI không thể nhận dạng giấy tờ (${payload.errorMessage || `errorCode=${payload.errorCode}`}). Vui lòng chụp rõ nét hơn hoặc nhập tay.`,
      };
    }

    const record = Array.isArray(payload?.data) ? payload.data[0] || {} : payload?.data || {};
    const confidence = parseProviderScore(record.overall_score ?? record.confidence, 0.9);

    if (input.document_type === 'DRIVER_LICENSE') {
      return {
        provider: this.name,
        full_name: cleanProviderField(record.name),
        date_of_birth: cleanProviderField(record.dob),
        nationality: cleanProviderField(record.nation ?? record.nationality),
        address: cleanProviderField(record.address),
        license_number: cleanProviderField(record.id ?? record.license_number),
        license_class: cleanProviderField(record.class ?? record.license_class),
        issue_date: cleanProviderField(record.date ?? record.issue_date ?? record.doi),
        expiry_date: cleanProviderField(record.doe ?? record.expiry_date),
        confidence,
      };
    }

    if (input.document_type === 'PASSPORT') {
      return {
        provider: this.name,
        full_name: cleanProviderField(record.name),
        id_number: cleanProviderField(record.passport_number ?? record.id),
        date_of_birth: cleanProviderField(record.dob),
        nationality: cleanProviderField(record.nationality),
        issue_date: cleanProviderField(record.doi ?? record.issue_date),
        expiry_date: cleanProviderField(record.doe ?? record.expiry_date),
        confidence,
      };
    }

    // CCCD / CMND
    const idNumber = cleanProviderField(record.id);
    return {
      provider: this.name,
      full_name: cleanProviderField(record.name),
      id_number: idNumber,
      date_of_birth: cleanProviderField(record.dob),
      nationality: idNumber || cleanProviderField(record.name) ? 'Việt Nam' : null,
      address: cleanProviderField(record.address ?? record.home),
      issue_date: cleanProviderField(record.issue_date ?? record.doi),
      expiry_date: cleanProviderField(record.doe ?? record.expiry_date),
      confidence,
    };
  }
}

/**
 * Adapter calling a custom external OCR HTTP API (configured via OCR_API_URL & OCR_API_KEY).
 */
export class HttpOcrProvider implements OcrProvider {
  readonly name = 'http-ocr';

  constructor(
    private readonly apiUrl: string,
    private readonly apiKey?: string,
  ) {}

  async extract(input: OcrProviderInput): Promise<OcrRawResult> {
    const headers: Record<string, string> = {};
    if (this.apiKey) {
      headers['x-api-key'] = this.apiKey;
      headers['Authorization'] = `Bearer ${this.apiKey}`;
    }

    let body: any;
    if (input.file?.buffer) {
      const form = new FormData();
      form.append('document_type', input.document_type);
      form.append(
        'image',
        new Blob([new Uint8Array(input.file.buffer)], {
          type: input.file.mimetype || 'image/jpeg',
        }),
        input.file.originalname || 'document.jpg',
      );
      body = form;
    } else {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify({
        document_type: input.document_type,
        image_base64: input.image_base64,
        image_url: input.image_url,
      });
    }

    const res = await fetch(this.apiUrl, { method: 'POST', headers, body });
    if (!res.ok) {
      throw new Error(`External OCR API responded ${res.status}`);
    }

    const payload: any = await res.json();
    const record = Array.isArray(payload?.data)
      ? payload.data[0]
      : payload?.data && typeof payload.data === 'object'
        ? payload.data
        : payload || {};

    const rawText = record.raw_text || record.text || null;
    const parsedFromText = rawText ? parseRawOcrText(input.document_type, String(rawText)) : {};
    const confidence = parseProviderScore(record.confidence ?? record.overall_score, 0.9);

    return {
      provider: this.name,
      full_name: record.full_name ?? record.name ?? parsedFromText.full_name ?? null,
      id_number: record.id_number ?? record.id ?? parsedFromText.id_number ?? null,
      date_of_birth: record.date_of_birth ?? record.dob ?? parsedFromText.date_of_birth ?? null,
      nationality: record.nationality ?? parsedFromText.nationality ?? null,
      address: record.address ?? record.home ?? parsedFromText.address ?? null,
      license_number:
        record.license_number ??
        (input.document_type === 'DRIVER_LICENSE' ? record.id : null) ??
        parsedFromText.license_number ??
        null,
      license_class: record.license_class ?? record.class ?? parsedFromText.license_class ?? null,
      issue_date: record.issue_date ?? record.doi ?? parsedFromText.issue_date ?? null,
      expiry_date: record.expiry_date ?? record.doe ?? parsedFromText.expiry_date ?? null,
      confidence,
      raw_text: rawText,
      warning: record.warning ?? null,
    };
  }
}

// Chỉ nhận Buffer: Tesseract.js không bao giờ tự tải URL từ phía máy chủ.
export type TesseractRecognizeFn = (
  image: Buffer,
  langs: string,
) => Promise<{ text: string; confidence: number }>;

// Nạp bộ nhận dạng tốn thời gian ở mỗi lần quét, nên giữ lại dùng chung; các ảnh gửi cùng lúc tự xếp hàng.
const tesseractWorkers = new Map<string, Promise<any>>();

function getTesseractWorker(langs: string): Promise<any> {
  let worker = tesseractWorkers.get(langs);
  if (!worker) {
    worker = import('tesseract.js').then(async (mod: any) => {
      const loaded = await (mod.createWorker ?? mod.default.createWorker)(langs);
      // Mặc định của thư viện coi cả ảnh là một khối chữ; thẻ có nhiều cột nên để nó tự chia bố cục
      await loaded.setParameters({ tessedit_pageseg_mode: '3' });
      return loaded;
    });
    tesseractWorkers.set(langs, worker);
    // Nạp hỏng (ví dụ mất mạng khi tải dữ liệu tiếng Việt) thì lần quét sau phải nạp lại được
    worker.catch(() => tesseractWorkers.delete(langs));
  }
  return worker;
}

async function defaultTesseractRecognize(
  image: Buffer,
  langs: string,
): Promise<{ text: string; confidence: number }> {
  const worker = await getTesseractWorker(langs);
  const result = await worker.recognize(image);
  return {
    text: result?.data?.text || '',
    confidence: Math.max(0, Math.min(1, Number(result?.data?.confidence ?? 0) / 100)),
  };
}

/**
 * Built-in local OCR provider powered by Tesseract.js (vie+eng).
 * Reads real image files, base64 payloads, and HTTP(S) image URLs locally without requiring
 * an external OCR API key; falls back to a clear manual-entry warning when blurry/unreadable.
 */
export class TesseractOcrProvider implements OcrProvider {
  readonly name = 'tesseract-local';

  constructor(
    private readonly langs = 'vie+eng',
    private readonly recognizeFn: TesseractRecognizeFn = defaultTesseractRecognize,
    private readonly downloadFn: ImageDownloadFn = downloadOcrImage,
  ) {}

  private buildParsedResult(
    documentType: OcrDocumentType,
    rawText: string,
    ocrConfidence?: number,
  ): OcrRawResult {
    const parsed = parseRawOcrText(documentType, rawText);
    const extractedCount = [
      parsed.full_name,
      parsed.id_number || parsed.license_number,
      parsed.date_of_birth,
      parsed.license_class,
    ].filter(Boolean).length;

    if (extractedCount === 0 && !parsed.address && !parsed.issue_date) {
      return {
        provider: this.name,
        confidence: 0.15,
        raw_text: rawText || null,
        warning: 'Ảnh mờ hoặc không đọc được thông tin giấy tờ. Vui lòng chụp lại rõ nét hơn hoặc nhập tay.',
      };
    }

    const fieldScore = Math.min(0.95, 0.55 + extractedCount * 0.1);
    const confidence =
      ocrConfidence !== undefined
        ? Math.min(0.95, Math.max(0, ocrConfidence * 0.6 + fieldScore * 0.4))
        : fieldScore;

    return {
      provider: this.name,
      ...parsed,
      confidence,
      raw_text: rawText,
    };
  }

  async extract(input: OcrProviderInput): Promise<OcrRawResult> {
    if (input.raw_text && input.raw_text.trim().length > 0) {
      return this.buildParsedResult(input.document_type, input.raw_text);
    }

    let imageInput: Buffer;
    if (input.file) {
      if (!input.file.buffer || input.file.buffer.length < MIN_VALID_IMAGE_BYTES) {
        return {
          provider: this.name,
          confidence: 0,
          warning: 'Ảnh tải lên quá nhỏ hoặc bị mờ không thể nhận dạng. Vui lòng chụp lại hoặc nhập tay.',
        };
      }
      imageInput = input.file.buffer;
    } else if (input.image_base64) {
      const { buffer } = decodeImageBase64(input.image_base64);
      if (buffer.length < MIN_VALID_IMAGE_BYTES) {
        return {
          provider: this.name,
          confidence: 0,
          warning: 'Dữ liệu ảnh base64 không hợp lệ hoặc độ phân giải quá thấp. Vui lòng nhập tay.',
        };
      }
      imageInput = buffer;
    } else if (input.image_url) {
      if (!isSafeHttpUrl(input.image_url)) {
        return {
          provider: this.name,
          confidence: 0,
          warning: 'URL ảnh không hợp lệ (chỉ hỗ trợ http/https). Vui lòng kiểm tra lại hoặc nhập thông tin thủ công.',
        };
      }
      try {
        imageInput = await this.downloadFn(input.image_url);
      } catch {
        return {
          provider: this.name,
          confidence: 0,
          warning:
            'Không tải được ảnh từ URL (chỉ chấp nhận ảnh công khai qua http/https). Vui lòng tải ảnh lên trực tiếp hoặc nhập tay.',
        };
      }
      if (imageInput.length < MIN_VALID_IMAGE_BYTES) {
        return {
          provider: this.name,
          confidence: 0,
          warning: 'Ảnh tại URL quá nhỏ hoặc bị mờ không thể nhận dạng. Vui lòng chụp lại hoặc nhập tay.',
        };
      }
    } else {
      return {
        provider: this.name,
        confidence: 0,
        warning: 'Thiếu ảnh giấy tờ đầu vào (file, image_base64 hoặc image_url). Vui lòng tải ảnh hoặc nhập tay.',
      };
    }

    const { text, confidence } = await this.recognizeFn(imageInput, this.langs);
    if (!text || !text.trim()) {
      return {
        provider: this.name,
        confidence: 0.1,
        raw_text: null,
        warning: 'Ảnh mờ hoặc không đọc được thông tin giấy tờ. Vui lòng chụp lại rõ nét hơn hoặc nhập tay.',
      };
    }

    return this.buildParsedResult(input.document_type, text, confidence);
  }
}

export { TesseractOcrProvider as LocalFallbackOcrProvider };

@Injectable()
export class OcrService {
  private readonly logger = new Logger(OcrService.name);
  private provider: OcrProvider;

  constructor(private readonly configService: ConfigService) {
    const providerPref = this.configService.get<string>('OCR_PROVIDER')?.trim().toLowerCase();
    const fptApiKey = this.configService.get<string>('FPT_AI_API_KEY')?.trim();
    const fptBaseUrl = this.configService.get<string>('FPT_AI_BASE_URL')?.trim();
    const apiUrl = this.configService.get<string>('OCR_API_URL')?.trim();
    const apiKey = this.configService.get<string>('OCR_API_KEY')?.trim();
    const localLangs = this.configService.get<string>('OCR_LOCAL_LANGS')?.trim() || 'vie+eng';

    if (
      providerPref === 'fpt' ||
      providerPref === 'fpt-ai' ||
      Boolean(fptApiKey) ||
      Boolean(apiUrl && /api\.fpt\.ai/i.test(apiUrl))
    ) {
      this.provider = new FptAiOcrProvider(
        fptApiKey || apiKey || '',
        fptBaseUrl || (apiUrl && /api\.fpt\.ai/i.test(apiUrl) ? apiUrl : undefined),
      );
    } else if (apiUrl) {
      this.provider = new HttpOcrProvider(apiUrl, apiKey);
    } else {
      this.provider = new TesseractOcrProvider(localLangs);
    }
  }

  setProvider(provider: OcrProvider): void {
    this.provider = provider;
  }

  /**
   * Extracts structured KYC fields without mutating the database.
   * Always returns a structured OcrExtractResponse (never throws 500 on provider failure or blurry image).
   */
  async extractDocument(input: OcrProviderInput): Promise<OcrExtractResponse> {
    try {
      const qr = input.document_type === 'CCCD' && input.raw_text ? parseCccdQr(input.raw_text) : null;
      const raw = qr ?? (await this.provider.extract(input));

      const normalizedDob = normalizeOcrDate(raw.date_of_birth);
      const normalizedIssue = normalizeOcrDate(raw.issue_date);
      const normalizedExpiry = normalizeOcrDate(raw.expiry_date);
      const normalizedLicenseClass =
        input.document_type === 'DRIVER_LICENSE'
          ? normalizeLicenseClass(raw.license_class)
          : null;

      const confidence = Math.max(0, Math.min(1, Number(raw.confidence ?? 0)));
      const warnings: string[] = [];

      if (raw.warning) {
        warnings.push(raw.warning);
      }
      if (raw.license_class && input.document_type === 'DRIVER_LICENSE' && !normalizedLicenseClass) {
        warnings.push(
          `Hạng bằng '${raw.license_class}' không thuộc danh mục xe máy (A1/A/A2/INTERNATIONAL). Vui lòng kiểm tra và chọn lại thủ công.`,
        );
      }

      const hasKeyData =
        input.document_type === 'DRIVER_LICENSE'
          ? Boolean(raw.license_number || normalizedLicenseClass || raw.full_name)
          : Boolean(raw.id_number || raw.full_name);

      if (!hasKeyData && warnings.length === 0) {
        warnings.push('Không trích xuất được thông tin chính từ ảnh. Vui lòng kiểm tra độ nét hoặc nhập tay.');
      } else if (confidence < LOW_CONFIDENCE_THRESHOLD && warnings.length === 0) {
        warnings.push(
          `Độ tin cậy OCR thấp (${Math.round(confidence * 100)}%). Vui lòng kiểm tra kỹ và chỉnh sửa tay các trường trước khi lưu.`,
        );
      }
      if (input.document_type === 'DRIVER_LICENSE' && hasKeyData && !normalizedIssue) {
        warnings.push(
          'Không đọc được ngày cấp GPLX. Vui lòng nhập tay ngày cấp vì ngày này quyết định loại xe được thuê.',
        );
      }

      return {
        success: hasKeyData && confidence >= LOW_CONFIDENCE_THRESHOLD,
        document_type: input.document_type,
        provider: raw.provider || this.provider.name,
        full_name: raw.full_name ? raw.full_name.trim() : null,
        id_number: raw.id_number ? raw.id_number.trim() : null,
        date_of_birth: normalizedDob,
        nationality: raw.nationality ? raw.nationality.trim() : null,
        address: raw.address ? raw.address.trim() : null,
        license_number: raw.license_number ? raw.license_number.trim() : null,
        license_class: normalizedLicenseClass,
        issue_date: normalizedIssue,
        expiry_date: normalizedExpiry,
        confidence: Math.round(confidence * 100) / 100,
        warning: warnings.length > 0 ? warnings.join(' ') : null,
        raw_text: raw.raw_text ?? null,
      };
    } catch (err: any) {
      this.logger.warn(`OCR extraction failed (${this.provider.name}): ${err?.message}`);
      return {
        success: false,
        document_type: input.document_type,
        provider: this.provider.name,
        full_name: null,
        id_number: null,
        date_of_birth: null,
        nationality: null,
        address: null,
        license_number: null,
        license_class: null,
        issue_date: null,
        expiry_date: null,
        confidence: 0,
        warning:
          'Không thể đọc ảnh giấy tờ do lỗi dịch vụ OCR hoặc ảnh quá mờ. Vui lòng nhập thông tin thủ công.',
        raw_text: null,
      };
    }
  }
}
