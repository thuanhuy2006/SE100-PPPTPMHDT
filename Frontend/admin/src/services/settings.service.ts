import { adminApiClient } from './api-client';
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
  return adminApiClient<SurchargePolicy>('/surcharge-policies', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function updateSurchargePolicy(
  policyId: string,
  dto: UpdateSurchargePolicyDto,
): Promise<SurchargePolicy> {
  return adminApiClient<SurchargePolicy>(`/surcharge-policies/${policyId}`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

/** [NV-06] Tỷ lệ cọc và thời gian giữ chỗ dùng cho tạm tính tại quầy (không cần quyền ADMIN). */
export async function fetchPublicSettings(): Promise<PublicSettings> {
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
  return adminApiClient<Staff[]>('/staffs');
}

/** [BE3-09] Backend tạo tài khoản đăng nhập từ email và mật khẩu tạm, không nhận user_id từ form */
export type CreateStaffInput = Omit<CreateStaffDto, 'user_id' | 'email'> & {
  email: string;
  password: string;
};

export async function createStaff(dto: CreateStaffInput): Promise<Staff> {
  return adminApiClient<Staff>('/staffs', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function updateStaff(staffId: string, dto: UpdateStaffDto): Promise<Staff> {
  return adminApiClient<Staff>(`/staffs/${staffId}`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

export async function deleteStaff(staffId: string): Promise<void> {
  await adminApiClient(`/staffs/${staffId}`, { method: 'DELETE' });
}
