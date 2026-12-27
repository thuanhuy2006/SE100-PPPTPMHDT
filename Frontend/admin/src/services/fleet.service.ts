import { adminApiClient } from './api-client';
import {
  IS_DEMO_MODE,
  loadDemoDb,
  saveDemoDb,
  hydrateVehicle,
  makeDemoId,
  type DemoDatabase,
} from './demo-store';
import type {
  VehicleGpsTelemetry,
  MaintenanceRecord as DemoMaintenanceRecord,
} from '../../../mock-data';
import type {
  Vehicle,
  VehicleModel,
  CreateVehicleDto,
  UpdateVehicleDto,
  QueryVehicleDto,
  CreateVehicleModelDto,
  UpdateVehicleModelDto,
  GpsStatus,
  GpsPingDto,
  MaintenanceRecord,
  CreateMaintenanceDto,
  UpdateMaintenanceDto,
  CompleteMaintenanceDto,
  QueryMaintenanceDto,
} from '@shared/types';

export async function fetchVehicles(query?: QueryVehicleDto): Promise<Vehicle[]> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    return db.vehicles
      .filter((v) => {
        if (query?.branchId && v.current_branch_id !== query.branchId) return false;
        if (query?.modelId && v.model_id !== query.modelId) return false;
        if (query?.status && v.status !== query.status) return false;
        if (
          query?.licensePlate &&
          !v.license_plate.toLowerCase().includes(query.licensePlate.toLowerCase())
        ) {
          return false;
        }
        return true;
      })
      .map((v) => hydrateVehicle(db, v));
  }

  const params = new URLSearchParams();
  if (query?.branchId) params.set('branchId', query.branchId);
  if (query?.modelId) params.set('modelId', query.modelId);
  if (query?.status) params.set('status', query.status);
  if (query?.licensePlate) params.set('licensePlate', query.licensePlate);
  const qs = params.toString();
  return adminApiClient<Vehicle[]>(`/vehicles${qs ? `?${qs}` : ''}`);
}

export async function fetchVehicleById(vehicleId: string): Promise<Vehicle> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const v = db.vehicles.find((item) => item.vehicle_id === vehicleId);
    if (!v) throw new Error(`Không tìm thấy xe ${vehicleId}`);
    return hydrateVehicle(db, v);
  }
  return adminApiClient<Vehicle>(`/vehicles/${vehicleId}`);
}

export async function createVehicle(dto: CreateVehicleDto): Promise<Vehicle> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const created: Vehicle = {
      vehicle_id: makeDemoId('veh'),
      model_id: dto.model_id,
      current_branch_id: dto.current_branch_id,
      license_plate: dto.license_plate,
      odometer: dto.odometer ?? 0,
      insurance_expiry_date: dto.insurance_expiry_date,
      maintenance_interval_km: dto.maintenance_interval_km ?? 2000,
      last_maintenance_odo: dto.last_maintenance_odo ?? 0,
      status: dto.status ?? 'AVAILABLE',
      created_at: new Date().toISOString(),
    };
    db.vehicles.unshift(created);
    saveDemoDb(db);
    return hydrateVehicle(db, created);
  }
  return adminApiClient<Vehicle>('/vehicles', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function updateVehicle(vehicleId: string, dto: UpdateVehicleDto): Promise<Vehicle> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const idx = db.vehicles.findIndex((v) => v.vehicle_id === vehicleId);
    if (idx === -1) throw new Error('Không tìm thấy xe vật lý');
    db.vehicles[idx] = { ...db.vehicles[idx], ...dto };
    saveDemoDb(db);
    return hydrateVehicle(db, db.vehicles[idx]);
  }
  return adminApiClient<Vehicle>(`/vehicles/${vehicleId}`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

export async function deleteVehicle(vehicleId: string): Promise<void> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const target = db.vehicles.find((v) => v.vehicle_id === vehicleId);
    if (!target) throw new Error('Không tìm thấy xe vật lý');
    if (['RENTED', 'IN_TRANSIT', 'RESERVED'].includes(target.status)) {
      throw new Error('Không thể xóa xe đang được thuê, đã giữ chỗ hoặc đang điều chuyển.');
    }
    db.vehicles = db.vehicles.filter((v) => v.vehicle_id !== vehicleId);
    db.gpsList = db.gpsList.filter((g) => g.vehicle_id !== vehicleId);
    saveDemoDb(db);
    return;
  }
  await adminApiClient(`/vehicles/${vehicleId}`, { method: 'DELETE' });
}

