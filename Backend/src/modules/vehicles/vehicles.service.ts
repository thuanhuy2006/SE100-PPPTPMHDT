import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreateVehicleDto } from './dto/create-vehicle.dto';
import { UpdateVehicleDto } from './dto/update-vehicle.dto';
import { QueryVehicleDto } from './dto/query-vehicle.dto';
import {
  assertBranchAccess,
  BranchScopedUser,
  resolveScopedBranchId,
} from '../../core/auth/branch-scope.helper';

@Injectable()
export class VehiclesService {
  constructor(private supabaseService: SupabaseService) {}

  async findAll(query?: QueryVehicleDto, callerUser?: BranchScopedUser): Promise<any[]> {
    const scopedBranchId = resolveScopedBranchId(callerUser, query?.branchId);
    const client = this.supabaseService.getClient();
    if (!client) {
      return [];
    }

    try {
      let q = client
        .from('vehicles')
        .select('*, model:vehicle_models(*), branch:branches(*)');

      if (scopedBranchId) q = q.eq('current_branch_id', scopedBranchId);
      if (query?.modelId) q = q.eq('model_id', query.modelId);
      if (query?.status) q = q.eq('status', query.status);
      if (query?.licensePlate) q = q.ilike('license_plate', `%${query.licensePlate}%`);

      const { data, error } = await q.order('created_at', { ascending: false });

      if (error) {
        console.warn('⚠️ [VehiclesService.findAll] Supabase query warning:', error.message);
        return [];
      }

      // Return exactly what is in Supabase (empty array if 0 rows in database)
      return data || [];
    } catch (e: any) {
      console.warn('⚠️ [VehiclesService.findAll] Supabase exception:', e.message);
      return [];
    }
  }

  async findOne(vehicleId: string, callerUser?: BranchScopedUser): Promise<any> {
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new NotFoundException('Không tìm thấy xe (không có kết nối Supabase)');
    }

    const { data, error } = await client
      .from('vehicles')
      .select('*, model:vehicle_models(*), branch:branches(*)')
      .eq('vehicle_id', vehicleId)
      .single();

    if (error || !data) {
      throw new NotFoundException(`Không tìm thấy xe có ID ${vehicleId} in Supabase`);
    }

