import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MaintenanceRecord } from '@shared/types';
import { SupabaseService } from '../../core/supabase/supabase.service';
import {
  assertBranchAccess,
  BranchScopedUser,
  resolveScopedBranchId,
} from '../../core/auth/branch-scope.helper';
import { CreateMaintenanceDto } from './dto/create-maintenance.dto';
import { UpdateMaintenanceDto } from './dto/update-maintenance.dto';
import { CompleteMaintenanceDto } from './dto/complete-maintenance.dto';
import { QueryMaintenanceDto } from './dto/query-maintenance.dto';
import { publishChange } from '../../core/realtime/realtime-hub';

const DEFAULT_MAINTENANCE_INTERVAL_KM = 2000;
const BLOCKED_VEHICLE_STATUSES = ['RENTED', 'RESERVED', 'IN_TRANSIT', 'DECOMMISSIONED', 'LOST'];

@Injectable()
export class MaintenanceRecordsService {
  constructor(private readonly supabaseService: SupabaseService) {}

  async findAll(
    query: QueryMaintenanceDto = {},
    user?: BranchScopedUser,
  ): Promise<MaintenanceRecord[]> {
    const scopedBranchId = resolveScopedBranchId(user, query.branchId);
    const client = this.supabaseService.getClient();
    let req = client
      .from('maintenance_records')
      .select('*, vehicle:vehicles(*, model:vehicle_models(*)), branch:branches(*)');

    if (query.vehicleId) {
      req = req.eq('vehicle_id', query.vehicleId);
    }
    if (scopedBranchId) {
      req = req.eq('branch_id', scopedBranchId);
    }
    if (query.status) {
      req = req.eq('status', query.status);
    }
    if (query.startDate) {
      req = req.gte('started_at', query.startDate);
    }
    if (query.endDate) {
      const endBound = query.endDate.includes('T')
        ? query.endDate
        : `${query.endDate}T23:59:59.999Z`;
      req = req.lte('started_at', endBound);
    }

    const { data, error } = await req.order('started_at', { ascending: false });
    if (error) {
      throw new BadRequestException(`Không thể lấy danh sách bảo dưỡng: ${error.message}`);
    }

    return (data || []) as MaintenanceRecord[];
  }

  async findOne(recordId: string, user?: BranchScopedUser): Promise<MaintenanceRecord> {
    const { data, error } = await this.supabaseService
      .getClient()
      .from('maintenance_records')
      .select('*, vehicle:vehicles(*, model:vehicle_models(*)), branch:branches(*)')
      .eq('record_id', recordId)
      .single();

    if (error || !data) {
      throw new NotFoundException(`Không tìm thấy phiếu bảo dưỡng '${recordId}'`);
    }

    assertBranchAccess(user, [data.branch_id]);
    return data as MaintenanceRecord;
  }

