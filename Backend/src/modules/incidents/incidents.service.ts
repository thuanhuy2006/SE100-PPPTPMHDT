import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { IncidentReport, SignedUploadUrlResponse } from '@shared/types';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { StorageService } from '../../core/supabase/storage.service';
import {
  buildStorageObjectPath,
  INSPECTION_PHOTOS_BUCKET,
  normalizeAndValidatePhotoPaths,
} from '../../core/supabase/storage.helper';
import { INCIDENT_PHOTOS_BUCKET, normalizeIncidentPhotos, signIncidentPhoto } from './incident-photos';
import { CreateIncidentPhotoUploadUrlDto } from './dto/create-incident-photo-upload-url.dto';
import { applyWritePlan, WritePlanOp } from '../../core/supabase/write-plan';
import { RentalAgreementsService } from '../rental-agreements/rental-agreements.service';
import {
  computeLateFee,
  computeUnusedRent,
  debtDueDate,
  unpaidRentalDebtOp,
} from '../operations/return-money';
import { AUTO_OVERDUE_INCIDENT_DESCRIPTIONS } from './incident.constants';
import {
  agreementLock,
  agreementStatusAfterReturn,
  canReceiveAtAnyBranch,
} from '../rental-agreements/agreement-progress';
import { DebtsService } from '../debts/debts.service';
import { hasOtherUnpaidDebts } from '../debts/unpaid-debts';
import { planAgreementRefund } from '../payments/refund-plan';
import { AuditActor, auditLogOp } from '../audit-logs/audit-log.op';
import { SystemSettingsService } from '../system-settings/system-settings.service';
import { CreateIncidentDto } from './dto/create-incident.dto';
import { UpdateIncidentDto } from './dto/update-incident.dto';
import { ResolveIncidentDto } from './dto/resolve-incident.dto';
import { RecoverVehicleDto } from './dto/recover-vehicle.dto';
import { QueryIncidentDto } from './dto/query-incident.dto';
import {
  assertBranchAccess,
  BranchScopedUser,
  resolveScopedBranchId,
} from '../../core/auth/branch-scope.helper';
import { publishChange } from '../../core/realtime/realtime-hub';

const HOUR_MS = 3_600_000;
const INCIDENT_BRANCH_DENIED = 'Bạn không có quyền xử lý biên bản sự cố thuộc chi nhánh khác';

/** Chi nhánh liên quan tới biên bản: trạm nhận/trả của hợp đồng và trạm hiện tại của xe. */
function incidentBranchIds(incident: Partial<IncidentReport>): Array<string | null | undefined> {
  return [
    incident.agreement?.pickup_branch_id,
    incident.agreement?.return_branch_id,
    incident.vehicle?.current_branch_id,
  ];
}

const isOut = (item: any): boolean => item?.status === 'CHECKED_OUT';

/** Hạng mục của sự cố. Hồ sơ cũ chưa gắn xe thì chỉ suy ra được khi hợp đồng có một xe. */
function findIncidentItem(incident: Partial<IncidentReport>, items: any[]): any | undefined {
  if (incident.item_id) return items.find((it) => it.item_id === incident.item_id);
  if (incident.vehicle_id) return items.find((it) => it.vehicle_id === incident.vehicle_id);
  return items.length === 1 ? items[0] : undefined;
}

