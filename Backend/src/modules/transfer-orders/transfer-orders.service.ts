import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreateTransferOrderDto } from './dto/create-transfer-order.dto';
import { DispatchTransferOrderDto } from './dto/dispatch-transfer.dto';
import { ReceiveTransferOrderDto } from './dto/receive-transfer.dto';
import { BranchesService } from '../branches/branches.service';

/**
 * ============================================================================
 * TRANSFER ORDERS SERVICE (HIGH COMPLEXITY - LOGISTICS & REBALANCING)
 * ============================================================================
 * Assigned to: THUẬN
 * Domain: Fleet Rebalancing Between Branches & Capacity Control
 * ============================================================================
 */
@Injectable()
export class TransferOrdersService {
  constructor(
    private supabaseService: SupabaseService,
    private branchesService: BranchesService,
  ) {}

  /**
   * [TRANSFER-01] Create Transfer Order Request
   * Assigned to: THUẬN
   */
  async createTransferOrder(dto: CreateTransferOrderDto, staffId: string): Promise<any> {
    const client = this.supabaseService.getClient();

    if (dto.from_branch_id === dto.to_branch_id) {
      throw new BadRequestException('Trạm nguồn và trạm đích điều chuyển không được trùng nhau');
    }

    if (!dto.vehicle_ids || dto.vehicle_ids.length === 0) {
      throw new BadRequestException('Danh sách xe điều chuyển không được để trống');
    }

    // Capacity guard at destination
    const capacityCheck = await this.branchesService.checkBranchCapacity(
      dto.to_branch_id,
      dto.vehicle_ids.length,
    );

    if (!capacityCheck.canAccept) {
      throw new ConflictException(
        `Chi nhánh đích đã vượt sức chứa tối đa! Hiện có: ${capacityCheck.currentCount}/${capacityCheck.maxCapacity} xe, chỉ còn ${capacityCheck.remainingSlots} chỗ trống.`,
      );
    }

    // Validate physical vehicles
    const { data: vehicles, error: vError } = await client
      .from('vehicles')
      .select('*')
      .in('vehicle_id', dto.vehicle_ids);

    if (vError || !vehicles || vehicles.length !== dto.vehicle_ids.length) {
      throw new BadRequestException('Một hoặc nhiều xe trong danh sách không tồn tại');
    }

    for (const v of vehicles) {
      if (v.current_branch_id !== dto.from_branch_id) {
        throw new BadRequestException(`Xe ${v.license_plate} không thuộc trạm xuất phát`);
      }
      if (v.status !== 'AVAILABLE') {
        throw new BadRequestException(`Xe ${v.license_plate} không ở trạng thái AVAILABLE (status: ${v.status})`);
      }
    }

    const { data: order, error: orderError } = await client
      .from('transfer_orders')
      .insert([
        {
          from_branch_id: dto.from_branch_id,
          to_branch_id: dto.to_branch_id,
          created_by: staffId,
          status: 'PENDING',
          note: dto.note,
        },
      ])
      .select()
      .single();

    if (orderError || !order) {
      throw new BadRequestException(`Tạo lệnh điều chuyển thất bại: ${orderError?.message}`);
    }

    const itemsToInsert = dto.vehicle_ids.map((vid) => ({
      transfer_order_id: order.transfer_order_id,
      vehicle_id: vid,
      status: 'PLANNED',
    }));

    await client.from('transfer_order_items').insert(itemsToInsert);

    return {
      message: 'Tạo lệnh điều chuyển thành công, đang chờ Quản lý phê duyệt.',
      transfer_order_id: order.transfer_order_id,
      from_branch_id: dto.from_branch_id,
      to_branch_id: dto.to_branch_id,
      total_vehicles: dto.vehicle_ids.length,
      status: 'PENDING',
    };
  }

  /**
   * [TRANSFER-02] Approve Transfer Order (Manager / Admin)
   * Assigned to: THUẬN
   */
  async approveTransferOrder(transferOrderId: string, approverStaffId: string): Promise<any> {
    const client = this.supabaseService.getClient();

    const { data: order, error } = await client
      .from('transfer_orders')
      .select('*, transfer_order_items(*)')
      .eq('transfer_order_id', transferOrderId)
      .single();

    if (error || !order) {
      throw new NotFoundException(`Không tìm thấy lệnh điều chuyển ${transferOrderId}`);
    }

    if (order.status !== 'PENDING') {
      throw new BadRequestException(`Lệnh điều chuyển không ở trạng thái PENDING (status: ${order.status})`);
    }

    const itemsCount = order.transfer_order_items?.length || 0;
    const capacityCheck = await this.branchesService.checkBranchCapacity(order.to_branch_id, itemsCount);

    if (!capacityCheck.canAccept) {
      throw new ConflictException(
        `Không thể duyệt! Trạm đích hiện không đủ chỗ chứa cho ${itemsCount} xe (còn ${capacityCheck.remainingSlots} chỗ trống).`,
      );
    }

    const { data: updated } = await client
      .from('transfer_orders')
      .update({
        status: 'APPROVED',
        approved_by: approverStaffId,
        approved_at: new Date().toISOString(),
      })
      .eq('transfer_order_id', transferOrderId)
      .select()
      .single();

    // Lock vehicles to RESERVED
    const vehicleIds = (order.transfer_order_items || []).map((i: any) => i.vehicle_id);
    if (vehicleIds.length > 0) {
      await client.from('vehicles').update({ status: 'RESERVED' }).in('vehicle_id', vehicleIds);
    }

    return {
      message: 'Phê duyệt lệnh điều chuyển thành công!',
      order: updated,
    };
  }

