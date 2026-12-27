import {
  Injectable,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  NotImplementedException,
} from '@nestjs/common';
import { BranchAlertItem, BranchCapacityResponse } from '@shared/types';
import { randomUUID } from 'node:crypto';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { applyWritePlan, WritePlanOp } from '../../core/supabase/write-plan';
import {
  assertBranchAccess,
  BranchScopedUser,
  getRestrictedBranchId,
} from '../../core/auth/branch-scope.helper';
import { CreateTransferOrderDto } from './dto/create-transfer-order.dto';
import { UpdateTransferOrderDto } from './dto/update-transfer-order.dto';
import { DispatchTransferOrderDto } from './dto/dispatch-transfer.dto';
import { ReceiveTransferOrderDto } from './dto/receive-transfer.dto';
import { BranchesService } from '../branches/branches.service';
import {
  ScheduleInterval,
  UnassignedBookingDemand,
  calculateModelSlotAvailability,
} from '../rental-agreements/rental-domain.engine';

const DAY_MS = 86_400_000;

/**
 * ============================================================================
 * TRANSFER ORDERS SERVICE (HIGH COMPLEXITY - LOGISTICS & REBALANCING)
 * ============================================================================
 * Assigned to: THUẬN
 * Domain: Fleet Rebalancing Between Branches & Capacity Control
 *
 * Core Business Rules:
 * 1. Source Slot Preservation (FR-22): Only transfer AVAILABLE vehicles that
 *    do NOT cause a slot shortage for upcoming bookings at `from_branch_id`.
 * 2. Destination Capacity Enforcement ([TRANSFER-01], [TRANSFER-02]): Hard-block
 *    transfers if target branch current vehicles + transferring vehicles > `max_capacity`.
 * 3. Transfer State Lifecycle:
 *    PENDING -> APPROVED -> IN_TRANSIT -> COMPLETED (or CANCELLED).
 * 4. Mileage & Damage Auditing (FR-23, Section 6.10): Track `odometer_at_dispatch`
 *    and `odometer_at_receipt` (>= departure). Healthy vehicles become `AVAILABLE`,
 *    damaged vehicles in transit become `MAINTENANCE`.
 * ============================================================================
 */
@Injectable()
export class TransferOrdersService {
  constructor(
    private supabaseService: SupabaseService,
    private branchesService: BranchesService,
  ) {}

  private async safeCheckBranchCapacity(
    branchId: string,
    additionalVehicles: number,
  ): Promise<BranchCapacityResponse> {
    try {
      return await this.branchesService.checkBranchCapacity(branchId, additionalVehicles);
    } catch (err) {
      if (!(err instanceof NotImplementedException)) {
        throw err;
      }
    }

    const client = this.supabaseService.getClient();
    const [branchRes, vehiclesRes] = await Promise.all([
      client.from('branches').select('*').eq('branch_id', branchId).single(),
      client
        .from('vehicles')
        .select('*')
        .eq('current_branch_id', branchId)
        .in('status', ['AVAILABLE', 'RESERVED', 'MAINTENANCE', 'CLEANING']),
    ]);

    if (!branchRes.data) {
      throw new NotFoundException(`Không tìm thấy chi nhánh '${branchId}'`);
    }
    this.throwIfReadError(vehiclesRes.error, 'danh sách xe của chi nhánh');

    const maxCapacity = Number(branchRes.data.max_capacity || 50);
    const currentCount = (vehiclesRes.data || []).length;
    const remainingSlots = Math.max(0, maxCapacity - currentCount);

    return {
      canAccept: currentCount + additionalVehicles <= maxCapacity,
      currentCount,
      maxCapacity,
      remainingSlots,
    };
  }

  /** [BE1-21] Lỗi đọc dữ liệu không được bỏ qua (trước đây coi như danh sách rỗng). */
  private throwIfReadError(error: any, what: string): void {
    if (error) {
      throw new BadRequestException(`Không đọc được ${what}: ${error.message || error}`);
    }
  }

  /**
   * [BE1-21] Số xe đang trên đường tới chi nhánh: xe của các lệnh đã duyệt (APPROVED) hoặc đang
   * chuyển (IN_TRANSIT), chưa nhận và chưa hủy. Các xe này chưa nằm ở chi nhánh đích nên phép
   * đếm xe hiện có bỏ sót.
   */
  private async countIncomingVehicles(toBranchId: string, excludeTransferOrderId?: string): Promise<number> {
    const { data, error } = await this.supabaseService
      .getClient()
      .from('transfer_orders')
      .select('*, items:transfer_order_items(*)')
      .eq('to_branch_id', toBranchId)
      .in('status', ['APPROVED', 'IN_TRANSIT']);
    this.throwIfReadError(error, 'lệnh điều chuyển đang tới chi nhánh');
    let count = 0;
    for (const order of data || []) {
      if (excludeTransferOrderId && order.transfer_order_id === excludeTransferOrderId) continue;
      count += (order.items || []).filter((it: any) => ['PLANNED', 'DISPATCHED'].includes(it.status)).length;
    }
    return count;
  }

  /** [BE1-21] Sức chứa chi nhánh đích = xe đang ở trạm + xe đang tới + xe của lệnh này. */
  private async assertDestinationCapacity(
    toBranchId: string,
    vehicleCount: number,
    excludeTransferOrderId?: string,
  ): Promise<void> {
    const incoming = await this.countIncomingVehicles(toBranchId, excludeTransferOrderId);
    const cap = await this.safeCheckBranchCapacity(toBranchId, vehicleCount + incoming);
    if (!cap.canAccept) {
      const free = Math.max(0, cap.maxCapacity - cap.currentCount - incoming);
      throw new ConflictException(
        `Chi nhánh đích không thể nhận ${vehicleCount} xe: chỉ còn ${free} chỗ đỗ (${cap.currentCount} xe đang ở trạm, ${incoming} xe đang tới, sức chứa ${cap.maxCapacity})`,
      );
    }
  }

