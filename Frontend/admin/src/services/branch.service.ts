import { adminApiClient } from './api-client';
import type { Branch, BranchCapacityResponse, CreateBranchDto, UpdateBranchDto } from '@shared/types';

export async function fetchBranches(includeInactive = false): Promise<Branch[]> {
  return adminApiClient<Branch[]>(`/branches${includeInactive ? '?includeInactive=true' : ''}`);
}

export async function fetchBranchById(branchId: string): Promise<Branch> {
  return adminApiClient<Branch>(`/branches/${branchId}`);
}

export async function fetchBranchCapacity(
  branchId: string,
  additionalVehicles = 0,
): Promise<BranchCapacityResponse> {
  return adminApiClient<BranchCapacityResponse>(
    `/branches/${branchId}/capacity?additionalVehicles=${additionalVehicles}`,
  );
}

export async function createBranch(dto: CreateBranchDto): Promise<Branch> {
  return adminApiClient<Branch>('/branches', { method: 'POST', body: JSON.stringify(dto) });
}

export async function updateBranch(branchId: string, dto: UpdateBranchDto): Promise<Branch> {
  return adminApiClient<Branch>(`/branches/${branchId}`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

export async function deleteBranch(branchId: string): Promise<void> {
  await adminApiClient(`/branches/${branchId}`, { method: 'DELETE' });
}
