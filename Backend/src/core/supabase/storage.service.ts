import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { SupabaseService } from './supabase.service';

export type StorageBucket =
  | 'kyc-documents'
  | 'inspection-photos'
  | 'incident-photos'
  | 'evidence-photos';

export const ALLOWED_STORAGE_BUCKETS: ReadonlySet<StorageBucket> = new Set<StorageBucket>([
  'kyc-documents',
  'inspection-photos',
  'incident-photos',
  'evidence-photos',
]);

export interface SignedUploadUrlResult {
  bucket: StorageBucket;
  path: string;
  signedUrl: string;
  token: string;
}

/**
 * ============================================================================
 * STORAGE SERVICE (BE3-11)
 * ============================================================================
 * Helper dùng chung cho Supabase Storage (bucket private):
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
    const cleanPath = this.normalizeObjectPath(objectPath);
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new InternalServerErrorException('Kết nối Supabase chưa sẵn sàng');
    }

    const { data, error } = await client.storage
      .from(bucket)
      .createSignedUploadUrl(cleanPath, { upsert: true });

    if (error || !data) {
      throw new BadRequestException(
        `Không thể tạo link tải lên (${bucket}): ${error?.message || 'Lỗi không xác định'}`,
      );
    }

    return {
      bucket,
      path: data.path || cleanPath,
      signedUrl: data.signedUrl,
      token: data.token,
    };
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
    if (/^(https?:\/\/|data:)/i.test(trimmed)) {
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

  /**
   * Cấp signed view URL cho nhiều object path cùng lúc.
   */
  async createSignedViewUrls(
    bucket: StorageBucket,
    paths: Array<string | null | undefined>,
    expiresInSeconds = 300,
  ): Promise<Array<string | null>> {
    return Promise.all(
      paths.map((p) => this.createSignedViewUrl(bucket, p, expiresInSeconds)),
    );
  }
}
