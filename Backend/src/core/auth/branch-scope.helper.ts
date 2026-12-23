import { ForbiddenException } from '@nestjs/common';

export interface BranchScopedUser {
  id?: string;
  role?: string;
  branch_id?: string | null;
  profile?: {
    id?: string;
    branchId?: string | null;
    branch_id?: string | null;
  };
}

const KNOWN_ROLES = ['ADMIN', 'MANAGER', 'STAFF', 'CUSTOMER'];

/**
 * Returns the enforced branch_id for MANAGER/STAFF callers, or null for ADMIN / CUSTOMER / unscoped internal calls.
 * Throws 403 Forbidden if a MANAGER/STAFF account has no branch assigned.
 */
export function getRestrictedBranchId(user?: BranchScopedUser | null): string | null {
  if (!user || !user.role || user.role === 'ADMIN' || user.role === 'CUSTOMER') {
    return null;
  }

  if (!KNOWN_ROLES.includes(user.role)) {
    // Fail-closed: vai trò lạ (vd. 'authenticated' của Supabase) không được coi là ADMIN
    throw new ForbiddenException('Vai trò tài khoản không hợp lệ');
  }

  if (user.role === 'MANAGER' || user.role === 'STAFF') {
    const branchId = user.branch_id ?? user.profile?.branchId ?? user.profile?.branch_id ?? null;
    if (!branchId) {
      throw new ForbiddenException('Tài khoản nhân viên chưa được gán chi nhánh trực thuộc');
    }
    return branchId;
  }

  return null;
}

/**
 * Resolves effective branchId filter for list queries:
 * - ADMIN / unscoped: returns requestedBranchId as-is.
 * - MANAGER / STAFF: throws 403 if requesting another branch; otherwise returns caller's branch_id.
 */
export function resolveScopedBranchId(
  user?: BranchScopedUser | null,
  requestedBranchId?: string | null,
): string | undefined {
  const ownBranchId = getRestrictedBranchId(user);
  if (!ownBranchId) {
    return requestedBranchId || undefined;
  }
  if (requestedBranchId && requestedBranchId !== ownBranchId) {
    throw new ForbiddenException('Bạn không có quyền truy cập dữ liệu của chi nhánh khác');
  }
  return ownBranchId;
}

/**
 * Asserts a MANAGER/STAFF caller is allowed to access/mutate a resource belonging to any of `resourceBranchIds`.
 */
export function assertBranchAccess(
  user: BranchScopedUser | null | undefined,
  resourceBranchIds: Array<string | null | undefined>,
  message = 'Bạn chỉ được phép thao tác trên dữ liệu thuộc chi nhánh mình phụ trách',
): void {
  const ownBranchId = getRestrictedBranchId(user);
  if (!ownBranchId) {
    return;
  }

  const allowedBranches = resourceBranchIds.filter((id): id is string => Boolean(id));
  if (!allowedBranches.includes(ownBranchId)) {
    throw new ForbiddenException(message);
  }
}