    assertBranchAccess(callerUser, [data.current_branch_id]);
    return data;
  }

  async create(dto: CreateVehicleDto, callerUser?: BranchScopedUser): Promise<any> {
    assertBranchAccess(
      callerUser,
      [dto.current_branch_id],
      'Bạn không có quyền thêm xe cho chi nhánh khác',
    );
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new BadRequestException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    const payload = {
      model_id: dto.model_id,
      current_branch_id: dto.current_branch_id,
      license_plate: dto.license_plate,
      odometer: dto.odometer || 0,
      status: dto.status || 'AVAILABLE',
      insurance_expiry_date: dto.insurance_expiry_date || null,
    };

    const { data, error } = await client
      .from('vehicles')
      .insert([payload])
      .select('*, model:vehicle_models(*), branch:branches(*)')
      .single();

    if (error || !data) {
      throw new BadRequestException(`Không thể tạo xe vật lý mới: ${error?.message || 'Lỗi không xác định'}`);
    }

    return data;
  }

  async update(
    vehicleId: string,
    dto: UpdateVehicleDto,
    callerUser?: BranchScopedUser,
  ): Promise<any> {
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new BadRequestException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    if (callerUser && callerUser.role && ['MANAGER', 'STAFF'].includes(callerUser.role)) {
      const existing = await this.findOne(vehicleId, callerUser);
      assertBranchAccess(callerUser, [existing.current_branch_id]);
      if (dto.current_branch_id) {
        assertBranchAccess(
          callerUser,
          [dto.current_branch_id],
          'Bạn không có quyền chuyển xe sang chi nhánh khác trực tiếp; vui lòng tạo lệnh điều chuyển',
        );
      }
    }

    const updatePayload: Record<string, any> = {};
    if (dto.model_id !== undefined) updatePayload.model_id = dto.model_id;
    if (dto.current_branch_id !== undefined) updatePayload.current_branch_id = dto.current_branch_id;
    if (dto.license_plate !== undefined) updatePayload.license_plate = dto.license_plate;
    if (dto.odometer !== undefined) updatePayload.odometer = dto.odometer;
    if (dto.status !== undefined) updatePayload.status = dto.status;
    if (dto.insurance_expiry_date !== undefined) updatePayload.insurance_expiry_date = dto.insurance_expiry_date;

    const { data, error } = await client
      .from('vehicles')
      .update(updatePayload)
      .eq('vehicle_id', vehicleId)
      .select('*, model:vehicle_models(*), branch:branches(*)')
      .single();

    if (error || !data) {
      throw new BadRequestException(`Không thể cập nhật xe vật lý: ${error?.message || 'Lỗi không xác định'}`);
    }

    return data;
  }

  async completeCleaning(vehicleId: string, callerUser?: BranchScopedUser): Promise<any> {
    const vehicle = await this.findOne(vehicleId, callerUser);
    if (vehicle.status !== 'CLEANING') {
      throw new BadRequestException(
        `Chỉ có thể hoàn tất vệ sinh cho xe ở trạng thái CLEANING (hiện tại: '${vehicle.status}')`,
      );
    }

    const client = this.supabaseService.getClient();
    const { data, error } = await client
      .from('vehicles')
      .update({ status: 'AVAILABLE', updated_at: new Date().toISOString() })
      .eq('vehicle_id', vehicleId)
      .select('*, model:vehicle_models(*), branch:branches(*)')
      .single();

    if (error || !data) {
      throw new BadRequestException(`Không thể hoàn tất vệ sinh xe: ${error?.message || 'Lỗi không xác định'}`);
    }

    return data;
  }

  async remove(
    vehicleId: string,
    callerUser?: BranchScopedUser,
  ): Promise<{ success: boolean; softDeleted: boolean; status?: string; message: string }> {
    const vehicle = await this.findOne(vehicleId, callerUser);
    if (['RENTED', 'RESERVED', 'IN_TRANSIT'].includes(vehicle.status)) {
      throw new ConflictException(
        `Không thể xóa xe đang ở trạng thái '${vehicle.status}' (RENTED / RESERVED / IN_TRANSIT)`,
      );
    }

    const client = this.supabaseService.getClient();
    const [rentalRes, maintenanceRes, transferRes, incidentRes] = await Promise.all([
      client.from('rental_agreement_items').select('item_id').eq('vehicle_id', vehicleId).limit(1),
      client.from('maintenance_records').select('record_id').eq('vehicle_id', vehicleId).limit(1),
      client
        .from('transfer_order_items')
        .select('transfer_item_id')
        .eq('vehicle_id', vehicleId)
        .limit(1),
      client.from('incident_reports').select('incident_id').eq('vehicle_id', vehicleId).limit(1),
    ]);

    const historyErr =
      rentalRes.error || maintenanceRes.error || transferRes.error || incidentRes.error;
    if (historyErr) {
      throw new BadRequestException(`Không thể kiểm tra lịch sử xe: ${historyErr.message}`);
    }

    const hasHistory =
      Boolean(rentalRes.data?.length) ||
      Boolean(maintenanceRes.data?.length) ||
      Boolean(transferRes.data?.length) ||
      Boolean(incidentRes.data?.length);

    if (hasHistory) {
      const { error } = await client
        .from('vehicles')
        .update({ status: 'DECOMMISSIONED', updated_at: new Date().toISOString() })
        .eq('vehicle_id', vehicleId);

      if (error) {
        throw new BadRequestException(`Không thể thanh lý xe: ${error.message}`);
      }

      return {
        success: true,
        softDeleted: true,
        status: 'DECOMMISSIONED',
        message: `Xe '${vehicleId}' đã có lịch sử vận hành (thuê / bảo dưỡng / điều chuyển / sự cố) nên được chuyển sang DECOMMISSIONED`,
      };
    }

    const { error } = await client.from('vehicles').delete().eq('vehicle_id', vehicleId);
    if (error) {
      if (error.code === '23503') {
        const { error: decommErr } = await client
          .from('vehicles')
          .update({ status: 'DECOMMISSIONED', updated_at: new Date().toISOString() })
          .eq('vehicle_id', vehicleId);
        if (!decommErr) {
          return {
            success: true,
            softDeleted: true,
            status: 'DECOMMISSIONED',
            message: `Xe '${vehicleId}' đang được tham chiếu trong dữ liệu lịch sử nên được chuyển sang DECOMMISSIONED`,
          };
        }
      }
      throw new BadRequestException(`Không thể xóa xe vật lý: ${error.message}`);
    }

    return {
      success: true,
      softDeleted: false,
      message: `Xe vật lý '${vehicleId}' đã được xóa thành công`,
    };
  }
}
