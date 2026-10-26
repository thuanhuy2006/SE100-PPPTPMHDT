import { Injectable, NotImplementedException } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';

/**
 * ============================================================================
 * AUTH SERVICE
 * ============================================================================
 * Assigned to: SANG
 * Role: Authentication & Profile Resolution
 * ============================================================================
 */
@Injectable()
export class AuthService {
  constructor(private supabaseService: SupabaseService) {}

  /**
   * TODO [AUTH-01] Get current user profile and resolve role
   * Assigned to: SANG
   *
   * Objective:
   * Fetch detailed user profile based on Supabase auth UUID.
   * Check whether user is a staff member or customer, and return appropriate profile data.
   *
   * Steps:
   * 1. Query table `staffs` with `user_id = userId`.
   *    - If found and `status === 'ACTIVE'`:
   *      Return `{ type: 'STAFF', role: staff.role, profile: staff, branch_id: staff.branch_id }`.
   *    - If found and `status === 'INACTIVE'`:
   *      Throw UnauthorizedException('Staff account has been deactivated').
   * 2. If not found in `staffs`, query table `customers` with `user_id = userId`.
   *    - If found:
   *      Return `{ type: 'CUSTOMER', role: 'CUSTOMER', profile: customer }`.
   * 3. If neither exists, throw NotFoundException('User profile not found').
   */
  async getCurrentUserProfile(userId: string): Promise<any> {
    throw new NotImplementedException('TODO [AUTH-01]: Implement getCurrentUserProfile');
  }

  /**
   * TODO [AUTH-02] Customer Registration Profile Initialization
   * Assigned to: SANG
   *
   * Objective:
   * Create a corresponding record in the `customers` table after a user signs up via Supabase Auth.
   *
   * Steps:
   * 1. Verify `phone` number uniqueness in `customers` table.
   * 2. Insert new record into `customers` table with `user_id`, `full_name`, `phone`, `id_type`, `id_number`.
   * 3. Return created customer profile.
   */
  async registerCustomer(dto: any): Promise<any> {
    throw new NotImplementedException('TODO [AUTH-02]: Implement registerCustomer');
  }
}
