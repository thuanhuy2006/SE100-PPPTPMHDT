/**
 * [FE-ADMIN-08] Bien ban su co trong thoi gian thue (BE1-06)
 * GET/POST/PUT/DELETE /incidents, PUT /incidents/:id/resolve
 */
import { adminApiClient } from './api-client';
import type {
  IncidentReport,
  CreateIncidentDto,
  UpdateIncidentDto,
  ResolveIncidentDto,
  RecoverVehicleDto,
  QueryIncidentDto,
  SignedUploadUrlResponse,
  Vehicle,
} from '@shared/types';
import { putPhoto } from '@/lib/image-upload';
import { uploadInspectionPhotos } from './operation.service';

/**
 * [BE1-13] Backend không nhận ảnh base64 trong JSON. Ảnh mới chọn (data URL) được tải thẳng lên
 * kho riêng tư `incident-photos` qua link backend cấp; ảnh đã lưu (đường dẫn hoặc URL cũ) giữ nguyên.
 */
export async function uploadIncidentPhotos(agreementId: string, photos: string[] = []): Promise<string[]> {
  return Promise.all(
    photos.map(async (photo) => {
      if (!photo.startsWith('data:')) return photo;
      const { path, signedUrl } = await adminApiClient<SignedUploadUrlResponse>(
        `/incidents/agreements/${encodeURIComponent(agreementId)}/photos/upload-url`,
        { method: 'POST', body: JSON.stringify({ content_type: 'image/jpeg' }) },
      );
      await putPhoto(signedUrl, photo);
      return path;
    }),
  );
}

export async function fetchIncidents(query: QueryIncidentDto = {}): Promise<IncidentReport[]> {
  const params = new URLSearchParams();
  if (query.agreementId) params.set('agreementId', query.agreementId);
  if (query.branchId) params.set('branchId', query.branchId);
  if (query.status) params.set('status', query.status);
  const qs = params.toString();
  return adminApiClient<IncidentReport[]>(`/incidents${qs ? `?${qs}` : ''}`);
}

export async function createIncident(dto: CreateIncidentDto): Promise<IncidentReport> {
  const photos = await uploadIncidentPhotos(dto.agreement_id, dto.photos);
  return adminApiClient<IncidentReport>('/incidents', {
    method: 'POST',
    body: JSON.stringify({ ...dto, photos }),
  });
}

export async function updateIncident(
  incidentId: string,
  dto: UpdateIncidentDto,
  agreementId?: string,
): Promise<IncidentReport> {
  const body =
    dto.photos !== undefined && agreementId
      ? { ...dto, photos: await uploadIncidentPhotos(agreementId, dto.photos) }
      : dto;
  return adminApiClient<IncidentReport>(`/incidents/${incidentId}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export async function resolveIncident(incidentId: string, dto: ResolveIncidentDto): Promise<IncidentReport> {
  return adminApiClient<IncidentReport>(`/incidents/${incidentId}/resolve`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

/** [NV-04] Ghi nhận đã tìm thấy xe sau khi chốt mất; ảnh tải lên kho inspection-photos (phase checkin). */
export async function recoverIncidentVehicle(
  incidentId: string,
  agreementId: string,
  itemId: string,
  dto: RecoverVehicleDto,
): Promise<IncidentReport> {
  const photos = await uploadInspectionPhotos(agreementId, 'checkin', itemId, dto.photos);
  return adminApiClient<IncidentReport>(`/incidents/${encodeURIComponent(incidentId)}/vehicle-found`, {
    method: 'POST',
    body: JSON.stringify({ ...dto, photos }),
  });
}

/** [FE-ADMIN-16] Xe sẵn sàng thay được cho một xe của hợp đồng: backend lọc trạm, dòng xe, giá và bảo hiểm. */
export async function fetchReplacementVehicles(agreementId: string, itemId: string): Promise<Vehicle[]> {
  return adminApiClient<Vehicle[]>(
    `/rental-agreements/${encodeURIComponent(agreementId)}/items/${encodeURIComponent(itemId)}/replacement-vehicles`,
  );
}

export async function deleteIncident(incidentId: string): Promise<void> {
  await adminApiClient(`/incidents/${incidentId}`, { method: 'DELETE' });
}