  private async verifySourceBranchNoUpcomingShortage(
    fromBranchId: string,
    modelCounts: Map<string, number>,
    windowStartIso?: string,
    windowEndIso?: string,
    excludeTransferOrderId?: string,
  ): Promise<void> {
    const client = this.supabaseService.getClient();
    const startIso = windowStartIso || new Date().toISOString();
    const endIso =
      windowEndIso || new Date(new Date(startIso).getTime() + 7 * DAY_MS).toISOString();

    const [vehiclesRes, agreementsRes, transfersRes] = await Promise.all([
      client.from('vehicles').select('*'),
      client
        .from('rental_agreements')
        .select('*, items:rental_agreement_items(*)')
        .in('status', ['PENDING_DEPOSIT', 'CONFIRMED', 'CHECKED_OUT', 'INCIDENT_PROCESSING']),
      client
        .from('transfer_orders')
        .select('*, items:transfer_order_items(*)')
        .in('status', ['PENDING', 'APPROVED', 'IN_TRANSIT']),
    ]);

    this.throwIfReadError(vehiclesRes.error, 'danh sách xe');
    this.throwIfReadError(agreementsRes.error, 'danh sách hợp đồng');
    this.throwIfReadError(transfersRes.error, 'danh sách lệnh điều chuyển');
    const vehicles = vehiclesRes.data || [];
    const intervals: ScheduleInterval[] = [];
    const unassignedDemands: UnassignedBookingDemand[] = [];

    for (const ag of agreementsRes.data || []) {
      if (
        ag.status === 'PENDING_DEPOSIT' &&
        ag.booking_expires_at &&
        new Date(ag.booking_expires_at).getTime() <= Date.now()
      ) {
        continue;
      }
      for (const it of ag.items || []) {
        // [NV-01] Xe đã trả thì trống ngay, dù hợp đồng còn xe khác ở ngoài
        if (it.status === 'CANCELLED' || it.status === 'CHECKED_IN') continue;
        if (it.vehicle_id) {
          intervals.push({
            vehicle_id: it.vehicle_id,
            start_at: ag.expected_pickup_at,
            end_at: ag.expected_return_at,
            from_branch_id: ag.pickup_branch_id,
            to_branch_id: ag.return_branch_id,
            source: 'AGREEMENT',
          });
        } else {
          unassignedDemands.push({
            agreement_id: ag.agreement_id,
            model_id: it.model_id,
            pickup_branch_id: ag.pickup_branch_id,
            return_branch_id: ag.return_branch_id,
            expected_pickup_at: ag.expected_pickup_at,
            expected_return_at: ag.expected_return_at,
            buffer_days: 1, // [BE1-14] không có cột buffer_days trong DB
          });
        }
      }
    }

    for (const tr of transfersRes.data || []) {
      if (excludeTransferOrderId && tr.transfer_order_id === excludeTransferOrderId) {
        continue;
      }
      const depIso = tr.expected_departure_at || tr.created_at || startIso;
      const arrIso =
        tr.expected_arrival_at || new Date(new Date(depIso).getTime() + DAY_MS).toISOString();
      for (const it of tr.items || []) {
        if (it.status === 'CANCELLED') continue;
        intervals.push({
          vehicle_id: it.vehicle_id,
          start_at: depIso,
          end_at: arrIso,
          from_branch_id: tr.from_branch_id,
          to_branch_id: tr.to_branch_id,
          source: 'TRANSFER',
        });
      }
    }

    for (const [modelId, transferCount] of modelCounts.entries()) {
      const avail = calculateModelSlotAvailability({
        branchId: fromBranchId,
        modelId,
        pickupAt: startIso,
        returnAt: endIso,
        requestedQuantity: transferCount,
        bufferDays: 1,
        vehicles,
        intervals,
        unassignedDemands,
      });

      if (!avail.available) {
        throw new ConflictException(
          `Không thể điều chuyển ${transferCount} xe thuộc dòng '${modelId}' từ chi nhánh nguồn '${fromBranchId}': chỉ còn ${avail.remainingSlots} xe chưa bị giữ chỗ sau khi tính các đơn đặt sắp tới`,
        );
      }
    }
  }

