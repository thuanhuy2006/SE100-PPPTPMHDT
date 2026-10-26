import { Injectable, NotImplementedException } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreateStaffDto } from './dto/create-staff.dto';
import { UpdateStaffDto } from './dto/update-staff.dto';

/**
 * ============================================================================
 * STAFFS SERVICE
 * ============================================================================
 * Assigned to: SANG
 * Domain: Branch Staff Management & Role Allocation (ADMIN, MANAGER, STAFF)
 * ============================================================================
 */
@Injectable()
export class StaffsService {
  constructor(private supabaseService: SupabaseService) {}

  /**
   * TODO [STAFF-01] List staff members
   * Assigned to: SANG
   *
   * Steps:
   * 1. Query table `staffs` joining `branches`.
   * 2. If `branchId` provided, filter by `branch_id = branchId`.
   * 3. Return array of staff records.
   */
  async findAll(branchId?: string): Promise<any[]> {
    throw new NotImplementedException('TODO [STAFF-01]: Implement findAll staffs');
  }

  /**
   * TODO [STAFF-02] Find staff by ID
   * Assigned to: SANG
   *
   * Steps:
   * 1. Query `staffs` table where `staff_id = staffId`.
   * 2. Join `branches` details.
   * 3. Return staff entity or throw NotFoundException.
   */
  async findOne(staffId: string): Promise<any> {
    throw new NotImplementedException('TODO [STAFF-02]: Implement findOne staff');
  }

  /**
   * TODO [STAFF-03] Create new staff member
   * Assigned to: SANG
   *
   * Steps:
   * 1. Verify `phone` and `email` uniqueness.
   * 2. Insert into `staffs` table with `role` (ADMIN, MANAGER, STAFF) and `branch_id`.
   * 3. Return created staff entity.
   */
  async create(dto: CreateStaffDto): Promise<any> {
    throw new NotImplementedException('TODO [STAFF-03]: Implement create staff');
  }

  /**
   * TODO [STAFF-04] Update staff member
   * Assigned to: SANG
   *
   * Steps:
   * 1. Update `staffs` table where `staff_id = staffId`.
   * 2. Return updated staff entity.
   */
  async update(staffId: string, dto: UpdateStaffDto): Promise<any> {
    throw new NotImplementedException('TODO [STAFF-04]: Implement update staff');
  }
}
