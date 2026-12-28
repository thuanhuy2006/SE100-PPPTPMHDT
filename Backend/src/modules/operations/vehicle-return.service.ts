import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AgreementStatus,
  CheckinResult,
  ReturnableAgreement,
  ReturnChargeInput,
  ReturnChargeLine,
  ReturnItemQuote,
  ReturnPreview,
  SurchargeCategory,
} from '@shared/types';
import {
  BranchScopedUser,
  getRestrictedBranchId,
  resolveScopedBranchId,
} from '../../core/auth/branch-scope.helper';
import {
  INSPECTION_PHOTOS_BUCKET,
  normalizeAndValidatePhotoPaths,
  normalizeHandoverSignature,
} from '../../core/supabase/storage.helper';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { applyWritePlan, WritePlanOp } from '../../core/supabase/write-plan';
import { BranchesService } from '../branches/branches.service';
import { normalizeIncidentPhotos } from '../incidents/incident-photos';
import { AUTO_OVERDUE_INCIDENT_DESCRIPTIONS } from '../incidents/incident.constants';
import {
  agreementLock,
  agreementStatusAfterReturn,
  canReceiveAtAnyBranch,
} from '../rental-agreements/agreement-progress';
import { SurchargePoliciesService } from '../surcharge-policies/surcharge-policies.service';
import { SystemSettingsService } from '../system-settings/system-settings.service';
import { AuditActor, auditLogOp } from '../audit-logs/audit-log.op';
import { CheckinAgreementDto } from './dto/checkin.dto';
import { ReturnPreviewDto } from './dto/return-preview.dto';
import { resolveStaffId } from './operations.service';
import {
  computeLateFee,
  debtDueDate,
  formatVnd,
  priceReturnCharges,
  unpaidRentalDebtOp,
} from './return-money';

const HOUR_MS = 3_600_000;
const MIN_SEARCH_LENGTH = 3;

/** Công nợ sinh ra theo từng loại biểu phí. */
const CATEGORY_DEBTS: { category: SurchargeCategory; debt_type: string; title: string }[] = [
  { category: 'ACCESSORY', debt_type: 'LOST_ACCESSORY', title: 'Thiếu phụ kiện khi trả xe' },
  { category: 'CLEANING', debt_type: 'OTHER', title: 'Vệ sinh xe khi trả' },
  { category: 'DAMAGE', debt_type: 'DAMAGE_COMPENSATION', title: 'Hư hỏng khi trả xe' },
];