export async function fetchVehicleModels(includeInactive = false): Promise<VehicleModel[]> {
  if (IS_DEMO_MODE) {
    return loadDemoDb().vehicleModels;
  }
  return adminApiClient<VehicleModel[]>(`/vehicle-models${includeInactive ? '?includeInactive=true' : ''}`);
}

export async function createVehicleModel(dto: CreateVehicleModelDto): Promise<VehicleModel> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const created: VehicleModel = {
      model_id: makeDemoId('mod'),
      model_name: dto.model_name,
      brand: dto.brand,
      vehicle_type: dto.vehicle_type,
      displacement: dto.displacement,
      daily_rent_price: dto.daily_rent_price,
      thumbnail_url: dto.thumbnail_url,
      description: dto.description,
      status: 'ACTIVE',
    };
    db.vehicleModels.unshift(created);
    saveDemoDb(db);
    return created;
  }
  return adminApiClient<VehicleModel>('/vehicle-models', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function updateVehicleModel(
  modelId: string,
  dto: UpdateVehicleModelDto,
): Promise<VehicleModel> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const idx = db.vehicleModels.findIndex((m) => m.model_id === modelId);
    if (idx === -1) throw new Error('Không tìm thấy dòng xe');
    db.vehicleModels[idx] = { ...db.vehicleModels[idx], ...dto };
    saveDemoDb(db);
    return db.vehicleModels[idx];
  }
  return adminApiClient<VehicleModel>(`/vehicle-models/${modelId}`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

export async function deleteVehicleModel(modelId: string): Promise<void> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const inUse = db.vehicles.some((v) => v.model_id === modelId);
    if (inUse) {
      throw new Error('Không thể xóa dòng xe đang có xe vật lý thuộc dòng này. Hãy chuyển sang Tạm ẩn.');
    }
    db.vehicleModels = db.vehicleModels.filter((m) => m.model_id !== modelId);
    saveDemoDb(db);
    return;
  }
  await adminApiClient(`/vehicle-models/${modelId}`, { method: 'DELETE' });
}

/**
 * [FE-ADMIN-01] Xac nhan hoan tat ve sinh: PUT /api/v1/vehicles/:id/complete-cleaning (CLEANING -> AVAILABLE).
 */
export async function completeVehicleCleaning(vehicleId: string): Promise<Vehicle> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const v = db.vehicles.find((veh) => veh.vehicle_id === vehicleId);
    if (!v) throw new Error('Không tìm thấy xe vật lý');
    if (v.status !== 'CLEANING') {
      throw new Error(`Chỉ có thể hoàn tất vệ sinh cho xe ở trạng thái CLEANING (hiện tại: '${v.status}')`);
    }
    v.status = 'AVAILABLE';
    saveDemoDb(db);
    return hydrateVehicle(db, v);
  }
  return adminApiClient<Vehicle>(`/vehicles/${vehicleId}/complete-cleaning`, { method: 'PUT' });
}

// ============================================================================
// [FE-ADMIN-06] GPS DOI XE
// ============================================================================

export interface HydratedVehicleGps extends VehicleGpsTelemetry {
  vehicle?: Vehicle;
  distance_from_center_km?: number;
}

/** GET /api/v1/vehicles/gps */
export async function fetchFleetGps(): Promise<HydratedVehicleGps[]> {
  if (!IS_DEMO_MODE) {
    return adminApiClient<HydratedVehicleGps[]>('/vehicles/gps');
  }
  const db = loadDemoDb();
  return db.gpsList.map((g) => {
    const v = db.vehicles.find((veh) => veh.vehicle_id === g.vehicle_id);
    return {
      ...g,
      vehicle: v ? hydrateVehicle(db, v) : undefined,
    };
  });
}

/** Tam geofence mac dinh (TP. Da Lat) & ban kinh 18 km, khop voi Backend */
export const GEOFENCE_CENTER = { lat: 11.922, lng: 108.455 };
export const GEOFENCE_RADIUS_KM = 18;

function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Gui tin hieu ping GPS that: POST /api/v1/vehicles/:id/gps-ping.
 * Backend tu kiem tra geofence 18 km va chuyen OUT_OF_ZONE neu vuot ban kinh.
 */
