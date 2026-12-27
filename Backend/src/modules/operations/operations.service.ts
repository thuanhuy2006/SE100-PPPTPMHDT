import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CheckoutAgreementDto } from './dto/checkout.dto';
import { CheckinAgreementDto } from './dto/checkin.dto';
import { CalculateSurchargeDto } from './dto/calculate-surcharge.dto';
import { CreateInspectionPhotoUploadUrlDto } from './dto/create-inspection-photo-upload-url.dto';
import { VehiclesService } from '../vehicles/vehicles.service';
import { DebtsService } from '../debts/debts.service';
import { SurchargePoliciesService } from '../surcharge-policies/surcharge-policies.service';
import { SignedUploadUrlResponse, SurchargeCalculationResult } from '@shared/types';
import { assertBranchAccess, BranchScopedUser } from '../../core/auth/branch-scope.helper';
import { applyWritePlan, WritePlanOp } from '../../core/supabase/write-plan';
import { AUTO_OVERDUE_INCIDENT_DESCRIPTION } from '../incidents/incident.constants';
import {
  INSPECTION_PHOTOS_BUCKET,
  buildStorageObjectPath,
  createSignedUploadUrl,
  normalizeAndValidatePhotoPaths,
  normalizeHandoverSignature,
  resolveSignedViewUrl,
  resolveSignedViewUrls,
} from '../../core/supabase/storage.helper';

const DEFAULT_DEBT_DUE_DAYS = 7;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

function getDefaultDueDateStr(baseDate = new Date(), days = DEFAULT_DEBT_DUE_DAYS): string {
  const vnTarget = new Date(baseDate.getTime() + VN_OFFSET_MS + days * 24 * 60 * 60 * 1000);
  return vnTarget.toISOString().slice(0, 10);
}

/**
 * ============================================================================
 * OPERATIONS SERVICE (MEDIUM COMPLEXITY - FIELD INSPECTION & TURNOVER)
 * ============================================================================
 * Assigned to: TRẠNG
 * Domain: Vehicle Checkout, Checkin Inspection, Accessory Tracking, & Damage Penalties
 * ============================================================================
 */
@Injectable()
export class OperationsService {
  constructor(
    private supabaseService: SupabaseService,
    private vehiclesService: VehiclesService,
    private debtsService: DebtsService,
    private surchargePoliciesService: SurchargePoliciesService,
  ) {}

  /**
   * [BE2-11] Cấp Signed Upload URL để Admin tải ảnh giao/nhận trực tiếp lên Supabase Storage
   * (`inspection-photos`), sau đó chỉ gửi đường dẫn file trong JSON checkout/checkin.
   */
  async createInspectionPhotoUploadUrl(
    agreementId: string,
    dto: CreateInspectionPhotoUploadUrlDto,
    callerUser?: BranchScopedUser,
  ): Promise<SignedUploadUrlResponse> {
    const client = this.supabaseService.getClient();
    const { data: agreement, error } = await client
      .from('rental_agreements')
      .select('agreement_id, pickup_branch_id, return_branch_id, rental_agreement_items(item_id)')
      .eq('agreement_id', agreementId)
      .single();

    if (error || !agreement) {
      throw new NotFoundException(`Không tìm thấy hợp đồng thuê có ID ${agreementId}`);
    }

    const allowedBranches =
      dto.phase === 'checkout'
        ? [agreement.pickup_branch_id]
        : [agreement.return_branch_id, agreement.pickup_branch_id];

    assertBranchAccess(
      callerUser,
      allowedBranches,
      'Bạn không có quyền tải ảnh biên bản cho hợp đồng của chi nhánh khác',
    );

    const items: any[] = agreement.rental_agreement_items || [];
    if (!items.some((i) => i.item_id === dto.item_id)) {
      throw new NotFoundException(
        `Không tìm thấy hạng mục có ID ${dto.item_id} trong hợp đồng ${agreementId}`,
      );
    }

    const objectPath = buildStorageObjectPath({
      segments: [agreementId, dto.item_id, dto.phase],
      prefix: dto.angle || 'photo',
      contentType: dto.content_type || 'image/jpeg',
    });

    return createSignedUploadUrl(client, INSPECTION_PHOTOS_BUCKET, objectPath);
  }

