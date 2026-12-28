import { adminApiClient } from './api-client';
import { IS_DEMO_MODE, loadDemoDb, saveDemoDb, makeDemoId } from './demo-store';
import type {
  SurchargePolicy,
  CreateSurchargePolicyDto,
  UpdateSurchargePolicyDto,
  Staff,
  CreateStaffDto,
  UpdateStaffDto,
  SystemSettings,
  PublicSettings,
  UpdateSystemSettingsDto,
  AuditLogPage,
  QueryAuditLogDto,
} from '@shared/types';

/** Mọi biểu phí, kể cả đã tạm ngưng, để bật lại được. */
export async function fetchSurchargePolicies(): Promise<SurchargePolicy[]> {
  if (IS_DEMO_MODE) {
    return loadDemoDb().surchargePolicies;
  }
  return adminApiClient<SurchargePolicy[]>('/surcharge-policies?includeInactive=true');
}

/** Biểu phí đang áp dụng tại một trạm: mỗi mã một dòng, giá riêng của trạm thay giá chung. */
export async function fetchBranchPolicies(branchId: string): Promise<SurchargePolicy[]> {
  return adminApiClient<SurchargePolicy[]>(
    `/surcharge-policies?branchId=${encodeURIComponent(branchId)}`,
  );
}

export async function createSurchargePolicy(
  dto: CreateSurchargePolicyDto,
): Promise<SurchargePolicy> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const code = dto.policy_code.trim().toUpperCase();
    if (db.surchargePolicies.some((p) => p.policy_code.toUpperCase() === code)) {
      throw new Error(`Mã chính sách ${code} đã tồn tại.`);
    }
    const nowIso = new Date().toISOString();
    const created: SurchargePolicy = {
      policy_id: makeDemoId('pol'),
      policy_code: code,
      policy_name: dto.policy_name.trim(),
      category: dto.category || 'DAMAGE',
      charge_type: dto.charge_type || 'FIXED_AMOUNT',
      amount: Number(dto.amount) || 0,
      branch_id: dto.branch_id ?? null,
      is_active: dto.is_active ?? true,
      description: dto.description?.trim() || null,
      created_at: nowIso,
      updated_at: nowIso,
    };
    db.surchargePolicies.unshift(created);
    saveDemoDb(db);
    return created;
  }
  return adminApiClient<SurchargePolicy>('/surcharge-policies', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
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

/** [NV-06] Tỷ lệ cọc và thời gian giữ chỗ dùng cho tạm tính tại quầy (không cần quyền ADMIN). */
export async function fetchPublicSettings(): Promise<PublicSettings> {
  if (IS_DEMO_MODE) {
    return { deposit_rate_percent: 30, booking_hold_minutes: 15 };
  }
  return adminApiClient<PublicSettings>('/settings/public');
}

/** [NV-06] Tham số nghiệp vụ (ADMIN). */
export async function fetchSystemSettings(): Promise<SystemSettings> {
  return adminApiClient<SystemSettings>('/settings');
}

/** [NV-06] Gửi kèm `updated_at` của bản đang xem; có người vừa sửa thì backend trả 409. */
export async function updateSystemSettings(dto: UpdateSystemSettingsDto): Promise<SystemSettings> {
  return adminApiClient<SystemSettings>('/settings', { method: 'PUT', body: JSON.stringify(dto) });
}

/** [NV-06] Nhật ký thao tác (ADMIN), mới nhất trước. */
export async function fetchAuditLogs(query: QueryAuditLogDto): Promise<AuditLogPage> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) params.set(key, String(value));
  }
  return adminApiClient<AuditLogPage>(`/audit-logs?${params}`);
}

export async function fetchStaffs(): Promise<Staff[]> {
  if (IS_DEMO_MODE) {
    return loadDemoDb().staffs;
  }
  return adminApiClient<Staff[]>('/staffs');
}

/** [BE3-09] Backend tạo tài khoản đăng nhập từ email và mật khẩu tạm, không nhận user_id từ form */
export type CreateStaffInput = Omit<CreateStaffDto, 'user_id' | 'email'> & {
  email: string;
  password: string;
};

export async function createStaff(dto: CreateStaffInput): Promise<Staff> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const created: Staff = {
      staff_id: makeDemoId('st'),
      user_id: makeDemoId('usr'),
      branch_id: dto.role === 'ADMIN' ? null : dto.branch_id || null,
      full_name: dto.full_name.trim(),
      phone: dto.phone.trim(),
      email: dto.email.trim(),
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
    const nextRole = dto.role ?? db.staffs[idx].role;
    db.staffs[idx] = {
      ...db.staffs[idx],
      ...dto,
      branch_id: nextRole === 'ADMIN' ? null : dto.branch_id ?? db.staffs[idx].branch_id,
    };
    saveDemoDb(db);
    return db.staffs[idx];
  }
  return adminApiClient<Staff>(`/staffs/${staffId}`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

export async function deleteStaff(staffId: string): Promise<void> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    db.staffs = db.staffs.filter((s) => s.staff_id !== staffId);
    saveDemoDb(db);
    return;
  }
  await adminApiClient(`/staffs/${staffId}`, { method: 'DELETE' });
}
