import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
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

/**
 * Normalizes common OCR date formats (DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, YYYY-MM-DD, DD MMM YYYY)
 * into strict ISO date YYYY-MM-DD. Returns null on invalid or non-calendar dates.
 */
export function normalizeOcrDate(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = String(raw).trim();
  if (!cleaned || /không\s*thời\s*hạn|no\s*expiry|unlimited/i.test(cleaned)) {
    return null;
  }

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
    .trim();

  if (/\b(INTERNATIONAL|IDP|IAA|QUỐC\s*TẾ|QUOC\s*TE)\b/.test(upper)) {
    return 'INTERNATIONAL';
  }
  if (/\bA2\b/.test(upper)) return 'A2';
  if (/\bA1\b/.test(upper)) return 'A1';
  if (/\bA\b/.test(upper)) return 'A';
  return null;
}

/**
 * Parses unstructured OCR text lines from Vietnamese CCCD, Passport, or Driver License.
 */
export function parseRawOcrText(documentType: OcrDocumentType, rawText: string): Partial<OcrRawResult> {
  const text = rawText.replace(/\r/g, '\n');
  const matchFirst = (patterns: RegExp[]): string | null => {
    for (const re of patterns) {
      const m = text.match(re);
      if (m && m[1]) return m[1].trim();
    }
    return null;
  };

  const full_name = matchFirst([
    /(?:Họ\s*và\s*tên|Full\s*name|Surname\s*\/\s*Given\s*names?)\s*[:\-]?\s*([^\n]+)/i,
  ]);
  const date_of_birth = matchFirst([
    /(?:Ngày\s*sinh|Date\s*of\s*birth|DOB)\s*[:\-]?\s*([0-9./-]{8,10}|\d{1,2}\s+[A-Za-z]{3}\s+\d{4})/i,
  ]);
  const nationality = matchFirst([
    /(?:Quốc\s*tịch|Nationality)\s*[:\-]?\s*([^\n]+)/i,
  ]);
  const address = matchFirst([
    /(?:Nơi\s*thường\s*trú|Place\s*of\s*residence|Address)\s*[:\-]?\s*([^\n]+)/i,
  ]);
  const issue_date = matchFirst([
    /(?:Ngày\s*cấp|Date\s*of\s*issue|Issued)\s*[:\-]?\s*([0-9./-]{8,10}|\d{1,2}\s+[A-Za-z]{3}\s+\d{4})/i,
  ]);
  const expiry_date = matchFirst([
    /(?:Có\s*giá\s*trị\s*đến|Ngày\s*hết\s*hạn|Date\s*of\s*expiry|Expiry)\s*[:\-]?\s*([0-9./-]{8,10}|\d{1,2}\s+[A-Za-z]{3}\s+\d{4})/i,
  ]);

  if (documentType === 'DRIVER_LICENSE') {
    const license_number =
      matchFirst([/(?:Số\s*GPLX|Số\s*\/\s*No\.?|No\.?|License\s*No\.?)\s*[:\-]?\s*([A-Z0-9]{8,15})/i]) ||
      matchFirst([/\b(\d{12})\b/]);
    const license_class = matchFirst([/(?:Hạng|Class)\s*[:\-]?\s*([A-Za-z0-9\s]+?)(?:\n|$|,)/i]);
    return {
      full_name,
      date_of_birth,
      nationality,
      address,
      license_number,
      license_class,
      issue_date,
      expiry_date,
    };
  }

  if (documentType === 'PASSPORT') {
    const id_number =
      matchFirst([/(?:Số\s*hộ\s*chiếu|Passport\s*No\.?)\s*[:\-]?\s*([A-Z0-9]{7,12})/i]) ||
      matchFirst([/\b([A-Z]\d{7,8})\b/]);
    return {
      full_name,
      id_number,
      date_of_birth,
      nationality,
      issue_date,
      expiry_date,
    };
  }

  // CCCD
  const id_number =
    matchFirst([/(?:Số\s*CCCD|Số\s*\/\s*No\.?|ID\s*No\.?)\s*[:\-]?\s*(\d{9,12})/i]) ||
    matchFirst([/\b(\d{12})\b/]);
  return {
    full_name,
    id_number,
    date_of_birth,
    nationality: nationality || (id_number ? 'Việt Nam' : null),
    address,
    issue_date,
    expiry_date,
  };
}

