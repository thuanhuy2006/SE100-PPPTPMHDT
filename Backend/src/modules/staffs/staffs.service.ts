import { Injectable, NotFoundException } from '@nestjs/common';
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
      let q = client.from('staffs').select('*');
      if (branchId) q = q.eq('branch_id', branchId);
      const { data, error } = await q;
      if (!error && data && data.length > 0) return data;
    } catch {}
    return branchId ? SEED_STAFFS.filter((s) => s.branch_id === branchId) : SEED_STAFFS;
  }

  async findOne(staffId: string): Promise<any> {
    try {
      const client = this.supabaseService.getClient();
      const { data, error } = await client
        .from('staffs')
        .select('*')
        .eq('staff_id', staffId)
        .single();
      if (!error && data) return data;
    } catch {}
    const found = SEED_STAFFS.find((s) => s.staff_id === staffId);
    if (!found) throw new NotFoundException('Staff not found');
    return found;
  }

  async create(dto: CreateStaffDto): Promise<any> {
    const newStaff = {
      staff_id: `staff-${Date.now()}`,
      full_name: dto.full_name,
      role: dto.role,
      branch_id: dto.branch_id,
      email: dto.email,
      phone: dto.phone,
    };
    try {
      const client = this.supabaseService.getClient();
      await client.from('staffs').insert([newStaff]);
    } catch {}
    return newStaff;
  }

  async update(staffId: string, dto: UpdateStaffDto): Promise<any> {
    try {
      const client = this.supabaseService.getClient();
      await client.from('staffs').update(dto).eq('staff_id', staffId);
    } catch {}
    return { staff_id: staffId, ...dto };
  }
}