  /**
   * [TRANSFER-03] Dispatch Vehicles
   */
  async dispatchTransfer(transferOrderId: string, dto: DispatchTransferOrderDto): Promise<any> {
    const client = this.supabaseService.getClient();
    const { data: order } = await client
      .from('transfer_orders')
      .select('*')
      .eq('transfer_order_id', transferOrderId)
      .single();

    if (!order || order.status !== 'APPROVED') {
      throw new BadRequestException('Lệnh điều chuyển phải ở trạng thái APPROVED mới được xuất bến');
    }

    for (const item of dto.items) {
      await client
        .from('transfer_order_items')
        .update({
          odometer_at_dispatch: item.odometer_at_dispatch,
          dispatched_at: new Date().toISOString(),
          status: 'DISPATCHED',
        })
        .eq('transfer_order_id', transferOrderId)
        .eq('vehicle_id', item.vehicle_id);

      await client
        .from('vehicles')
        .update({
          status: 'IN_TRANSIT',
          odometer: item.odometer_at_dispatch,
        })
        .eq('vehicle_id', item.vehicle_id);
    }

    await client
      .from('transfer_orders')
      .update({ status: 'IN_TRANSIT' })
      .eq('transfer_order_id', transferOrderId);

    return { message: 'Đã xuất bến thành công' };
  }

  /**
   * [TRANSFER-04] Receive Vehicles at Destination
   */
  async receiveTransfer(transferOrderId: string, dto: ReceiveTransferOrderDto): Promise<any> {
    const client = this.supabaseService.getClient();
    const { data: order } = await client
      .from('transfer_orders')
      .select('*')
      .eq('transfer_order_id', transferOrderId)
      .single();

    if (!order || order.status !== 'IN_TRANSIT') {
      throw new BadRequestException('Lệnh điều chuyển phải ở trạng thái IN_TRANSIT');
    }

    for (const item of dto.items) {
      await client
        .from('transfer_order_items')
        .update({
          odometer_at_receipt: item.odometer_at_receipt,
          received_at: new Date().toISOString(),
          status: 'RECEIVED',
        })
        .eq('transfer_order_id', transferOrderId)
        .eq('vehicle_id', item.vehicle_id);

      await client
        .from('vehicles')
        .update({
          status: 'AVAILABLE',
          current_branch_id: order.to_branch_id,
          odometer: item.odometer_at_receipt,
        })
        .eq('vehicle_id', item.vehicle_id);
    }

    await client
      .from('transfer_orders')
      .update({ status: 'COMPLETED' })
      .eq('transfer_order_id', transferOrderId);

    return { message: 'Đã nhập bến thành công' };
  }

  async cancelTransferOrder(transferOrderId: string, reason?: string): Promise<any> {
    const client = this.supabaseService.getClient();
    const { data: order } = await client
      .from('transfer_orders')
      .select('*, transfer_order_items(*)')
      .eq('transfer_order_id', transferOrderId)
      .single();

    if (!order) throw new NotFoundException('Không tìm thấy lệnh điều chuyển');

    const vehicleIds = (order.transfer_order_items || []).map((i: any) => i.vehicle_id);
    if (vehicleIds.length > 0) {
      await client.from('vehicles').update({ status: 'AVAILABLE' }).in('vehicle_id', vehicleIds);
    }

    await client
      .from('transfer_orders')
      .update({
        status: 'CANCELLED',
        note: reason ? `${order.note || ''} [Hủy: ${reason}]` : order.note,
      })
      .eq('transfer_order_id', transferOrderId);

    return { message: 'Đã hủy lệnh điều chuyển' };
  }

  async findAll(filters?: { fromBranchId?: string; toBranchId?: string; status?: string }): Promise<any[]> {
    const client = this.supabaseService.getClient();
    let q = client
      .from('transfer_orders')
      .select('*, from_branch:branches!from_branch_id(*), to_branch:branches!to_branch_id(*), transfer_order_items(*)')
      .order('created_at', { ascending: false });

    if (filters?.fromBranchId) q = q.eq('from_branch_id', filters.fromBranchId);
    if (filters?.toBranchId) q = q.eq('to_branch_id', filters.toBranchId);
    if (filters?.status) q = q.eq('status', filters.status);

    const { data } = await q;
    return data || [];
  }

  async findOne(id: string): Promise<any> {
    const client = this.supabaseService.getClient();
    const { data } = await client
      .from('transfer_orders')
      .select('*, from_branch:branches!from_branch_id(*), to_branch:branches!to_branch_id(*), transfer_order_items(*, vehicle:vehicles(*))')
      .eq('transfer_order_id', id)
      .single();

    if (!data) throw new NotFoundException('Không tìm thấy lệnh điều chuyển');
    return data;
  }
}
