import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  InternalServerErrorException,
} from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { throwIfDuplicate } from '../../core/supabase/duplicate-error';
import { CreateStaffDto } from './dto/create-staff.dto';
import { UpdateStaffDto } from './dto/update-staff.dto';
import {
  assertBranchAccess,
  BranchScopedUser,
  resolveScopedBranchId,
} from '../../core/auth/branch-scope.helper';
import { publishChange } from '../../core/realtime/realtime-hub';

@Injectable()
export class StaffsService {
  constructor(private supabaseService: SupabaseService) {}

  async findAll(branchId?: string, callerUser?: BranchScopedUser): Promise<any[]> {
    const scopedBranchId = resolveScopedBranchId(callerUser, branchId);
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new InternalServerErrorException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    let q = client.from('staffs').select('*');
    if (scopedBranchId) q = q.eq('branch_id', scopedBranchId);
    const { data, error } = await q;
    if (error) {
      throw new InternalServerErrorException(
        `Không thể lấy danh sách nhân viên: ${error.message}`,
      );
    }
    return data || [];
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

    const cleanEmail = dto.email.trim().toLowerCase();
    let userId = dto.user_id?.trim();
    let createdAuthUserId: string | null = null;

    if (!userId) {
      if (!dto.password || dto.password.length < 6) {
        throw new BadRequestException(
          'Vui lòng nhập mật khẩu tạm (tối thiểu 6 ký tự) để tạo tài khoản đăng nhập cho nhân viên',
        );
      }

      const { data: authResult, error: authCreateError } = await client.auth.admin.createUser({
        email: cleanEmail,
        password: dto.password,
        email_confirm: true,
        user_metadata: {
          full_name: dto.full_name.trim(),
          phone: dto.phone.trim(),
        },
      });

      if (authCreateError || !authResult?.user) {
        const msg = authCreateError?.message || 'Lỗi không xác định';
        if (/already|registered|exists/i.test(msg)) {
          throw new ConflictException(`Email '${cleanEmail}' đã tồn tại trên hệ thống xác thực`);
        }
        throw new BadRequestException(`Không thể tạo tài khoản đăng nhập nhân viên: ${msg}`);
      }

      userId = authResult.user.id;
      createdAuthUserId = userId;
    }

    const payload = {
      user_id: userId,
      full_name: dto.full_name.trim(),
      role: dto.role,
      branch_id: dto.branch_id || null,
      email: cleanEmail,
      phone: dto.phone.trim(),
    };

    const { data, error } = await client
      .from('staffs')
      .insert([payload])
      .select()
      .single();

    if (error || !data) {
      if (createdAuthUserId) {
        await client.auth.admin.deleteUser(createdAuthUserId).catch(() => undefined);
      }
      throwIfDuplicate(error);
      throw new BadRequestException(
        `Không thể tạo hồ sơ nhân viên: ${error?.message || 'Lỗi không xác định'}`,
      );
    }
    void publishChange(client, [{ table: 'staffs' }]);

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

    const existing = await this.findOne(staffId, callerUser);

    if (callerUser && callerUser.role && ['MANAGER', 'STAFF'].includes(callerUser.role)) {
      // Chỉ ADMIN được đổi vai trò hoặc tài khoản đăng nhập (user_id) của nhân viên,
      // tránh MANAGER tự nâng quyền lên ADMIN hoặc gắn tài khoản khác vào hồ sơ.
      if (dto.role !== undefined || dto.user_id !== undefined) {
        throw new ForbiddenException('Chỉ ADMIN mới được đổi vai trò hoặc tài khoản đăng nhập của nhân viên');
      }
      // MANAGER không được sửa hồ sơ ADMIN hoặc MANAGER khác trong cùng chi nhánh
      const ownStaffId = (callerUser as any).profile?.id;
      if (existing.role !== 'STAFF' && existing.staff_id !== ownStaffId) {
        throw new ForbiddenException('Bạn chỉ được sửa hồ sơ nhân viên (STAFF) trong chi nhánh của mình');
      }
      // Email là tài khoản đăng nhập nên chỉ ADMIN được đổi email của nhân viên khác (giống role và user_id).
      const currentEmail = String(existing.email ?? '').trim().toLowerCase();
      if (
        dto.email !== undefined &&
        dto.email.trim().toLowerCase() !== currentEmail &&
        existing.staff_id !== ownStaffId
      ) {
        throw new ForbiddenException('Chỉ ADMIN mới được đổi email đăng nhập của nhân viên khác');
      }
      assertBranchAccess(callerUser, [existing.branch_id]);
      if (dto.branch_id) {
        assertBranchAccess(callerUser, [dto.branch_id]);
      }
    }

    const updatePayload: Record<string, any> = { ...dto, updated_at: new Date().toISOString() };
    delete updatePayload.password;

    let authEmailUpdated = false;
    const previousEmail = typeof existing.email === 'string' ? existing.email.trim().toLowerCase() : '';
    if (dto.email !== undefined) {
      const nextEmail = dto.email.trim().toLowerCase();
      updatePayload.email = nextEmail;
      if (
        existing.user_id &&
        nextEmail &&
        nextEmail !== previousEmail &&
        typeof client.auth?.admin?.updateUserById === 'function'
      ) {
        const { error: authUpdateErr } = await client.auth.admin.updateUserById(existing.user_id, {
          email: nextEmail,
          email_confirm: true,
        });
        if (authUpdateErr) {
          const msg = authUpdateErr.message || 'Lỗi không xác định';
          if (/already|registered|exists/i.test(msg)) {
            throw new ConflictException(`Email '${nextEmail}' đã tồn tại trên hệ thống xác thực`);
          }
          throw new BadRequestException(`Không thể cập nhật email đăng nhập nhân viên: ${msg}`);
        }
        authEmailUpdated = true;
      }
    }

    const { data, error } = await client
      .from('staffs')
      .update(updatePayload)
      .eq('staff_id', staffId)
      .select()
      .single();

    if (error || !data) {
      if (authEmailUpdated && existing.user_id && previousEmail) {
        await client.auth.admin
          .updateUserById(existing.user_id, { email: previousEmail, email_confirm: true })
          .catch(() => undefined);
      }
      throwIfDuplicate(error);
      throw new BadRequestException(`Không thể cập nhật hồ sơ nhân viên: ${error?.message || 'Lỗi không xác định'}`);
    }
    void publishChange(client, [{ table: 'staffs' }]);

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
    void publishChange(client, [{ table: 'staffs' }]);

    return {
      success: true,
      message: `Nhân viên '${staffId}' đã được chuyển sang trạng thái INACTIVE`,
      staff: data,
    };
  }
}
