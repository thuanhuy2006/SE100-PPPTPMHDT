import { adminApiClient } from './api-client';
import { IS_DEMO_MODE, loadDemoDb, saveDemoDb, hydrateVehicle, makeDemoId } from './demo-store';
import type { VehicleGpsTelemetry, MaintenanceRecord } from '../../../mock-data';
import type {
  Vehicle,
  VehicleModel,
  CreateVehicleDto,
  UpdateVehicleDto,
  QueryVehicleDto,
  CreateVehicleModelDto,
  UpdateVehicleModelDto,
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

export async function fetchVehicleModels(): Promise<VehicleModel[]> {
  if (IS_DEMO_MODE) {
    return loadDemoDb().vehicleModels;
  }
  return adminApiClient<VehicleModel[]>('/vehicle-models');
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

export interface HydratedVehicleGps extends VehicleGpsTelemetry {
  vehicle?: Vehicle;
}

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

export async function toggleGpsAlertDemo(
  vehicleId: string,
  nextStatus: 'ONLINE' | 'SIGNAL_LOST' | 'OUT_OF_ZONE',
): Promise<VehicleGpsTelemetry> {
  if (!IS_DEMO_MODE) {
    return adminApiClient<VehicleGpsTelemetry>(`/vehicles/${vehicleId}/gps-status`, {
      method: 'PUT',
      body: JSON.stringify({ gps_status: nextStatus }),
    });
  }
  const db = loadDemoDb();
  const gps = db.gpsList.find((g) => g.vehicle_id === vehicleId);
  if (!gps) throw new Error('Không tìm thấy thiết bị GPS cho xe này');
  gps.gps_status = nextStatus;
  gps.last_ping_at = new Date().toISOString();
  if (nextStatus === 'OUT_OF_ZONE') {
    gps.location_label = 'Cảnh báo: Ngoài khu vực TP. Đà Lạt (Quốc lộ 20 - Đức Trọng)';
    gps.speed_kmh = 58;
  } else if (nextStatus === 'SIGNAL_LOST') {
    gps.speed_kmh = 0;
  }
  saveDemoDb(db);
  return gps;
}

export async function logThirdPartyMaintenance(params: {
  vehicle_id: string;
  target_status: 'MAINTENANCE' | 'AVAILABLE';
  garage_name: string;
  work_summary: string;
  cost: number;
  next_maintenance_odo?: number;
}): Promise<MaintenanceRecord> {
  if (!IS_DEMO_MODE) {
    await updateVehicle(params.vehicle_id, {
      status: params.target_status,
    });
    const nowIso = new Date().toISOString();
    return {
      record_id: makeDemoId('mnt'),
      vehicle_id: params.vehicle_id,
      garage_name: params.garage_name,
      work_summary: params.work_summary,
      cost: Number(params.cost) || 0,
      next_maintenance_odo: params.next_maintenance_odo,
      created_at: nowIso,
      completed_at: params.target_status === 'AVAILABLE' ? nowIso : null,
    };
  }

  const db = loadDemoDb();
  const v = db.vehicles.find((veh) => veh.vehicle_id === params.vehicle_id);
  if (!v) throw new Error('Không tìm thấy xe vật lý');

  v.status = params.target_status;
  if (params.target_status === 'AVAILABLE') {
    v.last_maintenance_odo = v.odometer;
  }

  const nowIso = new Date().toISOString();
  const record: MaintenanceRecord = {
    record_id: makeDemoId('mnt'),
    vehicle_id: params.vehicle_id,
    garage_name: params.garage_name,
    work_summary: params.work_summary,
    cost: Number(params.cost) || 0,
    next_maintenance_odo: params.next_maintenance_odo,
    created_at: nowIso,
    completed_at: params.target_status === 'AVAILABLE' ? nowIso : null,
  };
  db.maintenanceLogs.unshift(record);
  saveDemoDb(db);
  return record;
}

export async function fetchMaintenanceLogs(vehicleId?: string): Promise<MaintenanceRecord[]> {
  const db = loadDemoDb();
  return vehicleId
    ? db.maintenanceLogs.filter((m) => m.vehicle_id === vehicleId)
    : db.maintenanceLogs;
}
