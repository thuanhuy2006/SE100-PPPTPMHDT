import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CheckoutAgreementDto } from './dto/checkout.dto';
import { CreateInspectionPhotoUploadUrlDto } from './dto/create-inspection-photo-upload-url.dto';
import { VehiclesService } from '../vehicles/vehicles.service';
import { DebtsService } from '../debts/debts.service';
import { SignedUploadUrlResponse } from '@shared/types';
import { assertBranchAccess, BranchScopedUser } from '../../core/auth/branch-scope.helper';
import { applyWritePlan, WritePlanOp } from '../../core/supabase/write-plan';
import { auditLogOp } from '../audit-logs/audit-log.op';
import { agreementLock, canReceiveAtAnyBranch } from '../rental-agreements/agreement-progress';
import { validateCustomerLegalAndLicenseEligibility } from '../rental-agreements/rental-domain.engine';
import {
  INSPECTION_PHOTOS_BUCKET,
  buildStorageObjectPath,
  createSignedUploadUrl,
  normalizeAndValidatePhotoPaths,
  normalizeHandoverSignature,
  resolveSignedViewUrl,
  resolveSignedViewUrls,
} from '../../core/supabase/storage.helper';

/** Tìm staff_id từ staff_id hoặc auth user_id (cột nhân viên trên hạng mục là khóa ngoại tới staffs). */
export async function resolveStaffId(client: any, identifier: string): Promise<string | null> {
  if (!identifier) return null;
  for (const column of ['staff_id', 'user_id']) {
    const { data } = await client
      .from('staffs')
      .select('staff_id')
      .eq(column, identifier)
      .maybeSingle();
    if (data) return data.staff_id;
  }
  return null;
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
      .select(
        'agreement_id, status, pickup_branch_id, return_branch_id, rental_agreement_items(item_id)',
      )
      .eq('agreement_id', agreementId)
      .single();

    if (error || !agreement) {
      throw new NotFoundException(`Không tìm thấy hợp đồng thuê có ID ${agreementId}`);
    }

    // [NV-01] Trạm nào cũng nhận được xe đang ở ngoài, nên cũng tải được ảnh nhận xe
    if (dto.phase === 'checkout' || !canReceiveAtAnyBranch(agreement.status)) {
      assertBranchAccess(
        callerUser,
        dto.phase === 'checkout'
          ? [agreement.pickup_branch_id]
          : [agreement.return_branch_id, agreement.pickup_branch_id],
        'Bạn không có quyền tải ảnh biên bản cho hợp đồng của chi nhánh khác',
      );
    }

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
   * - [NV-02] Bắt buộc đã xem bản gốc giấy tờ; kiểm tra lại điều kiện thuê và bảo hiểm từng xe.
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

    if (dto.originals_verified !== true) {
      throw new BadRequestException('Nhân viên phải xác nhận đã xem bản gốc giấy tờ trước khi giao xe');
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

    await this.assertCustomerCanReceive(client, agreement, activeDbItems);

    // Resolve actual staff_id for database foreign key relation
    const actualStaffId = await resolveStaffId(client, staffId);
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
        .select('vehicle_id, license_plate, model_id, current_branch_id, odometer, status, insurance_expiry_date')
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

      // [NV-02] Bảo hiểm bắt buộc phải còn hiệu lực qua ngày trả dự kiến, cùng quy tắc với lúc gán xe
      if (
        vehicle.insurance_expiry_date &&
        new Date(`${String(vehicle.insurance_expiry_date).slice(0, 10)}T23:59:59Z`) <=
          new Date(agreement.expected_return_at)
      ) {
        throw new BadRequestException(
          `Bảo hiểm trách nhiệm dân sự bắt buộc của xe ${vehicle.license_plate} hết hạn trước ngày trả xe dự kiến`,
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
      originals_verified_at: now,
      originals_verified_by: actualStaffId,
      updated_at: now,
    };
    if (customerSig !== undefined) agreementValues.checkout_customer_signature = customerSig;
    if (staffSig !== undefined) agreementValues.checkout_staff_signature = staffSig;

    const agreementOp: WritePlanOp = {
      op: 'update',
      table: 'rental_agreements',
      label: 'checkout agreement',
      match: { agreement_id: dto.agreement_id, status: 'CONFIRMED', ...agreementLock(agreement) },
      min_rows: 1,
      values: agreementValues,
    };
    const customerOp: WritePlanOp = {
      op: 'update',
      table: 'customers',
      label: 'original documents verified',
      match: { customer_id: agreement.customer_id },
      min_rows: 1,
      values: { kyc_status: 'ORIGINAL_VERIFIED', updated_at: now },
    };

    // 3. Execute all checkout mutations atomically in a single DB transaction
    await applyWritePlan(client, [
      agreementOp,
      ...itemOps,
      ...vehicleOps,
      customerOp,
      auditLogOp({
        user: callerUser,
        action: 'HANDOVER_VEHICLE',
        entityType: 'RENTAL_AGREEMENT',
        entityId: dto.agreement_id,
        branchId: agreement.pickup_branch_id,
        before: { status: agreement.status },
        after: {
          status: agreementValues.status,
          items: requestItems.map((item) => ({
            item_id: item.item_id,
            vehicle_id: item.vehicle_id ?? dbItems.find((i: any) => i.item_id === item.item_id).vehicle_id,
            checkout_odometer: item.checkout_odometer,
          })),
        },
      }),
    ]);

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
   * [NV-02] Kiểm tra lại điều kiện thuê lúc giao: từ khi đặt tới khi nhận, khách có thể phát sinh nợ, bị
   * khóa quyền thuê hoặc hết hạn bằng lái. Nhân viên vừa xem bản gốc nên hồ sơ được coi là đã đối chiếu.
   */
  private async assertCustomerCanReceive(client: any, agreement: any, items: any[]): Promise<void> {
    const [customerRes, debtsRes, modelsRes] = await Promise.all([
      client.from('customers').select('*').eq('customer_id', agreement.customer_id).single(),
      client
        .from('receivable_debts')
        .select('debt_id')
        .eq('customer_id', agreement.customer_id)
        .eq('status', 'UNPAID'),
      client
        .from('vehicle_models')
        .select('model_id, model_name, displacement, vehicle_type')
        .in('model_id', [...new Set(items.map((i) => i.model_id))]),
    ]);
    const readError = customerRes.error || debtsRes.error || modelsRes.error;
    if (readError) {
      throw new BadRequestException(`Không thể kiểm tra điều kiện thuê của khách: ${readError.message}`);
    }

    if (!customerRes.data?.id_number) {
      throw new BadRequestException('Hồ sơ khách hàng thiếu số CCCD/Hộ chiếu, chưa thể xác nhận bản gốc');
    }
    const check = validateCustomerLegalAndLicenseEligibility({
      customer: { ...customerRes.data, kyc_status: 'ORIGINAL_VERIFIED' },
      unpaidDebts: debtsRes.data || [],
      models: modelsRes.data || [],
      pickupAt: agreement.expected_pickup_at,
      returnAt: agreement.expected_return_at,
    });
    if (!check.eligible) {
      throw new BadRequestException(`Khách không đủ điều kiện nhận xe: ${check.reason}`);
    }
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
    if (!canReceiveAtAnyBranch(ag.status)) {
      assertBranchAccess(
        user as BranchScopedUser,
        [ag.pickup_branch_id, ag.return_branch_id],
        'Bạn không có quyền xem biên bản giao nhận của chi nhánh khác',
      );
    }

    const items: any[] = ag.items || [];
    // [NV-01] Chữ ký trả xe nằm ở từng xe; hợp đồng trả trước migration 020 chỉ có chữ ký cấp hợp đồng.
    // Trường chữ ký cấp hợp đồng trả về chữ ký của lần trả gần nhất.
    const returnSignatures = (i: any) =>
      i.checkin_customer_signature || i.checkin_staff_signature
        ? { customer: i.checkin_customer_signature, staff: i.checkin_staff_signature }
        : i.status === 'CHECKED_IN'
          ? { customer: ag.checkin_customer_signature, staff: ag.checkin_staff_signature }
          : { customer: null, staff: null };
    const latestReturn = items
      .filter((i) => i.checkin_customer_signature || i.checkin_staff_signature)
      .sort((a, b) => String(b.actual_return_at).localeCompare(String(a.actual_return_at)))[0];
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
      resolveSignedViewUrl(client, INSPECTION_PHOTOS_BUCKET, latestReturn?.checkin_customer_signature ?? ag.checkin_customer_signature),
      resolveSignedViewUrl(client, INSPECTION_PHOTOS_BUCKET, latestReturn?.checkin_staff_signature ?? ag.checkin_staff_signature),
      Promise.all(
        items.map(async (i) => {
          const checkoutPaths: string[] = Array.isArray(i.checkout_photos) ? i.checkout_photos : [];
          const checkinPaths: string[] = Array.isArray(i.checkin_photos) ? i.checkin_photos : [];
          const signatures = returnSignatures(i);
          const [checkoutPhotos, checkinPhotos, customerSignature, staffSignature] =
            await Promise.all([
              resolveSignedViewUrls(client, INSPECTION_PHOTOS_BUCKET, checkoutPaths),
              resolveSignedViewUrls(client, INSPECTION_PHOTOS_BUCKET, checkinPaths),
              resolveSignedViewUrl(client, INSPECTION_PHOTOS_BUCKET, signatures.customer),
              resolveSignedViewUrl(client, INSPECTION_PHOTOS_BUCKET, signatures.staff),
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
              return_branch_id: i.actual_return_branch_id || null,
              customer_signature: customerSignature,
              staff_signature: staffSignature,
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
}
