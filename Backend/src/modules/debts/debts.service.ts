import { Injectable, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreateDebtDto } from './dto/create-debt.dto';
import { UpdateDebtDto } from './dto/update-debt.dto';
import { ReceivableDebt } from '@shared/types';
import { applyWritePlan } from '../../core/supabase/write-plan';
import {
  assertBranchAccess,
  BranchScopedUser,
  getRestrictedBranchId,
} from '../../core/auth/branch-scope.helper';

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
   * [BE2-22] Cô lập theo chi nhánh cho MANAGER / STAFF (chỉ xem công nợ gắn hợp đồng thuộc chi nhánh mình).
   */
  async findAll(
    filters?: { customerId?: string; status?: string },
    callerUser?: BranchScopedUser,
  ): Promise<ReceivableDebt[]> {
    const restrictedBranchId = getRestrictedBranchId(callerUser);
    const selectCols = restrictedBranchId
      ? '*, agreement:rental_agreements(pickup_branch_id, return_branch_id)'
      : '*';

    let query = this.supabaseService.getClient().from('receivable_debts').select(selectCols);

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

    const rows: any[] = data || [];
    if (!restrictedBranchId) {
      return rows as ReceivableDebt[];
    }

    return rows
      .filter((d) => this.matchesBranch(d.agreement, restrictedBranchId))
      .map(({ agreement: _ag, ...debt }) => debt as ReceivableDebt);
  }

  /**
   * [BE2-09] Customer Ownership Scope
   * Staff (ADMIN/MANAGER/STAFF) được xem mọi khách trong phạm vi chi nhánh.
   * CUSTOMER chỉ được xem nợ của chính mình:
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
   * [BE2-09] + [BE2-22] Debt Summary
   * Tổng số tiền & số lượng công nợ UNPAID (lọc theo chi nhánh với MANAGER / STAFF).
   */
  async getSummary(
    customerId?: string,
    callerUser?: BranchScopedUser,
  ): Promise<{ total_unpaid_amount: number; count: number }> {
    const restrictedBranchId = getRestrictedBranchId(callerUser);
    const selectCols = restrictedBranchId
      ? 'amount, agreement:rental_agreements(pickup_branch_id, return_branch_id)'
      : 'amount';

    let query = this.supabaseService
      .getClient()
      .from('receivable_debts')
      .select(selectCols)
      .eq('status', 'UNPAID');

    if (customerId) {
      query = query.eq('customer_id', customerId);
    }

    const { data, error } = await query;

    if (error) {
      throw new BadRequestException(`Không thể tổng hợp công nợ: ${error.message}`);
    }

    const rows: any[] = restrictedBranchId
      ? (data || []).filter((d: any) => this.matchesBranch(d.agreement, restrictedBranchId))
      : data || [];

    return {
      total_unpaid_amount: rows.reduce((sum, d) => sum + Number(d.amount || 0), 0),
      count: rows.length,
    };
  }

  /**
   * TODO [DEBT-02] Get Debt Detail
   * Assigned to: TRẠNG
   * [BE2-22] Kiểm tra quyền chi nhánh cho MANAGER / STAFF.
   */
  async findOne(debtId: string, callerUser?: BranchScopedUser): Promise<ReceivableDebt> {
    const { data, error } = await this.supabaseService
      .getClient()
      .from('receivable_debts')
      .select('*')
      .eq('debt_id', debtId)
      .single();

    if (error || !data) {
      throw new NotFoundException(`Không tìm thấy công nợ có ID ${debtId}`);
    }

    await this.assertDebtBranchAccess(data as ReceivableDebt, callerUser);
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
   * Hardening (BE2-16, BE2-22):
   * - Kiểm tra chi nhánh nếu MANAGER gắn agreement_id.
   * - Gán due_date mặc định (+7 ngày theo giờ Việt Nam) nếu không truyền.
   * - Ghi công nợ UNPAID và bật customers.is_restricted = true trong cùng một applyWritePlan.
   */
  async create(dto: CreateDebtDto, callerUser?: BranchScopedUser): Promise<ReceivableDebt> {
    const restrictedBranchId = getRestrictedBranchId(callerUser);
    if (restrictedBranchId && dto.agreement_id) {
      await this.assertAgreementBranchAccess(dto.agreement_id, callerUser);
    }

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
   * TODO [DEBT-04] Update Debt Info (BE2-22: chặn đặt PAID trực tiếp không qua thanh toán)
   * Assigned to: TRẠNG
   *
   * Hardening (BE2-22):
   * - Trạng thái PAID CHỈ được ghi qua luồng thanh toán (`POST /payments` loại `DEBT_PAYMENT`).
   * - MANAGER chỉ được sửa công nợ thuộc chi nhánh mình.
   * - Nếu chuyển CANCELLED, kiểm tra lại công nợ UNPAID (lỗi đọc DB -> dừng lại, không mở khóa nhầm).
   */
  async update(
    debtId: string,
    dto: UpdateDebtDto,
    callerUser?: BranchScopedUser,
  ): Promise<ReceivableDebt> {
    const existingDebt = await this.findOne(debtId, callerUser);

    if (dto.status === 'PAID') {
      throw new BadRequestException(
        'Không thể đặt công nợ thành PAID trực tiếp; vui lòng ghi nhận thanh toán qua POST /payments (DEBT_PAYMENT)',
      );
    }
    if (existingDebt.status === 'PAID') {
      throw new BadRequestException('Không thể chỉnh sửa khoản công nợ đã thanh toán');
    }
    if (dto.agreement_id && getRestrictedBranchId(callerUser)) {
      await this.assertAgreementBranchAccess(dto.agreement_id, callerUser);
    }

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

    if (dto.status === 'CANCELLED') {
      await this.releaseRestrictionIfCleared(existingDebt.customer_id);
    }

    return updatedDebt as ReceivableDebt;
  }

  /**
   * [BE2-09] + [BE2-22] Cancel (soft delete) Debt
   * Không xóa cứng bản ghi: chuyển status = 'CANCELLED', sau đó tự mở khóa
   * tài khoản nếu khách không còn nợ UNPAID. MANAGER chỉ hủy được nợ của chi nhánh mình.
   */
  async cancel(debtId: string, callerUser?: BranchScopedUser): Promise<ReceivableDebt> {
    const existingDebt = await this.findOne(debtId, callerUser);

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

  private matchesBranch(
    agreement: { pickup_branch_id?: string | null; return_branch_id?: string | null } | null | undefined,
    branchId: string,
  ): boolean {
    if (!agreement) return false;
    return agreement.pickup_branch_id === branchId || agreement.return_branch_id === branchId;
  }

  private async assertDebtBranchAccess(
    debt: ReceivableDebt,
    callerUser?: BranchScopedUser,
  ): Promise<void> {
    const restrictedBranchId = getRestrictedBranchId(callerUser);
    if (!restrictedBranchId) return;

    if (!debt.agreement_id) {
      throw new ForbiddenException('Bạn không có quyền truy cập công nợ không thuộc chi nhánh mình phụ trách');
    }
    await this.assertAgreementBranchAccess(debt.agreement_id, callerUser);
  }

  private async assertAgreementBranchAccess(
    agreementId: string,
    callerUser?: BranchScopedUser,
  ): Promise<void> {
    const { data: agreement, error } = await this.supabaseService
      .getClient()
      .from('rental_agreements')
      .select('agreement_id, pickup_branch_id, return_branch_id')
      .eq('agreement_id', agreementId)
      .single();

    if (error || !agreement) {
      throw new NotFoundException(`Không tìm thấy hợp đồng '${agreementId}' gắn với công nợ`);
    }

    assertBranchAccess(
      callerUser,
      [agreement.pickup_branch_id, agreement.return_branch_id],
      'Bạn không có quyền thao tác công nợ của chi nhánh khác',
    );
  }

  /**
   * [BE2-22] Gỡ cờ is_restricted khi khách không còn khoản nợ UNPAID nào.
   * Lỗi đọc công nợ phải ném lỗi và dừng lại (không coi là hết nợ để mở khóa nhầm).
   */
  private async releaseRestrictionIfCleared(customerId: string): Promise<void> {
    const { count, error } = await this.supabaseService
      .getClient()
      .from('receivable_debts')
      .select('debt_id', { count: 'exact', head: true })
      .eq('customer_id', customerId)
      .eq('status', 'UNPAID');

    if (error || count === null || count === undefined) {
      throw new BadRequestException(
        `Không thể kiểm tra công nợ còn lại của khách hàng: ${error?.message || 'Lỗi đọc số lượng công nợ'}`,
      );
    }

    if (count === 0) {
      const { error: unlockError } = await this.supabaseService
        .getClient()
        .from('customers')
        .update({ is_restricted: false, updated_at: new Date().toISOString() })
        .eq('customer_id', customerId);

      if (unlockError) {
        throw new BadRequestException(
          `Không thể cập nhật trạng thái mở khóa khách hàng: ${unlockError.message}`,
        );
      }
    }
  }
}
