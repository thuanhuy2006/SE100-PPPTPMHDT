import { Injectable, NotImplementedException } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreateDebtDto } from './dto/create-debt.dto';
import { UpdateDebtDto } from './dto/update-debt.dto';

/**
 * ============================================================================
 * DEBTS SERVICE (MEDIUM COMPLEXITY - PENALTIES & RESTRICTIONS)
 * ============================================================================
 * Assigned to: TRẠNG
 * Domain: Outstanding Penalties, Damage Compensations, & Blacklist Toggling
 * ============================================================================
 */
@Injectable()
export class DebtsService {
  constructor(private supabaseService: SupabaseService) {}

  /**
   * TODO [DEBT-01] Query Debts with Filters
   * Assigned to: TRẠNG
   */
  async findAll(filters?: { customerId?: string; status?: string }): Promise<any[]> {
    throw new NotImplementedException('TODO [DEBT-01]: Implement findAll debts');
  }

  /**
   * TODO [DEBT-02] Get Debt Detail
   * Assigned to: TRẠNG
   */
  async findOne(debtId: string): Promise<any> {
    throw new NotImplementedException('TODO [DEBT-02]: Implement findOne debt');
  }

  /**
   * TODO [DEBT-03] Create Receivable Debt
   * Assigned to: TRẠNG
   *
   * Objective:
   * Create an outstanding claim against a customer for damages, lost helmets/accessories,
   * late return, or traffic camera violations.
   *
   * Steps:
   * 1. Insert `dto` into `receivable_debts` table with `status = 'UNPAID'`.
   * 2. Return created debt record.
   */
  async create(dto: CreateDebtDto): Promise<any> {
    throw new NotImplementedException('TODO [DEBT-03]: Implement create debt');
  }

  /**
   * TODO [DEBT-04] Settle Debt and Release Customer Restriction
   * Assigned to: TRẠNG
   *
   * Objective:
   * Update debt payment status. When a customer clears all their debts,
   * automatically remove their `is_restricted` restriction flag.
   *
   * Steps:
   * 1. Update `receivable_debts` matching `debt_id = debtId` with `dto`.
   * 2. If `dto.status === 'PAID'`:
   *    - Check if customer has any remaining `UNPAID` debts in `receivable_debts`.
   *    - If count === 0:
   *      - Update `customers` table setting `is_restricted = false`.
   * 3. Return updated debt record.
   */
  async update(debtId: string, dto: UpdateDebtDto): Promise<any> {
    throw new NotImplementedException('TODO [DEBT-04]: Implement update debt');
  }
}