export async function sendGpsPing(vehicleId: string, dto: GpsPingDto): Promise<HydratedVehicleGps> {
  if (!IS_DEMO_MODE) {
    return adminApiClient<HydratedVehicleGps>(`/vehicles/${vehicleId}/gps-ping`, {
      method: 'POST',
      body: JSON.stringify(dto),
    });
  }
  const db = loadDemoDb();
  const gps = db.gpsList.find((g) => g.vehicle_id === vehicleId);
  if (!gps) throw new Error('Không tìm thấy thiết bị GPS cho xe này');
  const distance = distanceKm(GEOFENCE_CENTER.lat, GEOFENCE_CENTER.lng, dto.lat, dto.lng);
  gps.lat = dto.lat;
  gps.lng = dto.lng;
  gps.speed_kmh = dto.speed_kmh ?? gps.speed_kmh;
  gps.battery_percent = dto.battery_percent ?? dto.battery_pct ?? gps.battery_percent;
  gps.location_label = dto.location_label || gps.location_label;
  gps.gps_status = distance > GEOFENCE_RADIUS_KM ? 'OUT_OF_ZONE' : 'ONLINE';
  gps.last_ping_at = new Date().toISOString();
  saveDemoDb(db);
  const v = db.vehicles.find((veh) => veh.vehicle_id === vehicleId);
  return { ...gps, vehicle: v ? hydrateVehicle(db, v) : undefined, distance_from_center_km: distance };
}

/**
 * Xac nhan xu ly / mo phong trang thai GPS: PUT /api/v1/vehicles/:id/gps-status (ADMIN/MANAGER).
 */
export async function updateGpsStatus(
  vehicleId: string,
  nextStatus: GpsStatus,
  locationLabel?: string,
): Promise<HydratedVehicleGps> {
  if (!IS_DEMO_MODE) {
    return adminApiClient<HydratedVehicleGps>(`/vehicles/${vehicleId}/gps-status`, {
      method: 'PUT',
      body: JSON.stringify({ gps_status: nextStatus, location_label: locationLabel }),
    });
  }
  const db = loadDemoDb();
  const gps = db.gpsList.find((g) => g.vehicle_id === vehicleId);
  if (!gps) throw new Error('Không tìm thấy thiết bị GPS cho xe này');
  gps.gps_status = nextStatus;
  gps.last_ping_at = new Date().toISOString();
  if (locationLabel) gps.location_label = locationLabel;
  if (nextStatus === 'SIGNAL_LOST') gps.speed_kmh = 0;
  saveDemoDb(db);
  return gps;
}

// ============================================================================
// [FE-ADMIN-07] BAO DUONG / SUA CHUA GARA NGOAI (maintenance_records)
// ============================================================================

function toSharedMaintenance(db: DemoDatabase, rec: DemoMaintenanceRecord): MaintenanceRecord {
  const v = db.vehicles.find((veh) => veh.vehicle_id === rec.vehicle_id);
  return {
    record_id: rec.record_id,
    vehicle_id: rec.vehicle_id,
    branch_id: v?.current_branch_id || '',
    garage_name: rec.garage_name,
    work_summary: rec.work_summary,
    cost: rec.cost,
    odo_at_maintenance: v?.last_maintenance_odo ?? v?.odometer ?? 0,
    next_maintenance_odo: rec.next_maintenance_odo ?? null,
    status: rec.completed_at ? 'COMPLETED' : 'IN_PROGRESS',
    started_at: rec.created_at,
    completed_at: rec.completed_at ?? null,
    created_at: rec.created_at,
    vehicle: v ? hydrateVehicle(db, v) : undefined,
  };
}

/** GET /api/v1/maintenance-records */
export async function fetchMaintenanceLogs(
  query: QueryMaintenanceDto = {},
): Promise<MaintenanceRecord[]> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    return db.maintenanceLogs
      .filter((m) => !query.vehicleId || m.vehicle_id === query.vehicleId)
      .map((m) => toSharedMaintenance(db, m))
      .filter((m) => !query.status || m.status === query.status);
  }
  const params = new URLSearchParams();
  (Object.entries(query) as [string, string | undefined][]).forEach(([key, value]) => {
    if (value) params.set(key, value);
  });
  const qs = params.toString();
  return adminApiClient<MaintenanceRecord[]>(`/maintenance-records${qs ? `?${qs}` : ''}`);
}

