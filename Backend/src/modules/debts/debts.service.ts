import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreateDebtDto } from './dto/create-debt.dto';
import { UpdateDebtDto } from './dto/update-debt.dto';
import { ReceivableDebt } from '@shared/types';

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
  async findAll(filters?: { customerId?: string; status?: string }): Promise<ReceivableDebt[]> {
    let query = this.supabaseService.getClient().from('receivable_debts').select('*');

    if (filters?.customerId) {
      query = query.eq('customer_id', filters.customerId);
    }
    if (filters?.status) {
      query = query.eq('status', filters.status);
    }

    const { data, error } = await query.order('created_at', { ascending: false });

    if (error) {
      throw new BadRequestException(`Failed to retrieve debts: ${error.message}`);
    }

    return (data || []) as ReceivableDebt[];
  }

  async getSummary(): Promise<{ total_unpaid_amount: number; count: number }> {
    const { data, error } = await this.supabaseService
      .getClient()
      .from('receivable_debts')
      .select('amount')
      .in('status', ['UNPAID', 'OVERDUE']);

    if (error) {
      throw new BadRequestException(`Failed to summarize debts: ${error.message}`);
    }

    const rows = data || [];
    const total_unpaid_amount = rows.reduce((sum: number, row: any) => sum + Number(row.amount || 0), 0);
    return {
      total_unpaid_amount,
      count: rows.length,
    };
  }

  /**
   * TODO [DEBT-02] Get Debt Detail
   * Assigned to: TRẠNG
   */
  async findOne(debtId: string): Promise<ReceivableDebt> {
    const { data, error } = await this.supabaseService
      .getClient()
      .from('receivable_debts')
      .select('*')
      .eq('debt_id', debtId)
      .single();

    if (error || !data) {
      throw new NotFoundException(`Debt with ID ${debtId} not found`);
    }

    return data as ReceivableDebt;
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
  async create(dto: CreateDebtDto): Promise<ReceivableDebt> {
    const { data, error } = await this.supabaseService
      .getClient()
      .from('receivable_debts')
      .insert({
        customer_id: dto.customer_id,
        agreement_id: dto.agreement_id || null,
        item_id: dto.item_id || null,
        debt_type: dto.debt_type,
        amount: dto.amount,
        due_date: dto.due_date || null,
        description: dto.description || null,
        evidence_url: dto.evidence_url || null,
        status: 'UNPAID',
      })
      .select()
      .single();

    if (error) {
      throw new BadRequestException(`Failed to create debt: ${error.message}`);
    }

    return data as ReceivableDebt;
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
  async update(debtId: string, dto: UpdateDebtDto): Promise<ReceivableDebt> {
    const existingDebt = await this.findOne(debtId);

    const updatePayload: Record<string, any> = {};
    if (dto.customer_id !== undefined) updatePayload.customer_id = dto.customer_id;
    if (dto.agreement_id !== undefined) updatePayload.agreement_id = dto.agreement_id;
    if (dto.item_id !== undefined) updatePayload.item_id = dto.item_id;
    if (dto.debt_type !== undefined) updatePayload.debt_type = dto.debt_type;
    if (dto.amount !== undefined) updatePayload.amount = dto.amount;
    if (dto.due_date !== undefined) updatePayload.due_date = dto.due_date;
    if (dto.description !== undefined) updatePayload.description = dto.description;
    if (dto.evidence_url !== undefined) updatePayload.evidence_url = dto.evidence_url;
    if (dto.status !== undefined) updatePayload.status = dto.status;
    updatePayload.updated_at = new Date().toISOString();

    const { data: updatedDebt, error } = await this.supabaseService
      .getClient()
      .from('receivable_debts')
      .update(updatePayload)
      .eq('debt_id', debtId)
      .select()
      .single();

    if (error) {
      throw new BadRequestException(`Failed to update debt: ${error.message}`);
    }

    // Release customer restriction if all debts are settled
    if (dto.status === 'PAID') {
      const customerId = existingDebt.customer_id;
      const { count, error: countError } = await this.supabaseService
        .getClient()
        .from('receivable_debts')
        .select('debt_id', { count: 'exact', head: true })
        .eq('customer_id', customerId)
        .eq('status', 'UNPAID');

      if (!countError && count === 0) {
        await this.supabaseService
          .getClient()
          .from('customers')
          .update({ is_restricted: false, updated_at: new Date().toISOString() })
          .eq('customer_id', customerId);
      }
    }

    return updatedDebt as ReceivableDebt;
  }
}
