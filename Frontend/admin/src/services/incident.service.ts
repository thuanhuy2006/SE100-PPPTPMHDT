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
  QueryIncidentDto,
  SignedUploadUrlResponse,
} from '@shared/types';

/**
 * [BE1-13] Backend không nhận ảnh base64 trong JSON. Ảnh mới chọn (data URL) được tải thẳng lên
 * kho riêng tư `incident-photos` qua link backend cấp; ảnh đã lưu (đường dẫn hoặc URL cũ) giữ nguyên.
 */
async function uploadIncidentPhotos(agreementId: string, photos: string[] = []): Promise<string[]> {
  return Promise.all(
    photos.map(async (photo) => {
      if (!photo.startsWith('data:')) return photo;
      const { path, signedUrl } = await adminApiClient<SignedUploadUrlResponse>(
        `/incidents/agreements/${encodeURIComponent(agreementId)}/photos/upload-url`,
        { method: 'POST', body: JSON.stringify({ content_type: 'image/jpeg' }) },
      );
      const file = await (await fetch(photo)).blob();
      const uploaded = await fetch(signedUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'image/jpeg' },
        body: file,
      }).catch(() => null);
      if (!uploaded?.ok) {
        throw new Error('Không tải được ảnh sự cố lên kho lưu trữ. Kiểm tra kết nối mạng rồi thử lại.');
      }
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
  if (IS_DEMO_MODE) {
    const list = loadDemoIncidents();
    const idx = list.findIndex((i) => i.incident_id === incidentId);
    if (idx === -1) throw new Error('Không tìm thấy biên bản sự cố');
    const inc = list[idx];
    if (!['OPEN', 'IN_PROGRESS'].includes(inc.status)) {
      throw new Error(`Biên bản đã ở trạng thái ${inc.status}`);
    }
    const db = loadDemoDb();
    const ag = db.agreements.find((a) => a.agreement_id === inc.agreement_id);
    if (!ag) throw new Error('Không tìm thấy hợp đồng');
    const oldVeh = inc.vehicle_id ? db.vehicles.find((v) => v.vehicle_id === inc.vehicle_id) : undefined;
    const nowIso = new Date().toISOString();
    const compensation = Math.max(0, Number(dto.compensation_amount) || 0);

    const addDebt = (amount: number, note: string) => {
      db.debts.unshift({
        debt_id: makeDemoId('debt'),
        customer_id: ag.customer_id,
        agreement_id: ag.agreement_id,
        item_id: inc.item_id || null,
        debt_type: 'DAMAGE_COMPENSATION',
        amount,
        due_date: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
        description: note,
        status: 'UNPAID',
        created_at: nowIso,
      });
      const cust = db.customers.find((c) => c.customer_id === ag.customer_id);
      if (cust) cust.is_restricted = true;
    };

    if (dto.resolution_type === 'CONTINUE') {
      if (compensation > 0) addDebt(compensation, dto.resolution_note || 'Bồi thường sự cố');
      ag.status = 'CHECKED_OUT';
    } else if (dto.resolution_type === 'SWAP_VEHICLE') {
      if (!dto.new_vehicle_id) throw new Error('Vui lòng chọn xe thay thế');
      const newVeh = db.vehicles.find((v) => v.vehicle_id === dto.new_vehicle_id);
      if (!newVeh || newVeh.status !== 'AVAILABLE') throw new Error('Xe thay thế không sẵn sàng');
      const item = ag.items?.find((it) => it.item_id === inc.item_id) || ag.items?.[0];
      if (item) item.vehicle_id = newVeh.vehicle_id;
      newVeh.status = 'RENTED';
      if (oldVeh) oldVeh.status = dto.mark_old_vehicle_maintenance === false ? 'AVAILABLE' : 'MAINTENANCE';
      if (compensation > 0) addDebt(compensation, dto.resolution_note || 'Bồi thường sự cố');
      ag.status = 'CHECKED_OUT';
    } else if (dto.resolution_type === 'TERMINATE_TRIP') {
      if (oldVeh) oldVeh.status = 'MAINTENANCE';
      if (compensation > 0) addDebt(compensation, dto.resolution_note || 'Bồi thường sự cố');
      ag.status = 'COMPLETED';
    } else if (dto.resolution_type === 'VEHICLE_LOST') {
      const lostAmount = compensation || Number(inc.garage_quote_amount) || 0;
      if (lostAmount <= 0) throw new Error('Cần nhập số tiền bồi thường khi xe thất lạc');
      if (oldVeh) oldVeh.status = 'LOST';
      addDebt(lostAmount, dto.resolution_note || 'Bồi thường xe thất lạc');
    }
    saveDemoDb(db);

    list[idx] = {
      ...inc,
      resolution_type: dto.resolution_type,
      fault_party: dto.fault_party || inc.fault_party,
      compensation_amount: compensation,
      refund_amount: Math.max(0, Number(dto.refund_amount) || 0),
      resolution_note: dto.resolution_note || null,
      status: 'RESOLVED',
      resolved_at: nowIso,
      updated_at: nowIso,
    };
    saveDemoIncidents(list);
    return hydrateDemoIncident(list[idx]);
  }
  return adminApiClient<IncidentReport>(`/incidents/${incidentId}/resolve`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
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
