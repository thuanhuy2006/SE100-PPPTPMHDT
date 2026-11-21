import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreateStaffDto } from './dto/create-staff.dto';
import { UpdateStaffDto } from './dto/update-staff.dto';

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
        if (error) {
          console.warn('⚠️ [StaffsService.findAll] Supabase query warning:', error.message);
          return [];
        }
        return data || [];
      }
    } catch (e: any) {
      console.warn('⚠️ [StaffsService.findAll] Supabase exception:', e.message);
      return [];
    }
    return [];
  }

  async findOne(staffId: string): Promise<any> {
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new NotFoundException('Staff not found (No client)');
    }
    const { data, error } = await client
      .from('staffs')
      .select('*')
      .eq('staff_id', staffId)
      .single();
    if (error || !data) {
      throw new NotFoundException(`Staff with ID ${staffId} not found in Supabase`);
    }
    return data;
  }

  async create(dto: CreateStaffDto): Promise<any> {
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new BadRequestException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    const payload = {
      user_id: dto.user_id,
      full_name: dto.full_name,
      role: dto.role,
      branch_id: dto.branch_id || null,
      email: dto.email || null,
      phone: dto.phone,
    };

    const { data, error } = await client
      .from('staffs')
      .insert([payload])
      .select()
      .single();

    if (error || !data) {
      throw new BadRequestException(`Không thể tạo hồ sơ nhân viên: ${error?.message || 'Lỗi không xác định'}`);
    }

    return data;
  }

  async update(staffId: string, dto: UpdateStaffDto): Promise<any> {
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new BadRequestException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    const updatePayload = { ...dto, updated_at: new Date().toISOString() };
    const { data, error } = await client
      .from('staffs')
      .update(updatePayload)
      .eq('staff_id', staffId)
      .select()
      .single();

    if (error || !data) {
      throw new BadRequestException(`Không thể cập nhật hồ sơ nhân viên: ${error?.message || 'Lỗi không xác định'}`);
    }

    return data;
  }
}
