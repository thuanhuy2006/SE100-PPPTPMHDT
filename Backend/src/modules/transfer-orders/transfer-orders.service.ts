import {
  Injectable,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  NotImplementedException,
} from '@nestjs/common';
import { BranchAlertItem, BranchCapacityResponse } from '@shared/types';
import { SupabaseService } from '../../core/supabase/supabase.service';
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
      throw new NotFoundException(`Branch '${branchId}' not found`);
    }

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
        if (it.status === 'CANCELLED') continue;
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
            buffer_days: ag.buffer_days ?? 1,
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
          `Cannot transfer ${transferCount} vehicle(s) of model '${modelId}' from source branch '${fromBranchId}': only ${avail.remainingSlots} unreserved slot(s) remain after accounting for upcoming bookings`,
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
        if (it.status === 'CANCELLED') continue;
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
            buffer_days: ag.buffer_days ?? 1,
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
          message: `Branch '${branch.branch_name}' is at ${occupancyRate}% capacity (${parkedVehicles.length}/${maxCap}, threshold ${targetRate}%)`,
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
            message: `Model '${model.model_name}' at '${branch.branch_name}' has only ${avail.remainingSlots} available slot(s) for the next 3 days`,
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
      throw new BadRequestException('Source branch and destination branch must be different');
    }

    const uniqueVehicleIds = Array.from(new Set(dto.vehicle_ids || []));
    if (uniqueVehicleIds.length === 0) {
      throw new BadRequestException('vehicle_ids must contain at least one vehicle');
    }

    // 1. Destination branch max_capacity hard-block check ([TRANSFER-01])
    const destCap = await this.safeCheckBranchCapacity(
      dto.to_branch_id,
      uniqueVehicleIds.length,
    );
    if (!destCap.canAccept) {
      throw new ConflictException(
        `Destination branch cannot accept ${uniqueVehicleIds.length} vehicle(s): only ${destCap.remainingSlots} parking slot(s) remaining (${destCap.currentCount}/${destCap.maxCapacity})`,
      );
    }

    // 2. Validate physical vehicles state at source branch
    const client = this.supabaseService.getClient();
    const { data: selectedVehicles } = await client
      .from('vehicles')
      .select('*')
      .in('vehicle_id', uniqueVehicleIds);

    if (!selectedVehicles || selectedVehicles.length !== uniqueVehicleIds.length) {
      throw new BadRequestException('One or more requested vehicles do not exist');
    }

    const modelCounts = new Map<string, number>();
    for (const v of selectedVehicles) {
      if (v.current_branch_id !== dto.from_branch_id) {
        throw new BadRequestException(
          `Vehicle '${v.license_plate}' is not currently located at source branch`,
        );
      }
      if (v.status !== 'AVAILABLE') {
        throw new BadRequestException(
          `Vehicle '${v.license_plate}' must be AVAILABLE to transfer (current status: '${v.status}')`,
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

    // 4. Persist transfer_orders & transfer_order_items
    const { data: order, error: orderError } = await client
      .from('transfer_orders')
      .insert({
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
      })
      .select('*')
      .single();

    if (orderError || !order) {
      throw new BadRequestException(orderError?.message || 'Failed to create transfer order');
    }

    const itemsPayload = uniqueVehicleIds.map((vehicleId) => ({
      transfer_order_id: order.transfer_order_id,
      vehicle_id: vehicleId,
      status: 'PLANNED',
    }));

    const { data: items } = await client
      .from('transfer_order_items')
      .insert(itemsPayload)
      .select('*');

    return {
      ...order,
      items: items || [],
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
      throw new NotFoundException(`Transfer order '${transferOrderId}' not found`);
    }

    assertBranchAccess(
      callerUser,
      [order.from_branch_id, order.to_branch_id],
      'Bạn không có quyền cập nhật lệnh điều chuyển thuộc chi nhánh khác',
    );

    if (order.status !== 'PENDING') {
      throw new BadRequestException(
        `Cannot update transfer order in status '${order.status}'. Only PENDING orders can be modified.`,
      );
    }

    const nextDeparture = dto.expected_departure_at ?? order.expected_departure_at;
    const nextArrival = dto.expected_arrival_at ?? order.expected_arrival_at;

    let updatedItems = order.items || [];
    if (dto.vehicle_ids !== undefined) {
      const uniqueVehicleIds = Array.from(new Set(dto.vehicle_ids));
      if (uniqueVehicleIds.length === 0) {
        throw new BadRequestException('vehicle_ids must contain at least one vehicle');
      }

      const destCap = await this.safeCheckBranchCapacity(
        order.to_branch_id,
        uniqueVehicleIds.length,
      );
      if (!destCap.canAccept) {
        throw new ConflictException(
          `Destination branch cannot accept ${uniqueVehicleIds.length} vehicle(s): only ${destCap.remainingSlots} parking slot(s) remaining (${destCap.currentCount}/${destCap.maxCapacity})`,
        );
      }

      const { data: selectedVehicles } = await client
        .from('vehicles')
        .select('*')
        .in('vehicle_id', uniqueVehicleIds);

      if (!selectedVehicles || selectedVehicles.length !== uniqueVehicleIds.length) {
        throw new BadRequestException('One or more requested vehicles do not exist');
      }

      const modelCounts = new Map<string, number>();
      for (const v of selectedVehicles) {
        if (v.current_branch_id !== order.from_branch_id) {
          throw new BadRequestException(
            `Vehicle '${v.license_plate}' is not currently located at source branch`,
          );
        }
        if (v.status !== 'AVAILABLE') {
          throw new BadRequestException(
            `Vehicle '${v.license_plate}' must be AVAILABLE to transfer (current status: '${v.status}')`,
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

      await client.from('transfer_order_items').delete().eq('transfer_order_id', transferOrderId);
      const itemsPayload = uniqueVehicleIds.map((vehicleId) => ({
        transfer_order_id: transferOrderId,
        vehicle_id: vehicleId,
        status: 'PLANNED',
      }));
      const { data: insertedItems } = await client
        .from('transfer_order_items')
        .insert(itemsPayload)
        .select('*');
      updatedItems = insertedItems || [];
    }

    const orderPayload: Record<string, any> = {};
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

    let updatedOrder = order;
    if (Object.keys(orderPayload).length > 0) {
      const { data: savedOrder, error: updateErr } = await client
        .from('transfer_orders')
        .update(orderPayload)
        .eq('transfer_order_id', transferOrderId)
        .select('*')
        .single();
      if (updateErr || !savedOrder) {
        throw new BadRequestException(updateErr?.message || 'Failed to update transfer order');
      }
      updatedOrder = savedOrder;
    }

    return {
      ...updatedOrder,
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
      throw new NotFoundException(`Transfer order '${transferOrderId}' not found`);
    }

    assertBranchAccess(
      callerUser,
      [order.from_branch_id, order.to_branch_id],
      'Bạn không có quyền phê duyệt lệnh điều chuyển thuộc chi nhánh khác',
    );

    if (order.status !== 'PENDING') {
      throw new BadRequestException(
        `Cannot approve transfer order in status '${order.status}'. Must be PENDING.`,
      );
    }

    const items = order.items || [];
    // CRITICAL: Re-check destination branch capacity at approval time ([TRANSFER-02])
    const destCap = await this.safeCheckBranchCapacity(order.to_branch_id, items.length);
    if (!destCap.canAccept) {
      throw new ConflictException(
        `Destination branch is full (${destCap.currentCount}/${destCap.maxCapacity}): cannot approve transfer of ${items.length} vehicle(s)`,
      );
    }

    const approvedAt = new Date().toISOString();
    await client
      .from('transfer_orders')
      .update({
        status: 'APPROVED',
        approved_by: approverStaffId,
        approved_at: approvedAt,
      })
      .eq('transfer_order_id', transferOrderId);

    const vehicleIds = items.map((it: any) => it.vehicle_id);
    if (vehicleIds.length > 0) {
      await client
        .from('vehicles')
        .update({ status: 'RESERVED' })
        .in('vehicle_id', vehicleIds);
    }

    return {
      success: true,
      message: 'Transfer order approved and vehicles reserved for dispatch',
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
      throw new NotFoundException(`Transfer order '${transferOrderId}' not found`);
    }

    assertBranchAccess(
      callerUser,
      [order.from_branch_id],
      'Chỉ nhân viên chi nhánh xuất bến mới được phép xác nhận xuất xe điều chuyển',
    );

    if (order.status !== 'APPROVED') {
      throw new BadRequestException(
        `Cannot dispatch transfer order in status '${order.status}'. Must be APPROVED.`,
      );
    }

    const orderItems = order.items || [];
    const nowIso = new Date().toISOString();

    for (const dispatchItem of dto.items || []) {
      const matched = orderItems.find((it: any) => it.vehicle_id === dispatchItem.vehicle_id);
      if (!matched) {
        throw new BadRequestException(
          `Vehicle '${dispatchItem.vehicle_id}' does not belong to transfer order '${transferOrderId}'`,
        );
      }

      const { data: vehicle } = await client
        .from('vehicles')
        .select('*')
        .eq('vehicle_id', dispatchItem.vehicle_id)
        .single();

      if (vehicle && dispatchItem.odometer_at_dispatch < Number(vehicle.odometer || 0)) {
        throw new BadRequestException(
          `Dispatch odometer (${dispatchItem.odometer_at_dispatch}) cannot be less than current vehicle odometer (${vehicle.odometer})`,
        );
      }

      await client
        .from('transfer_order_items')
        .update({
          odometer_at_dispatch: dispatchItem.odometer_at_dispatch,
          dispatched_at: nowIso,
          status: 'DISPATCHED',
        })
        .eq('transfer_item_id', matched.transfer_item_id);

      await client
        .from('vehicles')
        .update({
          status: 'IN_TRANSIT',
          odometer: dispatchItem.odometer_at_dispatch,
        })
        .eq('vehicle_id', dispatchItem.vehicle_id);
    }

    await client
      .from('transfer_orders')
      .update({ status: 'IN_TRANSIT' })
      .eq('transfer_order_id', transferOrderId);

    return {
      success: true,
      message: 'Convoy dispatched and vehicles marked IN_TRANSIT',
      transfer_order_id: transferOrderId,
      status: 'IN_TRANSIT',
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
      throw new NotFoundException(`Transfer order '${transferOrderId}' not found`);
    }

    assertBranchAccess(
      callerUser,
      [order.to_branch_id],
      'Chỉ nhân viên chi nhánh đích mới được phép tiếp nhận xe điều chuyển',
    );

    if (order.status !== 'IN_TRANSIT') {
      throw new BadRequestException(
        `Cannot receive transfer order in status '${order.status}'. Must be IN_TRANSIT.`,
      );
    }

    const orderItems = order.items || [];
    const nowIso = new Date().toISOString();

    // First validate all ODO readings before applying updates
    for (const recvItem of dto.items || []) {
      const matched = orderItems.find((it: any) => it.vehicle_id === recvItem.vehicle_id);
      if (!matched) {
        throw new BadRequestException(
          `Vehicle '${recvItem.vehicle_id}' does not belong to transfer order '${transferOrderId}'`,
        );
      }

      const dispatchOdo = Number(matched.odometer_at_dispatch ?? 0);
      if (recvItem.odometer_at_receipt < dispatchOdo) {
        throw new BadRequestException(
          `Arrival odometer (${recvItem.odometer_at_receipt}) for vehicle '${recvItem.vehicle_id}' cannot be less than departure odometer (${dispatchOdo})`,
        );
      }
    }

    for (const recvItem of dto.items || []) {
      const matched = orderItems.find((it: any) => it.vehicle_id === recvItem.vehicle_id);
      const isDamaged = recvItem.is_damaged === true;

      await client
        .from('transfer_order_items')
        .update({
          odometer_at_receipt: recvItem.odometer_at_receipt,
          received_at: nowIso,
          status: isDamaged ? 'DAMAGED' : 'RECEIVED',
          condition_note: recvItem.condition_note || null,
        })
        .eq('transfer_item_id', matched.transfer_item_id);

      await client
        .from('vehicles')
        .update({
          current_branch_id: order.to_branch_id,
          status: isDamaged ? 'MAINTENANCE' : 'AVAILABLE',
          odometer: recvItem.odometer_at_receipt,
        })
        .eq('vehicle_id', recvItem.vehicle_id);
    }

    await client
      .from('transfer_orders')
      .update({
        status: 'COMPLETED',
        completed_at: nowIso,
      })
      .eq('transfer_order_id', transferOrderId);

    return {
      success: true,
      message: 'Transfer order completed and vehicles received at destination branch',
      transfer_order_id: transferOrderId,
      status: 'COMPLETED',
      completed_at: nowIso,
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
      throw new NotFoundException(`Transfer order '${transferOrderId}' not found`);
    }

    assertBranchAccess(
      callerUser,
      [order.from_branch_id, order.to_branch_id],
      'Bạn không có quyền hủy lệnh điều chuyển thuộc chi nhánh khác',
    );

    if (!['PENDING', 'APPROVED'].includes(order.status)) {
      throw new BadRequestException(
        `Cannot cancel transfer order in status '${order.status}'. Only PENDING or APPROVED orders can be cancelled.`,
      );
    }

    const items = order.items || [];
    if (order.status === 'APPROVED' && items.length > 0) {
      const vehicleIds = items.map((it: any) => it.vehicle_id);
      await client
        .from('vehicles')
        .update({ status: 'AVAILABLE' })
        .in('vehicle_id', vehicleIds);
    }

    for (const item of items) {
      await client
        .from('transfer_order_items')
        .update({ status: 'CANCELLED' })
        .eq('transfer_item_id', item.transfer_item_id);
    }

    await client
      .from('transfer_orders')
      .update({
        status: 'CANCELLED',
        note: reason ? `${order.note ? order.note + ' | ' : ''}Cancelled: ${reason}` : order.note,
      })
      .eq('transfer_order_id', transferOrderId);

    return {
      success: true,
      message: 'Transfer order cancelled',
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
      throw new NotFoundException(`Transfer order '${transferOrderId}' not found`);
    }
    assertBranchAccess(
      callerUser,
      [data.from_branch_id, data.to_branch_id],
      'Bạn không có quyền xem lệnh điều chuyển thuộc chi nhánh khác',
    );
    return data;
  }
}
