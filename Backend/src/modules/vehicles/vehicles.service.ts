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
import { CreateVehicleDto } from './dto/create-vehicle.dto';
import { UpdateVehicleDto } from './dto/update-vehicle.dto';
import { QueryVehicleDto } from './dto/query-vehicle.dto';
import {
  assertBranchAccess,
  BranchScopedUser,
  resolveScopedBranchId,
} from '../../core/auth/branch-scope.helper';
import { publishChange } from '../../core/realtime/realtime-hub';

/**
 * [BE3-24] Các bước chuyển trạng thái được phép làm tay qua form sửa xe.
 * RESERVED / RENTED / IN_TRANSIT chỉ đổi qua đặt xe, giao nhận và điều chuyển.
 */
const MANUAL_STATUS_TRANSITIONS: Record<string, string[]> = {
  AVAILABLE: ['CLEANING', 'MAINTENANCE', 'DECOMMISSIONED'],
  CLEANING: ['AVAILABLE', 'MAINTENANCE', 'DECOMMISSIONED'],
  MAINTENANCE: ['AVAILABLE', 'CLEANING', 'DECOMMISSIONED'],
  DECOMMISSIONED: ['AVAILABLE', 'CLEANING', 'MAINTENANCE'],
  // [NV-04] Tìm lại được xe thì dùng "Đã tìm thấy xe" trong hồ sơ sự cố, để khoản bồi thường được hủy hoặc hoàn
  LOST: ['DECOMMISSIONED'],
};
const MANAGER_ONLY_STATUSES = ['DECOMMISSIONED', 'LOST'];

@Injectable()
export class VehiclesService {
  constructor(private supabaseService: SupabaseService) {}

  async findAll(query?: QueryVehicleDto, callerUser?: BranchScopedUser): Promise<any[]> {
    const scopedBranchId = resolveScopedBranchId(callerUser, query?.branchId);
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new InternalServerErrorException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    let q = client
      .from('vehicles')
      .select('*, model:vehicle_models(*), branch:branches(*)');

    if (scopedBranchId) q = q.eq('current_branch_id', scopedBranchId);
    if (query?.modelId) q = q.eq('model_id', query.modelId);
    if (query?.status) q = q.eq('status', query.status);
    if (query?.licensePlate) q = q.ilike('license_plate', `%${query.licensePlate}%`);

    const { data, error } = await q.order('created_at', { ascending: false });

    if (error) {
      throw new InternalServerErrorException(
        `Không thể lấy danh sách xe: ${error.message}`,
      );
    }

    return data || [];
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
      // Bỏ trống thì để DB dùng giá trị mặc định (2.000 km / 0)
      ...(dto.maintenance_interval_km !== undefined && {
        maintenance_interval_km: dto.maintenance_interval_km,
      }),
      ...(dto.last_maintenance_odo !== undefined && {
        last_maintenance_odo: dto.last_maintenance_odo,
      }),
    };
    this.assertMaintenanceOdo(payload.last_maintenance_odo, payload.odometer);

    const { data, error } = await client
      .from('vehicles')
      .insert([payload])
      .select('*, model:vehicle_models(*), branch:branches(*)')
      .single();

    if (error || !data) {
      throwIfDuplicate(error);
      throw new BadRequestException(`Không thể tạo xe vật lý mới: ${error?.message || 'Lỗi không xác định'}`);
    }
    void publishChange(client, [{ table: 'vehicles', values: data }]);