/** Tao phieu gui gara ngoai: POST /api/v1/maintenance-records (xe -> MAINTENANCE) */
export async function createMaintenanceRecord(dto: CreateMaintenanceDto): Promise<MaintenanceRecord> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const v = db.vehicles.find((veh) => veh.vehicle_id === dto.vehicle_id);
    if (!v) throw new Error('Không tìm thấy xe vật lý');
    if (['RENTED', 'RESERVED', 'IN_TRANSIT', 'MAINTENANCE', 'LOST', 'DECOMMISSIONED'].includes(v.status)) {
      throw new Error(`Không thể gửi gara xe đang ở trạng thái '${v.status}'`);
    }
    const record: DemoMaintenanceRecord = {
      record_id: makeDemoId('mnt'),
      vehicle_id: dto.vehicle_id,
      garage_name: dto.garage_name,
      work_summary: dto.work_summary,
      cost: Number(dto.cost) || 0,
      next_maintenance_odo: dto.next_maintenance_odo,
      created_at: new Date().toISOString(),
      completed_at: null,
    };
    v.status = 'MAINTENANCE';
    db.maintenanceLogs.unshift(record);
    saveDemoDb(db);
    return toSharedMaintenance(db, record);
  }
  return adminApiClient<MaintenanceRecord>('/maintenance-records', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

/** Sua phieu dang IN_PROGRESS: PUT /api/v1/maintenance-records/:id */
export async function updateMaintenanceRecord(
  recordId: string,
  dto: UpdateMaintenanceDto,
): Promise<MaintenanceRecord> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const rec = db.maintenanceLogs.find((m) => m.record_id === recordId);
    if (!rec) throw new Error('Không tìm thấy phiếu bảo dưỡng');
    if (rec.completed_at) throw new Error('Phiếu đã hoàn tất, không thể chỉnh sửa');
    Object.assign(rec, {
      garage_name: dto.garage_name ?? rec.garage_name,
      work_summary: dto.work_summary ?? rec.work_summary,
      cost: dto.cost ?? rec.cost,
      next_maintenance_odo: dto.next_maintenance_odo ?? rec.next_maintenance_odo,
    });
    saveDemoDb(db);
    return toSharedMaintenance(db, rec);
  }
  return adminApiClient<MaintenanceRecord>(`/maintenance-records/${recordId}`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

/** Nghiem thu nhan xe tu gara: PUT /api/v1/maintenance-records/:id/complete (xe -> AVAILABLE, reset moc bao duong) */
export async function completeMaintenanceRecord(
  recordId: string,
  dto: CompleteMaintenanceDto,
): Promise<MaintenanceRecord> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const rec = db.maintenanceLogs.find((m) => m.record_id === recordId);
    if (!rec) throw new Error('Không tìm thấy phiếu bảo dưỡng');
    if (rec.completed_at) throw new Error('Phiếu đã được nghiệm thu trước đó');
    const v = db.vehicles.find((veh) => veh.vehicle_id === rec.vehicle_id);
    const finalOdo = dto.odo_at_maintenance ?? v?.odometer ?? 0;
    rec.cost = dto.cost ?? rec.cost;
    rec.work_summary = dto.work_summary ?? rec.work_summary;
    rec.completed_at = dto.completed_at || new Date().toISOString();
    rec.next_maintenance_odo =
      dto.next_maintenance_odo ?? finalOdo + (v?.maintenance_interval_km || 2000);
    if (v) {
      v.status = 'AVAILABLE';
      v.odometer = Math.max(v.odometer, finalOdo);
      v.last_maintenance_odo = finalOdo;
    }
    saveDemoDb(db);
    return toSharedMaintenance(db, rec);
  }
  return adminApiClient<MaintenanceRecord>(`/maintenance-records/${recordId}/complete`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

/** Huy phieu tao nham: DELETE /api/v1/maintenance-records/:id (xe ve AVAILABLE) */
export async function cancelMaintenanceRecord(recordId: string): Promise<void> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const rec = db.maintenanceLogs.find((m) => m.record_id === recordId);
    if (!rec) throw new Error('Không tìm thấy phiếu bảo dưỡng');
    if (rec.completed_at) throw new Error('Không thể hủy phiếu đã hoàn tất');
    const v = db.vehicles.find((veh) => veh.vehicle_id === rec.vehicle_id);
    if (v && v.status === 'MAINTENANCE') v.status = 'AVAILABLE';
    db.maintenanceLogs = db.maintenanceLogs.filter((m) => m.record_id !== recordId);
    saveDemoDb(db);
    return;
  }
  await adminApiClient(`/maintenance-records/${recordId}`, { method: 'DELETE' });
}

/** Tien do ODO bao duong: (odometer - last_maintenance_odo) / chu ky (mac dinh 2.000 km) */
export function getMaintenanceProgress(v: Vehicle): {
  usedKm: number;
  intervalKm: number;
  percent: number;
  level: 'OK' | 'WARNING' | 'OVERDUE';
} {
  const intervalKm = v.maintenance_interval_km || 2000;
  const usedKm = Math.max(0, Number(v.odometer || 0) - Number(v.last_maintenance_odo || 0));
  const percent = Math.min(100, Math.round((usedKm / intervalKm) * 100));
  const level = usedKm >= intervalKm ? 'OVERDUE' : usedKm >= intervalKm - 200 ? 'WARNING' : 'OK';
  return { usedKm, intervalKm, percent, level };
}