@Injectable()
export class IncidentsService {
  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly rentalAgreementsService: RentalAgreementsService,
    private readonly debtsService: DebtsService,
    private readonly systemSettingsService: SystemSettingsService,
    @Optional() private readonly storageService?: StorageService,
  ) {}

  /**
   * [BE1-13] Cấp link tải ảnh sự cố trực tiếp lên kho `incident-photos`.
   * Ảnh nằm dưới thư mục của hợp đồng, nên biên bản chỉ nhận ảnh của chính hợp đồng đó.
   */
  async createPhotoUploadUrl(
    agreementId: string,
    dto: CreateIncidentPhotoUploadUrlDto = {},
    user?: BranchScopedUser,
  ): Promise<SignedUploadUrlResponse> {
    const { data: agreement, error } = await this.supabaseService
      .getClient()
      .from('rental_agreements')
      .select('agreement_id, status, pickup_branch_id, return_branch_id')
      .eq('agreement_id', agreementId)
      .single();

    if (error || !agreement) {
      throw new NotFoundException(`Không tìm thấy hợp đồng thuê '${agreementId}'`);
    }

    // [NV-01] Trạm nào nhận xe cũng cần tải ảnh hư hỏng nặng, nên chỉ chặn khi xe không còn ở ngoài
    if (!canReceiveAtAnyBranch(agreement.status)) {
      assertBranchAccess(
        user,
        [agreement.pickup_branch_id, agreement.return_branch_id],
        INCIDENT_BRANCH_DENIED,
      );
      throw new BadRequestException(
        `Chỉ tải ảnh sự cố cho hợp đồng đang thuê (trạng thái hiện tại: '${agreement.status}')`,
      );
    }

    const objectPath = buildStorageObjectPath({
      segments: [agreementId],
      prefix: 'incident',
      contentType: dto.content_type || 'image/jpeg',
    });
    return this.requireStorage().createSignedUploadUrl(INCIDENT_PHOTOS_BUCKET, objectPath);
  }

  private requireStorage(): StorageService {
    if (!this.storageService) {
      throw new BadRequestException('Kho lưu trữ ảnh chưa được cấu hình');
    }
    return this.storageService;
  }

  private signIncidentPhotos(photos: string[] | null | undefined): Promise<Array<string | null>> {
    return Promise.all((photos || []).map((p) => signIncidentPhoto(this.storageService, p)));
  }

  async findAll(query: QueryIncidentDto = {}, user?: BranchScopedUser): Promise<IncidentReport[]> {
    const branchId = resolveScopedBranchId(user, query.branchId);
    const client = this.supabaseService.getClient();
    let req = client
      .from('incident_reports')
      .select(
        '*, agreement:rental_agreements(*, items:rental_agreement_items(*)), vehicle:vehicles(*, model:vehicle_models(*), branch:branches(*))',
      );

    if (query.agreementId) {
      req = req.eq('agreement_id', query.agreementId);
    }
    if (query.status) {
      req = req.eq('status', query.status);
    }

    const { data, error } = await req.order('created_at', { ascending: false });
    if (error) {
      throw new BadRequestException(`Không thể lấy danh sách báo cáo sự cố: ${error.message}`);
    }

    let rows = (data || []) as IncidentReport[];
    if (branchId) {
      rows = rows.filter((inc) => incidentBranchIds(inc).includes(branchId));
    }

    // [BE1-13] Ảnh nằm trong kho riêng tư: trả kèm link xem có thời hạn
    return Promise.all(
      rows.map(async (inc) =>
        inc.photos?.length ? { ...inc, photo_urls: await this.signIncidentPhotos(inc.photos) } : inc,
      ),
    );
  }

  /** Chi tiết biên bản kèm link xem ảnh có thời hạn ([BE1-13]). */
  async findOne(incidentId: string, user?: BranchScopedUser): Promise<IncidentReport> {
    const incident = await this.loadIncident(incidentId, user);
    return { ...incident, photo_urls: await this.signIncidentPhotos(incident.photos) };
  }

  private async loadIncident(incidentId: string, user?: BranchScopedUser): Promise<IncidentReport> {
    const client = this.supabaseService.getClient();
    const { data, error } = await client
      .from('incident_reports')
      .select(
        '*, agreement:rental_agreements(*, items:rental_agreement_items(*)), vehicle:vehicles(*, model:vehicle_models(*), branch:branches(*))',
      )
      .eq('incident_id', incidentId)
      .single();

    if (error || !data) {
      throw new NotFoundException(`Không tìm thấy báo cáo sự cố '${incidentId}'`);
    }

    assertBranchAccess(user, incidentBranchIds(data as IncidentReport), INCIDENT_BRANCH_DENIED);
    return data as IncidentReport;
  }

  async create(dto: CreateIncidentDto, user?: BranchScopedUser): Promise<IncidentReport> {
    const client = this.supabaseService.getClient();

    const { data: agreement, error: agError } = await client
      .from('rental_agreements')
      .select('*, items:rental_agreement_items(*)')
      .eq('agreement_id', dto.agreement_id)
      .single();

    if (agError || !agreement) {
      throw new NotFoundException(`Không tìm thấy hợp đồng thuê '${dto.agreement_id}'`);
    }

    assertBranchAccess(
      user,
      [agreement.pickup_branch_id, agreement.return_branch_id],
      INCIDENT_BRANCH_DENIED,
    );

    if (!['CHECKED_OUT', 'INCIDENT_PROCESSING'].includes(agreement.status)) {
      throw new BadRequestException(
        `Không thể báo cáo sự cố cho hợp đồng ở trạng thái '${agreement.status}'. Hợp đồng phải ở trạng thái CHECKED_OUT hoặc INCIDENT_PROCESSING.`,
      );
    }

    const item = this.pickReportedItem(dto, agreement.items || []);

    // [BE1-13] Ghi sự cố và chuyển hợp đồng sang INCIDENT_PROCESSING trong MỘT transaction.
    // Bước chặn đặt đầu: hợp đồng phải vẫn còn đang thuê lúc ghi (vừa được trả xe thì 409).
    const results = await applyWritePlan(client, [
      {
        op: 'update',
        table: 'rental_agreements',
        label: 'agreement enters incident processing',
        match: {
          agreement_id: dto.agreement_id,
          status: { in: ['CHECKED_OUT', 'INCIDENT_PROCESSING'] },
          // [NV-01] Xe vừa được trả ở trạm khác thì hợp đồng đã đổi phiên bản -> 409
          ...agreementLock(agreement),
        },
        min_rows: 1,
        values: { status: 'INCIDENT_PROCESSING' },
      },
      {
        op: 'insert',
        table: 'incident_reports',
        values: {
          agreement_id: dto.agreement_id,
          item_id: item.item_id,
          vehicle_id: item.vehicle_id || null,
          reported_by: dto.reported_by || user?.profile?.id || null,
          occurred_at: dto.occurred_at || new Date().toISOString(),
          location: dto.location || null,
          description: dto.description,
          photos: normalizeIncidentPhotos(dto.photos || [], dto.agreement_id),
          severity: dto.severity || 'MEDIUM',
          fault_party: dto.fault_party,
          garage_quote_amount: dto.garage_quote_amount ?? 0,
          status: 'OPEN',
        },
      },
    ]);
    const created = results[1];
    if (!created) {
      throw new BadRequestException('Không thể tạo báo cáo sự cố');
    }

    return created as IncidentReport;
  }

  /** [NV-01] Biên bản luôn gắn với đúng một xe đang ở ngoài của hợp đồng. */
  private pickReportedItem(dto: CreateIncidentDto, items: any[]): any {
    if (!dto.item_id && !dto.vehicle_id) {
      const out = items.filter(isOut);
      if (out.length !== 1) {
        throw new BadRequestException('Hợp đồng có nhiều xe, hãy chọn xe gặp sự cố');
      }
      return out[0];
    }
    const item = items.find(
      (it) =>
        (!dto.item_id || it.item_id === dto.item_id) &&
        (!dto.vehicle_id || it.vehicle_id === dto.vehicle_id),
    );
    if (!item) {
      throw new BadRequestException('Xe này không thuộc hợp đồng');
    }
    if (!isOut(item)) {
      throw new BadRequestException('Xe này đã được trả, không lập biên bản sự cố khi thuê được nữa');
    }
    return item;
  }

  async update(
    incidentId: string,
    dto: UpdateIncidentDto,
    user?: BranchScopedUser,
  ): Promise<IncidentReport> {
    const existing = await this.loadIncident(incidentId, user);

    if (['RESOLVED', 'CANCELLED'].includes(existing.status)) {
      throw new BadRequestException(`Không thể cập nhật sự cố ở trạng thái '${existing.status}'`);
    }

    const payload: Record<string, any> = {};
    if (dto.location !== undefined) payload.location = dto.location;
    if (dto.description !== undefined) payload.description = dto.description;
    if (dto.photos !== undefined) {
      payload.photos = normalizeIncidentPhotos(dto.photos, existing.agreement_id);
    }
    if (dto.severity !== undefined) payload.severity = dto.severity;
    if (dto.fault_party !== undefined) payload.fault_party = dto.fault_party;
    if (dto.garage_quote_amount !== undefined) payload.garage_quote_amount = dto.garage_quote_amount;
    if (dto.status !== undefined) payload.status = dto.status;

    const { data, error } = await this.supabaseService
      .getClient()
      .from('incident_reports')
      .update(payload)
      .eq('incident_id', incidentId)
      .select('*')
      .single();

    if (error || !data) {
      throw new BadRequestException(error?.message || 'Không thể cập nhật báo cáo sự cố');
    }
    void publishChange(this.supabaseService.getClient(), [{ table: 'incident_reports', values: data }]);

    return data as IncidentReport;
  }

  /**
   * [BE1-06] [NV-01] Xử lý sự cố của MỘT xe. Các xe khác trong hợp đồng đi tiếp.
   * Xe đã trả (hoặc đã đổi sang xe khác) thì chỉ ghi tiền và đóng hồ sơ.
   */
  async resolve(
    incidentId: string,
    dto: ResolveIncidentDto,
    user?: BranchScopedUser,
  ): Promise<IncidentReport> {
    const existing = await this.loadIncident(incidentId, user);
    if (['RESOLVED', 'CANCELLED'].includes(existing.status)) {
      throw new BadRequestException(`Sự cố '${incidentId}' đã ở trạng thái '${existing.status}'`);
    }

    const client = this.supabaseService.getClient();
    const { data: agreement, error: agreementError } = await client
      .from('rental_agreements')
      .select('*, items:rental_agreement_items(*)')
      .eq('agreement_id', existing.agreement_id)
      .single();

    // PGRST116 = không có dòng nào (xử lý ở dưới là 404); lỗi khác là lỗi database
    if (agreementError && agreementError.code !== 'PGRST116') {
      throw new BadRequestException(`Không đọc được hợp đồng thuê: ${agreementError.message}`);
    }
    if (!agreement) {
      throw new NotFoundException(`Không tìm thấy hợp đồng thuê '${existing.agreement_id}'`);
    }

    const action = dto.resolution_type;
    const faultParty = dto.fault_party ?? existing.fault_party;
    const technicalFault = faultParty === 'VEHICLE_TECHNICAL';
    const resolvedAt = new Date();
    const resolvedAtIso = resolvedAt.toISOString();
    const items: any[] = agreement.items || [];
    const item = findIncidentItem(existing, items);
    // Xe của sự cố còn ở tay khách: hạng mục chưa trả và chưa đổi sang xe khác
    const swapped = !!item && !!existing.vehicle_id && existing.vehicle_id !== item.vehicle_id;
    const vehicleOut = isOut(item) && !swapped;

    if (!item && action !== 'CONTINUE') {
      throw new BadRequestException(
        'Hồ sơ này chưa gắn với xe nào. Hãy đóng hồ sơ rồi lập biên bản mới cho đúng xe',
      );
    }
    if (!vehicleOut && (action === 'SWAP_VEHICLE' || action === 'VEHICLE_LOST')) {
      throw new BadRequestException(
        'Xe của sự cố đã được trả, chỉ có thể chốt tiền bồi thường hoặc đóng hồ sơ',
      );
    }

    // Khách đi tiếp bằng xe khác, nên hồ sơ của xe cũ không dừng chuyến và không hoàn tiền thuê được
    if (swapped && action === 'TERMINATE_TRIP') {
      throw new BadRequestException(
        'Xe của sự cố đã được đổi sang xe khác, chỉ có thể chốt tiền bồi thường hoặc đóng hồ sơ',
      );
    }

    const others = await this.loadOtherIncidents(agreement.agreement_id, incidentId);
    const endsTrip = vehicleOut && (action === 'TERMINATE_TRIP' || action === 'VEHICLE_LOST');
    const stillOutIds: string[] = items
      .filter((it) => isOut(it) && !(endsTrip && it.item_id === item.item_id))
      .map((it) => it.item_id);

    // Số tiền khách phải trả. Lỗi kỹ thuật của xe thì không thu khách.
    let compensationAmount = Number(dto.compensation_amount ?? 0);
    if (action === 'TERMINATE_TRIP' || action === 'VEHICLE_LOST') {
      compensationAmount = Number(dto.compensation_amount ?? existing.garage_quote_amount ?? 0);
    }
    if (action === 'VEHICLE_LOST') {
      if (compensationAmount <= 0) {
        throw new BadRequestException('Cần nhập số tiền bồi thường khi xe thất lạc');
      }
    } else if (technicalFault) {
      compensationAmount = 0;
    }

    // Khoản nợ thuộc trạm đã nhận xe; xe nhận rồi có thể đã được chuyển sang trạm khác
    const branchId: string =
      (!swapped && item?.actual_return_branch_id) ||
      existing.vehicle?.current_branch_id ||
      agreement.pickup_branch_id;
    const { debt_due_days: dueDays } = await this.systemSettingsService.get();
    const agreementValues: Record<string, any> = {};
    const itemOps: WritePlanOp[] = [];
    const vehicleOps: WritePlanOp[] = [];
    const moneyOps: WritePlanOp[] = [];
    let refundAmount = 0;
    let remaining = Math.max(0, Number(agreement.remaining_amount) || 0);

    if (action === 'SWAP_VEHICLE') {
      if (!dto.new_vehicle_id) {
        throw new BadRequestException('Chọn xe thay thế để đổi xe');
      }
      // Đổi xe dùng lại kiểm tra của API đổi xe (chi nhánh, trạng thái xe mới), còn các bước ghi
      // được gộp vào cùng transaction với công nợ + đóng sự cố bên dưới.
      const swap = await this.rentalAgreementsService.prepareSwapVehicle(
        agreement.agreement_id,
        {
          item_id: item.item_id,
          new_vehicle_id: dto.new_vehicle_id,
          reason: dto.resolution_note || existing.description,
          mark_old_vehicle_maintenance: dto.mark_old_vehicle_maintenance ?? true,
        },
        user,
        // Trạng thái hợp đồng còn tùy sự cố của xe khác, nên ghi ở dưới
        { keepAgreementStatus: true },
      );
      vehicleOps.push(...swap.ops);
    }

    if (action === 'TERMINATE_TRIP' && technicalFault) {
      const refund = await this.computeTechnicalFaultRefund(agreement, item, others, resolvedAt);
      refundAmount = refund.refundAmount;
      remaining = refund.remaining;
      if (refund.unused > 0) {
        agreementValues.total_rental_amount = Number(agreement.total_rental_amount) - refund.unused;
        agreementValues.remaining_amount = remaining;
        if (remaining === 0) agreementValues.payment_status = 'FULLY_PAID';
      }
      moneyOps.push(...(await this.offsetRentalDebtOps(agreement.customer_id, refund, resolvedAtIso)));
      // BE1-17: khoản chờ hoàn, quản lý hoàn qua VNPAY hoặc tại quầy xong mới thành SUCCESS
      moneyOps.push(
        ...(await planAgreementRefund(this.supabaseService.getClient(), refundAmount, {
          agreement_id: agreement.agreement_id,
          branch_id: agreement.pickup_branch_id,
          reason: `REFUND_REQUIRED: Incident refund (${incidentId})`,
        })),
      );
    }

    const late =
      endsTrip && (action === 'VEHICLE_LOST' || !technicalFault)
        ? this.lateFeeAtIncident(existing, agreement, item, resolvedAt, action === 'VEHICLE_LOST')
        : { hours: 0, fee: 0 };
    if (late.fee > 0) {
      moneyOps.push({
        op: 'insert',
        table: 'receivable_debts',
        values: {
          customer_id: agreement.customer_id,
          agreement_id: agreement.agreement_id,
          item_id: item.item_id,
          branch_id: branchId,
          source: 'RULE',
          debt_type: 'LATE_RETURN',
          amount: late.fee,
          description: `Trả xe trễ ${Math.round(late.hours * 10) / 10} giờ`,
          due_date: debtDueDate(resolvedAt, dueDays),
          status: 'UNPAID',
        },
      });
    }

    if (endsTrip) {
      itemOps.push({
        op: 'update',
        table: 'rental_agreement_items',
        label: 'end trip of incident vehicle',
        match: { item_id: item.item_id, status: 'CHECKED_OUT' },
        min_rows: 1,
        values: {
          status: 'CHECKED_IN',
          actual_return_at: resolvedAtIso,
          ...(late.fee > 0 ? { late_fee: late.fee, penalty_amount: late.fee } : {}),
        },
      });
      if (item.vehicle_id) {
        const toMaintenance =
          technicalFault || (dto.mark_old_vehicle_maintenance ?? faultParty === 'CUSTOMER');
        vehicleOps.push({
          op: 'update',
          table: 'vehicles',
          match: { vehicle_id: item.vehicle_id },
          values:
            action === 'VEHICLE_LOST'
              ? { status: 'LOST' }
              : {
                  status: toMaintenance ? 'MAINTENANCE' : 'CLEANING',
                  current_branch_id: agreement.return_branch_id,
                },
        });
      }
      // Không còn xe nào ở ngoài mà vẫn thiếu tiền thuê: tự thành công nợ
      if (stillOutIds.length === 0 && remaining > 0) {
        moneyOps.push(
          unpaidRentalDebtOp({ ...agreement, remaining_amount: remaining }, branchId, resolvedAt, dueDays),
        );
        agreementValues.remaining_amount = 0;
        agreementValues.payment_status = 'FULLY_PAID';
      }
    }

    if (compensationAmount > 0) {
      moneyOps.push({
        op: 'insert',
        table: 'receivable_debts',
        values: {
          customer_id: agreement.customer_id,
          agreement_id: agreement.agreement_id,
          item_id: item?.item_id || null,
          incident_id: incidentId,
          branch_id: branchId,
          source: 'ENTERED',
          debt_type: 'DAMAGE_COMPENSATION',
          amount: compensationAmount,
          description:
            dto.resolution_note ||
            `${action === 'VEHICLE_LOST' ? 'Bồi thường xe thất lạc' : 'Bồi thường sự cố'}: ${existing.description}`,
          due_date: debtDueDate(resolvedAt, dueDays),
          status: 'UNPAID',
        },
      });
    }

    // [BE1-22] Có công nợ sự cố thì khóa khách như công nợ lúc trả xe
    if (moneyOps.some((o) => o.op === 'insert' && o.table === 'receivable_debts')) {
      moneyOps.push({
        op: 'update',
        table: 'customers',
        match: { customer_id: agreement.customer_id },
        values: { is_restricted: true },
      });
    }

    // Hợp đồng còn đang thuê thì luôn ghi kèm phiên bản đã đọc, kể cả khi trạng thái không đổi:
    // hai sự cố được xử lý cùng lúc thì bên ghi sau bị 409 và tính lại trạng thái.
    const agreementActive = canReceiveAtAnyBranch(agreement.status);
    if (agreementActive) {
      agreementValues.status = agreementStatusAfterReturn(stillOutIds, this.openItemIds(others));
    }
    const agreementOps: WritePlanOp[] =
      Object.keys(agreementValues).length === 0
        ? []
        : [
            {
              op: 'update',
              table: 'rental_agreements',
              label: 'agreement after incident',
              match: { agreement_id: agreement.agreement_id, ...agreementLock(agreement) },
              min_rows: 1,
              values: agreementValues,
            },
          ];

    // Đóng sự cố là bước "chặn" đặt đầu kế hoạch: xử lý trùng (hai lần bấm) -> 409, không sinh công nợ / hoàn tiền lặp.
    // Hạng mục ghi trước hợp đồng để trigger đưa xe về trạm không đụng tới xe của sự cố.
    await applyWritePlan(client, [
      {
        op: 'update',
        table: 'incident_reports',
        label: 'resolve incident',
        match: { incident_id: incidentId, status: { in: ['OPEN', 'IN_PROGRESS'] } },
        min_rows: 1,
        values: {
          resolution_type: action,
          fault_party: faultParty,
          compensation_amount: compensationAmount,
          refund_amount: refundAmount,
          resolution_note: dto.resolution_note || null,
          status: 'RESOLVED',
          resolved_at: resolvedAtIso,
          resolved_by: user?.profile?.id || null,
        },
      },
      ...itemOps,
      ...agreementOps,
      ...vehicleOps,
      ...moneyOps,
    ]);

    const { data: updated, error: updateErr } = await client
      .from('incident_reports')
      .select('*')
      .eq('incident_id', incidentId)
      .single();

    if (updateErr || !updated) {
      throw new BadRequestException(updateErr?.message || 'Không thể xử lý báo cáo sự cố');
    }

    return updated as IncidentReport;
  }

  /**
   * [NV-04] Tìm lại được xe sau khi đã chốt mất: xe về trạm, khoản bồi thường chưa trả thì hủy,
   * đã trả thì tạo khoản hoàn. Tiền thuê quá hạn giữ nguyên vì khách đã giữ xe tới lúc chốt.
   */
  async recoverVehicle(
    incidentId: string,
    dto: RecoverVehicleDto,
    user?: AuditActor,
  ): Promise<IncidentReport> {
    const incident = await this.loadIncident(incidentId, user);
    if (incident.status !== 'RESOLVED' || incident.resolution_type !== 'VEHICLE_LOST') {
      throw new BadRequestException('Chỉ dùng cho xe đã chốt mất');
    }
    if (incident.vehicle_found_at) {
      throw new BadRequestException('Xe này đã được ghi nhận tìm thấy trước đó');
    }
    const agreement: any = incident.agreement;
    const item = findIncidentItem(incident, agreement?.items || []);
    if (!item?.vehicle_id) {
      throw new BadRequestException('Hồ sơ này không còn gắn với xe nào');
    }

    const branchId = resolveScopedBranchId(user, dto.branch_id);
    if (!branchId) {
      throw new BadRequestException('Chọn trạm nhận xe');
    }
    const lastOdometer = Math.max(
      Number(item.checkout_odometer) || 0,
      Number(incident.vehicle?.odometer) || 0,
    );
    if (dto.odometer < lastOdometer) {
      throw new BadRequestException(
        `Số ODO (${dto.odometer}) không được nhỏ hơn lần ghi gần nhất (${lastOdometer})`,
      );
    }
    const photos = normalizeAndValidatePhotoPaths(dto.photos, INSPECTION_PHOTOS_BUCKET);
    if (photos.length === 0) {
      throw new BadRequestException('Cần ít nhất một ảnh của xe');
    }

    const client = this.supabaseService.getClient();
    const nowIso = new Date().toISOString();
    const vehicleStatus = dto.is_damaged ? 'MAINTENANCE' : 'CLEANING';
    const compensation = await this.undoCompensation(incident, agreement, branchId, nowIso);

    await applyWritePlan(client, [
      {
        op: 'update',
        table: 'incident_reports',
        label: 'vehicle found',
        match: {
          incident_id: incidentId,
          status: 'RESOLVED',
          resolution_type: 'VEHICLE_LOST',
          vehicle_found_at: null,
        },
        min_rows: 1,
        values: { vehicle_found_at: nowIso },
      },
      {
        op: 'update',
        table: 'vehicles',
        label: 'vehicle back to branch',
        // ADMIN có thể đã thanh lý xe trong lúc chưa tìm thấy
        match: { vehicle_id: item.vehicle_id, status: { in: ['LOST', 'DECOMMISSIONED'] } },
        min_rows: 1,
        values: {
          status: vehicleStatus,
          current_branch_id: branchId,
          odometer: dto.odometer,
          updated_at: nowIso,
        },
      },
      {
        op: 'update',
        table: 'rental_agreement_items',
        match: { item_id: item.item_id },
        values: {
          checkin_odometer: dto.odometer,
          checkin_photos: photos,
          checkin_staff_id: user?.profile?.id || null,
          actual_return_branch_id: branchId,
          ...(dto.note && { checkin_condition: dto.note }),
        },
      },
      ...compensation.ops,
      auditLogOp({
        user,
        action: 'RECOVER_VEHICLE',
        entityType: 'VEHICLE',
        entityId: item.vehicle_id,
        branchId,
        before: { status: incident.vehicle?.status },
        after: {
          status: vehicleStatus,
          odometer: dto.odometer,
          incident_id: incidentId,
          ...(compensation.cancelled > 0 && { cancelled_compensation: compensation.cancelled }),
          ...(compensation.refunded > 0 && { refund_amount: compensation.refunded }),
        },
      }),
    ]);

    return this.findOne(incidentId, user);
  }

  /** [NV-04] Các bước bỏ khoản bồi thường của xe đã tìm lại: chưa trả thì hủy, đã trả thì hoàn. */
  private async undoCompensation(
    incident: IncidentReport,
    agreement: any,
    branchId: string,
    nowIso: string,
  ): Promise<{ ops: WritePlanOp[]; cancelled: number; refunded: number }> {
    const client = this.supabaseService.getClient();
    const { data, error } = await client
      .from('receivable_debts')
      .select('debt_id, amount, status')
      .eq('incident_id', incident.incident_id)
      .eq('debt_type', 'DAMAGE_COMPENSATION')
      .in('status', ['UNPAID', 'PAID']);
    if (error) {
      throw new BadRequestException(`Không đọc được khoản bồi thường của hồ sơ: ${error.message}`);
    }

    const ops: WritePlanOp[] = [];
    const cancelledIds: string[] = [];
    let cancelled = 0;
    let refunded = 0;
    for (const debt of data || []) {
      const amount = Number(debt.amount);
      const unpaid = debt.status === 'UNPAID';
      ops.push({
        op: 'update',
        table: 'receivable_debts',
        label: 'compensation of found vehicle',
        // Khoản nợ vừa được trả hoặc bị đảo ở nơi khác thì 409, để không hủy nhầm hay hoàn hai lần
        match: { debt_id: debt.debt_id, status: debt.status },
        min_rows: 1,
        values: {
          ...(unpaid && { status: 'CANCELLED', cancel_reason: 'Đã tìm lại xe' }),
          updated_at: nowIso,
        },
      });
      if (unpaid) {
        cancelledIds.push(debt.debt_id);
        cancelled += amount;
      } else {
        refunded += amount;
        ops.push(
          ...(await planAgreementRefund(client, amount, {
            agreement_id: agreement.agreement_id,
            debt_id: debt.debt_id,
            branch_id: branchId,
            reason: `REFUND_REQUIRED: Đã tìm lại xe (${incident.incident_id})`,
          })),
        );
      }
    }
    if (cancelledIds.length > 0) {
      ops.push(...(await this.unlockCustomerOps(agreement.customer_id, cancelledIds, nowIso)));
    }
    return { ops, cancelled, refunded };
  }

  /** Mở khóa khách khi ngoài các khoản vừa hủy không còn nợ nào. */
  private async unlockCustomerOps(
    customerId: string,
    clearedDebtIds: string[],
    nowIso: string,
  ): Promise<WritePlanOp[]> {
    if (await hasOtherUnpaidDebts(this.supabaseService.getClient(), customerId, clearedDebtIds)) {
      return [];
    }
    return [
      {
        op: 'update',
        table: 'customers',
        match: { customer_id: customerId },
        values: { is_restricted: false, updated_at: nowIso },
      },
    ];
  }

  /**
   * [NV-01] Phí trả trễ của xe phải dừng chuyến khi đã quá giờ hẹn trả.
   * Biên bản do nhân viên lập: tính tới lúc xảy ra sự cố, khách không chịu thời gian trạm chờ xử lý.
   * Hồ sơ quá hạn tự mở, hoặc xe chốt mất (NV-04): xe vẫn chưa về nên tính tới lúc xử lý.
   */
  private lateFeeAtIncident(
    incident: Partial<IncidentReport>,
    agreement: any,
    item: any,
    resolvedAt: Date,
    vehicleLost: boolean,
  ): { hours: number; fee: number } {
    const stoppedAt =
      vehicleLost || AUTO_OVERDUE_INCIDENT_DESCRIPTIONS.includes(incident.description!)
        ? resolvedAt.getTime()
        : Math.min(resolvedAt.getTime(), new Date(incident.occurred_at!).getTime());
    const hours = Math.max(0, (stoppedAt - new Date(agreement.expected_return_at).getTime()) / HOUR_MS);
    return {
      hours,
      fee: computeLateFee(Number(item.daily_price) || 0, hours, agreement.late_grace_hours ?? 2),
    };
  }

  /**
   * [NV-01] Xe phải dừng vì lỗi kỹ thuật: phần tiền thuê chưa dùng trừ vào số còn thiếu trước,
   * rồi tới công nợ tiền thuê chưa thu, còn dư mới hoàn.
   * Không bao giờ hoàn quá số khách đã trả thật cho phần thuê còn lại.
   */
  private async computeTechnicalFaultRefund(
    agreement: any,
    item: any,
    others: any[],
    resolvedAt: Date,
  ): Promise<{
    unused: number;
    remaining: number;
    refundAmount: number;
    /** Công nợ tiền thuê được trừ, và số còn thiếu sau khi trừ. */
    offsetDebts: any[];
    debtLeft: number;
  }> {
    const alreadyRefunded = others.some(
      (i) =>
        i.item_id === item.item_id &&
        i.status === 'RESOLVED' &&
        i.resolution_type === 'TERMINATE_TRIP' &&
        i.fault_party === 'VEHICLE_TECHNICAL',
    );
    if (alreadyRefunded) {
      throw new BadRequestException('Tiền thuê chưa dùng của xe này đã được hoàn ở hồ sơ khác');
    }

    const start = new Date(item.actual_pickup_at || agreement.expected_pickup_at).getTime();
    const end = isOut(item) ? resolvedAt.getTime() : new Date(item.actual_return_at || resolvedAt).getTime();
    const unused = computeUnusedRent({
      dailyPrice: Number(item.daily_price) || 0,
      rentalDays: Number(item.rental_days) || 1,
      discountAmount: Number(item.discount_amount) || 0,
      hoursUsed: Math.max(0, (end - start) / HOUR_MS),
    });
    const owed = Math.max(0, Number(agreement.remaining_amount) || 0);
    const remaining = Math.max(0, owed - unused);
    if (unused <= owed) return { unused, remaining, refundAmount: 0, offsetDebts: [], debtLeft: 0 };

    const { data: rentalDebts, error } = await this.supabaseService
      .getClient()
      .from('receivable_debts')
      .select('*')
      .eq('agreement_id', agreement.agreement_id)
      .eq('debt_type', 'UNPAID_RENTAL')
      .neq('status', 'CANCELLED');
    if (error) {
      throw new BadRequestException(`Không đọc được công nợ của hợp đồng: ${error.message}`);
    }
    const totalOf = (status: string): number =>
      (rentalDebts || [])
        .filter((d: any) => d.status === status)
        .reduce((sum: number, d: any) => sum + Number(d.amount || 0), 0);
    const unpaidDebt = totalOf('UNPAID');
    const surplus = unused - owed;

    const netRental =
      Number(agreement.total_rental_amount || 0) - Number(agreement.discount_amount || 0);
    const paid = await this.computeAgreementPaidAmount(
      agreement.agreement_id,
      totalOf('PAID'),
      netRental - owed - unpaidDebt,
    );
    return {
      unused,
      remaining,
      refundAmount: Math.max(
        0,
        Math.round(Math.min(surplus - unpaidDebt, paid - (netRental - unused))),
      ),
      offsetDebts: (rentalDebts || []).filter((d: any) => d.status === 'UNPAID'),
      debtLeft: Math.max(0, Math.round(unpaidDebt - surplus)),
    };
  }

  /**
   * Trừ phần tiền thuê chưa dùng vào công nợ tiền thuê: hủy khoản cũ, còn thiếu thì ghi khoản mới
   * với số còn lại (số tiền của một khoản nợ không được sửa).
   */
  private async offsetRentalDebtOps(
    customerId: string,
    { offsetDebts, debtLeft }: { offsetDebts: any[]; debtLeft: number },
    nowIso: string,
  ): Promise<WritePlanOp[]> {
    if (offsetDebts.length === 0) return [];
    const ops: WritePlanOp[] = offsetDebts.map((debt) => ({
      op: 'update',
      table: 'receivable_debts',
      label: 'offset unpaid rental debt',
      match: { debt_id: debt.debt_id, status: 'UNPAID' },
      min_rows: 1,
      values: {
        status: 'CANCELLED',
        cancel_reason: 'Trừ vào tiền thuê chưa dùng của xe lỗi kỹ thuật',
        updated_at: nowIso,
      },
    }));
    if (debtLeft > 0) {
      const [debt] = offsetDebts;
      ops.push({
        op: 'insert',
        table: 'receivable_debts',
        values: {
          customer_id: debt.customer_id,
          agreement_id: debt.agreement_id,
          branch_id: debt.branch_id,
          source: 'RULE',
          debt_type: 'UNPAID_RENTAL',
          amount: debtLeft,
          due_date: debt.due_date,
          description: 'Tiền thuê còn thiếu, đã trừ phần chưa dùng của xe lỗi kỹ thuật',
          status: 'UNPAID',
        },
      });
      return ops;
    }
    return [
      ...ops,
      ...(await this.unlockCustomerOps(customerId, offsetDebts.map((d) => d.debt_id), nowIso)),
    ];
  }

  /** Các biên bản khác của cùng hợp đồng. Lỗi đọc thì báo lỗi, không coi như "không còn sự cố nào". */
  private async loadOtherIncidents(agreementId: string, incidentId: string): Promise<any[]> {
    const { data, error } = await this.supabaseService
      .getClient()
      .from('incident_reports')
      .select('incident_id, item_id, status, resolution_type, fault_party')
      .eq('agreement_id', agreementId)
      .neq('incident_id', incidentId);
    if (error) {
      throw new BadRequestException(`Không đọc được các sự cố của hợp đồng: ${error.message}`);
    }
    return data || [];
  }

  private openItemIds(incidents: any[]): Array<string | null> {
    return incidents
      .filter((i) => ['OPEN', 'IN_PROGRESS'].includes(i.status))
      .map((i) => i.item_id ?? null);
  }

  async remove(
    incidentId: string,
    user?: BranchScopedUser,
  ): Promise<{ success: boolean; message: string }> {
    const existing = await this.loadIncident(incidentId, user);
    if (existing.status === 'RESOLVED') {
      throw new BadRequestException('Không thể xóa báo cáo sự cố đã được xử lý');
    }

    const client = this.supabaseService.getClient();
    const { error } = await client
      .from('incident_reports')
      .delete()
      .eq('incident_id', incidentId);

    if (error) {
      throw new BadRequestException(`Không thể xóa báo cáo sự cố: ${error.message}`);
    }

    await this.resumeAgreementIfNoOpenIncident(existing, incidentId);
    void publishChange(client, [
      { table: 'incident_reports', values: { agreement_id: existing.agreement_id } },
      { table: 'rental_agreements', values: { agreement_id: existing.agreement_id } },
    ]);

    return {
      success: true,
      message: `Đã xóa báo cáo sự cố '${incidentId}'`,
    };
  }

  /**
   * [BE1-22] Số tiền khách đã trả thực tế: DEPOSIT + RENTAL_PAYMENT thành công, trừ khoản hoàn
   * (đã chuyển hoặc đang chờ chuyển) và khoản đảo; đảo một khoản hoàn thì cộng lại.
   * Tiền thuê còn thiếu đã chuyển thành công nợ chỉ tính là đã trả khi khoản nợ đó đã thu (`paidDebtAmount`).
   * Không có giao dịch nào thì dùng số suy ra từ hợp đồng.
   */
  private async computeAgreementPaidAmount(
    agreementId: string,
    paidDebtAmount: number,
    fallbackAmount: number,
  ): Promise<number> {
    const client = this.supabaseService.getClient();
    const { data: txs, error } = await client
      .from('payment_transactions')
      .select('transaction_id, transaction_type, amount, status, related_transaction_id')
      .eq('agreement_id', agreementId)
      .in('status', ['SUCCESS', 'PENDING']);
    if (error) {
      throw new BadRequestException(`Không đọc được giao dịch của hợp đồng: ${error.message}`);
    }

    const list: any[] = (Array.isArray(txs) ? txs : []).filter(
      (t: any) => t.status === 'SUCCESS' || t.transaction_type === 'REFUND',
    );
    const typeById = new Map<string, string>(list.map((t) => [t.transaction_id, t.transaction_type]));
    let net = 0;
    let hasPayment = false;
    for (const tx of list) {
      const amount = Number(tx.amount || 0);
      if (tx.transaction_type === 'DEPOSIT' || tx.transaction_type === 'RENTAL_PAYMENT') {
        net += amount;
        hasPayment = true;
      } else if (tx.transaction_type === 'REFUND') {
        net -= amount;
      } else if (tx.transaction_type === 'REVERSAL') {
        const originalType = typeById.get(tx.related_transaction_id);
        if (originalType === 'DEPOSIT' || originalType === 'RENTAL_PAYMENT') net -= amount;
        if (originalType === 'REFUND') net += amount;
      }
    }

    if (!hasPayment) {
      return Math.max(0, fallbackAmount);
    }

    return Math.max(0, Math.round(net + paidDebtAmount));
  }

  /** Xóa biên bản xong: xe còn ở ngoài mà không còn sự cố nào mở thì hợp đồng trở lại đang thuê. */
  private async resumeAgreementIfNoOpenIncident(
    incident: IncidentReport,
    incidentId: string,
  ): Promise<void> {
    const stillOutIds = ((incident.agreement?.items || []) as any[])
      .filter(isOut)
      .map((it) => it.item_id);
    const others = await this.loadOtherIncidents(incident.agreement_id, incidentId);
    if (agreementStatusAfterReturn(stillOutIds, this.openItemIds(others)) !== 'CHECKED_OUT') return;

    const { error } = await this.supabaseService
      .getClient()
      .from('rental_agreements')
      .update({ status: 'CHECKED_OUT' })
      .eq('agreement_id', incident.agreement_id)
      .eq('status', 'INCIDENT_PROCESSING');
    if (error) {
      throw new BadRequestException(
        `Không đưa được hợp đồng về trạng thái đang thuê: ${error.message}`,
      );
    }
  }
}
