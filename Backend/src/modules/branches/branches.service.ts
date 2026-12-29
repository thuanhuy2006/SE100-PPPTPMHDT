import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
} from '@nestjs/common';
import { BranchCapacityResponse } from '@shared/types';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { pgrstQuote } from '../../core/supabase/postgrest-filter';
import { CreateBranchDto } from './dto/create-branch.dto';
import { UpdateBranchDto } from './dto/update-branch.dto';
import { publishChange } from '../../core/realtime/realtime-hub';

@Injectable()
export class BranchesService {
  constructor(private supabaseService: SupabaseService) {}

  async findAll(includeInactive = false): Promise<any[]> {
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new InternalServerErrorException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    let query = client.from('branches').select('*');

    if (!includeInactive) {
      query = query.eq('status', 'ACTIVE');
    }

    const { data, error } = await query.order('branch_name', { ascending: true });
    if (error) {
      throw new InternalServerErrorException(
        `Không thể lấy danh sách chi nhánh: ${error.message}`,
      );
    }
    return data || [];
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
      branch_name_en: dto.branch_name_en || null,
      address_en: dto.address_en || null,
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
    void publishChange(client, [{ table: 'branches' }]);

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
    void publishChange(client, [{ table: 'branches' }]);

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
    void publishChange(client, [{ table: 'branches' }]);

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
    if (!client) {
      throw new InternalServerErrorException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    const { count, error } = await client
      .from('vehicles')
      .select('*', { count: 'exact', head: true })
      .eq('current_branch_id', branchId)
      .in('status', ['AVAILABLE', 'RESERVED', 'MAINTENANCE', 'CLEANING']);

    if (error) {
      throw new InternalServerErrorException(
        `Không thể kiểm tra sức chứa chi nhánh: ${error.message}`,
      );
    }

    const currentCount = count ?? 0;
    const remainingSlots = Math.max(0, maxCapacity - currentCount);
    return {
      canAccept: currentCount + additionalVehicles <= maxCapacity,
      currentCount,
      maxCapacity,
      remainingSlots,
    };
  }

  /**
   * [BE1-21] Số xe đang trên đường tới chi nhánh: xe của các lệnh đã duyệt (APPROVED) hoặc đang
   * chuyển (IN_TRANSIT), chưa nhận và chưa hủy. Các xe này chưa nằm ở chi nhánh đích nên phép
   * đếm xe hiện có bỏ sót.
   */
  async countIncomingVehicles(branchId: string, excludeTransferOrderId?: string): Promise<number> {
    const { data, error } = await this.supabaseService
      .getClient()
      .from('transfer_orders')
      .select('*, items:transfer_order_items(*)')
      .eq('to_branch_id', branchId)
      .in('status', ['APPROVED', 'IN_TRANSIT']);
    if (error) {
      throw new BadRequestException(`Không đọc được lệnh điều chuyển đang tới chi nhánh: ${error.message || error}`);
    }
    let count = 0;
    for (const order of data || []) {
      if (excludeTransferOrderId && order.transfer_order_id === excludeTransferOrderId) continue;
      count += (order.items || []).filter((it: any) => ['PLANNED', 'DISPATCHED'].includes(it.status)).length;
    }
    return count;
  }

  /** [FIX-09] Sức chứa để hiện trên màn hình: trừ cả xe đang tới, khớp với lúc tạo lệnh điều chuyển. */
  async getBranchCapacity(branchId: string, additionalVehicles = 0): Promise<BranchCapacityResponse> {
    const [cap, incomingCount] = await Promise.all([
      this.checkBranchCapacity(branchId, additionalVehicles),
      this.countIncomingVehicles(branchId),
    ]);
    const taken = cap.currentCount + incomingCount;
    return {
      ...cap,
      canAccept: taken + additionalVehicles <= cap.maxCapacity,
      incomingCount,
      remainingSlots: Math.max(0, cap.maxCapacity - taken),
    };
  }
}