/** Bỏ mọi ký tự không phải chữ và số, không phân biệt hoa thường. */
const searchKey = (value: unknown): string =>
  String(value ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

const chargeLineText = (line: ReturnChargeLine): string =>
  `${line.policy_name} x${line.quantity}: ${formatVnd(line.amount)}`;

const sumOf = (lines: ReturnChargeLine[], category: SurchargeCategory): number =>
  lines.filter((l) => l.category === category).reduce((sum, l) => sum + l.amount, 0);

/**
 * [OPERATIONS-02] [NV-01] Nhận lại từng xe ở trạm bất kỳ. Mọi khoản phụ thu do backend tính theo
 * biểu phí của trạm nhận; xem trước và nhận xe dùng chung một hàm tính tiền.
 */
@Injectable()
export class VehicleReturnService {
  constructor(
    private supabaseService: SupabaseService,
    private surchargePoliciesService: SurchargePoliciesService,
    private branchesService: BranchesService,
    private systemSettingsService: SystemSettingsService,
  ) {}

  /** Không nhập gì: hợp đồng của trạm mình. Có nhập: tìm ở mọi trạm. */
  async findReturnable(
    q: string | undefined,
    user?: BranchScopedUser,
  ): Promise<ReturnableAgreement[]> {
    const ownBranchId = getRestrictedBranchId(user);
    const key = searchKey(q);
    if (q?.trim() && key.length < MIN_SEARCH_LENGTH) {
      throw new BadRequestException(
        `Nhập ít nhất ${MIN_SEARCH_LENGTH} chữ hoặc số của biển số, số điện thoại hoặc mã hợp đồng`,
      );
    }

    const { data, error } = await this.supabaseService
      .getClient()
      .from('rental_agreements')
      .select(
        'agreement_id, status, expected_return_at, remaining_amount, pickup_branch_id, return_branch_id, ' +
          'customer:customers(full_name, phone), return_branch:branches!return_branch_id(branch_name), ' +
          'items:rental_agreement_items(item_id, status, checkout_odometer, accessories, ' +
          'model:vehicle_models(model_name), vehicle:vehicles(license_plate))',
      )
      .in('status', ['CHECKED_OUT', 'INCIDENT_PROCESSING'])
      .order('expected_return_at', { ascending: true });
    if (error) {
      throw new BadRequestException(`Không đọc được danh sách hợp đồng đang thuê: ${error.message}`);
    }

    // Số hợp đồng đang thuê không vượt số xe của hệ thống, nên lọc tại đây thay vì trong câu truy vấn
    return ((data || []) as any[])
      .map((ag) => ({
        ag,
        out: (ag.items || []).filter((i: any) => i.status === 'CHECKED_OUT') as any[],
      }))
      .filter(({ ag, out }) => {
        if (out.length === 0) return false;
        if (!key) {
          return !ownBranchId || [ag.pickup_branch_id, ag.return_branch_id].includes(ownBranchId);
        }
        return [
          ag.agreement_id,
          ag.customer?.phone,
          ...out.map((i) => i.vehicle?.license_plate),
        ].some((value) => searchKey(value).includes(key));
      })
      .map(({ ag, out }) => ({
        agreement_id: ag.agreement_id,
        status: ag.status,
        expected_return_at: ag.expected_return_at,
        remaining_amount: Number(ag.remaining_amount) || 0,
        customer_name: ag.customer?.full_name || '',
        customer_phone: ag.customer?.phone || '',
        return_branch_name: ag.return_branch?.branch_name || '',
        items: out.map((i) => ({
          item_id: i.item_id,
          model_name: i.model?.model_name || '',
          license_plate: i.vehicle?.license_plate || null,
          checkout_odometer: i.checkout_odometer || 0,
          accessories: i.accessories || [],
        })),
      }));
  }

  async preview(dto: ReturnPreviewDto, user?: BranchScopedUser): Promise<ReturnPreview> {
    const branchId = this.resolveReturnBranch(user, dto.return_branch_id);
    const agreement = await this.loadAgreement(dto.agreement_id);
    return this.quoteReturn(agreement, dto.items, branchId, new Date());
  }

  async checkin(
    dto: CheckinAgreementDto,
    staffId: string,
    user?: AuditActor,
  ): Promise<CheckinResult> {
    const client = this.supabaseService.getClient();
    const branchId = this.resolveReturnBranch(user, dto.return_branch_id);
    const agreement = await this.loadAgreement(dto.agreement_id);
    const { debt_due_days: dueDays } = await this.systemSettingsService.get();
    const now = new Date();
    const nowIso = now.toISOString();
    const quote = await this.quoteReturn(agreement, dto.items, branchId, now);
    const rentDue = quote.is_last_return ? quote.unpaid_rent : 0;
    if (dto.expected_unpaid_rent !== undefined && dto.expected_unpaid_rent !== rentDue) {
      throw new ConflictException(
        'Tiền thuê còn thiếu của hợp đồng vừa thay đổi. Xem lại số tiền rồi xác nhận',
      );
    }

    const customerSignature = normalizeHandoverSignature(
      dto.customer_signature,
      INSPECTION_PHOTOS_BUCKET,
      'customer_signature',
    );
    const staffSignature = normalizeHandoverSignature(
      dto.staff_signature,
      INSPECTION_PHOTOS_BUCKET,
      'staff_signature',
    );
    const checkinStaffId = await resolveStaffId(client, staffId);

    const itemOps: WritePlanOp[] = [];
    const vehicleOps: WritePlanOp[] = [];
    const debtOps: WritePlanOp[] = [];
    const heavyDamageOps: WritePlanOp[] = [];

    for (const item of dto.items) {
      const dbItem = this.findItem(agreement, item.item_id);
      const itemQuote = quote.items.find((i) => i.item_id === item.item_id)!;
      const checkoutOdometer = dbItem.checkout_odometer || 0;
      if (item.checkin_odometer < checkoutOdometer) {
        throw new BadRequestException(
          `Số ODO lúc nhận xe trả (${item.checkin_odometer}) không được nhỏ hơn ODO lúc giao xe (${checkoutOdometer})`,
        );
      }

      const damageFee = sumOf(itemQuote.lines, 'DAMAGE');
      itemOps.push({
        op: 'update',
        table: 'rental_agreement_items',
        label: `nhận xe ${item.item_id}`,
        // Hai yêu cầu cùng nhận một xe: yêu cầu sau không khớp dòng nào -> 409
        match: { item_id: item.item_id, status: 'CHECKED_OUT' },
        min_rows: 1,
        values: {
          checkin_odometer: item.checkin_odometer,
          checkin_condition: item.checkin_condition || null,
          checkin_photos: normalizeAndValidatePhotoPaths(
            item.checkin_photos,
            INSPECTION_PHOTOS_BUCKET,
            'checkin_photos',
          ),
          checkin_staff_id: checkinStaffId,
          checkin_customer_signature: customerSignature,
          checkin_staff_signature: staffSignature,
          actual_return_at: nowIso,
          actual_return_branch_id: branchId,
          late_fee: itemQuote.late_fee,
          damage_fee: damageFee,
          accessory_fee: sumOf(itemQuote.lines, 'ACCESSORY'),
          cleaning_fee: sumOf(itemQuote.lines, 'CLEANING'),
          penalty_amount: itemQuote.total,
          status: 'CHECKED_IN',
          updated_at: nowIso,
        },
      });

      const hasDamage = itemQuote.lines.some((l) => l.category === 'DAMAGE');
      if (dbItem.vehicle_id) {
        vehicleOps.push({
          op: 'update',
          table: 'vehicles',
          match: { vehicle_id: dbItem.vehicle_id },
          values: {
            current_branch_id: branchId,
            status: hasDamage || item.heavy_damage ? 'MAINTENANCE' : 'CLEANING',
            odometer: item.checkin_odometer,
            updated_at: nowIso,
          },
        });
      }

      if (item.heavy_damage) {
        heavyDamageOps.push(
          this.heavyDamageOp(agreement, dbItem, item.heavy_damage, checkinStaffId, nowIso),
        );
      }

      const pushDebt = (debt_type: string, amount: number, description: string) =>
        debtOps.push({
          op: 'insert',
          table: 'receivable_debts',
          values: {
            customer_id: agreement.customer_id,
            agreement_id: agreement.agreement_id,
            item_id: item.item_id,
            branch_id: branchId,
            source: 'RULE',
            debt_type,
            amount,
            due_date: debtDueDate(now, dueDays),
            description,
            status: 'UNPAID',
          },
        });
      if (itemQuote.late_fee > 0) {
        pushDebt('LATE_RETURN', itemQuote.late_fee, `Trả xe trễ ${itemQuote.late_hours ?? quote.late_hours} giờ`);
      }
      for (const { category, debt_type, title } of CATEGORY_DEBTS) {
        const lines = itemQuote.lines.filter((l) => l.category === category && l.amount > 0);
        if (lines.length === 0) continue;
        pushDebt(
          debt_type,
          sumOf(lines, category),
          `${title}: ${lines.map(chargeLineText).join('; ')}`,
        );
      }
    }

    const rent = this.settleUnpaidRent(agreement, dto, quote, now, dueDays);
    debtOps.push(...rent.debtOps);

    const returnedIds = dto.items.map((i) => i.item_id);
    const status = await this.nextAgreementStatus(agreement, returnedIds);

    // Hợp đồng ghi sau hạng mục để trigger đưa xe về trạm không đụng tới xe vừa trả
    await applyWritePlan(client, [
      ...itemOps,
      {
        op: 'update',
        table: 'rental_agreements',
        label: 'cập nhật hợp đồng khi nhận xe',
        match: {
          agreement_id: agreement.agreement_id,
          status: { in: ['CHECKED_OUT', 'INCIDENT_PROCESSING'] },
          ...agreementLock(agreement),
        },
        min_rows: 1,
        values: { status, ...rent.agreementValues, updated_at: nowIso },
      },
      ...vehicleOps,
      ...rent.paymentOps,
      ...debtOps,
      ...(debtOps.length > 0
        ? [
            {
              op: 'update' as const,
              table: 'customers' as const,
              match: { customer_id: agreement.customer_id },
              values: { is_restricted: true, updated_at: nowIso },
            },
          ]
        : []),
      // [BE1-20] Chỉ đóng hồ sơ quá hạn do hệ thống tự tạo, không đụng biên bản do nhân viên lập
      ...returnedIds.map((itemId) => ({
        op: 'update' as const,
        table: 'incident_reports' as const,
        match: {
          agreement_id: agreement.agreement_id,
          item_id: itemId,
          status: 'OPEN',
          description: { in: AUTO_OVERDUE_INCIDENT_DESCRIPTIONS },
        },
        values: {
          status: 'RESOLVED',
          resolution_type: 'CONTINUE',
          resolution_note: 'Khách đã trả xe, đóng hồ sơ quá hạn tự động',
          resolved_at: nowIso,
          updated_at: nowIso,
        },
      })),
      ...heavyDamageOps,
      // [NV-06] Nhật ký nằm cùng kế hoạch ghi: nhận được xe thì chắc chắn có nhật ký
      auditLogOp({
        user,
        action: 'RETURN_VEHICLE',
        entityType: 'RENTAL_AGREEMENT',
        entityId: agreement.agreement_id,
        branchId,
        before: { status: agreement.status, remaining_amount: quote.unpaid_rent },
        after: {
          status,
          remaining_amount: rent.agreementValues.remaining_amount ?? quote.unpaid_rent,
          rent_collected: rent.paymentOps.length > 0 ? quote.unpaid_rent : undefined,
          late_hours: quote.late_hours,
          items: dto.items.map((item) => {
            const itemQuote = quote.items.find((i) => i.item_id === item.item_id)!;
            return {
              item_id: item.item_id,
              vehicle_id: this.findItem(agreement, item.item_id).vehicle_id,
              checkin_odometer: item.checkin_odometer,
              late_fee: itemQuote.late_fee,
              charges: itemQuote.lines.map(chargeLineText),
              heavy_damage: Boolean(item.heavy_damage),
            };
          }),
          debts: debtOps.map(({ values }) => ({
            debt_type: values.debt_type,
            amount: values.amount,
          })),
        },
      }),
    ]);

    return {
      success: true,
      message:
        status === 'COMPLETED'
          ? 'Đã nhận lại tất cả xe, hợp đồng hoàn tất'
          : `Đã nhận ${returnedIds.length} xe, hợp đồng còn xe ở ngoài`,
      agreement_id: agreement.agreement_id,
      status,
      late_hours: quote.late_hours,
      preview: quote,
    };
  }

  /**
   * Trả xe cuối cùng mà hợp đồng còn thiếu tiền thuê: nhân viên phải chọn đã thu hoặc ghi công nợ.
   * Số tiền luôn lấy từ hợp đồng, nên khách vừa tự trả qua VNPAY thì không ghi thu lần hai.
   */
  private settleUnpaidRent(
    agreement: any,
    dto: CheckinAgreementDto,
    quote: ReturnPreview,
    now: Date,
    dueDays: number,
  ): { agreementValues: Record<string, any>; paymentOps: WritePlanOp[]; debtOps: WritePlanOp[] } {
    if (!quote.is_last_return || quote.unpaid_rent <= 0) {
      return { agreementValues: {}, paymentOps: [], debtOps: [] };
    }
    const agreementValues = { remaining_amount: 0, payment_status: 'FULLY_PAID' };

    if (dto.unpaid_rent === 'DEBT') {
      return {
        agreementValues,
        paymentOps: [],
        debtOps: [unpaidRentalDebtOp(agreement, quote.return_branch_id, now, dueDays)],
      };
    }
    if (dto.unpaid_rent !== 'COLLECTED') {
      throw new BadRequestException(
        `Hợp đồng còn thiếu ${formatVnd(quote.unpaid_rent)}. Chọn đã thu hoặc ghi công nợ`,
      );
    }
    if (!dto.unpaid_rent_method) {
      throw new BadRequestException('Chọn cách thu tiền thuê còn thiếu: tiền mặt hoặc chuyển khoản');
    }
    return {
      agreementValues,
      paymentOps: [
        {
          op: 'insert',
          table: 'payment_transactions',
          values: {
            agreement_id: agreement.agreement_id,
            branch_id: quote.return_branch_id,
            transaction_type: 'RENTAL_PAYMENT',
            payment_method: dto.unpaid_rent_method,
            amount: quote.unpaid_rent,
            status: 'SUCCESS',
          },
        },
      ],
      debtOps: [],
    };
  }

  /** Hư hỏng nặng chưa có giá: mở hồ sơ sự cố gắn với xe, quản lý chốt tiền sau theo báo giá gara. */
  private heavyDamageOp(
    agreement: any,
    dbItem: any,
    damage: { description: string; photos: string[] },
    reportedBy: string | null,
    nowIso: string,
  ): WritePlanOp {
    const description = damage.description?.trim();
    const photos = normalizeIncidentPhotos(damage.photos || [], agreement.agreement_id);
    if (!description || photos.length === 0) {
      throw new BadRequestException('Hư hỏng nặng cần có mô tả và ít nhất 1 ảnh');
    }
    return {
      op: 'insert',
      table: 'incident_reports',
      values: {
        agreement_id: agreement.agreement_id,
        item_id: dbItem.item_id,
        vehicle_id: dbItem.vehicle_id || null,
        reported_by: reportedBy,
        occurred_at: nowIso,
        description,
        photos,
        severity: 'HIGH',
        fault_party: 'CUSTOMER',
        status: 'OPEN',
      },
    };
  }

  private resolveReturnBranch(user?: BranchScopedUser, requested?: string): string {
    const branchId = resolveScopedBranchId(user, requested);
    if (!branchId) throw new BadRequestException('Chọn trạm nhận xe');
    return branchId;
  }

  private async loadAgreement(agreementId: string): Promise<any> {
    const { data: agreement, error } = await this.supabaseService
      .getClient()
      .from('rental_agreements')
      .select('*, rental_agreement_items(*)')
      .eq('agreement_id', agreementId)
      .single();
    if (error || !agreement) {
      throw new NotFoundException(`Không tìm thấy hợp đồng thuê có ID ${agreementId}`);
    }
    if (!canReceiveAtAnyBranch(agreement.status)) {
      throw new BadRequestException(
        `Chỉ nhận xe của hợp đồng đang thuê (trạng thái hiện tại: '${agreement.status}')`,
      );
    }
    return agreement;
  }

  private findItem(agreement: any, itemId: string): any {
    const item = agreement.rental_agreement_items.find((i: any) => i.item_id === itemId);
    if (!item) {
      throw new NotFoundException(`Không tìm thấy hạng mục có ID ${itemId} trong hợp đồng này`);
    }
    return item;
  }

  private stillOutAfter(agreement: any, returnedIds: string[]): string[] {
    return agreement.rental_agreement_items
      .filter((i: any) => i.status === 'CHECKED_OUT' && !returnedIds.includes(i.item_id))
      .map((i: any) => i.item_id);
  }

  private async quoteReturn(
    agreement: any,
    items: { item_id: string; charges?: ReturnChargeInput[] }[],
    branchId: string,
    now: Date,
  ): Promise<ReturnPreview> {
    if (!items?.length) {
      throw new BadRequestException('Chọn ít nhất một xe để nhận lại');
    }
    const itemIds = items.map((i) => i.item_id);
    if (new Set(itemIds).size !== itemIds.length) {
      throw new BadRequestException('Mỗi xe chỉ được xuất hiện một lần trong một lần trả');
    }

    const [policies, capacity, openIncidents] = await Promise.all([
      this.surchargePoliciesService.getEffectivePolicies(branchId),
      this.branchesService.checkBranchCapacity(branchId, items.length),
      this.loadOpenIncidents(agreement.agreement_id),
    ]);
    const dueAt = new Date(agreement.expected_return_at).getTime();
    const hoursLate = Math.max(0, (now.getTime() - dueAt) / HOUR_MS);

    const graceHours = agreement.late_grace_hours ?? 2;
    const quotes: ReturnItemQuote[] = items.map((item) => {
      const dbItem = this.findItem(agreement, item.item_id);
      if (dbItem.status !== 'CHECKED_OUT') {
        throw new ConflictException(
          `Xe của hạng mục ${item.item_id} đang ở trạng thái '${dbItem.status}', không thể nhận lại`,
        );
      }
      const dailyPrice = Number(dbItem.daily_price) || 0;
      // Xe đang có biên bản sự cố mở: tính trễ giống lúc xử lý sự cố. Lỗi kỹ thuật của xe thì không tính,
      // còn lại dừng đồng hồ ở lúc xảy ra sự cố (khách không chịu thời gian trạm chờ xử lý).
      const itemHoursLate = this.lateHoursWithIncidents(
        agreement,
        dbItem,
        openIncidents,
        now.getTime(),
        dueAt,
      );
      // [NV-06] Ân hạn chốt trên hợp đồng lúc đặt, đổi cấu hình sau đó không ảnh hưởng hợp đồng cũ
      const late_fee = computeLateFee(dailyPrice, itemHoursLate, graceHours);
      const lines = priceReturnCharges({
        charges: item.charges || [],
        policies,
        dailyPrice,
        accessories: dbItem.accessories,
      });
      return {
        item_id: item.item_id,
        late_fee,
        late_hours: Math.round(itemHoursLate * 10) / 10,
        lines,
        total: lines.reduce((sum, l) => sum + l.amount, late_fee),
      };
    });

    return {
      agreement_id: agreement.agreement_id,
      return_branch_id: branchId,
      late_hours: Math.round(hoursLate * 10) / 10,
      late_grace_hours: graceHours,
      items: quotes,
      total: quotes.reduce((sum, i) => sum + i.total, 0),
      is_last_return: this.stillOutAfter(agreement, itemIds).length === 0,
      unpaid_rent: Math.max(0, Number(agreement.remaining_amount) || 0),
      capacity,
    };
  }

  /** Biên bản sự cố còn mở của hợp đồng (bỏ qua hồ sơ quá hạn tự tạo: hồ sơ đó không dừng đồng hồ). */
  private async loadOpenIncidents(agreementId: string): Promise<any[]> {
    const { data, error } = await this.supabaseService
      .getClient()
      .from('incident_reports')
      .select('incident_id, item_id, vehicle_id, occurred_at, fault_party, description')
      .eq('agreement_id', agreementId)
      .in('status', ['OPEN', 'IN_PROGRESS']);
    if (error) {
      throw new BadRequestException(`Không đọc được sự cố của hợp đồng: ${error.message}`);
    }
    return (data || []).filter(
      (i: any) => !AUTO_OVERDUE_INCIDENT_DESCRIPTIONS.includes(i.description),
    );
  }

  /** Số giờ trễ của một xe, có xét biên bản sự cố đang mở của chính xe đó. */
  private lateHoursWithIncidents(
    agreement: any,
    dbItem: any,
    openIncidents: any[],
    nowMs: number,
    dueAtMs: number,
  ): number {
    const items: any[] = agreement.rental_agreement_items || [];
    const mine = openIncidents.filter((i: any) => {
      if (i.item_id) return i.item_id === dbItem.item_id;
      if (i.vehicle_id) return i.vehicle_id === dbItem.vehicle_id;
      return items.length === 1;
    });
    if (mine.some((i: any) => i.fault_party === 'VEHICLE_TECHNICAL')) return 0;
    const occurred = mine
      .map((i: any) => new Date(i.occurred_at).getTime())
      .filter((t: number) => Number.isFinite(t));
    const stopAt = occurred.length ? Math.min(nowMs, ...occurred) : nowMs;
    return Math.max(0, (stopAt - dueAtMs) / HOUR_MS);
  }

  private async nextAgreementStatus(
    agreement: any,
    returnedIds: string[],
  ): Promise<AgreementStatus> {
    const stillOut = this.stillOutAfter(agreement, returnedIds);
    if (stillOut.length === 0) return 'COMPLETED';

    const { data, error } = await this.supabaseService
      .getClient()
      .from('incident_reports')
      .select('item_id')
      .eq('agreement_id', agreement.agreement_id)
      .in('status', ['OPEN', 'IN_PROGRESS']);
    if (error) {
      throw new BadRequestException(`Không đọc được sự cố của hợp đồng: ${error.message}`);
    }
    return agreementStatusAfterReturn(
      stillOut,
      (data || []).map((i: any) => i.item_id ?? null),
    );
  }
}
