import { adminApiClient } from './api-client';
import { uploadIncidentPhotos } from './incident.service';
import { putPhoto } from '@/lib/image-upload';
import type {
  AgreementInspection,
  CheckoutAgreementDto,
  CheckinAgreementDto,
  CheckinResult,
  ReturnableAgreement,
  ReturnPreview,
  ReturnPreviewDto,
  SignedUploadUrlResponse,
} from '@shared/types';

/**
 * [BE2-11] Backend không nhận ảnh base64 trong JSON. Với từng ảnh: xin link tải lên, đưa file vào
 * kho riêng tư `inspection-photos`, rồi trả về đường dẫn để gửi kèm biên bản.
 */
export async function uploadInspectionPhotos(
  agreementId: string,
  phase: 'checkout' | 'checkin',
  itemId: string,
  photos: string[] = [],
): Promise<string[]> {
  return Promise.all(
    photos.map(async (photo, idx) => {
      if (!photo.startsWith('data:')) return photo;
      const { path, signedUrl } = await adminApiClient<SignedUploadUrlResponse>(
        `/operations/inspections/${encodeURIComponent(agreementId)}/photos/upload-url`,
        {
          method: 'POST',
          body: JSON.stringify({
            phase,
            item_id: itemId,
            content_type: 'image/jpeg',
            angle: `angle-${idx + 1}`,
          }),
        },
      );
      await putPhoto(signedUrl, photo);
      return path;
    }),
  );
}

/** Hợp đồng còn xe ở ngoài. Không có `q`: của trạm mình (ADMIN: mọi trạm); có `q`: tìm ở mọi trạm. */
export async function fetchReturnableAgreements(q?: string): Promise<ReturnableAgreement[]> {
  const query = q?.trim();
  return adminApiClient<ReturnableAgreement[]>(
    `/operations/returns${query ? `?q=${encodeURIComponent(query)}` : ''}`,
  );
}

/** Số tiền phụ thu do backend tính theo biểu phí của trạm nhận xe, không ghi gì. */
export async function previewCheckin(dto: ReturnPreviewDto): Promise<ReturnPreview> {
  return adminApiClient<ReturnPreview>('/operations/checkin/preview', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function checkoutRentalAgreement(dto: CheckoutAgreementDto): Promise<any> {
  const items = await Promise.all(
    dto.items.map(async (item) => ({
      ...item,
      checkout_photos: await uploadInspectionPhotos(
        dto.agreement_id,
        'checkout',
        item.item_id,
        item.checkout_photos,
      ),
    })),
  );
  return adminApiClient('/operations/checkout', {
    method: 'POST',
    body: JSON.stringify({ ...dto, items }),
  });
}

/** Ảnh trong `dto` là data URL; hàm này tải ảnh lên kho rồi gửi đường dẫn. */
export async function checkinRentalAgreement(dto: CheckinAgreementDto): Promise<CheckinResult> {
  const items = await Promise.all(
    dto.items.map(async (item) => {
      const [checkin_photos, damagePhotos] = await Promise.all([
        uploadInspectionPhotos(dto.agreement_id, 'checkin', item.item_id, item.checkin_photos),
        uploadIncidentPhotos(dto.agreement_id, item.heavy_damage?.photos),
      ]);
      return {
        ...item,
        checkin_photos,
        heavy_damage: item.heavy_damage && { ...item.heavy_damage, photos: damagePhotos },
      };
    }),
  );
  return adminApiClient<CheckinResult>('/operations/checkin', {
    method: 'POST',
    body: JSON.stringify({ ...dto, items }),
  });
}

/**
 * [FE-ADMIN-03] Biên bản giao nhận (ảnh 4 góc, ODO, phụ kiện lúc giao / nhận) của hợp đồng.
 */
export async function fetchAgreementInspection(agreementId: string): Promise<AgreementInspection> {
  return adminApiClient<AgreementInspection>(
    `/operations/inspections/${encodeURIComponent(agreementId)}`,
  );
}