  /**
   * TODO [OPERATIONS-01] Hand Over Vehicle to Customer (Check-out)
   * Assigned to: TRẠNG
   *
   * Objective:
   * Station staff performs checkout procedure: records initial odometer, inspects
   * exterior condition, attaches 4-angle photos, hands over accessories, and transitions vehicle to RENTED.
   *
   * Hardening (BE2-11, BE2-12, BE2-15):
   * - Yêu cầu đủ mọi hạng mục chưa hủy trong hợp đồng, không trùng item_id / vehicle_id.
   * - Kiểm tra xe đúng dòng (model_id), đúng chi nhánh nhận (pickup_branch_id), sẵn sàng và ODO hợp lệ.
   * - Từ chối ảnh base64 trong JSON; hỗ trợ lưu chữ ký hai bên.
   * - Ghi toàn bộ thay đổi nguyên tử qua applyWritePlan.
   *
   * Input: `dto: CheckoutAgreementDto`, `staffId: string`
   */
  async checkoutAgreement(
    dto: CheckoutAgreementDto,
    staffId: string,
    callerUser?: BranchScopedUser,
  ): Promise<any> {
    const client = this.supabaseService.getClient();

    // 1. Query agreement and verify branch access & status first
    const { data: agreement, error: agError } = await client
      .from('rental_agreements')
      .select('*, rental_agreement_items(*)')
      .eq('agreement_id', dto.agreement_id)
      .single();

    if (agError || !agreement) {
      throw new NotFoundException(`Không tìm thấy hợp đồng thuê có ID ${dto.agreement_id}`);
    }

    // Branch isolation: STAFF/MANAGER can only check out agreements assigned to their pickup branch
    assertBranchAccess(
      callerUser,
      [agreement.pickup_branch_id],
      'Bạn không có quyền bàn giao (Check-out) hợp đồng của chi nhánh khác',
    );

    if (agreement.status !== 'CONFIRMED') {
      throw new BadRequestException('Hợp đồng phải ở trạng thái CONFIRMED để giao xe');
    }

    // [BE2-23] Bắt buộc thanh toán đủ tiền thuê trước khi bàn giao xe (mục 3, câu 1)
    const remainingAmount = Math.round(Number(agreement.remaining_amount) || 0);
    if (remainingAmount > 0) {
      throw new BadRequestException(
        `Hợp đồng còn thiếu ${remainingAmount} đ tiền thuê; khách cần thanh toán đủ trước khi bàn giao xe`,
      );
    }

    const requestItems = dto.items || [];
    if (requestItems.length === 0) {
      throw new BadRequestException('Cần ít nhất một xe để thực hiện bàn giao (Check-out)');
    }

    const requestedIds = requestItems.map((it) => it.item_id);
    if (new Set(requestedIds).size !== requestedIds.length) {
      throw new BadRequestException('Mỗi hạng mục chỉ được xuất hiện một lần trong yêu cầu giao xe');
    }

    const customerSig = normalizeHandoverSignature(
      dto.customer_signature,
      INSPECTION_PHOTOS_BUCKET,
      'customer_signature',
    );
    const staffSig = normalizeHandoverSignature(
      dto.staff_signature,
      INSPECTION_PHOTOS_BUCKET,
      'staff_signature',
    );

    const dbItems: any[] = agreement.rental_agreement_items || [];
    const activeDbItems = dbItems.filter((i: any) => i.status !== 'CANCELLED');
    if (activeDbItems.length === 0) {
      throw new BadRequestException('Hợp đồng không có hạng mục xe hợp lệ để giao');
    }

    // BE2-12: Bắt buộc khai báo đủ tất cả xe chưa hủy trong hợp đồng
    const missingItems = activeDbItems.filter((i: any) => !requestedIds.includes(i.item_id));
    if (missingItems.length > 0) {
      throw new BadRequestException(
        `Phải bàn giao đầy đủ tất cả xe chưa hủy trong hợp đồng (thiếu ${missingItems.length} hạng mục: ${missingItems
          .map((m: any) => m.item_id)
          .join(', ')})`,
      );
    }

    // Resolve actual staff_id for database foreign key relation
    const actualStaffId = await this.resolveStaffId(staffId);
    const now = new Date().toISOString();

    const seenVehicleIds = new Set<string>();
    const itemOps: WritePlanOp[] = [];
    const vehicleOps: WritePlanOp[] = [];

    // 2. Validate ALL vehicle items first before issuing ANY database write
    for (const item of requestItems) {
      const dbItem = dbItems.find((i: any) => i.item_id === item.item_id);

      if (!dbItem) {
        throw new NotFoundException(`Không tìm thấy hạng mục có ID ${item.item_id} trong hợp đồng này`);
      }

      if (dbItem.status === 'CANCELLED') {
        throw new BadRequestException(`Hạng mục ${item.item_id} đã bị hủy, không thể giao xe`);
      }

      if (dbItem.status && dbItem.status !== 'RESERVED') {
        throw new ConflictException(
          `Hạng mục ${item.item_id} đang ở trạng thái '${dbItem.status}', không thể giao xe`,
        );
      }

      const vehicleId = item.vehicle_id !== undefined ? item.vehicle_id : dbItem.vehicle_id;
      if (!vehicleId) {
        throw new BadRequestException(`Chưa gán xe thực tế cho hạng mục ${item.item_id}`);
      }

      if (seenVehicleIds.has(vehicleId)) {
        throw new BadRequestException(`Xe có ID ${vehicleId} bị trùng lặp giữa nhiều hạng mục trong cùng đơn`);
      }
      seenVehicleIds.add(vehicleId);

      // Validate photos are storage paths / URLs (not inline base64) and at least 4 angles (BE2-11, BE2-23)
      const checkoutPhotos = normalizeAndValidatePhotoPaths(
        item.checkout_photos,
        INSPECTION_PHOTOS_BUCKET,
        'checkout_photos',
      );
      if (checkoutPhotos.length < 4) {
        throw new BadRequestException(
          `Hạng mục ${item.item_id} bắt buộc có tối thiểu 4 ảnh hiện trạng xe trước khi bàn giao (hiện có ${checkoutPhotos.length})`,
        );
      }

      // Verify current vehicle model, branch, odometer and availability (BE2-12, BE2-23)
      const { data: vehicle, error: vError } = await client
        .from('vehicles')
        .select('vehicle_id, model_id, current_branch_id, odometer, status')
        .eq('vehicle_id', vehicleId)
        .single();

      if (vError || !vehicle) {
        throw new NotFoundException(`Không tìm thấy xe có ID ${vehicleId}`);
      }

      if (!['AVAILABLE', 'RESERVED'].includes(vehicle.status)) {
        throw new BadRequestException(
          `Xe có ID ${vehicleId} đang ở trạng thái '${vehicle.status}' nên không thể giao xe`,
        );
      }

      // [BE2-23] Chặn lấy xe đang được giữ chỗ (RESERVED) cho hợp đồng / hạng mục khác
      const isPreAssignedToThisItem = dbItem.vehicle_id === vehicleId;
      if (vehicle.status === 'RESERVED' && !isPreAssignedToThisItem) {
        throw new ConflictException(`Xe có ID ${vehicleId} đang được giữ chỗ cho hợp đồng khác`);
      }

      const { data: conflictingItems, error: conflictErr } = await client
        .from('rental_agreement_items')
        .select('item_id, agreement_id, status')
        .eq('vehicle_id', vehicleId)
        .in('status', ['RESERVED', 'CHECKED_OUT'])
        .neq('item_id', dbItem.item_id);

      if (conflictErr) {
        throw new BadRequestException(
          `Không thể kiểm tra trạng thái giữ chỗ của xe ${vehicleId}: ${conflictErr.message}`,
        );
      }
      if ((conflictingItems || []).length > 0) {
        throw new ConflictException(
          `Xe có ID ${vehicleId} đang được gán cho hợp đồng khác nên không thể bàn giao`,
        );
      }

      if (dbItem.model_id && vehicle.model_id !== dbItem.model_id) {
        throw new BadRequestException(
          `Xe có ID ${vehicleId} không đúng dòng xe đã đặt của hạng mục ${item.item_id}`,
        );
      }

      if (agreement.pickup_branch_id && vehicle.current_branch_id !== agreement.pickup_branch_id) {
        throw new BadRequestException(
          `Xe có ID ${vehicleId} hiện không nằm tại chi nhánh nhận xe của hợp đồng`,
        );
      }

      if (item.checkout_odometer < vehicle.odometer) {
        throw new BadRequestException(
          `Số ODO lúc giao xe (${item.checkout_odometer}) không được nhỏ hơn ODO hiện tại của xe (${vehicle.odometer})`,
        );
      }

      itemOps.push({
        op: 'update',
        table: 'rental_agreement_items',
        label: `check out item ${item.item_id}`,
        match: { item_id: item.item_id, status: 'RESERVED' },
        min_rows: 1,
        values: {
          vehicle_id: vehicleId,
          checkout_odometer: item.checkout_odometer,
          checkout_condition: item.checkout_condition || null,
          checkout_photos: checkoutPhotos,
          accessories: item.accessories || dbItem.accessories,
          checkout_staff_id: actualStaffId,
          actual_pickup_at: now,
          status: 'CHECKED_OUT',
          updated_at: now,
        },
      });

      vehicleOps.push({
        op: 'update',
        table: 'vehicles',
        label: `rent vehicle ${vehicleId}`,
        match: {
          vehicle_id: vehicleId,
          status: isPreAssignedToThisItem ? { in: ['AVAILABLE', 'RESERVED'] } : 'AVAILABLE',
        },
        min_rows: 1,
        values: {
          status: 'RENTED',
          odometer: item.checkout_odometer,
          updated_at: now,
        },
      });
    }

    const agreementValues: Record<string, any> = {
      status: 'CHECKED_OUT',
      updated_at: now,
    };
    if (customerSig !== undefined) agreementValues.checkout_customer_signature = customerSig;
    if (staffSig !== undefined) agreementValues.checkout_staff_signature = staffSig;

    const agreementOp: WritePlanOp = {
      op: 'update',
      table: 'rental_agreements',
      label: 'checkout agreement',
      match: { agreement_id: dto.agreement_id, status: 'CONFIRMED' },
      min_rows: 1,
      values: agreementValues,
    };

    // 3. Execute all checkout mutations atomically in a single DB transaction
    await applyWritePlan(client, [agreementOp, ...itemOps, ...vehicleOps]);

    return {
      success: true,
      message: 'Giao xe thành công',
      agreement_id: dto.agreement_id,
      agreement: {
        ...agreement,
        ...agreementValues,
      },
    };
  }

