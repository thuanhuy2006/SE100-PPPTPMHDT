import { AuditAction, AuditEntityType } from '@shared/types';
import { BranchScopedUser } from '../../core/auth/branch-scope.helper';
import { WritePlanOp } from '../../core/supabase/write-plan';

export type AuditActor = BranchScopedUser & {
  profile?: BranchScopedUser['profile'] & { fullName?: string | null };
};

/**
 * [NV-06] Dòng nhật ký để đưa vào cùng `applyWritePlan` với thao tác: ghi được cả hai hoặc không ghi gì.
 * `user` là người gọi lấy từ `@CurrentUser()`; không có người gọi nghĩa là hệ thống tự làm.
 */
export function auditLogOp(entry: {
  user?: AuditActor | null;
  action: AuditAction;
  entityType: AuditEntityType;
  entityId?: string | null;
  branchId?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}): Extract<WritePlanOp, { op: 'insert' }> {
  const { user } = entry;
  return {
    op: 'insert',
    table: 'audit_logs',
    values: {
      // actor_id trỏ tới bảng nhân viên nên khách chỉ lưu tên và vai trò
      actor_id: (user?.role !== 'CUSTOMER' && user?.profile?.id) || null,
      actor_name: user?.profile?.fullName || (user ? 'Không rõ tên' : 'Hệ thống'),
      actor_role: user?.role ?? null,
      action: entry.action,
      entity_type: entry.entityType,
      entity_id: entry.entityId ?? null,
      branch_id: entry.branchId ?? null,
      before_data: entry.before ?? null,
      after_data: entry.after ?? null,
    },
  };
}
