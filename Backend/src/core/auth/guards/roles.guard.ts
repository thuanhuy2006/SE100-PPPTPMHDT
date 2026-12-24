import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { SupabaseService } from '../../supabase/supabase.service';

/**
 * ============================================================================
 * ROLES GUARD (ROLE-BASED ACCESS CONTROL - RBAC)
 * ============================================================================
 * Assigned to: SANG
 * Objective: Verify if authenticated user has required role(s).
 * ============================================================================
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private supabaseService: SupabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (!user) {
      throw new ForbiddenException('Không xác định được người dùng trong yêu cầu');
    }

    /**
     * [GUARD-02] Check user role against requiredRoles
     * Assigned to: SANG
     *
     * Steps:
     * 1. Check if role is directly available on user (from demo token or JWT metadata)
     * 2. Query `staffs` table with `user_id = user.id`.
     *    - If record exists: check if `requiredRoles.includes(staff.role)`.
     * 3. If not a staff, query `customers` table with `user_id = user.id`.
     *    - If record exists: check if `requiredRoles.includes('CUSTOMER')`.
     * 4. If matched, return true; otherwise throw ForbiddenException('Insufficient permissions').
     */
    // Không đọc role từ user_metadata (dữ liệu người dùng có thể tự sửa trên Supabase Auth - BE3-19)
    let userRole = user.role;

    if (!userRole) {
      try {
        const client = this.supabaseService.getClient();
        if (client) {
          // 1. Query staffs
          const { data: staff } = await client
            .from('staffs')
            .select('role')
            .or(`user_id.eq.${user.id},staff_id.eq.${user.id}`)
            .maybeSingle();

          if (staff?.role) {
            userRole = staff.role;
          } else {
            // 2. Query customers
            const { data: customer } = await client
              .from('customers')
              .select('customer_id')
              .or(`user_id.eq.${user.id},customer_id.eq.${user.id}`)
              .maybeSingle();

            if (customer) {
              userRole = 'CUSTOMER';
            }
          }
        }
      } catch {
        // Fallback gracefully
      }
    }

    if (!userRole || !requiredRoles.includes(userRole)) {
      throw new ForbiddenException(
        `Không đủ quyền truy cập: yêu cầu vai trò ${requiredRoles.join(', ')}`,
      );
    }

    return true;
  }
}