  /**
   * TODO [OPERATIONS-02] Receive Returned Vehicle (Check-in)
   * Assigned to: TRẠNG
   *
   * Objective:
   * Station staff inspects returned vehicle, calculates mileage, checks for late return,
   * assesses damages, cleaning fees, or missing accessories, creates penalty debts with
   * default due_date + customer restriction if necessary, and transitions vehicle to
   * MAINTENANCE (damage only) or CLEANING at the return branch.
   *
   * Input: `dto: CheckinAgreementDto`, `staffId: string`
   */
  async checkinAgreement(
    dto: CheckinAgreementDto,
    staffId: string,
    callerUser?: BranchScopedUser,
  ): Promise<any> {
    const client = this.supabaseService.getClient();

    // 1. Query agreement and verify branch access & status first
    const { data: agreement, error: agError } = await client
      .from('rental_agreements')
      .select('*, rental_agreement_items(*)')
      .eq('agreement_id', dto.agreement_id)
      .single();

    if (agError || !agreement) {
      throw new NotFoundException(`Không tìm thấy hợp đồng thuê có ID ${dto.agreement_id}`);
    }

    // Branch isolation: STAFF/MANAGER chỉ nhận xe trả cho hợp đồng có trạm trả hoặc trạm nhận là chi nhánh mình
    assertBranchAccess(
      callerUser,
      [agreement.return_branch_id, agreement.pickup_branch_id],
      'Bạn không có quyền nhận lại xe (Check-in) cho hợp đồng của chi nhánh khác',
    );

    if (!['CHECKED_OUT', 'INCIDENT_PROCESSING'].includes(agreement.status)) {
      throw new BadRequestException(
        'Hợp đồng thuê phải ở trạng thái CHECKED_OUT hoặc INCIDENT_PROCESSING để nhận xe trả',
      );
    }

    const requestItems = dto.items || [];
    if (requestItems.length === 0) {
      throw new BadRequestException('At least one item is required to check in');
    }
    const requestedIds = requestItems.map((it) => it.item_id);
    if (new Set(requestedIds).size !== requestedIds.length) {
      throw new BadRequestException('Each item can only appear once in a check-in request');
    }

    const customerSig = normalizeHandoverSignature(
      dto.customer_signature,
      INSPECTION_PHOTOS_BUCKET,
      'customer_signature',
    );
    const staffSig = normalizeHandoverSignature(
      dto.staff_signature,
      INSPECTION_PHOTOS_BUCKET,
      'staff_signature',
    );

    const actualStaffId = await this.resolveStaffId(staffId);
    const now = new Date();
    const nowIso = now.toISOString();
    const defaultDueDate = getDefaultDueDateStr(now);

    // 2. Calculate late return penalty
    const expectedReturn = new Date(agreement.expected_return_at);
    let lateHours = 0;
    if (now > expectedReturn) {
      const diffMs = now.getTime() - expectedReturn.getTime();
      lateHours = diffMs / (1000 * 60 * 60);
    }

    const dbItems: any[] = agreement.rental_agreement_items || [];
    const itemOps: WritePlanOp[] = [];
    const vehicleOps: WritePlanOp[] = [];
    const debtOps: WritePlanOp[] = [];

    // 3. Build the check-in plan for each item (nothing is written until the whole plan is valid)
    for (const item of requestItems) {
      const dbItem = dbItems.find((i: any) => i.item_id === item.item_id);

      if (!dbItem) {
        throw new NotFoundException(`Không tìm thấy hạng mục có ID ${item.item_id} trong hợp đồng này`);
      }

      // Chỉ nhận lại xe đang ở ngoài: chặn nhận trả hai lần (sinh công nợ trùng)
      if (dbItem.status && dbItem.status !== 'CHECKED_OUT') {
        throw new ConflictException(
          `Item ${item.item_id} is in '${dbItem.status}' status and cannot be checked in again`,
        );
      }

      const checkoutOdo = dbItem.checkout_odometer || 0;
      if (item.checkin_odometer < checkoutOdo) {
        throw new BadRequestException(
          `Số ODO lúc nhận xe trả (${item.checkin_odometer}) không được nhỏ hơn ODO lúc giao xe (${checkoutOdo})`,
        );
      }

      const checkinPhotos = normalizeAndValidatePhotoPaths(
        item.checkin_photos,
        INSPECTION_PHOTOS_BUCKET,
        'checkin_photos',
      );

      // Compute late fee per item if delayed by > 2 hours
      let itemLateFee = 0;
      if (lateHours > 2) {
        const dailyPrice = Number(dbItem.daily_price) || 0;
        if (lateHours <= 6) {
          itemLateFee = Math.round(dailyPrice * 0.5);
        } else {
          const extraDays = Math.ceil(lateHours / 24);
          itemLateFee = Math.round(dailyPrice * extraDays);
        }
      }

      // BE2-15: Tách rõ phí hư hại, phí vệ sinh và phí phụ kiện
      const damageFee = Math.max(0, Number(item.damage_penalty) || 0);
      const cleaningFee = Math.max(0, Number(item.cleaning_fee) || 0);
      const accessoryFee = Math.max(0, Number(item.accessory_fee) || 0);
      const totalItemPenalty = itemLateFee + damageFee + accessoryFee + cleaningFee;

      // Guard: chỉ cập nhật khi item vẫn còn CHECKED_OUT (hai yêu cầu đồng thời -> một cái bị 409)
      itemOps.push({
        op: 'update',
        table: 'rental_agreement_items',
        label: `check in item ${item.item_id}`,
        match: { item_id: item.item_id, status: 'CHECKED_OUT' },
        min_rows: 1,
        values: {
          checkin_odometer: item.checkin_odometer,
          checkin_condition: item.checkin_condition || null,
          checkin_photos: checkinPhotos,
          checkin_staff_id: actualStaffId,
          actual_return_at: nowIso,
          late_fee: itemLateFee,
          damage_fee: damageFee,
          accessory_fee: accessoryFee,
          cleaning_fee: cleaningFee,
          penalty_amount: totalItemPenalty,
          status: 'CHECKED_IN',
          updated_at: nowIso,
        },
      });

      // BE2-15: Chỉ hư hại vật lý (damageFee > 0) mới chuyển sang MAINTENANCE;
      // phí vệ sinh hoặc mất phụ kiện vẫn đưa xe về CLEANING bình thường.
      if (dbItem.vehicle_id) {
        vehicleOps.push({
          op: 'update',
          table: 'vehicles',
          match: { vehicle_id: dbItem.vehicle_id },
          values: {
            current_branch_id: agreement.return_branch_id,
            status: damageFee > 0 ? 'MAINTENANCE' : 'CLEANING',
            odometer: item.checkin_odometer,
            updated_at: nowIso,
          },
        });
      }

      // Create separate receivable debts with default due_date (BE2-15 & BE2-16)
      if (damageFee > 0) {
        debtOps.push(
          this.debtInsertOp({
            customer_id: agreement.customer_id,
            agreement_id: agreement.agreement_id,
            item_id: dbItem.item_id,
            debt_type: 'DAMAGE_COMPENSATION',
            amount: damageFee,
            due_date: defaultDueDate,
            description: item.penalty_reason || 'Compensation for vehicle damage upon return',
          }),
        );
      }

      if (accessoryFee > 0) {
        debtOps.push(
          this.debtInsertOp({
            customer_id: agreement.customer_id,
            agreement_id: agreement.agreement_id,
            item_id: dbItem.item_id,
            debt_type: 'LOST_ACCESSORY',
            amount: accessoryFee,
            due_date: defaultDueDate,
            description:
              item.accessory_reason || 'Compensation for missing or damaged accessories upon return',
          }),
        );
      }

      if (cleaningFee > 0) {
        debtOps.push(
          this.debtInsertOp({
            customer_id: agreement.customer_id,
            agreement_id: agreement.agreement_id,
            item_id: dbItem.item_id,
            debt_type: 'OTHER',
            amount: cleaningFee,
            due_date: defaultDueDate,
            description: item.cleaning_reason || 'Deep cleaning fee for heavily soiled vehicle upon return',
          }),
        );
      }

      if (itemLateFee > 0) {
        debtOps.push(
          this.debtInsertOp({
            customer_id: agreement.customer_id,
            agreement_id: agreement.agreement_id,
            item_id: dbItem.item_id,
            debt_type: 'LATE_RETURN',
            amount: itemLateFee,
            due_date: defaultDueDate,
            description: `Late return surcharge (${lateHours.toFixed(1)} hours overdue)`,
          }),
        );
      }
    }

    // 4. Are all (non-cancelled) items checked in after this request?
    const isCompleted = dbItems
      .filter((i: any) => i.status !== 'CANCELLED')
      .every((i: any) => i.status === 'CHECKED_IN' || requestedIds.includes(i.item_id));

    const agreementUpdateValues: Record<string, any> = {};
    if (isCompleted) agreementUpdateValues.status = 'COMPLETED';
    if (customerSig !== undefined) agreementUpdateValues.checkin_customer_signature = customerSig;
    if (staffSig !== undefined) agreementUpdateValues.checkin_staff_signature = staffSig;

    const agreementOps: WritePlanOp[] =
      Object.keys(agreementUpdateValues).length > 0
        ? [
            {
              op: 'update',
              table: 'rental_agreements',
              label: isCompleted ? 'complete agreement' : 'save checkin signatures',
              match: {
                agreement_id: dto.agreement_id,
                status: { in: ['CHECKED_OUT', 'INCIDENT_PROCESSING'] },
              },
              min_rows: 1,
              values: { ...agreementUpdateValues, updated_at: nowIso },
            },
          ]
        : [];

    // BE2-16: Khi phát sinh công nợ UNPAID lúc nhận xe -> khóa quyền thuê xe của khách ngay lập tức
    const customerRestrictOps: WritePlanOp[] =
      debtOps.length > 0
        ? [
            {
              op: 'update',
              table: 'customers',
              match: { customer_id: agreement.customer_id },
              values: { is_restricted: true, updated_at: nowIso },
            },
          ]
        : [];

    // Thứ tự: giành item trước, rồi hợp đồng COMPLETED (trigger đặt mọi xe về CLEANING),
    // rồi mới đặt trạng thái từng xe để xe hư vẫn giữ MAINTENANCE, cuối cùng tạo công nợ và khóa khách.
    // [BE1-20] Khách trả xe sau khi hệ thống tự tạo hồ sơ quá hạn: đóng hồ sơ tự động đó
    // (chỉ hồ sơ OPEN có đúng mô tả tự tạo, không đụng biên bản do nhân viên lập).
    const autoIncidentOps: WritePlanOp[] = requestedIds.map((itemId) => ({
      op: 'update' as const,
      table: 'incident_reports' as const,
      match: {
        agreement_id: dto.agreement_id,
        item_id: itemId,
        status: 'OPEN',
        description: AUTO_OVERDUE_INCIDENT_DESCRIPTION,
      },
      values: {
        status: 'RESOLVED',
        resolution_type: 'CONTINUE',
        resolution_note: 'Khách đã trả xe, đóng hồ sơ quá hạn tự động',
        resolved_at: nowIso,
        updated_at: nowIso,
      },
    }));

    await applyWritePlan(client, [
      ...itemOps,
      ...agreementOps,
      ...vehicleOps,
      ...debtOps,
      ...customerRestrictOps,
      ...autoIncidentOps,
    ]);

    return {
      success: true,
      message: isCompleted
        ? 'Đã nhận lại tất cả xe và hợp đồng chuyển sang COMPLETED'
        : 'Nhận xe trả thành công',
      agreement_id: dto.agreement_id,
      status: isCompleted ? 'COMPLETED' : 'CHECKED_OUT',
      lateHours: Math.round(lateHours * 10) / 10,
    };
  }