  /**
   * [FR-21 / Section 6.10] Get Branch Balancing Alerts (Near-Full >=85% & Model Shortage)
   */
  async getBranchBalancingAlerts(callerUser?: BranchScopedUser): Promise<BranchAlertItem[]> {
    const scopedBranchId = getRestrictedBranchId(callerUser);
    const client = this.supabaseService.getClient();
    const [branchesRes, vehiclesRes, modelsRes, agreementsRes] = await Promise.all([
      client.from('branches').select('*').eq('status', 'ACTIVE'),
      client.from('vehicles').select('*'),
      client.from('vehicle_models').select('*').eq('status', 'ACTIVE'),
      client
        .from('rental_agreements')
        .select('*, items:rental_agreement_items(*)')
        .in('status', ['CONFIRMED', 'CHECKED_OUT']),
    ]);

    const branches = branchesRes.data || [];
    const vehicles = vehiclesRes.data || [];
    const models = modelsRes.data || [];
    const agreements = agreementsRes.data || [];

    const alerts: BranchAlertItem[] = [];
    const nowIso = new Date().toISOString();
    const next3DaysIso = new Date(Date.now() + 3 * DAY_MS).toISOString();

    const intervals: ScheduleInterval[] = [];
    const unassignedDemands: UnassignedBookingDemand[] = [];

    for (const ag of agreements) {
      for (const it of ag.items || []) {
        // [NV-01] Xe đã trả thì trống ngay, dù hợp đồng còn xe khác ở ngoài
        if (it.status === 'CANCELLED' || it.status === 'CHECKED_IN') continue;
        if (it.vehicle_id) {
          intervals.push({
            vehicle_id: it.vehicle_id,
            start_at: ag.expected_pickup_at,
            end_at: ag.expected_return_at,
            from_branch_id: ag.pickup_branch_id,
            to_branch_id: ag.return_branch_id,
            source: 'AGREEMENT',
          });
        } else {
          unassignedDemands.push({
            agreement_id: ag.agreement_id,
            model_id: it.model_id,
            pickup_branch_id: ag.pickup_branch_id,
            return_branch_id: ag.return_branch_id,
            expected_pickup_at: ag.expected_pickup_at,
            expected_return_at: ag.expected_return_at,
            buffer_days: 1, // [BE1-14] không có cột buffer_days trong DB
          });
        }
      }
    }

    for (const branch of branches) {
      const parkedVehicles = vehicles.filter(
        (v) =>
          v.current_branch_id === branch.branch_id &&
          ['AVAILABLE', 'RESERVED', 'MAINTENANCE', 'CLEANING'].includes(v.status),
      );
      const maxCap = Number(branch.max_capacity || 50);
      const targetRate = Number(branch.target_capacity_rate || 85);
      const occupancyRate = maxCap > 0 ? Math.round((parkedVehicles.length / maxCap) * 10000) / 100 : 0;

      if (occupancyRate >= targetRate) {
        alerts.push({
          branch_id: branch.branch_id,
          branch_name: branch.branch_name,
          alert_type: 'NEAR_FULL',
          message: `Chi nhánh '${branch.branch_name}' đạt ${occupancyRate}% sức chứa (${parkedVehicles.length}/${maxCap}, ngưỡng ${targetRate}%)`,
          current_count: parkedVehicles.length,
          max_capacity: maxCap,
          occupancy_rate: occupancyRate,
        });
      }

      for (const model of models) {
        const hasFleetForModel = vehicles.some((v) => v.model_id === model.model_id);
        if (!hasFleetForModel) continue;

        const avail = calculateModelSlotAvailability({
          branchId: branch.branch_id,
          modelId: model.model_id,
          pickupAt: nowIso,
          returnAt: next3DaysIso,
          requestedQuantity: 1,
          bufferDays: 1,
          vehicles,
          intervals,
          unassignedDemands,
        });

        if (avail.remainingSlots <= 1) {
          alerts.push({
            branch_id: branch.branch_id,
            branch_name: branch.branch_name,
            alert_type: 'MODEL_SHORTAGE',
            message: `Dòng xe '${model.model_name}' tại '${branch.branch_name}' chỉ còn ${avail.remainingSlots} xe trống trong 3 ngày tới`,
            model_id: model.model_id,
            model_name: model.model_name,
            remaining_slots: avail.remainingSlots,
          });
        }
      }
    }

    return scopedBranchId ? alerts.filter((a) => a.branch_id === scopedBranchId) : alerts;
  }

  /**
   * TODO [TRANSFER-01] Create Transfer Order Request
   * Assigned to: THUẬN
   */
  async createTransferOrder(
    dto: CreateTransferOrderDto,
    staffId: string,
    callerUser?: BranchScopedUser,
  ): Promise<any> {
    assertBranchAccess(
      callerUser,
      [dto.from_branch_id, dto.to_branch_id],
      'Bạn không có quyền tạo lệnh điều chuyển không liên quan đến chi nhánh mình phụ trách',
    );
    if (dto.from_branch_id === dto.to_branch_id) {
      throw new BadRequestException('Chi nhánh nguồn và chi nhánh đích phải khác nhau');
    }

    const uniqueVehicleIds = Array.from(new Set(dto.vehicle_ids || []));
    if (uniqueVehicleIds.length === 0) {
      throw new BadRequestException('vehicle_ids phải có ít nhất một xe');
    }

    // 1. Destination branch max_capacity hard-block check ([TRANSFER-01], [BE1-21] tính cả xe đang tới)
    await this.assertDestinationCapacity(dto.to_branch_id, uniqueVehicleIds.length);

    // 2. Validate physical vehicles state at source branch
    const client = this.supabaseService.getClient();
    const { data: selectedVehicles, error: selectedError } = await client
      .from('vehicles')
      .select('*')
      .in('vehicle_id', uniqueVehicleIds);
    this.throwIfReadError(selectedError, 'danh sách xe');

    if (!selectedVehicles || selectedVehicles.length !== uniqueVehicleIds.length) {
      throw new BadRequestException('Một hoặc nhiều xe được yêu cầu không tồn tại');
    }

    const modelCounts = new Map<string, number>();
    for (const v of selectedVehicles) {
      if (v.current_branch_id !== dto.from_branch_id) {
        throw new BadRequestException(
          `Xe '${v.license_plate}' hiện không ở chi nhánh nguồn`,
        );
      }
      if (v.status !== 'AVAILABLE') {
        throw new BadRequestException(
          `Xe '${v.license_plate}' phải ở trạng thái AVAILABLE để điều chuyển (trạng thái hiện tại: '${v.status}')`,
        );
      }
      modelCounts.set(v.model_id, (modelCounts.get(v.model_id) || 0) + 1);
    }

    // 3. Ensure removing these vehicles does NOT cause a slot shortage for upcoming bookings at source branch (FR-22)
    await this.verifySourceBranchNoUpcomingShortage(
      dto.from_branch_id,
      modelCounts,
      dto.expected_departure_at,
      dto.expected_arrival_at,
    );

    // 4. Persist transfer_orders & transfer_order_items in ONE transaction ([BE1-12]):
    //    không còn lệnh điều chuyển không có xe khi ghi hạng mục bị lỗi.
    const transferOrderId = randomUUID();
    const [order, ...items] = await applyWritePlan(client, [
      {
        op: 'insert',
        table: 'transfer_orders',
        values: {
          transfer_order_id: transferOrderId,
          from_branch_id: dto.from_branch_id,
          to_branch_id: dto.to_branch_id,
          created_by: staffId,
          truck_license_plate: dto.truck_license_plate || null,
          driver_name: dto.driver_name || null,
          driver_phone: dto.driver_phone || null,
          expected_departure_at: dto.expected_departure_at || null,
          expected_arrival_at: dto.expected_arrival_at || null,
          status: 'PENDING',
          note: dto.note || null,
        },
      },
      ...uniqueVehicleIds.map(
        (vehicleId): WritePlanOp => ({
          op: 'insert',
          table: 'transfer_order_items',
          values: {
            transfer_order_id: transferOrderId,
            vehicle_id: vehicleId,
            status: 'PLANNED',
          },
        }),
      ),
    ]);

    return {
      ...order,
      items,
    };
  }

