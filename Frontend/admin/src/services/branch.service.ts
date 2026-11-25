import { adminApiClient } from './api-client';
import { IS_DEMO_MODE, loadDemoDb, saveDemoDb, makeDemoId } from './demo-store';
import type { Branch, BranchCapacityResponse, CreateBranchDto, UpdateBranchDto } from '@shared/types';

export async function fetchBranches(includeInactive = false): Promise<Branch[]> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    return includeInactive ? db.branches : db.branches.filter((b) => b.status === 'ACTIVE');
  }
  return adminApiClient<Branch[]>(`/branches${includeInactive ? '?includeInactive=true' : ''}`);
}

export async function fetchBranchById(branchId: string): Promise<Branch> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const branch = db.branches.find((b) => b.branch_id === branchId);
    if (!branch) throw new Error(`Không tìm thấy chi nhánh ${branchId}`);
    return branch;
  }
  return adminApiClient<Branch>(`/branches/${branchId}`);
}

export async function fetchBranchCapacity(
  branchId: string,
  additionalVehicles = 0,
): Promise<BranchCapacityResponse> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const branch = db.branches.find((b) => b.branch_id === branchId);
    if (!branch) throw new Error(`Không tìm thấy chi nhánh ${branchId}`);
    const currentCount = db.vehicles.filter(
      (v) =>
        v.current_branch_id === branchId &&
        ['AVAILABLE', 'RESERVED', 'MAINTENANCE', 'CLEANING'].includes(v.status),
    ).length;
    const maxCapacity = branch.max_capacity || 50;
    const remainingSlots = Math.max(0, maxCapacity - currentCount);
    return {
      canAccept: currentCount + additionalVehicles <= maxCapacity,
      currentCount,
      maxCapacity,
      remainingSlots,
    };
  }
  return adminApiClient<BranchCapacityResponse>(
    `/branches/${branchId}/capacity?additionalVehicles=${additionalVehicles}`,
  );
}

export async function createBranch(dto: CreateBranchDto): Promise<Branch> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const created: Branch = {
      branch_id: makeDemoId('br'),
      branch_name: dto.branch_name,
      address: dto.address,
      phone: dto.phone,
      max_capacity: dto.max_capacity ?? 25,
      target_capacity_rate: dto.target_capacity_rate ?? 85,
      status: 'ACTIVE',
      created_at: new Date().toISOString(),
    };
    db.branches.push(created);
    saveDemoDb(db);
    return created;
  }
  return adminApiClient<Branch>('/branches', { method: 'POST', body: JSON.stringify(dto) });
}

export async function updateBranch(branchId: string, dto: UpdateBranchDto): Promise<Branch> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const idx = db.branches.findIndex((b) => b.branch_id === branchId);
    if (idx === -1) throw new Error('Không tìm thấy chi nhánh');
    db.branches[idx] = { ...db.branches[idx], ...dto };
    saveDemoDb(db);
    return db.branches[idx];
  }
  return adminApiClient<Branch>(`/branches/${branchId}`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

export async function deleteBranch(branchId: string): Promise<void> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const hasVehicles = db.vehicles.some((v) => v.current_branch_id === branchId);
    if (hasVehicles) {
      throw new Error('Không thể xóa chi nhánh đang còn xe vật lý trực thuộc. Hãy điều chuyển xe hoặc tạm dừng chi nhánh.');
    }
    db.branches = db.branches.filter((b) => b.branch_id !== branchId);
    saveDemoDb(db);
    return;
  }
  await adminApiClient(`/branches/${branchId}`, { method: 'DELETE' });
}
