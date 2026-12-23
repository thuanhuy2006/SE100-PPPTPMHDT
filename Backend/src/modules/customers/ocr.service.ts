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
      nationality: cleanProviderField(record.nationality) || (idNumber ? 'Việt Nam' : null),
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

async function defaultTesseractRecognize(
  image: Buffer,
  langs: string,
): Promise<{ text: string; confidence: number }> {
  const mod: any = await import('tesseract.js');
  const recognize = mod.recognize ?? mod.default?.recognize;
  const result = await recognize(image, langs);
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

    if (extractedCount === 0) {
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