  /**
   * [BE1-08] Update Pending Transfer Order (Admin / Manager)
   */
  async updateTransferOrder(
    transferOrderId: string,
    dto: UpdateTransferOrderDto,
    callerUser?: BranchScopedUser,
  ): Promise<any> {
    const client = this.supabaseService.getClient();
    const { data: order } = await client
      .from('transfer_orders')
      .select('*, items:transfer_order_items(*)')
      .eq('transfer_order_id', transferOrderId)
      .single();

    if (!order) {
      throw new NotFoundException(`Không tìm thấy lệnh điều chuyển '${transferOrderId}'`);
    }

    assertBranchAccess(
      callerUser,
      [order.from_branch_id, order.to_branch_id],
      'Bạn không có quyền cập nhật lệnh điều chuyển thuộc chi nhánh khác',
    );

    if (order.status !== 'PENDING') {
      throw new BadRequestException(
        `Không thể cập nhật lệnh điều chuyển ở trạng thái '${order.status}'. Chỉ lệnh PENDING mới được chỉnh sửa.`,
      );
    }

    const nextDeparture = dto.expected_departure_at ?? order.expected_departure_at;
    const nextArrival = dto.expected_arrival_at ?? order.expected_arrival_at;

    let newVehicleIds: string[] | null = null;
    if (dto.vehicle_ids !== undefined) {
      const uniqueVehicleIds = Array.from(new Set(dto.vehicle_ids));
      if (uniqueVehicleIds.length === 0) {
        throw new BadRequestException('vehicle_ids phải có ít nhất một xe');
      }

      await this.assertDestinationCapacity(order.to_branch_id, uniqueVehicleIds.length, transferOrderId);

      const { data: selectedVehicles, error: selectedError } = await client
        .from('vehicles')
        .select('*')
        .in('vehicle_id', uniqueVehicleIds);
      this.throwIfReadError(selectedError, 'danh sách xe');

      if (!selectedVehicles || selectedVehicles.length !== uniqueVehicleIds.length) {
        throw new BadRequestException('Một hoặc nhiều xe được yêu cầu không tồn tại');
      }

      const modelCounts = new Map<string, number>();
      for (const v of selectedVehicles) {
        if (v.current_branch_id !== order.from_branch_id) {
          throw new BadRequestException(
            `Xe '${v.license_plate}' hiện không ở chi nhánh nguồn`,
          );
        }
        if (v.status !== 'AVAILABLE') {
          throw new BadRequestException(
            `Xe '${v.license_plate}' phải ở trạng thái AVAILABLE để điều chuyển (trạng thái hiện tại: '${v.status}')`,
          );
        }
        modelCounts.set(v.model_id, (modelCounts.get(v.model_id) || 0) + 1);
      }

      await this.verifySourceBranchNoUpcomingShortage(
        order.from_branch_id,
        modelCounts,
        nextDeparture || undefined,
        nextArrival || undefined,
        transferOrderId,
      );

      newVehicleIds = uniqueVehicleIds;
    }

    // [BE1-21] Sửa lệnh trong MỘT transaction: chặn lệnh phải còn PENDING, rồi hủy hạng mục bị bỏ,
    // bật lại hoặc thêm hạng mục mới (không còn xóa hết rồi thêm lại; lỗi giữa chừng không mất xe).
    const orderPayload: Record<string, any> = { updated_at: new Date().toISOString() };
    if (dto.truck_license_plate !== undefined) {
      orderPayload.truck_license_plate = dto.truck_license_plate;
    }
    if (dto.driver_name !== undefined) orderPayload.driver_name = dto.driver_name;
    if (dto.driver_phone !== undefined) orderPayload.driver_phone = dto.driver_phone;
    if (dto.expected_departure_at !== undefined) {
      orderPayload.expected_departure_at = dto.expected_departure_at;
    }
    if (dto.expected_arrival_at !== undefined) {
      orderPayload.expected_arrival_at = dto.expected_arrival_at;
    }
    if (dto.note !== undefined) orderPayload.note = dto.note;

    const ops: WritePlanOp[] = [
      {
        op: 'update',
        table: 'transfer_orders',
        label: 'update pending transfer order',
        match: { transfer_order_id: transferOrderId, status: 'PENDING' },
        min_rows: 1,
        values: orderPayload,
      },
    ];
    if (newVehicleIds) {
      const existingByVehicle = new Map<string, any>(
        (order.items || []).map((it: any) => [it.vehicle_id, it]),
      );
      for (const it of order.items || []) {
        if (!newVehicleIds.includes(it.vehicle_id) && it.status !== 'CANCELLED') {
          ops.push({
            op: 'update',
            table: 'transfer_order_items',
            match: { transfer_item_id: it.transfer_item_id, status: 'PLANNED' },
            values: { status: 'CANCELLED' },
          });
        }
      }
      for (const vehicleId of newVehicleIds) {
        const existing = existingByVehicle.get(vehicleId);
        if (!existing) {
          ops.push({
            op: 'insert',
            table: 'transfer_order_items',
            values: { transfer_order_id: transferOrderId, vehicle_id: vehicleId, status: 'PLANNED' },
          });
        } else if (existing.status === 'CANCELLED') {
          ops.push({
            op: 'update',
            table: 'transfer_order_items',
            match: { transfer_item_id: existing.transfer_item_id, status: 'CANCELLED' },
            values: { status: 'PLANNED' },
          });
        }
      }
    }
    await applyWritePlan(client, ops);

    const { data: updatedOrder, error: reloadError } = await client
      .from('transfer_orders')
      .select('*, items:transfer_order_items(*)')
      .eq('transfer_order_id', transferOrderId)
      .single();
    this.throwIfReadError(reloadError, 'lệnh điều chuyển sau khi cập nhật');
    const updatedItems = (updatedOrder?.items || []).filter((it: any) => it.status !== 'CANCELLED');

    return {
      ...(updatedOrder || order),
      items: updatedItems,
    };
  }

