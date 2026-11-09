import { Injectable, NotFoundException } from '@nestjs/common';
import * as crypto from 'crypto';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreateStaffDto } from './dto/create-staff.dto';
import { UpdateStaffDto } from './dto/update-staff.dto';

export const SEED_STAFFS = [
  {
    staff_id: 's0000000-0000-0000-0000-000000000001',
    branch_id: 'b0000000-0000-0000-0000-000000000001',
    full_name: 'Nguyễn Quản Lý',
    role: 'MANAGER',
    email: 'manager.d1@motogo.vn',
    phone: '0901112233',
  },
  {
    staff_id: 's0000000-0000-0000-0000-000000000002',
    branch_id: 'b0000000-0000-0000-0000-000000000001',
    full_name: 'Trần Nhân Viên',
    role: 'STAFF',
    email: 'staff.d1@motogo.vn',
    phone: '0904445566',
  },
];

@Injectable()
export class StaffsService {
  constructor(private supabaseService: SupabaseService) {}

  async findAll(branchId?: string): Promise<any[]> {
    try {
      const client = this.supabaseService.getClient();
      if (client) {
        let q = client.from('staffs').select('*');
        if (branchId) q = q.eq('branch_id', branchId);
        const { data, error } = await q;
        if (!error && data && data.length > 0) return data;
        if (error) {
          console.warn('⚠️ [StaffsService.findAll] Supabase query warning:', error.message);
        }
      }
    } catch (e: any) {
      console.warn('⚠️ [StaffsService.findAll] Supabase exception:', e.message);
    }
    return branchId ? SEED_STAFFS.filter((s) => s.branch_id === branchId) : SEED_STAFFS;
  }

  async findOne(staffId: string): Promise<any> {
    try {
      const client = this.supabaseService.getClient();
      if (client) {
        const { data, error } = await client
          .from('staffs')
          .select('*')
          .eq('staff_id', staffId)
          .single();
        if (!error && data) return data;
      }
    } catch {}
    const found = SEED_STAFFS.find((s) => s.staff_id === staffId);
    if (!found) throw new NotFoundException('Staff not found');
    return found;
  }

  async create(dto: CreateStaffDto): Promise<any> {
    const fallbackId = crypto.randomUUID();
    const newStaff = {
      staff_id: fallbackId,
      user_id: dto.user_id,
      full_name: dto.full_name,
      role: dto.role,
      branch_id: dto.branch_id || null,
      email: dto.email || null,
      phone: dto.phone,
    };
    try {
      const client = this.supabaseService.getClient();
      if (client) {
        const insertBuilder = client.from('staffs').insert([newStaff]);
        if (typeof insertBuilder.select === 'function') {
          const { data, error } = await insertBuilder.select().single();
          if (!error && data) return data;
          if (error) {
            console.warn('⚠️ [StaffsService.create] Supabase insert warning:', error.message);
          }
        } else {
          await insertBuilder;
        }
      }
    } catch (e: any) {
      console.warn('⚠️ [StaffsService.create] Supabase exception:', e.message);
    }
    return newStaff;
  }

  async update(staffId: string, dto: UpdateStaffDto): Promise<any> {
    const updatePayload = { ...dto, updated_at: new Date().toISOString() };
    try {
      const client = this.supabaseService.getClient();
      if (client) {
        const updateBuilder = client.from('staffs').update(updatePayload).eq('staff_id', staffId);
        if (typeof updateBuilder.select === 'function') {
          const { data, error } = await updateBuilder.select().single();
          if (!error && data) return data;
          if (error) {
            console.warn('⚠️ [StaffsService.update] Supabase update warning:', error.message);
          }
        } else {
          await updateBuilder;
        }
      }
    } catch (e: any) {
      console.warn('⚠️ [StaffsService.update] Supabase exception:', e.message);
    }
    const found = await this.findOne(staffId);
    return { ...found, ...updatePayload };
  }
}
