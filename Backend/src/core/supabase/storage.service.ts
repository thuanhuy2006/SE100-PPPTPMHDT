import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { SignedUploadUrlResponse } from '@shared/types';
import { SupabaseService } from './supabase.service';
import { createSignedUploadUrl, isExternalOrInlineUrl } from './storage.helper';

export type StorageBucket =
  | 'kyc-documents'
  | 'inspection-photos'
  | 'incident-photos'
  | 'evidence-photos'
  | 'vehicle-images';

export const ALLOWED_STORAGE_BUCKETS: ReadonlySet<StorageBucket> = new Set<StorageBucket>([
  'kyc-documents',
  'inspection-photos',
  'incident-photos',
  'evidence-photos',
  'vehicle-images',
]);

export type SignedUploadUrlResult = SignedUploadUrlResponse & { bucket: StorageBucket };

/**
 * ============================================================================
 * STORAGE SERVICE (BE3-11)
 * ============================================================================
 * Cổng vào Supabase Storage cho các module (inject được, chỉ nhận bucket trong danh sách cho phép).
 * Phần gọi API và xử lý đường dẫn nằm ở storage.helper.ts để không viết hai lần:
 * - Cấp signed upload URL để client/admin tải ảnh trực tiếp lên Storage.
 * - Cấp signed view URL có thời hạn để nhân viên / chủ hồ sơ xem ảnh.
 * ============================================================================
 */
@Injectable()
export class StorageService {
  constructor(private readonly supabaseService: SupabaseService) {}

  private normalizeObjectPath(rawPath: string): string {
    const cleaned = rawPath.trim().replace(/^\/+/, '');
    if (!cleaned || cleaned.includes('..') || cleaned.includes('\\')) {
      throw new BadRequestException('Đường dẫn tệp lưu trữ không hợp lệ');
    }
    return cleaned;
  }

  private assertBucket(bucket: StorageBucket): void {
    if (!ALLOWED_STORAGE_BUCKETS.has(bucket)) {
      throw new BadRequestException(`Kho lưu trữ '${bucket}' không được hỗ trợ`);
    }
  }

  /**
   * Cấp signed upload URL (upsert = true) cho một object path trong bucket.
   */
  async createSignedUploadUrl(
    bucket: StorageBucket,
    objectPath: string,
  ): Promise<SignedUploadUrlResult> {
    this.assertBucket(bucket);
    const result = await createSignedUploadUrl(
      this.supabaseService.getClient(),
      bucket,
      this.normalizeObjectPath(objectPath),
      { upsert: true },
    );
    return { ...result, bucket };
  }

  /** Link xem không hết hạn, chỉ dùng cho kho công khai `vehicle-images`. */
  getPublicUrl(bucket: 'vehicle-images', objectPath: string): string {
    const { data } = this.supabaseService
      .getClient()
      .storage.from(bucket)
      .getPublicUrl(this.normalizeObjectPath(objectPath));
    return data.publicUrl;
  }

  /**
   * Cấp signed view URL có thời hạn (mặc định 5 phút) cho object path trong bucket private.
   * Nếu giá trị đã là URL tuyệt đối (http/https/data:) thì trả về nguyên vẹn để tương thích ngược.
   */
  async createSignedViewUrl(
    bucket: StorageBucket,
    pathOrUrl: string | null | undefined,
    expiresInSeconds = 300,
  ): Promise<string | null> {
    if (!pathOrUrl || !pathOrUrl.trim()) {
      return null;
    }

    const trimmed = pathOrUrl.trim();
    if (isExternalOrInlineUrl(trimmed)) {
      return trimmed;
    }

    this.assertBucket(bucket);
    const cleanPath = this.normalizeObjectPath(trimmed);
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new InternalServerErrorException('Kết nối Supabase chưa sẵn sàng');
    }

    const ttl = Math.max(60, Math.min(3600, Math.floor(expiresInSeconds || 300)));
    const { data, error } = await client.storage
      .from(bucket)
      .createSignedUrl(cleanPath, ttl);

    if (error || !data?.signedUrl) {
      throw new BadRequestException(
        `Không thể tạo link xem tệp (${bucket}/${cleanPath}): ${error?.message || 'Lỗi không xác định'}`,
      );
    }

    return data.signedUrl;
  }
}
