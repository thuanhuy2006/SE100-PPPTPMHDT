/**
 * ============================================================================
 * FLEET & VEHICLE MANAGEMENT SERVICE
 * ============================================================================
 * Connects to NestJS Vehicles & Vehicle Models Controllers.
 * Handles physical vehicle inventory, odometer tracking, insurance, and statuses.
 * ============================================================================
 */

import { adminApiClient } from './api-client';
import type {
  Vehicle,
  VehicleModel,
  CreateVehicleDto,
  UpdateVehicleDto,
  QueryVehicleDto,
} from '@shared/types';

/**
 * Lấy danh sách đội xe vật lý theo bộ lọc (chi nhánh, dòng xe, trạng thái, biển số)
 */
export async function fetchVehicles(query?: QueryVehicleDto): Promise<Vehicle[]> {
  const params = new URLSearchParams();
  if (query?.branchId) params.set('branchId', query.branchId);
  if (query?.modelId) params.set('modelId', query.modelId);
  if (query?.status) params.set('status', query.status);
  if (query?.licensePlate) params.set('licensePlate', query.licensePlate);
  const qs = params.toString();
  return adminApiClient<Vehicle[]>(`/vehicles${qs ? `?${qs}` : ''}`);
}

/**
 * Lấy thông tin chi tiết của một xe vật lý theo vehicle_id
 */
export async function fetchVehicleById(vehicleId: string): Promise<Vehicle> {
  return adminApiClient<Vehicle>(`/vehicles/${vehicleId}`);
}

/**
 * Khởi tạo và đăng ký thêm xe vật lý mới vào đội xe
 */
export async function createVehicle(dto: CreateVehicleDto): Promise<Vehicle> {
  return adminApiClient<Vehicle>('/vehicles', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

/**
 * Cập nhật thông số kỹ thuật xe vật lý (ODO, trạng thái, hạn bảo hiểm)
 */
export async function updateVehicle(vehicleId: string, dto: UpdateVehicleDto): Promise<Vehicle> {
  return adminApiClient<Vehicle>(`/vehicles/${vehicleId}`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

/**
 * Lấy danh mục tất cả dòng xe kinh doanh và đơn giá thuê theo ngày
 */
export async function fetchVehicleModels(): Promise<VehicleModel[]> {
  return adminApiClient<VehicleModel[]>('/vehicle-models');
}