  /**
   * TODO [TRANSFER-02] Approve Transfer Order (Manager / Admin)
   * Assigned to: THUẬN
   */
  async approveTransferOrder(
    transferOrderId: string,
    approverStaffId: string,
    callerUser?: BranchScopedUser,
  ): Promise<any> {
    const client = this.supabaseService.getClient();
    const { data: order } = await client
      .from('transfer_orders')
      .select('*, items:transfer_order_items(*)')
      .eq('transfer_order_id', transferOrderId)
      .single();

    if (!order) {
      throw new NotFoundException(`Không tìm thấy lệnh điều chuyển '${transferOrderId}'`);
    }

    assertBranchAccess(
      callerUser,
      [order.from_branch_id, order.to_branch_id],
      'Bạn không có quyền phê duyệt lệnh điều chuyển thuộc chi nhánh khác',
    );

    if (order.status !== 'PENDING') {
      throw new BadRequestException(
        `Không thể duyệt lệnh điều chuyển ở trạng thái '${order.status}'. Phải ở trạng thái PENDING.`,
      );
    }

    const items = (order.items || []).filter((it: any) => it.status !== 'CANCELLED');
    if (items.length === 0) {
      throw new BadRequestException('Lệnh điều chuyển không có xe nào để duyệt');
    }
    // CRITICAL: Re-check destination branch capacity at approval time ([TRANSFER-02]),
    // [BE1-21] tính cả xe của các lệnh khác đã duyệt / đang chuyển tới cùng trạm.
    await this.assertDestinationCapacity(order.to_branch_id, items.length, transferOrderId);

    // [BE1-21] Kiểm tra lại trạm đi: từ lúc tạo lệnh có thể đã có đơn đặt mới cần các xe này.
    const { data: orderVehicles, error: orderVehiclesError } = await client
      .from('vehicles')
      .select('*')
      .in('vehicle_id', items.map((it: any) => it.vehicle_id));
    this.throwIfReadError(orderVehiclesError, 'danh sách xe của lệnh');
    const approveModelCounts = new Map<string, number>();
    for (const v of orderVehicles || []) {
      approveModelCounts.set(v.model_id, (approveModelCounts.get(v.model_id) || 0) + 1);
    }
    await this.verifySourceBranchNoUpcomingShortage(
      order.from_branch_id,
      approveModelCounts,
      order.expected_departure_at || undefined,
      order.expected_arrival_at || undefined,
      transferOrderId,
    );

    const approvedAt = new Date().toISOString();
    // [BE1-12] Một transaction: mỗi xe phải còn AVAILABLE lúc giữ chỗ (xe vừa bị gán cho đơn
    // thuê khác thì cả lệnh không được duyệt, 409) và lệnh phải còn PENDING.
    await applyWritePlan(client, [
      ...items.map(
        (it: any): WritePlanOp => ({
          op: 'update',
          table: 'vehicles',
          label: `reserve transfer vehicle ${it.vehicle_id}`,
          match: { vehicle_id: it.vehicle_id, status: 'AVAILABLE' },
          min_rows: 1,
          values: { status: 'RESERVED' },
        }),
      ),
      {
        op: 'update',
        table: 'transfer_orders',
        label: 'approve transfer order',
        match: { transfer_order_id: transferOrderId, status: 'PENDING' },
        min_rows: 1,
        values: {
          status: 'APPROVED',
          approved_by: approverStaffId,
          approved_at: approvedAt,
        },
      },
    ]);

    return {
      success: true,
      message: 'Đã duyệt lệnh điều chuyển và giữ xe để xuất phát',
      transfer_order_id: transferOrderId,
      status: 'APPROVED',
      approved_by: approverStaffId,
      approved_at: approvedAt,
    };
  }

