import { adminApiClient } from './api-client';
import { IS_DEMO_MODE, loadDemoDb, saveDemoDb } from './demo-store';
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
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const ag = db.agreements.find((a) => a.agreement_id === dto.agreement_id);
    if (!ag) throw new Error('Không tìm thấy hợp đồng');
    if (ag.status !== 'CONFIRMED') {
      throw new Error('Hợp đồng phải ở trạng thái CONFIRMED (Đã cọc) mới có thể bàn giao');
    }

    const cust = db.customers.find((c) => c.customer_id === ag.customer_id);
    if (cust?.is_restricted) {
      throw new Error('Khách hàng đang bị khóa quyền thuê xe do còn công nợ chưa thanh toán');
    }

    const nowIso = new Date().toISOString();
    for (const item of dto.items) {
      const dbItem = (ag.items || []).find((i) => i.item_id === item.item_id);
      if (!dbItem) throw new Error('Không tìm thấy dòng xe trong hợp đồng');

      const vehicleId = item.vehicle_id ?? dbItem.vehicle_id;
      if (!vehicleId) {
        throw new Error('Chưa gán biển số xe vật lý cho hợp đồng này');
      }

      const vehicle = db.vehicles.find((v) => v.vehicle_id === vehicleId);
      if (!vehicle) throw new Error('Không tìm thấy xe vật lý');
      if (item.checkout_odometer < vehicle.odometer) {
        throw new Error(
          `ODO bàn giao (${item.checkout_odometer}) không được nhỏ hơn ODO hiện tại của xe (${vehicle.odometer})`,
        );
      }

      dbItem.vehicle_id = vehicleId;
      dbItem.checkout_odometer = item.checkout_odometer;
      dbItem.checkout_condition = item.checkout_condition || null;
      dbItem.checkout_photos = item.checkout_photos || [];
      dbItem.accessories = item.accessories || dbItem.accessories;
      dbItem.actual_pickup_at = nowIso;
      dbItem.status = 'CHECKED_OUT';

      vehicle.status = 'RENTED';
      vehicle.odometer = item.checkout_odometer;
    }

    ag.checkout_customer_signature = dto.customer_signature || null;
    ag.checkout_staff_signature = dto.staff_signature || null;
    ag.status = 'CHECKED_OUT';
    saveDemoDb(db);
    return {
      success: true,
      message: 'Bàn giao xe (Check-out) thành công',
      agreement_id: ag.agreement_id,
      agreement: ag,
    };
  }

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
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const ag = db.agreements.find((a) => a.agreement_id === agreementId);
    if (!ag) throw new Error('Không tìm thấy hợp đồng');
    return {
      agreement_id: ag.agreement_id,
      customer_id: ag.customer_id,
      status: ag.status,
      pickup_branch_id: ag.pickup_branch_id,
      return_branch_id: ag.return_branch_id,
      expected_pickup_at: ag.expected_pickup_at,
      expected_return_at: ag.expected_return_at,
      checkout_customer_signature: ag.checkout_customer_signature,
      checkout_staff_signature: ag.checkout_staff_signature,
      checkin_customer_signature: ag.checkin_customer_signature,
      checkin_staff_signature: ag.checkin_staff_signature,
      items: (ag.items || []).map((i) => ({
        item_id: i.item_id,
        status: i.status,
        vehicle: i.vehicle
          ? {
              vehicle_id: i.vehicle.vehicle_id,
              license_plate: i.vehicle.license_plate,
              model_id: i.vehicle.model_id,
            }
          : null,
        accessories: i.accessories || [],
        checkout: {
          odometer: i.checkout_odometer,
          condition: i.checkout_condition,
          photos: i.checkout_photos || [],
          at: i.actual_pickup_at,
        },
        checkin: {
          odometer: i.checkin_odometer,
          condition: i.checkin_condition,
          photos: i.checkin_photos || [],
          at: i.actual_return_at,
          penalty_amount: Number(i.penalty_amount || 0),
        },
      })),
    };
  }

  return adminApiClient<AgreementInspection>(
    `/operations/inspections/${encodeURIComponent(agreementId)}`,
  );
}
