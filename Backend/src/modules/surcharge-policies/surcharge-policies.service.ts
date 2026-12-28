import { randomUUID } from 'crypto';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { getRestrictedBranchId } from '../../core/auth/branch-scope.helper';
import { pgrstQuote } from '../../core/supabase/postgrest-filter';
import { applyWritePlan } from '../../core/supabase/write-plan';
import { AuditActor, auditLogOp } from '../audit-logs/audit-log.op';
import { CreateSurchargePolicyDto } from './dto/create-surcharge-policy.dto';
import { UpdateSurchargePolicyDto } from './dto/update-surcharge-policy.dto';
import { SurchargePolicy } from '@shared/types';

/** Các trường của biểu phí được ghi vào nhật ký. */
const snapshot = (policy: Partial<SurchargePolicy>): Record<string, unknown> => ({
  policy_code: policy.policy_code,
  policy_name: policy.policy_name,
  category: policy.category,
  charge_type: policy.charge_type,
  amount: Number(policy.amount),
  branch_id: policy.branch_id ?? null,
  is_active: policy.is_active,
  description: policy.description ?? null,
});

/**
 * ============================================================================
 * SURCHARGE POLICIES SERVICE
 * ============================================================================
 * Domain: Branch and Global Surcharge Rates and Penalty Regulations
 * Managed by: Admin & Manager
 * ============================================================================
 */
@Injectable()
export class SurchargePoliciesService {
  constructor(private readonly supabaseService: SupabaseService) { }

  /**
   * [POLICY-01] Get all surcharge policies, optionally filtered by branch
   * [BE2-09] includeInactive = true để Admin xem & bật lại chính sách đã vô hiệu hóa.
   */
  async findAll(branchId?: string, includeInactive = false): Promise<SurchargePolicy[]> {
    const client = this.supabaseService.getClient();
    let query = client.from('surcharge_policies').select('*');

    if (!includeInactive) {
      query = query.eq('is_active', true);
    }

    if (branchId) {
      query = query.or(`branch_id.is.null,branch_id.eq.${pgrstQuote(branchId)}`);
    }

    const { data, error } = await query.order('policy_code', { ascending: true });
    if (error) {
      throw new BadRequestException(`Không thể lấy danh sách chính sách phụ phí: ${error.message}`);
    }
    return (data || []) as SurchargePolicy[];
  }

  /**
   * [NV-01] Biểu phí đang áp dụng tại một trạm: mỗi mã một dòng, giá riêng của trạm thắng giá chung.
   * Không đọc được thì báo lỗi, không dùng giá ghi cứng.
   */
  async getEffectivePolicies(branchId: string): Promise<SurchargePolicy[]> {
    const byCode = new Map<string, SurchargePolicy>();
    for (const policy of await this.findAll(branchId)) {
      if (!byCode.has(policy.policy_code) || policy.branch_id === branchId) {
        byCode.set(policy.policy_code, policy);
      }
    }
    return [...byCode.values()];
  }

  /**
   * [POLICY-03] Get policy by ID
   */
  async findOne(id: string): Promise<SurchargePolicy> {
    const client = this.supabaseService.getClient();
    const { data, error } = await client
      .from('surcharge_policies')
      .select('*')
      .eq('policy_id', id)
      .single();

    if (error || !data) {
      throw new NotFoundException(`Không tìm thấy chính sách phụ phí có ID ${id}`);
    }
    return data as SurchargePolicy;
  }

  /**
   * [POLICY-04] Create new surcharge policy (Admin only)
   * [NV-06] Biểu phí và dòng nhật ký được ghi trong cùng một transaction.
   */
  async create(dto: CreateSurchargePolicyDto, user?: AuditActor): Promise<SurchargePolicy> {
    // Sinh ID trước để nhật ký trỏ đúng dòng vừa tạo
    const values = {
      policy_id: randomUUID(),
      policy_code: dto.policy_code.trim().toUpperCase(),
      policy_name: dto.policy_name.trim(),
      category: dto.category || 'DAMAGE',
      charge_type: dto.charge_type || 'FIXED_AMOUNT',
      amount: dto.amount,
      branch_id: dto.branch_id || null,
      is_active: dto.is_active !== undefined ? dto.is_active : true,
      description: dto.description || null,
    };
    const [created] = await applyWritePlan(this.supabaseService.getClient(), [
      { op: 'insert', table: 'surcharge_policies', values },
      auditLogOp({
        user,
        action: 'CREATE_SURCHARGE_POLICY',
        entityType: 'SURCHARGE_POLICY',
        entityId: values.policy_id,
        branchId: values.branch_id,
        after: snapshot(values),
      }),
    ]).catch((err: Error) => this.rethrowDuplicateCode(err, values.policy_code));
    return created as SurchargePolicy;
  }

