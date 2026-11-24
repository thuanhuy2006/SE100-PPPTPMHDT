import { adminApiClient } from './api-client';
import { IS_DEMO_MODE, loadDemoDb, saveDemoDb, makeDemoId } from './demo-store';
import type {
  SurchargePolicy,
  UpdateSurchargePolicyDto,
  Staff,
  CreateStaffDto,
  UpdateStaffDto,
} from '@shared/types';

export async function fetchSurchargePolicies(): Promise<SurchargePolicy[]> {
  if (IS_DEMO_MODE) {
    return loadDemoDb().surchargePolicies;
  }
  return adminApiClient<SurchargePolicy[]>('/surcharge-policies');
}

export async function updateSurchargePolicy(
  policyId: string,
  dto: UpdateSurchargePolicyDto,
): Promise<SurchargePolicy> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const idx = db.surchargePolicies.findIndex((p) => p.policy_id === policyId);
    if (idx === -1) throw new Error('Không tìm thấy biểu phí phụ thu');
    db.surchargePolicies[idx] = {
      ...db.surchargePolicies[idx],
      ...dto,
      updated_at: new Date().toISOString(),
    };
    saveDemoDb(db);
    return db.surchargePolicies[idx];
  }
  return adminApiClient<SurchargePolicy>(`/surcharge-policies/${policyId}`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

export async function fetchStaffs(): Promise<Staff[]> {
  if (IS_DEMO_MODE) {
    return loadDemoDb().staffs;
  }
  return adminApiClient<Staff[]>('/staffs');
}

export async function createStaff(dto: CreateStaffDto): Promise<Staff> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const created: Staff = {
      staff_id: makeDemoId('st'),
      user_id: dto.user_id || makeDemoId('usr'),
      branch_id: dto.branch_id || null,
      full_name: dto.full_name,
      phone: dto.phone,
      email: dto.email,
      role: dto.role,
      status: 'ACTIVE',
    };
    db.staffs.unshift(created);
    saveDemoDb(db);
    return created;
  }
  return adminApiClient<Staff>('/staffs', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function updateStaff(staffId: string, dto: UpdateStaffDto): Promise<Staff> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const idx = db.staffs.findIndex((s) => s.staff_id === staffId);
    if (idx === -1) throw new Error('Không tìm thấy nhân viên');
    db.staffs[idx] = { ...db.staffs[idx], ...dto };
    saveDemoDb(db);
    return db.staffs[idx];
  }
  return adminApiClient<Staff>(`/staffs/${staffId}`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}