  /**
   * TODO [TRANSFER-03] Dispatch Vehicles (Outbound Departure)
   * Assigned to: THUẬN
   */
  async dispatchTransfer(
    transferOrderId: string,
    dto: DispatchTransferOrderDto,
    callerUser?: BranchScopedUser,
  ): Promise<any> {
    const client = this.supabaseService.getClient();
    const { data: order } = await client
      .from('transfer_orders')
      .select('*, items:transfer_order_items(*)')
      .eq('transfer_order_id', transferOrderId)
      .single();

    if (!order) {
      throw new NotFoundException(`Không tìm thấy lệnh điều chuyển '${transferOrderId}'`);
    }

    assertBranchAccess(
      callerUser,
      [order.from_branch_id],
      'Chỉ nhân viên chi nhánh xuất bến mới được phép xác nhận xuất xe điều chuyển',
    );

    if (order.status !== 'APPROVED') {
      throw new BadRequestException(
        `Không thể xuất phát lệnh điều chuyển ở trạng thái '${order.status}'. Phải ở trạng thái APPROVED.`,
      );
    }

    const orderItems = (order.items || []).filter((it: any) => it.status !== 'CANCELLED');
    const nowIso = new Date().toISOString();
    const dispatchItems = dto.items || [];

    if (dispatchItems.length === 0) {
      throw new BadRequestException('Cần ghi nhận ít nhất một xe xuất bến');
    }
    const dispatchIds = dispatchItems.map((it) => it.vehicle_id);
    if (new Set(dispatchIds).size !== dispatchIds.length) {
      throw new BadRequestException('Mỗi xe chỉ được khai một lần khi xuất bến');
    }

    const itemOps: WritePlanOp[] = [];
    const vehicleOps: WritePlanOp[] = [];
    for (const dispatchItem of dispatchItems) {
      const matched = orderItems.find((it: any) => it.vehicle_id === dispatchItem.vehicle_id);
      if (!matched) {
        throw new BadRequestException(
          `Xe '${dispatchItem.vehicle_id}' không thuộc lệnh điều chuyển '${transferOrderId}'`,
        );
      }

      const { data: vehicle, error: vehicleError } = await client
        .from('vehicles')
        .select('*')
        .eq('vehicle_id', dispatchItem.vehicle_id)
        .single();
      if (vehicleError || !vehicle) {
        throw new BadRequestException(
          `Không đọc được thông tin xe '${dispatchItem.vehicle_id}': ${vehicleError?.message || 'không tìm thấy'}`,
        );
      }

      if (dispatchItem.odometer_at_dispatch < Number(vehicle.odometer || 0)) {
        throw new BadRequestException(
          `ODO lúc xuất phát (${dispatchItem.odometer_at_dispatch}) không được nhỏ hơn ODO hiện tại của xe (${vehicle.odometer})`,
        );
      }

      itemOps.push({
        op: 'update',
        table: 'transfer_order_items',
        label: `dispatch transfer item ${dispatchItem.vehicle_id}`,
        match: { transfer_item_id: matched.transfer_item_id, status: 'PLANNED' },
        min_rows: 1,
        values: {
          odometer_at_dispatch: dispatchItem.odometer_at_dispatch,
          dispatched_at: nowIso,
          status: 'DISPATCHED',
        },
      });
      vehicleOps.push({
        op: 'update',
        table: 'vehicles',
        label: `vehicle ${dispatchItem.vehicle_id} leaves source branch`,
        match: { vehicle_id: dispatchItem.vehicle_id, status: 'RESERVED' },
        min_rows: 1,
        values: {
          status: 'IN_TRANSIT',
          odometer: dispatchItem.odometer_at_dispatch,
        },
      });
    }

    // Xe đã duyệt nhưng không lên xe tải: huỷ hạng mục và nhả xe ở trạm nguồn,
    // để xe không bị kẹt RESERVED khi lệnh đã xuất phát.
    const leftBehind = orderItems.filter((it: any) => !dispatchIds.includes(it.vehicle_id));
    const releaseOps: WritePlanOp[] = [];
    for (const it of leftBehind) {
      releaseOps.push({
        op: 'update',
        table: 'transfer_order_items',
        match: { transfer_item_id: it.transfer_item_id, status: 'PLANNED' },
        values: { status: 'CANCELLED' },
      });
      releaseOps.push({
        op: 'update',
        table: 'vehicles',
        match: { vehicle_id: it.vehicle_id, status: 'RESERVED' },
        values: { status: 'AVAILABLE' },
      });
    }

    // [BE1-12] Một transaction. Các bước chặn đặt trước: hạng mục còn PLANNED, xe còn RESERVED
    // (chặn xuất phát hai lần), lệnh còn APPROVED; sau đó mới nhả xe không lên xe tải.
    await applyWritePlan(client, [
      ...itemOps,
      ...vehicleOps,
      {
        op: 'update',
        table: 'transfer_orders',
        label: 'dispatch transfer order',
        match: { transfer_order_id: transferOrderId, status: 'APPROVED' },
        min_rows: 1,
        values: { status: 'IN_TRANSIT' },
      },
      ...releaseOps,
    ]);

    return {
      success: true,
      message: 'Đã xuất phát đoàn xe, các xe chuyển sang IN_TRANSIT',
      transfer_order_id: transferOrderId,
      status: 'IN_TRANSIT',
      left_behind_vehicle_ids: leftBehind.map((it: any) => it.vehicle_id),
    };
  }