  private debtInsertOp(debt: {
    customer_id: string;
    agreement_id: string;
    item_id: string;
    debt_type: string;
    amount: number;
    due_date: string;
    description: string;
  }): WritePlanOp {
    return {
      op: 'insert',
      table: 'receivable_debts',
      values: { ...debt, status: 'UNPAID' },
    };
  }

  /**
   * [OPERATIONS-03] Calculate Check-in Surcharge & Penalty Quotation
   *
   * Business Rules:
   * 1. Late return fee (Option B - % of daily rent price):
   *    - <= 2 hours: Free (grace period for bad weather/traffic)
   *    - 2 to 6 hours: 50% of 1 day rent price (dailyPrice * 0.5)
   *    - > 6 hours: Full extra day(s) charged (dailyPrice * ceil(hoursLate / 24))
   * 2. New damage / accident: Mandatory approved Garage Repair Quote from workshop.
   * 3. Missing accessories & dirty vehicle: Configured dynamically via SurchargePolicy table (Admin managed).
   * 4. Motorbikes: NO fuel deduction penalty (customers self-refuel).
   * 5. Strict adherence: NO counter discounts or manager exemptions.
   */
  async calculateCheckinSurcharge(
    dto: CalculateSurchargeDto,
    branchId?: string,
  ): Promise<SurchargeCalculationResult> {
    const dailyPrice = Math.max(0, Number(dto.dailyPrice) || 0);
    const hoursLate = Math.max(0, Number(dto.hoursLate) || 0);

    // 1. Mandatory garage repair quote verification when new damage is reported
    if (dto.hasNewDamage) {
      if (
        dto.garageRepairQuoteAmount === undefined ||
        dto.garageRepairQuoteAmount === null ||
        Number(dto.garageRepairQuoteAmount) <= 0
      ) {
        throw new BadRequestException(
          'Hư hỏng phát sinh cần có báo giá sửa chữa đã được duyệt từ xưởng sửa chữa',
        );
      }
    }

    // 2. Compute late return fee according to Option B
    let lateFee = 0;
    if (hoursLate > 2) {
      if (hoursLate <= 6) {
        lateFee = Math.round(dailyPrice * 0.5);
      } else {
        const extraDays = Math.ceil(hoursLate / 24);
        lateFee = Math.round(dailyPrice * extraDays);
      }
    }

    // 3. Load active surcharge policies for branch (or fallback to defaults)
    let policyMap: Record<string, number> = {};
    try {
      if (this.surchargePoliciesService?.getActivePolicyMap) {
        policyMap = await this.surchargePoliciesService.getActivePolicyMap(branchId);
      }
    } catch {
      policyMap = {};
    }

    const helmetRate = policyMap['HELMET_LOST'] ?? 150000;
    const raincoatRate = policyMap['RAINCOAT_LOST'] ?? 50000;
    const phoneHolderRate = policyMap['PHONE_HOLDER_LOST'] ?? 100000;
    const cleaningRate = policyMap['HEAVY_DIRT_CLEANING'] ?? 70000;

    // 4. Missing accessories surcharge
    const missingHelmets = Math.max(0, Number(dto.missingHelmets) || 0);
    const missingRaincoats = Math.max(0, Number(dto.missingRaincoats) || 0);
    const missingPhoneHolders = Math.max(0, Number(dto.missingPhoneHolders) || 0);

    const helmetFee = missingHelmets * helmetRate;
    const raincoatFee = missingRaincoats * raincoatRate;
    const phoneHolderFee = missingPhoneHolders * phoneHolderRate;
    const accessoryFee = helmetFee + raincoatFee + phoneHolderFee;

    // 5. Deep cleaning fee for heavy mud/dirt
    const cleaningFee = dto.isHeavyDirt ? cleaningRate : 0;

    // 6. Damage compensation fee
    const damageFee = dto.hasNewDamage ? Math.max(0, Number(dto.garageRepairQuoteAmount) || 0) : 0;

    // Total surcharge
    const totalSurcharge = lateFee + damageFee + accessoryFee + cleaningFee;

    return {
      lateFee,
      damageFee,
      accessoryFee,
      cleaningFee,
      totalSurcharge,
      breakdown: {
        lateHours: Math.round(hoursLate * 10) / 10,
        lateFee,
        damageFee,
        missingHelmets,
        helmetFee,
        missingRaincoats,
        raincoatFee,
        missingPhoneHolders,
        phoneHolderFee,
        cleaningFee,
      },
    };
  }

