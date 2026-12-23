import { Injectable, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreateDebtDto } from './dto/create-debt.dto';
import { UpdateDebtDto } from './dto/update-debt.dto';
import { ReceivableDebt } from '@shared/types';
import { applyWritePlan } from '../../core/supabase/write-plan';

const DEFAULT_DEBT_DUE_DAYS = 7;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

function computeDefaultDueDate(baseDate = new Date(), days = DEFAULT_DEBT_DUE_DAYS): string {
  return new Date(baseDate.getTime() + VN_OFFSET_MS + days * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}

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
      throw new BadRequestException(`Không thể lấy danh sách công nợ: ${error.message}`);
    }

    return (data || []) as ReceivableDebt[];
  }

  /**
   * [BE2-09] Customer Ownership Scope
   * Staff (ADMIN/MANAGER/STAFF) được xem mọi khách. CUSTOMER chỉ được xem nợ của chính mình:
   * - Không truyền customerId -> tự gán customerId của chính khách.
   * - Truyền customerId của người khác -> 403.
   */
  resolveCustomerScope(
    user: { role?: string; profile?: { id?: string } },
    requestedCustomerId?: string,
  ): string | undefined {
    if (user?.role !== 'CUSTOMER') {
      return requestedCustomerId;
    }

    const ownCustomerId = user.profile?.id;
    if (!ownCustomerId || (requestedCustomerId && requestedCustomerId !== ownCustomerId)) {
      throw new ForbiddenException('Bạn chỉ được xem công nợ của chính mình');
    }
    return ownCustomerId;
  }

  /**
   * [BE2-09] Debt Summary
   * Tổng số tiền & số lượng công nợ UNPAID (dùng cho Admin dashboard).
   */
  async getSummary(customerId?: string): Promise<{ total_unpaid_amount: number; count: number }> {
    let query = this.supabaseService
      .getClient()
      .from('receivable_debts')
      .select('amount')
      .eq('status', 'UNPAID');

    if (customerId) {
      query = query.eq('customer_id', customerId);
    }

    const { data, error } = await query;

    if (error) {
      throw new BadRequestException(`Không thể tổng hợp công nợ: ${error.message}`);
    }

    const rows = data || [];
    return {
      total_unpaid_amount: rows.reduce((sum, d) => sum + Number(d.amount || 0), 0),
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
      throw new NotFoundException(`Không tìm thấy công nợ có ID ${debtId}`);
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
   * Hardening (BE2-16):
   * - Gán due_date mặc định (+7 ngày theo giờ Việt Nam) nếu không truyền.
   * - Ghi công nợ UNPAID và bật customers.is_restricted = true trong cùng một applyWritePlan.
   *
   * Steps:
   * 1. Insert `dto` into `receivable_debts` table with `status = 'UNPAID'`.
   * 2. Set `customers.is_restricted = true` for `dto.customer_id`.
   * 3. Return created debt record.
   */
  async create(dto: CreateDebtDto): Promise<ReceivableDebt> {
    const now = new Date();
    const dueDate = dto.due_date || computeDefaultDueDate(now);
    const debtValues = {
      customer_id: dto.customer_id,
      agreement_id: dto.agreement_id || null,
      item_id: dto.item_id || null,
      debt_type: dto.debt_type,
      amount: dto.amount,
      due_date: dueDate,
      description: dto.description || null,
      evidence_url: dto.evidence_url || null,
      status: 'UNPAID',
    };

    const [created] = await applyWritePlan(this.supabaseService.getClient(), [
      {
        op: 'insert',
        table: 'receivable_debts',
        values: debtValues,
      },
      {
        op: 'update',
        table: 'customers',
        match: { customer_id: dto.customer_id },
        values: { is_restricted: true, updated_at: now.toISOString() },
      },
    ]);

    return (created || debtValues) as ReceivableDebt;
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
      throw new BadRequestException(`Không thể cập nhật công nợ: ${error.message}`);
    }

    // Release customer restriction if all debts are settled
    if (dto.status === 'PAID') {
      await this.releaseRestrictionIfCleared(existingDebt.customer_id);
    }

    return updatedDebt as ReceivableDebt;
  }

  /**
   * [BE2-09] Cancel (soft delete) Debt
   * Không xóa cứng bản ghi: chuyển status = 'CANCELLED', sau đó tự mở khóa
   * tài khoản nếu khách không còn nợ UNPAID.
   */
  async cancel(debtId: string): Promise<ReceivableDebt> {
    const existingDebt = await this.findOne(debtId);

    if (existingDebt.status === 'PAID') {
      throw new BadRequestException('Không thể hủy khoản nợ đã thanh toán');
    }

    const { data, error } = await this.supabaseService
      .getClient()
      .from('receivable_debts')
      .update({ status: 'CANCELLED', updated_at: new Date().toISOString() })
      .eq('debt_id', debtId)
      .select()
      .single();

    if (error) {
      throw new BadRequestException(`Không thể hủy công nợ: ${error.message}`);
    }

    await this.releaseRestrictionIfCleared(existingDebt.customer_id);

    return data as ReceivableDebt;
  }

  /**
   * Gỡ cờ is_restricted khi khách không còn khoản nợ UNPAID nào.
   */
  private async releaseRestrictionIfCleared(customerId: string): Promise<void> {
    const { count, error } = await this.supabaseService
      .getClient()
      .from('receivable_debts')
      .select('debt_id', { count: 'exact', head: true })
      .eq('customer_id', customerId)
      .eq('status', 'UNPAID');

    if (!error && count === 0) {
      await this.supabaseService
        .getClient()
        .from('customers')
        .update({ is_restricted: false, updated_at: new Date().toISOString() })
        .eq('customer_id', customerId);
    }
  }
}