  /**
   * TODO [TRANSFER-04] Receive & Complete Transfer (Inbound Arrival)
   * Assigned to: THUẬN
   */
  async receiveTransfer(
    transferOrderId: string,
    dto: ReceiveTransferOrderDto,
    callerUser?: BranchScopedUser,
  ): Promise<any> {
    const client = this.supabaseService.getClient();
    const { data: order } = await client
      .from('transfer_orders')
      .select('*, items:transfer_order_items(*)')
      .eq('transfer_order_id', transferOrderId)
      .single();

    if (!order) {
      throw new NotFoundException(`Không tìm thấy lệnh điều chuyển '${transferOrderId}'`);
    }

    assertBranchAccess(
      callerUser,
      [order.to_branch_id],
      'Chỉ nhân viên chi nhánh đích mới được phép tiếp nhận xe điều chuyển',
    );

    if (order.status !== 'IN_TRANSIT') {
      throw new BadRequestException(
        `Không thể nhận lệnh điều chuyển ở trạng thái '${order.status}'. Phải ở trạng thái IN_TRANSIT.`,
      );
    }

    // Chỉ các xe đã thật sự xuất bến mới cần khai ở trạm đích
    const dispatchedItems = (order.items || []).filter((it: any) => it.status === 'DISPATCHED');
    const nowIso = new Date().toISOString();
    const receivedItems = dto.items || [];
    const missingIds = Array.from(new Set(dto.missing_vehicle_ids || []));
    const receivedIds = receivedItems.map((it) => it.vehicle_id);

    if (new Set(receivedIds).size !== receivedIds.length) {
      throw new BadRequestException('Mỗi xe chỉ được khai một lần khi nhận');
    }
    const declaredTwice = receivedIds.filter((id) => missingIds.includes(id));
    if (declaredTwice.length > 0) {
      throw new BadRequestException(
        `Xe '${declaredTwice[0]}' không thể vừa được nhận vừa bị khai thiếu`,
      );
    }

    // [BE1-12] Bắt buộc khai đủ mọi xe đã xuất bến: nhận được, hoặc khai thiếu (MISSING)
    for (const id of [...receivedIds, ...missingIds]) {
      if (!dispatchedItems.some((it: any) => it.vehicle_id === id)) {
        throw new BadRequestException(
          `Xe '${id}' không thuộc lệnh điều chuyển '${transferOrderId}' hoặc chưa xuất bến`,
        );
      }
    }
    const undeclared = dispatchedItems.filter(
      (it: any) => !receivedIds.includes(it.vehicle_id) && !missingIds.includes(it.vehicle_id),
    );
    if (undeclared.length > 0) {
      throw new BadRequestException(
        `Cần khai đủ mọi xe của lệnh điều chuyển: còn ${undeclared.length} xe chưa khai nhận hoặc khai thiếu (${undeclared
          .map((it: any) => it.vehicle_id)
          .join(', ')})`,
      );
    }

    // Validate all ODO readings before writing anything
    for (const recvItem of receivedItems) {
      const matched = dispatchedItems.find((it: any) => it.vehicle_id === recvItem.vehicle_id);
      const dispatchOdo = Number(matched.odometer_at_dispatch ?? 0);
      if (recvItem.odometer_at_receipt < dispatchOdo) {
        throw new BadRequestException(
          `ODO lúc đến (${recvItem.odometer_at_receipt}) của xe '${recvItem.vehicle_id}' không được nhỏ hơn ODO lúc xuất phát (${dispatchOdo})`,
        );
      }
    }

    const itemOps: WritePlanOp[] = [];
    const vehicleOps: WritePlanOp[] = [];
    for (const recvItem of receivedItems) {
      const matched = dispatchedItems.find((it: any) => it.vehicle_id === recvItem.vehicle_id);
      const isDamaged = recvItem.is_damaged === true;

      itemOps.push({
        op: 'update',
        table: 'transfer_order_items',
        label: `receive transfer item ${recvItem.vehicle_id}`,
        match: { transfer_item_id: matched.transfer_item_id, status: 'DISPATCHED' },
        min_rows: 1,
        values: {
          odometer_at_receipt: recvItem.odometer_at_receipt,
          received_at: nowIso,
          status: isDamaged ? 'DAMAGED' : 'RECEIVED',
          condition_note: recvItem.condition_note || null,
        },
      });
      vehicleOps.push({
        op: 'update',
        table: 'vehicles',
        match: { vehicle_id: recvItem.vehicle_id },
        values: {
          current_branch_id: order.to_branch_id,
          status: isDamaged ? 'MAINTENANCE' : 'AVAILABLE',
          odometer: recvItem.odometer_at_receipt,
        },
      });
    }

    // Xe không đến trạm đích: hạng mục MISSING, xe LOST (không còn kẹt IN_TRANSIT)
    for (const id of missingIds) {
      const matched = dispatchedItems.find((it: any) => it.vehicle_id === id);
      itemOps.push({
        op: 'update',
        table: 'transfer_order_items',
        label: `mark transfer item ${id} missing`,
        match: { transfer_item_id: matched.transfer_item_id, status: 'DISPATCHED' },
        min_rows: 1,
        values: {
          status: 'MISSING',
          condition_note: dto.missing_note || 'Không có mặt khi trạm đích tiếp nhận',
        },
      });
      vehicleOps.push({
        op: 'update',
        table: 'vehicles',
        match: { vehicle_id: id, status: 'IN_TRANSIT' },
        values: { status: 'LOST' },
      });
    }

    // [BE1-12] Một transaction. Thứ tự: giành từng hạng mục (chặn nhận hai lần), cập nhật xe,
    // rồi mới hoàn tất lệnh (trigger chỉ đụng hạng mục RECEIVED / DAMAGED).
    await applyWritePlan(client, [
      ...itemOps,
      ...vehicleOps,
      {
        op: 'update',
        table: 'transfer_orders',
        label: 'complete transfer order',
        match: { transfer_order_id: transferOrderId, status: 'IN_TRANSIT' },
        min_rows: 1,
        values: {
          status: 'COMPLETED',
          completed_at: nowIso,
        },
      },
    ]);

    return {
      success: true,
      message:
        missingIds.length > 0
          ? `Đã hoàn tất lệnh điều chuyển, ${missingIds.length} xe được ghi nhận thiếu (MISSING)`
          : 'Đã hoàn tất lệnh điều chuyển và các xe đã đến chi nhánh đích',
      transfer_order_id: transferOrderId,
      status: 'COMPLETED',
      completed_at: nowIso,
      missing_vehicle_ids: missingIds,
    };
  }