  /**
   * [BE2-09] + [BE2-11] + [BE2-15] Read Inspection Records (Biên bản giao nhận)
   * Trả về Phiếu giao (checkout_*) và Phiếu nhận (checkin_*) của từng xe trong hợp đồng,
   * kèm signed view URLs cho ảnh từ kho `inspection-photos`, tách loại phí và chữ ký hai bên.
   * CUSTOMER chỉ xem được hợp đồng của chính mình.
   */
  async getInspection(
    agreementId: string,
    user?: { role?: string; profile?: { id?: string } },
  ): Promise<any> {
    const client = this.supabaseService.getClient();

    const { data: agreement, error } = await client
      .from('rental_agreements')
      .select(
        'agreement_id, customer_id, status, pickup_branch_id, return_branch_id, expected_pickup_at, expected_return_at, ' +
          'checkout_customer_signature, checkout_staff_signature, checkin_customer_signature, checkin_staff_signature, ' +
          'items:rental_agreement_items(*, vehicle:vehicles(vehicle_id, license_plate, model_id))',
      )
      .eq('agreement_id', agreementId)
      .single();

    if (error || !agreement) {
      throw new NotFoundException(`Không tìm thấy hợp đồng có ID ${agreementId}`);
    }

    const ag = agreement as any;
    if (user?.role === 'CUSTOMER' && ag.customer_id !== user.profile?.id) {
      throw new ForbiddenException('Bạn chỉ được xem biên bản giao nhận của hợp đồng của mình');
    }
    assertBranchAccess(
      user as BranchScopedUser,
      [ag.pickup_branch_id, ag.return_branch_id],
      'Bạn không có quyền xem biên bản giao nhận của chi nhánh khác',
    );

    const items: any[] = ag.items || [];
    const staffIds = [
      ...new Set(items.flatMap((i) => [i.checkout_staff_id, i.checkin_staff_id]).filter(Boolean)),
    ];
    const staffNames = new Map<string, string>();
    if (staffIds.length > 0) {
      const { data: staffs } = await client
        .from('staffs')
        .select('staff_id, full_name')
        .in('staff_id', staffIds);
      (staffs || []).forEach((s: any) => staffNames.set(s.staff_id, s.full_name));
    }

    const [
      checkoutCustomerSig,
      checkoutStaffSig,
      checkinCustomerSig,
      checkinStaffSig,
      resolvedItems,
    ] = await Promise.all([
      resolveSignedViewUrl(client, INSPECTION_PHOTOS_BUCKET, ag.checkout_customer_signature),
      resolveSignedViewUrl(client, INSPECTION_PHOTOS_BUCKET, ag.checkout_staff_signature),
      resolveSignedViewUrl(client, INSPECTION_PHOTOS_BUCKET, ag.checkin_customer_signature),
      resolveSignedViewUrl(client, INSPECTION_PHOTOS_BUCKET, ag.checkin_staff_signature),
      Promise.all(
        items.map(async (i) => {
          const checkoutPaths: string[] = Array.isArray(i.checkout_photos) ? i.checkout_photos : [];
          const checkinPaths: string[] = Array.isArray(i.checkin_photos) ? i.checkin_photos : [];
          const [checkoutPhotos, checkinPhotos] = await Promise.all([
            resolveSignedViewUrls(client, INSPECTION_PHOTOS_BUCKET, checkoutPaths),
            resolveSignedViewUrls(client, INSPECTION_PHOTOS_BUCKET, checkinPaths),
          ]);

          return {
            item_id: i.item_id,
            status: i.status,
            vehicle: i.vehicle || null,
            accessories: i.accessories || [],
            checkout: {
              odometer: i.checkout_odometer,
              condition: i.checkout_condition,
              photos: checkoutPhotos,
              photo_paths: checkoutPaths,
              staff_id: i.checkout_staff_id,
              staff_name: staffNames.get(i.checkout_staff_id) || null,
              at: i.actual_pickup_at,
            },
            checkin: {
              odometer: i.checkin_odometer,
              condition: i.checkin_condition,
              photos: checkinPhotos,
              photo_paths: checkinPaths,
              staff_id: i.checkin_staff_id,
              staff_name: staffNames.get(i.checkin_staff_id) || null,
              at: i.actual_return_at,
              penalty_amount: Number(i.penalty_amount || 0),
              late_fee: Number(i.late_fee || 0),
              damage_fee: Number(i.damage_fee || 0),
              accessory_fee: Number(i.accessory_fee || 0),
              cleaning_fee: Number(i.cleaning_fee || 0),
            },
          };
        }),
      ),
    ]);

    return {
      agreement_id: ag.agreement_id,
      customer_id: ag.customer_id,
      status: ag.status,
      pickup_branch_id: ag.pickup_branch_id,
      return_branch_id: ag.return_branch_id,
      expected_pickup_at: ag.expected_pickup_at,
      expected_return_at: ag.expected_return_at,
      checkout_customer_signature: checkoutCustomerSig,
      checkout_staff_signature: checkoutStaffSig,
      checkin_customer_signature: checkinCustomerSig,
      checkin_staff_signature: checkinStaffSig,
      items: resolvedItems,
    };
  }

  /**
   * Helper to resolve staff UUID from either staff_id or auth user_id
   */
  private async resolveStaffId(identifier: string): Promise<string | null> {
    if (!identifier) return null;

    const { data: staffByStaffId } = await this.supabaseService
      .getClient()
      .from('staffs')
      .select('staff_id')
      .eq('staff_id', identifier)
      .maybeSingle();

    if (staffByStaffId) {
      return staffByStaffId.staff_id;
    }

    const { data: staffByUserId } = await this.supabaseService
      .getClient()
      .from('staffs')
      .select('staff_id')
      .eq('user_id', identifier)
      .maybeSingle();

    if (staffByUserId) {
      return staffByUserId.staff_id;
    }

    return null;
  }
}
