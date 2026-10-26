import { Injectable, NotImplementedException } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreateBranchDto } from './dto/create-branch.dto';
import { UpdateBranchDto } from './dto/update-branch.dto';

/**
 * ============================================================================
 * BRANCHES SERVICE
 * ============================================================================
 * Assigned to: SANG
 * Domain: Branch & Fleet Depot Management
 * ============================================================================
 */
@Injectable()
export class BranchesService {
  constructor(private supabaseService: SupabaseService) {}

  /**
   * TODO [BRANCH-01] Retrieve all branches
   * Assigned to: SANG
   *
   * Objective:
   * Query all rental branches from the `branches` table.
   *
   * Steps:
   * 1. Query table `branches`.
   * 2. If `includeInactive === false`, filter by `status = 'ACTIVE'`.
   * 3. Order by `branch_name` ascending or `created_at` descending.
   * 4. Return array of branches.
   */
  async findAll(includeInactive = false): Promise<any[]> {
    throw new NotImplementedException('TODO [BRANCH-01]: Implement findAll branches');
  }

  /**
   * TODO [BRANCH-02] Retrieve single branch detail
   * Assigned to: SANG
   *
   * Objective:
   * Fetch one branch by its primary UUID (`branch_id`).
   *
   * Steps:
   * 1. Query table `branches` where `branch_id = branchId`.
   * 2. If not found, throw NotFoundException('Branch not found').
   * 3. Return branch record.
   */
  async findOne(branchId: string): Promise<any> {
    throw new NotImplementedException('TODO [BRANCH-02]: Implement findOne branch');
  }

  /**
   * TODO [BRANCH-03] Create a new branch
   * Assigned to: SANG
   *
   * Objective:
   * Insert a new rental branch record into `branches`.
   *
   * Steps:
   * 1. Insert `dto` into `branches` table.
   * 2. Handle duplicate branch name if unique constraint fails.
   * 3. Return newly created branch entity.
   */
  async create(dto: CreateBranchDto): Promise<any> {
    throw new NotImplementedException('TODO [BRANCH-03]: Implement create branch');
  }

  /**
   * TODO [BRANCH-04] Update existing branch
   * Assigned to: SANG
   *
   * Objective:
   * Update branch metadata (name, address, max_capacity, target_capacity_rate, status).
   *
   * Steps:
   * 1. Check if branch exists via `branchId`.
   * 2. Update `branches` table matching `branch_id = branchId`.
   * 3. Return updated branch entity.
   */
  async update(branchId: string, dto: UpdateBranchDto): Promise<any> {
    throw new NotImplementedException('TODO [BRANCH-04]: Implement update branch');
  }

  /**
   * TODO [BRANCH-05] Check branch parking capacity
   * Assigned to: SANG
   *
   * Objective:
   * Evaluate whether a target branch has enough remaining parking capacity
   * to accept `additionalVehicles` (used by Transfer Orders and Return Operations).
   *
   * Steps:
   * 1. Fetch branch by `branchId` to get `max_capacity`.
   * 2. Count current vehicles physically at the branch:
   *    Count from `vehicles` table where `current_branch_id = branchId`
   *    and `status IN ('AVAILABLE', 'RESERVED', 'MAINTENANCE', 'CLEANING')`.
   * 3. Calculate `remainingSlots = max_capacity - currentVehiclesCount`.
   * 4. Return `{ canAccept: (currentCount + additionalVehicles) <= max_capacity, currentCount, maxCapacity, remainingSlots }`.
   */
  async checkBranchCapacity(
    branchId: string,
    additionalVehicles = 1,
  ): Promise<{ canAccept: boolean; currentCount: number; maxCapacity: number; remainingSlots: number }> {
    throw new NotImplementedException('TODO [BRANCH-05]: Implement checkBranchCapacity');
  }
}