  async create(
    dto: CreateMaintenanceDto,
    user?: BranchScopedUser,
  ): Promise<MaintenanceRecord> {
    const client = this.supabaseService.getClient();

    const { data: vehicle, error: vehicleErr } = await client
      .from('vehicles')
      .select('vehicle_id, current_branch_id, odometer, maintenance_interval_km, status')
      .eq('vehicle_id', dto.vehicle_id)
      .single();

    if (vehicleErr || !vehicle) {
      throw new NotFoundException(`Không tìm thấy xe '${dto.vehicle_id}'`);
    }

    const targetBranchId = dto.branch_id || vehicle.current_branch_id;
    assertBranchAccess(user, [vehicle.current_branch_id]);
    assertBranchAccess(user, [targetBranchId]);

    if (BLOCKED_VEHICLE_STATUSES.includes(vehicle.status)) {
      throw new ConflictException(
        `Không thể đưa xe ở trạng thái '${vehicle.status}' đi bảo dưỡng tại garage ngoài`,
      );
    }

    const { data: activeRecords } = await client
      .from('maintenance_records')
      .select('record_id')
      .eq('vehicle_id', dto.vehicle_id)
      .eq('status', 'IN_PROGRESS');

    if (activeRecords && activeRecords.length > 0) {
      throw new ConflictException(
        `Xe '${dto.vehicle_id}' đã có phiếu bảo dưỡng đang ở trạng thái IN_PROGRESS`,
      );
    }

    const currentOdo = Number(vehicle.odometer ?? 0);
    const odoAtMaintenance = dto.odo_at_maintenance ?? currentOdo;
    const intervalKm = Number(vehicle.maintenance_interval_km ?? DEFAULT_MAINTENANCE_INTERVAL_KM);
    const nextMaintenanceOdo = dto.next_maintenance_odo ?? odoAtMaintenance + intervalKm;

    const { data: created, error: insertErr } = await client
      .from('maintenance_records')
      .insert({
        vehicle_id: dto.vehicle_id,
        branch_id: dto.branch_id || vehicle.current_branch_id,
        garage_name: dto.garage_name.trim(),
        work_summary: dto.work_summary.trim(),
        cost: Number(dto.cost ?? 0),
        odo_at_maintenance: odoAtMaintenance,
        next_maintenance_odo: nextMaintenanceOdo,
        status: 'IN_PROGRESS',
        created_by: user?.profile?.id || null,
        started_at: dto.started_at || new Date().toISOString(),
      })
      .select('*')
      .single();

    if (insertErr || !created) {
      throw new BadRequestException(insertErr?.message || 'Không thể tạo phiếu bảo dưỡng');
    }

    // Lock vehicle into MAINTENANCE so real-time booking availability excludes it
    const vehicleUpdate: Record<string, any> = { status: 'MAINTENANCE' };
    if (odoAtMaintenance > currentOdo) {
      vehicleUpdate.odometer = odoAtMaintenance;
    }

    const { error: lockErr } = await client
      .from('vehicles')
      .update(vehicleUpdate)
      .eq('vehicle_id', dto.vehicle_id);

    if (lockErr) {
      await client.from('maintenance_records').delete().eq('record_id', created.record_id);
      throw new BadRequestException(`Không thể khóa xe để bảo dưỡng: ${lockErr.message}`);
    }
    void publishChange(client, [{ table: 'maintenance_records', values: created }]);

    return created as MaintenanceRecord;
  }

  async update(
    recordId: string,
    dto: UpdateMaintenanceDto,
    user?: BranchScopedUser,
  ): Promise<MaintenanceRecord> {
    const existing = await this.findOne(recordId, user);
    if (existing.status !== 'IN_PROGRESS') {
      throw new BadRequestException(
        `Không thể cập nhật phiếu bảo dưỡng ở trạng thái '${existing.status}'`,
      );
    }

    const payload: Record<string, any> = {};
    if (dto.garage_name !== undefined) payload.garage_name = dto.garage_name.trim();
    if (dto.work_summary !== undefined) payload.work_summary = dto.work_summary.trim();
    if (dto.cost !== undefined) payload.cost = Number(dto.cost);
    if (dto.odo_at_maintenance !== undefined) payload.odo_at_maintenance = dto.odo_at_maintenance;
    if (dto.next_maintenance_odo !== undefined) {
      payload.next_maintenance_odo = dto.next_maintenance_odo;
    }

    if (Object.keys(payload).length === 0) {
      return existing;
    }

    const { data, error } = await this.supabaseService
      .getClient()
      .from('maintenance_records')
      .update(payload)
      .eq('record_id', recordId)
      .select('*')
      .single();

    if (error || !data) {
      throw new BadRequestException(error?.message || 'Không thể cập nhật phiếu bảo dưỡng');
    }
    void publishChange(this.supabaseService.getClient(), [{ table: 'maintenance_records', values: data }]);

    return data as MaintenanceRecord;
  }

