/**
 * ============================================================================
 * BRANCH & CAPACITY SERVICE
 * ============================================================================
 * Connects to NestJS Branches Controller (/api/v1/branches).
 * Monitors physical station depots, parking limits, and live capacity rates.
 * ============================================================================
 */

import { adminApiClient } from './api-client';
import type { Branch, BranchCapacityResponse } from '@shared/types';

/**
 * Lấy danh sách toàn bộ các chi nhánh trạm thuê xe
 */
export async function fetchBranches(includeInactive = false): Promise<Branch[]> {
  return adminApiClient<Branch[]>(`/branches${includeInactive ? '?includeInactive=true' : ''}`);
}

/**
 * Lấy thông tin chi tiết một chi nhánh theo branch_id
 */
export async function fetchBranchById(branchId: string): Promise<Branch> {
  return adminApiClient<Branch>(`/branches/${branchId}`);
}

/**
 * Kiểm tra sức chứa hiện tại của chi nhánh và khả năng tiếp nhận thêm xe
 */
export async function fetchBranchCapacity(
  branchId: string,
  additionalVehicles = 0,
): Promise<BranchCapacityResponse> {
  return adminApiClient<BranchCapacityResponse>(
    `/branches/${branchId}/capacity?additionalVehicles=${additionalVehicles}`,
  );
}