/**
 * Adapter calling external OCR HTTP API (configured via OCR_API_URL & OCR_API_KEY).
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

    const rawScore = Number(record.confidence ?? record.overall_score ?? 0.9);
    const confidence = rawScore > 1 ? Math.min(1, rawScore / 100) : Math.max(0, Math.min(1, rawScore));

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

/**
 * Local fallback OCR adapter when OCR_API_URL is not configured.
 * Parses raw_text if supplied, validates image payload quality, and returns clear warning for manual entry when blurry/unreadable.
 */
export class LocalFallbackOcrProvider implements OcrProvider {
  readonly name = 'local-fallback';

  async extract(input: OcrProviderInput): Promise<OcrRawResult> {
    if (input.raw_text && input.raw_text.trim().length > 0) {
      const parsed = parseRawOcrText(input.document_type, input.raw_text);
      const extractedCount = [
        parsed.full_name,
        parsed.id_number || parsed.license_number,
        parsed.date_of_birth,
        parsed.license_class,
      ].filter(Boolean).length;

      if (extractedCount === 0) {
        return {
          provider: this.name,
          confidence: 0.15,
          raw_text: input.raw_text,
          warning: 'Ảnh mờ hoặc không đọc được thông tin giấy tờ. Vui lòng chụp lại rõ nét hơn hoặc nhập tay.',
        };
      }

      return {
        provider: this.name,
        ...parsed,
        confidence: Math.min(0.95, 0.55 + extractedCount * 0.1),
        raw_text: input.raw_text,
      };
    }

    // Validate uploaded file or base64 payload quality
    if (input.file) {
      if (!input.file.buffer || input.file.buffer.length < MIN_VALID_IMAGE_BYTES) {
        return {
          provider: this.name,
          confidence: 0,
          warning: 'Ảnh tải lên quá nhỏ hoặc bị mờ không thể nhận dạng. Vui lòng chụp lại hoặc nhập tay.',
        };
      }
    } else if (input.image_base64) {
      const stripped = input.image_base64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '').trim();
      const buf = Buffer.from(stripped, 'base64');
      if (!stripped || buf.length < MIN_VALID_IMAGE_BYTES) {
        return {
          provider: this.name,
          confidence: 0,
          warning: 'Dữ liệu ảnh base64 không hợp lệ hoặc độ phân giải quá thấp. Vui lòng nhập tay.',
        };
      }
    } else if (input.image_url) {
      try {
        new URL(input.image_url);
      } catch {
        return {
          provider: this.name,
          confidence: 0,
          warning: 'URL ảnh không hợp lệ. Vui lòng kiểm tra lại hoặc nhập thông tin thủ công.',
        };
      }
    } else {
      return {
        provider: this.name,
        confidence: 0,
        warning: 'Thiếu ảnh giấy tờ đầu vào (file, image_base64 hoặc image_url). Vui lòng tải ảnh hoặc nhập tay.',
      };
    }

    // Valid image received, but no external OCR_API_URL configured yet -> graceful manual fallback (no 500)
    return {
      provider: this.name,
      confidence: 0,
      warning:
        'Chưa cấu hình dịch vụ OCR bên ngoài (OCR_API_URL). Hệ thống không thể tự đọc ảnh trực tiếp — vui lòng nhập thông tin giấy tờ thủ công.',
    };
  }
}

@Injectable()
export class OcrService {
  private readonly logger = new Logger(OcrService.name);
  private provider: OcrProvider;

  constructor(private readonly configService: ConfigService) {
    const apiUrl = this.configService.get<string>('OCR_API_URL')?.trim();
    const apiKey = this.configService.get<string>('OCR_API_KEY')?.trim();

    this.provider = apiUrl
      ? new HttpOcrProvider(apiUrl, apiKey)
      : new LocalFallbackOcrProvider();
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
      const raw = await this.provider.extract(input);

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
