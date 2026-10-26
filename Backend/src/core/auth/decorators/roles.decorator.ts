import { SetMetadata } from '@nestjs/common';

export const ROLES_KEY = 'roles';
/**
 * Decorator phân quyền theo Role (ADMIN, MANAGER, STAFF, CUSTOMER)
 * Ví dụ sử dụng: @Roles('ADMIN', 'MANAGER')
 */
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);