  /**
   * [POLICY-05] Update existing surcharge policy
   */
  async update(id: string, dto: UpdateSurchargePolicyDto, user?: AuditActor): Promise<SurchargePolicy> {
    const current = await this.findOne(id);
    const restrictedBranchId = getRestrictedBranchId(user);
    if (restrictedBranchId) {
      if (!current.branch_id || current.branch_id !== restrictedBranchId) {
        throw new ForbiddenException(
          'Quản lý chỉ được sửa biểu phí riêng của chi nhánh mình, không sửa biểu phí chung hoặc của chi nhánh khác',
        );
      }
      if (dto.branch_id !== undefined && dto.branch_id !== restrictedBranchId) {
        throw new ForbiddenException('Quản lý không được thay đổi chi nhánh áp dụng của biểu phí');
      }
    }

    const next: Partial<SurchargePolicy> = {};
    if (dto.policy_code !== undefined) next.policy_code = dto.policy_code.trim().toUpperCase();
    if (dto.policy_name !== undefined) next.policy_name = dto.policy_name.trim();
    if (dto.category !== undefined) next.category = dto.category;
    if (dto.charge_type !== undefined) next.charge_type = dto.charge_type;
    if (dto.amount !== undefined) next.amount = dto.amount;
    if (dto.branch_id !== undefined) next.branch_id = dto.branch_id;
    if (dto.is_active !== undefined) next.is_active = dto.is_active;
    if (dto.description !== undefined) next.description = dto.description;

    const before = snapshot(current);
    const changed = Object.fromEntries(
      Object.entries(next).filter(([key, value]) => (value ?? null) !== before[key]),
    );
    if (Object.keys(changed).length === 0) return current;

    const action = changed.is_active === false ? 'DISABLE_SURCHARGE_POLICY' : 'UPDATE_SURCHARGE_POLICY';
    await this.writeWithAudit(current, changed, action, user);
    return this.findOne(id);
  }

  /**
   * [POLICY-06] Deactivate surcharge policy
   */
  async remove(id: string, user?: AuditActor): Promise<{ success: boolean; message: string }> {
    const current = await this.findOne(id);
    if (current.is_active) {
      await this.writeWithAudit(current, { is_active: false }, 'DISABLE_SURCHARGE_POLICY', user);
    }
    return { success: true, message: `Đã vô hiệu hóa chính sách phụ phí ${id}` };
  }

  private async writeWithAudit(
    current: SurchargePolicy,
    changed: Record<string, any>,
    action: 'UPDATE_SURCHARGE_POLICY' | 'DISABLE_SURCHARGE_POLICY',
    user?: AuditActor,
  ): Promise<void> {
    const before = snapshot(current);
    await applyWritePlan(this.supabaseService.getClient(), [
      {
        op: 'update',
        table: 'surcharge_policies',
        label: 'cập nhật biểu phí',
        // Hai lần lưu chạy cùng lúc thì lần sau báo 409, nên giá trị trước trong nhật ký luôn đúng.
        // Cột numeric(12,2) so theo chuỗi
        match: { policy_id: current.policy_id, amount: Number(current.amount).toFixed(2) },
        min_rows: 1,
        values: changed,
      },
      auditLogOp({
        user,
        action,
        entityType: 'SURCHARGE_POLICY',
        entityId: current.policy_id,
        branchId: current.branch_id,
        before,
        after: { ...before, ...changed },
      }),
    ]).catch((err: Error) => this.rethrowDuplicateCode(err, changed.policy_code || current.policy_code));
  }

  private rethrowDuplicateCode(err: Error, policyCode: string): never {
    const msg = err?.message || '';
    if (
      msg.includes('uq_surcharge_policies_code_branch') ||
      msg.includes('surcharge_policies_policy_code_key') ||
      msg.includes('duplicate key value violates unique constraint')
    ) {
      throw new ConflictException(`Mã biểu phí '${policyCode}' đã tồn tại cho phạm vi áp dụng này`);
    }
    throw err;
  }
}