    return data;
  }

  private assertMaintenanceOdo(lastMaintenanceOdo: number | undefined, odometer: number): void {
    if (lastMaintenanceOdo !== undefined && lastMaintenanceOdo > odometer) {
      throw new BadRequestException(
        `ODO bảo dưỡng gần nhất (${lastMaintenanceOdo}) không được lớn hơn ODO của xe (${odometer})`,
      );
    }
  }

  private async assertManualStatusChange(
    vehicle: any,
    nextStatus: string,
    callerUser?: BranchScopedUser,
  ): Promise<void> {
    if (vehicle.status === 'LOST' && nextStatus !== 'DECOMMISSIONED') {
      throw new ConflictException(
        'Xe thất lạc không đổi trạng thái ở đây được. Tìm lại được xe thì bấm "Đã tìm thấy xe" trong hồ sơ sự cố; không tìm lại được thì ADMIN chuyển sang DECOMMISSIONED',
      );
    }
    if (!MANUAL_STATUS_TRANSITIONS[vehicle.status]?.includes(nextStatus)) {
      throw new ConflictException(
        `Không thể chuyển xe từ '${vehicle.status}' sang '${nextStatus}' bằng form sửa xe`,
      );
    }
    if (
      callerUser?.role === 'STAFF' &&
      [vehicle.status, nextStatus].some((s) => MANAGER_ONLY_STATUSES.includes(s))
    ) {
      throw new ForbiddenException('Chỉ ADMIN hoặc MANAGER được thanh lý hoặc khôi phục xe');
    }
    this.assertCanWriteOffLost(vehicle, callerUser);
    if (vehicle.status === 'DECOMMISSIONED') await this.assertNotLost(vehicle.vehicle_id);
    if (vehicle.status === 'MAINTENANCE') {
      const { data, error } = await this.supabaseService
        .getClient()
        .from('maintenance_records')
        .select('record_id')
        .eq('vehicle_id', vehicle.vehicle_id)
        .eq('status', 'IN_PROGRESS')
        .limit(1);
      if (error) {
        throw new BadRequestException(`Không thể kiểm tra phiếu bảo dưỡng: ${error.message}`);
      }
      if (data?.length) {
        throw new ConflictException(
          'Xe đang có phiếu bảo dưỡng chưa đóng; hãy nghiệm thu hoặc hủy phiếu thay vì đổi trạng thái',
        );
      }
    }
  }

  /** [NV-04] Xe thất lạc không tìm lại được: chỉ ADMIN thanh lý. */
  private assertCanWriteOffLost(vehicle: any, callerUser?: BranchScopedUser): void {
    if (vehicle.status === 'LOST' && callerUser && callerUser.role !== 'ADMIN') {
      throw new ForbiddenException('Chỉ ADMIN được thanh lý xe thất lạc');
    }
  }

  /** [NV-04] Xe đã thanh lý vì mất mà tìm lại được thì cũng phải đi qua hồ sơ sự cố. */
  private async assertNotLost(vehicleId: string): Promise<void> {
    const { data, error } = await this.supabaseService
      .getClient()
      .from('incident_reports')
      .select('incident_id, vehicle_found_at')
      .eq('vehicle_id', vehicleId)
      .eq('status', 'RESOLVED')
      .eq('resolution_type', 'VEHICLE_LOST');
    if (error) {
      throw new BadRequestException(`Không thể kiểm tra hồ sơ mất xe: ${error.message}`);
    }
    if ((data || []).some((incident: any) => !incident.vehicle_found_at)) {
      throw new ConflictException(
        'Xe này đã thanh lý vì thất lạc. Tìm lại được xe thì bấm "Đã tìm thấy xe" trong hồ sơ sự cố',
      );
    }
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

    const existing = await this.findOne(vehicleId, callerUser);
    if (dto.current_branch_id) {
      assertBranchAccess(
        callerUser,
        [dto.current_branch_id],
        'Bạn không có quyền chuyển xe sang chi nhánh khác trực tiếp; vui lòng tạo lệnh điều chuyển',
      );
    }

    const currentOdo = Number(existing.odometer ?? 0);
    if (dto.odometer !== undefined && dto.odometer < currentOdo) {
      throw new BadRequestException(
        `Không được giảm ODO của xe (hiện tại: ${currentOdo} km, gửi lên: ${dto.odometer} km)`,
      );
    }
    this.assertMaintenanceOdo(dto.last_maintenance_odo, dto.odometer ?? currentOdo);

    const statusChanged = dto.status !== undefined && dto.status !== existing.status;
    if (statusChanged) await this.assertManualStatusChange(existing, dto.status!, callerUser);

    const updatePayload: Record<string, any> = {};
    if (dto.model_id !== undefined) updatePayload.model_id = dto.model_id;
    if (dto.current_branch_id !== undefined) updatePayload.current_branch_id = dto.current_branch_id;
    if (dto.license_plate !== undefined) updatePayload.license_plate = dto.license_plate;
    if (dto.odometer !== undefined) updatePayload.odometer = dto.odometer;
    if (statusChanged) updatePayload.status = dto.status;
    if (dto.insurance_expiry_date !== undefined) updatePayload.insurance_expiry_date = dto.insurance_expiry_date;
    if (dto.maintenance_interval_km !== undefined) updatePayload.maintenance_interval_km = dto.maintenance_interval_km;
    if (dto.last_maintenance_odo !== undefined) updatePayload.last_maintenance_odo = dto.last_maintenance_odo;

    if (Object.keys(updatePayload).length === 0) return existing;

    let updateQuery = client.from('vehicles').update(updatePayload).eq('vehicle_id', vehicleId);
    // Xe vừa bị giao / giữ chỗ bởi yêu cầu khác thì không ghi đè trạng thái mới
    if (statusChanged) updateQuery = updateQuery.eq('status', existing.status);

    const { data, error } = await updateQuery
      .select('*, model:vehicle_models(*), branch:branches(*)')
      .single();

    if (error || !data) {
      throwIfDuplicate(error);
      throw new BadRequestException(`Không thể cập nhật xe vật lý: ${error?.message || 'Lỗi không xác định'}`);
    }
    // Xe đổi chi nhánh thì báo cả chi nhánh cũ
    void publishChange(client, [existing, data].map((values) => ({ table: 'vehicles', values })));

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
    void publishChange(client, [{ table: 'vehicles', values: data }]);

    return data;
  }

  async remove(
    vehicleId: string,
    callerUser?: BranchScopedUser,
  ): Promise<{ success: boolean; softDeleted: boolean; status?: string; message: string }> {
    const vehicle = await this.findOne(vehicleId, callerUser);
    this.assertCanWriteOffLost(vehicle, callerUser);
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
      void publishChange(client, [
        { table: 'vehicles', values: { current_branch_id: vehicle.current_branch_id } },
      ]);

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
          void publishChange(client, [{ table: 'vehicles', match: { vehicle_id: vehicleId } }]);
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
    void publishChange(client, [
      { table: 'vehicles', values: { current_branch_id: vehicle.current_branch_id } },
    ]);

    return {
      success: true,
      softDeleted: false,
      message: `Xe vật lý '${vehicleId}' đã được xóa thành công`,
    };
  }
}
