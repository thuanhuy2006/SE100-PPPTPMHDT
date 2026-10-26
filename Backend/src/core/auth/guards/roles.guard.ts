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
      throw new ForbiddenException('User identity not found in request');
    }

    /**
     * TODO [GUARD-02] Check user role against requiredRoles
     * Assigned to: SANG
     *
     * Steps:
     * 1. Query `staffs` table with `user_id = user.id`.
     *    - If record exists: check if `requiredRoles.includes(staff.role)`.
     * 2. If not a staff, query `customers` table with `user_id = user.id`.
     *    - If record exists: check if `requiredRoles.includes('CUSTOMER')`.
     * 3. If matched, return true; otherwise throw ForbiddenException('Insufficient permissions').
     */
    return true;
  }
}
