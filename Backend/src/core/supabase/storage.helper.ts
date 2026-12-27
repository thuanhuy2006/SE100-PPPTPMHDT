import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import * as crypto from 'crypto';
import { SignedUploadUrlResponse } from '@shared/types';

export const INSPECTION_PHOTOS_BUCKET = 'inspection-photos';
export const DEFAULT_SIGNED_URL_TTL_SECONDS = 3600;
const MAX_INLINE_SIGNATURE_CHARS = 65536;

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export function stripBucketPrefix(rawPath: string, bucket: string): string {
  const trimmed = rawPath.trim().replace(/^\/+/, '');
  const prefix = `${bucket}/`;
  return trimmed.startsWith(prefix) ? trimmed.slice(prefix.length) : trimmed;
}

export function isExternalOrInlineUrl(value: string): boolean {
  return /^(https?:\/\/|data:)/i.test(value);
}

export function buildStorageObjectPath(params: {
  segments: string[];
  prefix?: string;
  contentType?: string;
}): string {
  const ext = MIME_TO_EXT[(params.contentType || 'image/jpeg').toLowerCase()] || 'jpg';
  const safePrefix = (params.prefix || 'photo')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 32) || 'photo';
  const safeSegments = params.segments.map((s) => s.replace(/[^a-zA-Z0-9_-]/g, ''));
  const suffix = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  return [...safeSegments, `${safePrefix}-${suffix}.${ext}`].join('/');
}

/**
 * Validate danh sách đường dẫn ảnh biên bản (BE2-11):
 * Chặn gửi ảnh base64/data URL trực tiếp trong JSON gây lỗi 413, chỉ lưu storage path hoặc URL.
 */
export function normalizeAndValidatePhotoPaths(
  photos: string[] | undefined,
  bucket: string,
  fieldLabel = 'photos',
): string[] {
  if (!photos || photos.length === 0) return [];
  const normalized: string[] = [];

  for (const raw of photos) {
    if (typeof raw !== 'string' || !raw.trim()) {
      throw new BadRequestException(`Đường dẫn ảnh trong ${fieldLabel} không hợp lệ`);
    }
    const trimmed = raw.trim();
    if (/^data:/i.test(trimmed)) {
      throw new BadRequestException(
        `Không gửi ảnh base64 trực tiếp trong JSON (${fieldLabel}); vui lòng tải ảnh lên kho ${bucket} qua API cấp link upload và gửi đường dẫn file`,
      );
    }
    if (trimmed.includes('..')) {
      throw new BadRequestException(`Đường dẫn ảnh trong ${fieldLabel} không hợp lệ`);
    }
    normalized.push(/^https?:\/\//i.test(trimmed) ? trimmed : stripBucketPrefix(trimmed, bucket));
  }

  return normalized;
}

/**
 * Validate chữ ký bàn giao (BE2-15): nhận storage path, URL, hoặc data:image nhỏ gọn (<= 64 KB).
 */
export function normalizeHandoverSignature(
  signature: string | undefined | null,
  bucket: string,
  fieldLabel = 'signature',
): string | null | undefined {
  if (signature === undefined) return undefined;
  if (signature === null) return null;
  const trimmed = signature.trim();
  if (!trimmed) return null;

  if (trimmed.includes('..')) {
    throw new BadRequestException(`Giá trị ${fieldLabel} không hợp lệ`);
  }
  if (/^data:/i.test(trimmed)) {
    if (!/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(trimmed)) {
      throw new BadRequestException(`Định dạng ảnh chữ ký ${fieldLabel} không được hỗ trợ`);
    }
    if (trimmed.length > MAX_INLINE_SIGNATURE_CHARS) {
      throw new BadRequestException(
        `Ảnh chữ ký ${fieldLabel} quá lớn; vui lòng tải lên kho ${bucket} và gửi đường dẫn file`,
      );
    }
    return trimmed;
  }

  return /^https?:\/\//i.test(trimmed) ? trimmed : stripBucketPrefix(trimmed, bucket);
}

/**
 * Cấp Signed Upload URL từ Supabase Storage để client tải file nhị phân trực tiếp lên bucket riêng tư.
 */
export async function createSignedUploadUrl(
  client: any,
  bucket: string,
  objectPath: string,
  options?: { upsert: boolean },
): Promise<SignedUploadUrlResponse> {
  if (!client?.storage || typeof client.storage.from !== 'function') {
    throw new ServiceUnavailableException('Supabase Storage chưa sẵn sàng');
  }

  const { data, error } = await client.storage
    .from(bucket)
    .createSignedUploadUrl(objectPath, options);
  if (error || !data?.signedUrl) {
    throw new BadRequestException(
      `Không thể tạo link tải ảnh lên kho ${bucket}: ${error?.message || 'Unknown storage error'}`,
    );
  }

  return {
    bucket,
    path: data.path || objectPath,
    signedUrl: data.signedUrl,
    token: data.token || '',
  };
}

/**
 * Đổi danh sách storage path thành signed view URL có thời hạn.
 * Giữ nguyên URL ngoài (http/https/data:) và fallback an toàn nếu file cũ không nằm trong Storage.
 */
export async function resolveSignedViewUrls(
  client: any,
  bucket: string,
  values: Array<string | null | undefined>,
  expiresInSeconds = DEFAULT_SIGNED_URL_TTL_SECONDS,
): Promise<string[]> {
  const cleanValues = (values || []).filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
  if (cleanValues.length === 0) return [];
  if (!client?.storage || typeof client.storage.from !== 'function') {
    return cleanValues;
  }

  const pathIndices: number[] = [];
  const storagePaths: string[] = [];

  cleanValues.forEach((value, idx) => {
    if (!isExternalOrInlineUrl(value)) {
      pathIndices.push(idx);
      storagePaths.push(stripBucketPrefix(value, bucket));
    }
  });

  if (storagePaths.length === 0) {
    return cleanValues;
  }

  const bucketClient = client.storage.from(bucket);
  const resolved = [...cleanValues];

  try {
    if (typeof bucketClient.createSignedUrls === 'function') {
      const { data, error } = await bucketClient.createSignedUrls(storagePaths, expiresInSeconds);
      if (!error && Array.isArray(data)) {
        data.forEach((entry: any, i: number) => {
          if (entry?.signedUrl) {
            resolved[pathIndices[i]] = entry.signedUrl;
          }
        });
        return resolved;
      }
    }

    if (typeof bucketClient.createSignedUrl === 'function') {
      const signedList = await Promise.all(
        storagePaths.map((p) => bucketClient.createSignedUrl(p, expiresInSeconds)),
      );
      signedList.forEach((res: any, i: number) => {
        if (!res?.error && res?.data?.signedUrl) {
          resolved[pathIndices[i]] = res.data.signedUrl;
        }
      });
    }
  } catch {
    // Fallback giữ nguyên path nếu Storage không phản hồi (vd. dữ liệu mẫu cũ)
  }

  return resolved;
}

export async function resolveSignedViewUrl(
  client: any,
  bucket: string,
  value: string | null | undefined,
  expiresInSeconds = DEFAULT_SIGNED_URL_TTL_SECONDS,
): Promise<string | null> {
  if (!value || !value.trim()) return null;
  const [resolved] = await resolveSignedViewUrls(client, bucket, [value], expiresInSeconds);
  return resolved ?? value;
}
