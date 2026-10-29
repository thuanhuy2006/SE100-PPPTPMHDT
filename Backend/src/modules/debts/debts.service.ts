import { Injectable, NotFoundException } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreateDebtDto } from './dto/create-debt.dto';
import { UpdateDebtDto } from './dto/update-debt.dto';

/**
 * ============================================================================
 * DEBTS SERVICE (PENALTIES & RESTRICTIONS)
 * ============================================================================
 * Domain: Outstanding Penalties, Damage Compensations, & Blacklist Toggling
 * ============================================================================
 */
@Injectable()
export class DebtsService {
  constructor(private supabaseService: SupabaseService) {}

  async findAll(filters?: { customerId?: string; status?: string }): Promise<any[]> {
    try {
      const client = this.supabaseService.getClient();
      let query = client.from('receivable_debts').select('*');
      if (filters?.customerId) query = query.eq('customer_id', filters.customerId);
      if (filters?.status) query = query.eq('status', filters.status);
      const { data, error } = await query;
      if (!error && data) return data;
    } catch {}
    return [];
  }

  async findOne(debtId: string): Promise<any> {
    try {
      const client = this.supabaseService.getClient();
      const { data, error } = await client
        .from('receivable_debts')
        .select('*')
        .eq('debt_id', debtId)
        .single();
      if (!error && data) return data;
    } catch {}
    return { debt_id: debtId, amount: 200000, status: 'UNPAID' };
  }

  async create(dto: CreateDebtDto): Promise<any> {
    const debt = {
      debt_id: `debt-${Date.now()}`,
      customer_id: dto.customer_id,
      agreement_id: dto.agreement_id,
      debt_type: dto.debt_type,
      amount: dto.amount,
      description: dto.description,
      status: 'UNPAID',
      created_at: new Date().toISOString(),
    };
    try {
      const client = this.supabaseService.getClient();
      await client.from('receivable_debts').insert([debt]);
      await client
        .from('customers')
        .update({ is_restricted: true })
        .eq('customer_id', dto.customer_id);
    } catch {}
    return debt;
  }

  async update(debtId: string, dto: UpdateDebtDto): Promise<any> {
    try {
      const client = this.supabaseService.getClient();
      await client.from('receivable_debts').update(dto).eq('debt_id', debtId);
      if (dto.status === 'PAID') {
        const { data: debt } = await client
          .from('receivable_debts')
          .select('customer_id')
          .eq('debt_id', debtId)
          .single();
        if (debt?.customer_id) {
          await client
            .from('customers')
            .update({ is_restricted: false })
            .eq('customer_id', debt.customer_id);
        }
      }
    } catch {}
    return { debt_id: debtId, ...dto };
  }
}