  /**
   * TODO [TRANSFER-05] Cancel Transfer Order
   * Assigned to: THUẬN
   */
  async cancelTransferOrder(
    transferOrderId: string,
    reason?: string,
    callerUser?: BranchScopedUser,
  ): Promise<any> {
    const client = this.supabaseService.getClient();
    const { data: order } = await client
      .from('transfer_orders')
      .select('*, items:transfer_order_items(*)')
      .eq('transfer_order_id', transferOrderId)
      .single();

    if (!order) {
      throw new NotFoundException(`Không tìm thấy lệnh điều chuyển '${transferOrderId}'`);
    }

    assertBranchAccess(
      callerUser,
      [order.from_branch_id, order.to_branch_id],
      'Bạn không có quyền hủy lệnh điều chuyển thuộc chi nhánh khác',
    );

    if (!['PENDING', 'APPROVED'].includes(order.status)) {
      throw new BadRequestException(
        `Không thể hủy lệnh điều chuyển ở trạng thái '${order.status}'. Chỉ lệnh PENDING hoặc APPROVED mới được hủy.`,
      );
    }

    const items = order.items || [];
    // [BE1-12] Một transaction; lệnh phải còn PENDING / APPROVED lúc ghi (không huỷ lệnh vừa xuất phát)
    const ops: WritePlanOp[] = [
      {
        op: 'update',
        table: 'transfer_orders',
        label: 'cancel transfer order',
        match: { transfer_order_id: transferOrderId, status: { in: ['PENDING', 'APPROVED'] } },
        min_rows: 1,
        values: {
          status: 'CANCELLED',
          note: reason ? `${order.note ? order.note + ' | ' : ''}Cancelled: ${reason}` : order.note,
        },
      },
    ];
    for (const item of items) {
      ops.push({
        op: 'update',
        table: 'transfer_order_items',
        match: { transfer_item_id: item.transfer_item_id },
        values: { status: 'CANCELLED' },
      });
      // Nhả xe đã giữ chỗ cho lệnh (chỉ khi xe vẫn đang RESERVED)
      if (order.status === 'APPROVED' && item.status !== 'CANCELLED') {
        ops.push({
          op: 'update',
          table: 'vehicles',
          match: { vehicle_id: item.vehicle_id, status: 'RESERVED' },
          values: { status: 'AVAILABLE' },
        });
      }
    }
    await applyWritePlan(client, ops);

    return {
      success: true,
      message: 'Đã hủy lệnh điều chuyển',
      transfer_order_id: transferOrderId,
      status: 'CANCELLED',
    };
  }

  /**
   * TODO [TRANSFER-06] Query Transfer Orders with Filters
   * Assigned to: THUẬN
   */
  async findAll(
    filters?: {
      fromBranchId?: string;
      toBranchId?: string;
      status?: string;
    },
    callerUser?: BranchScopedUser,
  ): Promise<any[]> {
    const scopedBranchId = getRestrictedBranchId(callerUser);
    if (
      scopedBranchId &&
      ((filters?.fromBranchId &&
        filters.fromBranchId !== scopedBranchId &&
        filters.toBranchId !== scopedBranchId) ||
        (filters?.toBranchId &&
          filters.toBranchId !== scopedBranchId &&
          filters.fromBranchId !== scopedBranchId))
    ) {
      throw new ForbiddenException('Bạn không có quyền xem lệnh điều chuyển của chi nhánh khác');
    }

    const client = this.supabaseService.getClient();
    let req = client
      .from('transfer_orders')
      .select(
        '*, items:transfer_order_items(*, vehicle:vehicles(*)), from_branch:branches!from_branch_id(*), to_branch:branches!to_branch_id(*)',
      );

    if (filters?.fromBranchId) {
      req = req.eq('from_branch_id', filters.fromBranchId);
    }
    if (filters?.toBranchId) {
      req = req.eq('to_branch_id', filters.toBranchId);
    }
    if (filters?.status) {
      req = req.eq('status', filters.status);
    }

    const { data, error } = await req.order('created_at', { ascending: false });
    if (error) {
      throw new BadRequestException(error.message);
    }
    let rows = data || [];
    if (scopedBranchId) {
      rows = rows.filter(
        (order: any) =>
          order.from_branch_id === scopedBranchId || order.to_branch_id === scopedBranchId,
      );
    }
    return rows;
  }

  /**
   * TODO [TRANSFER-07] Get Single Transfer Order Detail
   * Assigned to: THUẬN
   */
  async findOne(transferOrderId: string, callerUser?: BranchScopedUser): Promise<any> {
    const client = this.supabaseService.getClient();
    const { data, error } = await client
      .from('transfer_orders')
      .select(
        '*, items:transfer_order_items(*, vehicle:vehicles(*, model:vehicle_models(*))), from_branch:branches!from_branch_id(*), to_branch:branches!to_branch_id(*)',
      )
      .eq('transfer_order_id', transferOrderId)
      .single();

    if (error || !data) {
      throw new NotFoundException(`Không tìm thấy lệnh điều chuyển '${transferOrderId}'`);
    }
    assertBranchAccess(
      callerUser,
      [data.from_branch_id, data.to_branch_id],
      'Bạn không có quyền xem lệnh điều chuyển thuộc chi nhánh khác',
    );
    return data;
  }
}
