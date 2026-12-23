import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { pgrstQuote } from '../../core/supabase/postgrest-filter';
import { CreateSurchargePolicyDto } from './dto/create-surcharge-policy.dto';
import { UpdateSurchargePolicyDto } from './dto/update-surcharge-policy.dto';
import { SurchargePolicy } from '@shared/types';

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
   * [POLICY-02] Get policy map for quick calculation lookup
   * If branch-specific policy exists, it overrides the global policy
   */
  async getActivePolicyMap(branchId?: string): Promise<Record<string, number>> {
    const policies = await this.findAll(branchId);
    const map: Record<string, number> = {};

    // First assign global policies (branch_id is null)
    for (const policy of policies) {
      if (!policy.branch_id) {
        map[policy.policy_code] = Number(policy.amount);
      }
    }
    // Then override with branch-specific policies
    if (branchId) {
      for (const policy of policies) {
        if (policy.branch_id === branchId) {
          map[policy.policy_code] = Number(policy.amount);
        }
      }
    }

    return map;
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
   */
  async create(dto: CreateSurchargePolicyDto): Promise<SurchargePolicy> {
    const client = this.supabaseService.getClient();
    const { data, error } = await client
      .from('surcharge_policies')
      .insert([
        {
          policy_code: dto.policy_code.trim().toUpperCase(),
          policy_name: dto.policy_name.trim(),
          charge_type: dto.charge_type || 'FIXED_AMOUNT',
          amount: dto.amount,
          branch_id: dto.branch_id || null,
          is_active: dto.is_active !== undefined ? dto.is_active : true,
          description: dto.description || null,
        },
      ])
      .select()
      .single();

    if (error) {
      throw new BadRequestException(`Không thể tạo chính sách phụ phí: ${error.message}`);
    }
    return data as SurchargePolicy;
  }

  /**
   * [POLICY-05] Update existing surcharge policy
   */
  async update(id: string, dto: UpdateSurchargePolicyDto): Promise<SurchargePolicy> {
    await this.findOne(id);

    const updatePayload: Record<string, any> = {};
    if (dto.policy_code !== undefined) updatePayload.policy_code = dto.policy_code.trim().toUpperCase();
    if (dto.policy_name !== undefined) updatePayload.policy_name = dto.policy_name.trim();
    if (dto.charge_type !== undefined) updatePayload.charge_type = dto.charge_type;
    if (dto.amount !== undefined) updatePayload.amount = dto.amount;
    if (dto.branch_id !== undefined) updatePayload.branch_id = dto.branch_id;
    if (dto.is_active !== undefined) updatePayload.is_active = dto.is_active;
    if (dto.description !== undefined) updatePayload.description = dto.description;

    const client = this.supabaseService.getClient();
    const { data, error } = await client
      .from('surcharge_policies')
      .update(updatePayload)
      .eq('policy_id', id)
      .select()
      .single();

    if (error) {
      throw new BadRequestException(`Không thể cập nhật chính sách phụ phí: ${error.message}`);
    }
    return data as SurchargePolicy;
  }

  /**
   * [POLICY-06] Deactivate surcharge policy
   */
  async remove(id: string): Promise<{ success: boolean; message: string }> {
    await this.findOne(id);
    const client = this.supabaseService.getClient();
    const { error } = await client
      .from('surcharge_policies')
      .update({ is_active: false })
      .eq('policy_id', id);

    if (error) {
      throw new BadRequestException(`Không thể vô hiệu hóa chính sách phụ phí: ${error.message}`);
    }
    return { success: true, message: `Đã vô hiệu hóa chính sách phụ phí ${id}` };
  }
}

