/**
 * [FE-ADMIN-08] Bien ban su co trong thoi gian thue (BE1-06)
 * GET/POST/PUT/DELETE /incidents, PUT /incidents/:id/resolve
 */
import { adminApiClient } from './api-client';
import { IS_DEMO_MODE, loadDemoDb, saveDemoDb, makeDemoId, hydrateAgreement, hydrateVehicle } from './demo-store';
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

// Che do demo: luu bien ban su co rieng trong localStorage (khong doi cau truc DemoDatabase)
const DEMO_INCIDENT_KEY = 'motorental_admin_demo_incidents_v1';

function loadDemoIncidents(): IncidentReport[] {
  if (typeof window === 'undefined') return [];
  try {
    return JSON.parse(localStorage.getItem(DEMO_INCIDENT_KEY) || '[]');
  } catch {
    return [];
  }
}

function saveDemoIncidents(list: IncidentReport[]) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(DEMO_INCIDENT_KEY, JSON.stringify(list));
}

function hydrateDemoIncident(inc: IncidentReport): IncidentReport {
  const db = loadDemoDb();
  const ag = db.agreements.find((a) => a.agreement_id === inc.agreement_id);
  const veh = inc.vehicle_id ? db.vehicles.find((v) => v.vehicle_id === inc.vehicle_id) : undefined;
  return {
    ...inc,
    agreement: ag ? hydrateAgreement(db, ag) : undefined,
    vehicle: veh ? hydrateVehicle(db, veh) : undefined,
  };
}

export async function fetchIncidents(query: QueryIncidentDto = {}): Promise<IncidentReport[]> {
  if (IS_DEMO_MODE) {
    return loadDemoIncidents()
      .filter((i) => {
        if (query.agreementId && i.agreement_id !== query.agreementId) return false;
        if (query.status && i.status !== query.status) return false;
        return true;
      })
      .map(hydrateDemoIncident);
  }
  const params = new URLSearchParams();
  if (query.agreementId) params.set('agreementId', query.agreementId);
  if (query.branchId) params.set('branchId', query.branchId);
  if (query.status) params.set('status', query.status);
  const qs = params.toString();
  return adminApiClient<IncidentReport[]>(`/incidents${qs ? `?${qs}` : ''}`);
}

export async function createIncident(dto: CreateIncidentDto): Promise<IncidentReport> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const ag = db.agreements.find((a) => a.agreement_id === dto.agreement_id);
    if (!ag) throw new Error('Không tìm thấy hợp đồng');
    if (!['CHECKED_OUT', 'INCIDENT_PROCESSING'].includes(ag.status)) {
      throw new Error('Chỉ lập biên bản sự cố cho hợp đồng đang thuê (đã giao xe).');
    }
    const item =
      (dto.item_id && ag.items?.find((it) => it.item_id === dto.item_id)) ||
      (dto.vehicle_id && ag.items?.find((it) => it.vehicle_id === dto.vehicle_id)) ||
      (ag.items?.length === 1 ? ag.items[0] : undefined);
    const nowIso = new Date().toISOString();
    const created: IncidentReport = {
      incident_id: makeDemoId('inc'),
      agreement_id: ag.agreement_id,
      item_id: item?.item_id || null,
      vehicle_id: dto.vehicle_id || item?.vehicle_id || null,
      occurred_at: dto.occurred_at || nowIso,
      location: dto.location || null,
      description: dto.description,
      photos: dto.photos || [],
      severity: dto.severity || 'MEDIUM',
      fault_party: dto.fault_party,
      resolution_type: null,
      garage_quote_amount: Number(dto.garage_quote_amount) || 0,
      compensation_amount: 0,
      refund_amount: 0,
      status: 'OPEN',
      created_at: nowIso,
      updated_at: nowIso,
    };
    ag.status = 'INCIDENT_PROCESSING';
    saveDemoDb(db);
    saveDemoIncidents([created, ...loadDemoIncidents()]);
    return hydrateDemoIncident(created);
  }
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
  if (IS_DEMO_MODE) {
    const list = loadDemoIncidents();
    const idx = list.findIndex((i) => i.incident_id === incidentId);
    if (idx === -1) throw new Error('Không tìm thấy biên bản sự cố');
    if (!['OPEN', 'IN_PROGRESS'].includes(list[idx].status)) {
      throw new Error('Biên bản đã xử lý xong, không thể chỉnh sửa.');
    }
    list[idx] = { ...list[idx], ...dto, updated_at: new Date().toISOString() };
    saveDemoIncidents(list);
    return hydrateDemoIncident(list[idx]);
  }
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
  if (IS_DEMO_MODE) {
    const list = loadDemoIncidents();
    const target = list.find((i) => i.incident_id === incidentId);
    if (!target) throw new Error('Không tìm thấy biên bản sự cố');
    if (target.status === 'RESOLVED') throw new Error('Không thể xóa biên bản đã xử lý xong');
    saveDemoIncidents(list.filter((i) => i.incident_id !== incidentId));
    const db = loadDemoDb();
    const ag = db.agreements.find((a) => a.agreement_id === target.agreement_id);
    const otherOpen = list.some(
      (i) =>
        i.incident_id !== incidentId &&
        i.agreement_id === target.agreement_id &&
        ['OPEN', 'IN_PROGRESS'].includes(i.status),
    );
    if (ag && ag.status === 'INCIDENT_PROCESSING' && !otherOpen) {
      ag.status = 'CHECKED_OUT';
      saveDemoDb(db);
    }
    return;
  }
  await adminApiClient(`/incidents/${incidentId}`, { method: 'DELETE' });
}
