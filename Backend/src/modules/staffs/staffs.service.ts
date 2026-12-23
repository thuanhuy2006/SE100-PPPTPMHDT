import { Injectable, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreateStaffDto } from './dto/create-staff.dto';
import { UpdateStaffDto } from './dto/update-staff.dto';
import {
  assertBranchAccess,
  BranchScopedUser,
  resolveScopedBranchId,
} from '../../core/auth/branch-scope.helper';

@Injectable()
export class StaffsService {
  constructor(private supabaseService: SupabaseService) {}

  async findAll(branchId?: string, callerUser?: BranchScopedUser): Promise<any[]> {
    const scopedBranchId = resolveScopedBranchId(callerUser, branchId);
    try {
      const client = this.supabaseService.getClient();
      if (client) {
        let q = client.from('staffs').select('*');
        if (scopedBranchId) q = q.eq('branch_id', scopedBranchId);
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

  async findOne(staffId: string, callerUser?: BranchScopedUser): Promise<any> {
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new NotFoundException('Không tìm thấy nhân viên (không có kết nối)');
    }
    const { data, error } = await client
      .from('staffs')
      .select('*')
      .eq('staff_id', staffId)
      .single();
    if (error || !data) {
      throw new NotFoundException(`Không tìm thấy nhân viên có ID ${staffId} trên Supabase`);
    }
    assertBranchAccess(callerUser, [data.branch_id]);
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

  async update(
    staffId: string,
    dto: UpdateStaffDto,
    callerUser?: BranchScopedUser,
  ): Promise<any> {
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new BadRequestException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    if (callerUser && callerUser.role && ['MANAGER', 'STAFF'].includes(callerUser.role)) {
      // Chỉ ADMIN được đổi vai trò hoặc tài khoản đăng nhập (user_id) của nhân viên,
      // tránh MANAGER tự nâng quyền lên ADMIN hoặc gắn tài khoản khác vào hồ sơ.
      if (dto.role !== undefined || dto.user_id !== undefined) {
        throw new ForbiddenException('Chỉ ADMIN mới được đổi vai trò hoặc tài khoản đăng nhập của nhân viên');
      }
      const existing = await this.findOne(staffId, callerUser);
      // MANAGER không được sửa hồ sơ ADMIN hoặc MANAGER khác trong cùng chi nhánh
      const ownStaffId = (callerUser as any).profile?.id;
      if (existing.role !== 'STAFF' && existing.staff_id !== ownStaffId) {
        throw new ForbiddenException('Bạn chỉ được sửa hồ sơ nhân viên (STAFF) trong chi nhánh của mình');
      }
      assertBranchAccess(callerUser, [existing.branch_id]);
      if (dto.branch_id) {
        assertBranchAccess(callerUser, [dto.branch_id]);
      }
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

  async remove(
    staffId: string,
    callerUser?: BranchScopedUser,
  ): Promise<{ success: boolean; message: string; staff?: any }> {
    const existing = await this.findOne(staffId);
    const selfStaffId = callerUser?.profile?.id;
    if (
      (selfStaffId && selfStaffId === staffId) ||
      (callerUser?.id && existing.user_id && callerUser.id === existing.user_id)
    ) {
      throw new BadRequestException('Không thể tự khóa hoặc xóa tài khoản của chính mình');
    }

    const client = this.supabaseService.getClient();
    const { data, error } = await client
      .from('staffs')
      .update({ status: 'INACTIVE', updated_at: new Date().toISOString() })
      .eq('staff_id', staffId)
      .select()
      .single();

    if (error || !data) {
      throw new BadRequestException(`Không thể vô hiệu hóa nhân viên: ${error?.message || 'Lỗi không xác định'}`);
    }

    return {
      success: true,
      message: `Nhân viên '${staffId}' đã được chuyển sang trạng thái INACTIVE`,
      staff: data,
    };
  }
}
