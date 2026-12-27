import { BadRequestException } from '@nestjs/common';
import { normalizeAndValidatePhotoPaths } from '../../core/supabase/storage.helper';
import { StorageService } from '../../core/supabase/storage.service';

/** [BE1-13] Kho ảnh sự cố (migration 015), dùng chung StorageService của BE3-11. */
export const INCIDENT_PHOTOS_BUCKET = 'incident-photos';
const INCIDENT_PHOTO_URL_TTL_SECONDS = 900;

/**
 * [BE1-13] Ảnh sự cố chỉ là đường dẫn trong kho `incident-photos` (hoặc URL cũ):
 * không nhận ảnh base64 trong JSON, và đường dẫn phải thuộc thư mục của hợp đồng.
 */
export function normalizeIncidentPhotos(photos: string[], agreementId: string): string[] {
  const normalized = normalizeAndValidatePhotoPaths(photos, INCIDENT_PHOTOS_BUCKET, 'photos');
  for (const path of normalized) {
    if (!/^https?:\/\//i.test(path) && !path.startsWith(`${agreementId}/`)) {
      throw new BadRequestException(
        `Ảnh '${path}' không thuộc hợp đồng '${agreementId}'; vui lòng tải ảnh qua API cấp link tải ảnh sự cố`,
      );
    }
  }
  return normalized;
}

/** Link xem ảnh có thời hạn; không ký được thì null, để không làm hỏng cả danh sách. */
export async function signIncidentPhoto(
  storage: StorageService | undefined,
  photo: string,
): Promise<string | null> {
  if (/^https?:\/\//i.test(photo)) return photo;
  if (!storage) return null;
  try {
    return await storage.createSignedViewUrl(INCIDENT_PHOTOS_BUCKET, photo, INCIDENT_PHOTO_URL_TTL_SECONDS);
  } catch {
    return null;
  }
}
