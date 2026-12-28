import { adminApiClient } from './api-client';
import type {
  Vehicle,
  VehicleModel,
  CreateVehicleDto,
  UpdateVehicleDto,
  QueryVehicleDto,
  CreateVehicleModelDto,
  UpdateVehicleModelDto,
  CreateModelPhotoUploadUrlDto,
  ModelPhotoUploadUrlResponse,
  GpsStatus,
  VehicleGps,
  GpsPingDto,
  MaintenanceRecord,
  CreateMaintenanceDto,
  UpdateMaintenanceDto,
  CompleteMaintenanceDto,
  QueryMaintenanceDto,
} from '@shared/types';
import { putPhoto } from '@/lib/image-upload';

export async function fetchVehicles(query?: QueryVehicleDto): Promise<Vehicle[]> {
  const params = new URLSearchParams();
  if (query?.branchId) params.set('branchId', query.branchId);
  if (query?.modelId) params.set('modelId', query.modelId);
  if (query?.status) params.set('status', query.status);
  if (query?.licensePlate) params.set('licensePlate', query.licensePlate);
  const qs = params.toString();
  return adminApiClient<Vehicle[]>(`/vehicles${qs ? `?${qs}` : ''}`);
}

export async function fetchVehicleById(vehicleId: string): Promise<Vehicle> {
  return adminApiClient<Vehicle>(`/vehicles/${vehicleId}`);
}

export async function createVehicle(dto: CreateVehicleDto): Promise<Vehicle> {
  return adminApiClient<Vehicle>('/vehicles', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function updateVehicle(vehicleId: string, dto: UpdateVehicleDto): Promise<Vehicle> {
  return adminApiClient<Vehicle>(`/vehicles/${vehicleId}`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

export async function deleteVehicle(vehicleId: string): Promise<void> {
  await adminApiClient(`/vehicles/${vehicleId}`, { method: 'DELETE' });
}

export async function fetchVehicleModels(includeInactive = false): Promise<VehicleModel[]> {
  return adminApiClient<VehicleModel[]>(`/vehicle-models${includeInactive ? '?includeInactive=true' : ''}`);
}

/** Tải ảnh chọn từ máy (data URL) lên kho công khai, trả về link để lưu vào `thumbnail_url`. */
export async function uploadModelPhoto(photo: string): Promise<string> {
  // Trình duyệt không nén được WebP thì trả về PNG, nên đọc loại ảnh từ chính data URL
  const content_type = photo.slice(5, photo.indexOf(';')) as CreateModelPhotoUploadUrlDto['content_type'];
  const { signedUrl, publicUrl } = await adminApiClient<ModelPhotoUploadUrlResponse>(
    '/vehicle-models/photos/upload-url',
    { method: 'POST', body: JSON.stringify({ content_type }) },
  );
  await putPhoto(signedUrl, photo);
  return publicUrl;
}

export async function createVehicleModel(dto: CreateVehicleModelDto): Promise<VehicleModel> {
  return adminApiClient<VehicleModel>('/vehicle-models', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function updateVehicleModel(
  modelId: string,
  dto: UpdateVehicleModelDto,
): Promise<VehicleModel> {
  return adminApiClient<VehicleModel>(`/vehicle-models/${modelId}`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

export async function deleteVehicleModel(modelId: string): Promise<void> {
  await adminApiClient(`/vehicle-models/${modelId}`, { method: 'DELETE' });
}

/**
 * [FE-ADMIN-01] Xac nhan hoan tat ve sinh: PUT /api/v1/vehicles/:id/complete-cleaning (CLEANING -> AVAILABLE).
 */
export async function completeVehicleCleaning(vehicleId: string): Promise<Vehicle> {
  return adminApiClient<Vehicle>(`/vehicles/${vehicleId}/complete-cleaning`, { method: 'PUT' });
}

// ============================================================================
// [FE-ADMIN-06] GPS DOI XE
// ============================================================================

export type HydratedVehicleGps = VehicleGps;

/** GET /api/v1/vehicles/gps */
export async function fetchFleetGps(): Promise<HydratedVehicleGps[]> {
  return adminApiClient<HydratedVehicleGps[]>('/vehicles/gps');
}

/** Tam geofence mac dinh (TP. Da Lat) & ban kinh 18 km, khop voi Backend */
export const GEOFENCE_CENTER = { lat: 11.922, lng: 108.455 };
export const GEOFENCE_RADIUS_KM = 18;

/**
 * Gui tin hieu ping GPS that: POST /api/v1/vehicles/:id/gps-ping.
 * Backend tu kiem tra geofence 18 km va chuyen OUT_OF_ZONE neu vuot ban kinh.
 */
export async function sendGpsPing(vehicleId: string, dto: GpsPingDto): Promise<HydratedVehicleGps> {
  return adminApiClient<HydratedVehicleGps>(`/vehicles/${vehicleId}/gps-ping`, {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

/**
 * Xac nhan xu ly / mo phong trang thai GPS: PUT /api/v1/vehicles/:id/gps-status (ADMIN/MANAGER).
 */
export async function updateGpsStatus(
  vehicleId: string,
  nextStatus: GpsStatus,
  locationLabel?: string,
): Promise<HydratedVehicleGps> {
  return adminApiClient<HydratedVehicleGps>(`/vehicles/${vehicleId}/gps-status`, {
    method: 'PUT',
    body: JSON.stringify({ gps_status: nextStatus, location_label: locationLabel }),
  });
}

// ============================================================================
// [FE-ADMIN-07] BAO DUONG / SUA CHUA GARA NGOAI (maintenance_records)
// ============================================================================

/** GET /api/v1/maintenance-records */
export async function fetchMaintenanceLogs(
  query: QueryMaintenanceDto = {},
): Promise<MaintenanceRecord[]> {
  const params = new URLSearchParams();
  (Object.entries(query) as [string, string | undefined][]).forEach(([key, value]) => {
    if (value) params.set(key, value);
  });
  const qs = params.toString();
  return adminApiClient<MaintenanceRecord[]>(`/maintenance-records${qs ? `?${qs}` : ''}`);
}

/** Tao phieu gui gara ngoai: POST /api/v1/maintenance-records (xe -> MAINTENANCE) */
export async function createMaintenanceRecord(dto: CreateMaintenanceDto): Promise<MaintenanceRecord> {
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
  return adminApiClient<MaintenanceRecord>(`/maintenance-records/${recordId}/complete`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

/** Huy phieu tao nham: DELETE /api/v1/maintenance-records/:id (xe ve AVAILABLE) */
export async function cancelMaintenanceRecord(recordId: string): Promise<void> {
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
