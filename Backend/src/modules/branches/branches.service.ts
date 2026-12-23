import { Injectable, NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { pgrstQuote } from '../../core/supabase/postgrest-filter';
import { CreateBranchDto } from './dto/create-branch.dto';
import { UpdateBranchDto } from './dto/update-branch.dto';

@Injectable()
export class BranchesService {
  constructor(private supabaseService: SupabaseService) {}

  async findAll(includeInactive = false): Promise<any[]> {
    try {
      const client = this.supabaseService.getClient();
      if (!client) return [];

      let query = client.from('branches').select('*');

      if (!includeInactive) {
        query = query.eq('status', 'ACTIVE');
      }

      const { data, error } = await query.order('branch_name', { ascending: true });
      if (error) {
        console.warn('⚠️ [BranchesService.findAll] Supabase query warning:', error.message);
        return [];
      }
      return data || [];
    } catch (e: any) {
      console.warn('⚠️ [BranchesService.findAll] Supabase exception:', e.message);
      return [];
    }
  }

  async findOne(branchId: string): Promise<any> {
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new NotFoundException(`Không tìm thấy chi nhánh có ID ${branchId}`);
    }

    const { data, error } = await client
      .from('branches')
      .select('*')
      .eq('branch_id', branchId)
      .single();

    if (error || !data) {
      throw new NotFoundException(`Không tìm thấy chi nhánh có ID ${branchId} trên Supabase`);
    }

    return data;
  }

  async create(dto: CreateBranchDto): Promise<any> {
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new BadRequestException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    const payload = {
      branch_name: dto.branch_name,
      address: dto.address,
      phone: dto.phone,
      max_capacity: dto.max_capacity ?? 50,
      target_capacity_rate: dto.target_capacity_rate ?? 85.0,
      status: 'ACTIVE',
    };

    const { data, error } = await client
      .from('branches')
      .insert([payload])
      .select()
      .single();

    if (error || !data) {
      throw new BadRequestException(`Không thể tạo chi nhánh: ${error?.message || 'Lỗi không xác định'}`);
    }

    return data;
  }

  async update(branchId: string, dto: UpdateBranchDto): Promise<any> {
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new BadRequestException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    const updatePayload = { ...dto, updated_at: new Date().toISOString() };
    const { data, error } = await client
      .from('branches')
      .update(updatePayload)
      .eq('branch_id', branchId)
      .select()
      .single();

    if (error || !data) {
      throw new BadRequestException(`Không thể cập nhật chi nhánh: ${error?.message || 'Lỗi không xác định'}`);
    }

    return data;
  }

  async remove(branchId: string): Promise<{ success: boolean; message: string; branch?: any }> {
    await this.findOne(branchId);
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new BadRequestException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    const { data: activeVehicles } = await client
      .from('vehicles')
      .select('vehicle_id, status')
      .eq('current_branch_id', branchId)
      .in('status', ['RENTED', 'RESERVED', 'IN_TRANSIT'])
      .limit(1);

    if (activeVehicles && activeVehicles.length > 0) {
      throw new ConflictException(
        'Không thể xóa/ngưng hoạt động chi nhánh khi còn xe đang RENTED, RESERVED hoặc IN_TRANSIT',
      );
    }

    const { data: openAgreements } = await client
      .from('rental_agreements')
      .select('agreement_id')
      .or(`pickup_branch_id.eq.${pgrstQuote(branchId)},return_branch_id.eq.${pgrstQuote(branchId)}`)
      .in('status', ['PENDING_DEPOSIT', 'CONFIRMED', 'CHECKED_OUT', 'INCIDENT_PROCESSING'])
      .limit(1);

    if (openAgreements && openAgreements.length > 0) {
      throw new ConflictException(
        'Không thể xóa/ngưng hoạt động chi nhánh khi vẫn còn hợp đồng thuê xe đang mở',
      );
    }

    const { data, error } = await client
      .from('branches')
      .update({ status: 'INACTIVE', updated_at: new Date().toISOString() })
      .eq('branch_id', branchId)
      .select()
      .single();

    if (error || !data) {
      throw new BadRequestException(`Không thể ngưng hoạt động chi nhánh: ${error?.message || 'Lỗi không xác định'}`);
    }

    return {
      success: true,
      message: `Chi nhánh '${branchId}' đã được chuyển sang trạng thái INACTIVE`,
      branch: data,
    };
  }

  async checkBranchCapacity(
    branchId: string,
    additionalVehicles = 1,
  ): Promise<{ canAccept: boolean; currentCount: number; maxCapacity: number; remainingSlots: number }> {
    const branch = await this.findOne(branchId);
    const maxCapacity = branch?.max_capacity ?? 30;

    const client = this.supabaseService.getClient();
    if (client) {
      const { count, error } = await client
        .from('vehicles')
        .select('*', { count: 'exact', head: true })
        .eq('current_branch_id', branchId)
        .in('status', ['AVAILABLE', 'RESERVED', 'MAINTENANCE', 'CLEANING']);

      if (!error && count !== null) {
        const remainingSlots = Math.max(0, maxCapacity - count);
        return {
          canAccept: count + additionalVehicles <= maxCapacity,
          currentCount: count,
          maxCapacity,
          remainingSlots,
        };
      }
      if (error) {
        console.warn('⚠️ [BranchesService.checkBranchCapacity] Count warning:', error.message);
      }
    }

    const currentCount = 0;
    const remainingSlots = Math.max(0, maxCapacity - currentCount);
    return {
      canAccept: currentCount + additionalVehicles <= maxCapacity,
      currentCount,
      maxCapacity,
      remainingSlots,
    };
  }
}