  async complete(
    recordId: string,
    dto: CompleteMaintenanceDto = {},
    user?: BranchScopedUser,
  ): Promise<MaintenanceRecord> {
    const existing = await this.findOne(recordId, user);
    if (existing.status !== 'IN_PROGRESS') {
      throw new BadRequestException(
        `Không thể hoàn tất phiếu bảo dưỡng ở trạng thái '${existing.status}'`,
      );
    }

    const client = this.supabaseService.getClient();
    const { data: vehicle, error: vehicleErr } = await client
      .from('vehicles')
      .select('vehicle_id, odometer, maintenance_interval_km, status')
      .eq('vehicle_id', existing.vehicle_id)
      .single();

    if (vehicleErr || !vehicle) {
      throw new NotFoundException(`Không tìm thấy xe '${existing.vehicle_id}'`);
    }

    const currentOdo = Number(vehicle.odometer ?? 0);
    if (dto.odo_at_maintenance !== undefined && dto.odo_at_maintenance < currentOdo) {
      throw new BadRequestException(
        `ODO bảo dưỡng (${dto.odo_at_maintenance}) không được nhỏ hơn ODO hiện tại của xe (${currentOdo})`,
      );
    }

    const finalOdo = dto.odo_at_maintenance ?? currentOdo;
    const intervalKm = Number(vehicle.maintenance_interval_km ?? DEFAULT_MAINTENANCE_INTERVAL_KM);
    const nextMaintenanceOdo = dto.next_maintenance_odo ?? finalOdo + intervalKm;
    const completedAt = dto.completed_at || new Date().toISOString();

    const { data: updated, error: updateErr } = await client
      .from('maintenance_records')
      .update({
        status: 'COMPLETED',
        cost: dto.cost !== undefined ? Number(dto.cost) : existing.cost,
        work_summary:
          dto.work_summary !== undefined ? dto.work_summary.trim() : existing.work_summary,
        odo_at_maintenance: finalOdo,
        next_maintenance_odo: nextMaintenanceOdo,
        completed_at: completedAt,
      })
      .eq('record_id', recordId)
      .eq('status', 'IN_PROGRESS')
      .select('*')
      .single();

    if (updateErr || !updated) {
      throw new BadRequestException(updateErr?.message || 'Không thể hoàn tất phiếu bảo dưỡng');
    }

    const { error: vehUpdateErr } = await client
      .from('vehicles')
      .update({
        status: 'AVAILABLE',
        last_maintenance_odo: finalOdo,
        odometer: finalOdo,
      })
      .eq('vehicle_id', existing.vehicle_id);

    if (vehUpdateErr) {
      await client
        .from('maintenance_records')
        .update({
          status: 'IN_PROGRESS',
          cost: existing.cost,
          work_summary: existing.work_summary,
          odo_at_maintenance: existing.odo_at_maintenance,
          next_maintenance_odo: existing.next_maintenance_odo,
          completed_at: null,
        })
        .eq('record_id', recordId);

      throw new BadRequestException(
        `Không thể khôi phục trạng thái xe, đã hoàn tác việc hoàn tất bảo dưỡng: ${vehUpdateErr.message}`,
      );
    }
    void publishChange(client, [{ table: 'maintenance_records', values: updated }]);

    return updated as MaintenanceRecord;
  }

  async cancel(recordId: string, user?: BranchScopedUser): Promise<MaintenanceRecord> {
    const existing = await this.findOne(recordId, user);
    if (existing.status !== 'IN_PROGRESS') {
      throw new BadRequestException(
        `Không thể hủy phiếu bảo dưỡng ở trạng thái '${existing.status}'`,
      );
    }

    const client = this.supabaseService.getClient();
    const { data: cancelled, error: cancelErr } = await client
      .from('maintenance_records')
      .update({ status: 'CANCELLED' })
      .eq('record_id', recordId)
      .eq('status', 'IN_PROGRESS')
      .select('*')
      .single();

    if (cancelErr || !cancelled) {
      throw new BadRequestException(cancelErr?.message || 'Không thể hủy phiếu bảo dưỡng');
    }

    // Migration 018 ghi trạng thái trước khi vào gara và trigger tự trả xe về trạng thái đó.
    // Lệnh dưới chỉ có tác dụng khi trigger chưa chạy (xe vẫn còn MAINTENANCE).
    const { error: vehRestoreErr } = await client
      .from('vehicles')
      .update({ status: existing.previous_vehicle_status ?? 'AVAILABLE' })
      .eq('vehicle_id', existing.vehicle_id)
      .eq('status', 'MAINTENANCE');

    if (vehRestoreErr) {
      await client
        .from('maintenance_records')
        .update({ status: 'IN_PROGRESS' })
        .eq('record_id', recordId);

      throw new BadRequestException(
        `Failed to restore vehicle status; maintenance cancellation rolled back: ${vehRestoreErr.message}`,
      );
    }
    void publishChange(client, [{ table: 'maintenance_records', values: cancelled }]);

    return cancelled as MaintenanceRecord;
  }
}
