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
  normalizeAndValidatePhotoPaths,
} from '../../core/supabase/storage.helper';
import { CreateIncidentPhotoUploadUrlDto } from './dto/create-incident-photo-upload-url.dto';
import { applyWritePlan, WritePlanOp } from '../../core/supabase/write-plan';
import { RentalAgreementsService } from '../rental-agreements/rental-agreements.service';
import { DebtsService } from '../debts/debts.service';
import { CreateIncidentDto } from './dto/create-incident.dto';
import { UpdateIncidentDto } from './dto/update-incident.dto';
import { ResolveIncidentDto } from './dto/resolve-incident.dto';
import { QueryIncidentDto } from './dto/query-incident.dto';
import {
  assertBranchAccess,
  BranchScopedUser,
  resolveScopedBranchId,
} from '../../core/auth/branch-scope.helper';

const HOUR_MS = 3_600_000;
/** [BE1-22] Hạn trả công nợ sự cố, giống công nợ lúc nhận xe trả (OperationsService). */
const INCIDENT_DEBT_DUE_DAYS = 7;
const VN_OFFSET_MS = 7 * HOUR_MS;

function incidentDebtDueDate(base = new Date()): string {
  return new Date(base.getTime() + VN_OFFSET_MS + INCIDENT_DEBT_DUE_DAYS * 24 * HOUR_MS)
    .toISOString()
    .slice(0, 10);
}
/** [BE1-13] Kho ảnh sự cố (migration 015), dùng chung StorageService của BE3-11. */
const INCIDENT_PHOTOS_BUCKET = 'incident-photos';
const INCIDENT_PHOTO_URL_TTL_SECONDS = 900;
const INCIDENT_BRANCH_DENIED = 'Bạn không có quyền xử lý biên bản sự cố thuộc chi nhánh khác';

/** Chi nhánh liên quan tới biên bản: trạm nhận/trả của hợp đồng và trạm hiện tại của xe. */
function incidentBranchIds(incident: Partial<IncidentReport>): Array<string | null | undefined> {
  return [
    incident.agreement?.pickup_branch_id,
    incident.agreement?.return_branch_id,
    incident.vehicle?.current_branch_id,
  ];
}

@Injectable()
export class IncidentsService {
  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly rentalAgreementsService: RentalAgreementsService,
    private readonly debtsService: DebtsService,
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

    assertBranchAccess(
      user,
      [agreement.pickup_branch_id, agreement.return_branch_id],
      INCIDENT_BRANCH_DENIED,
    );

    if (!['CHECKED_OUT', 'INCIDENT_PROCESSING'].includes(agreement.status)) {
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

  /**
   * [BE1-13] Ảnh sự cố chỉ là đường dẫn trong kho `incident-photos` (hoặc URL cũ):
   * không nhận ảnh base64 trong JSON, và đường dẫn phải thuộc thư mục của hợp đồng.
   */
  private normalizeIncidentPhotos(
    photos: string[] | undefined,
    agreementId: string,
  ): string[] | undefined {
    if (photos === undefined) return undefined;
    const normalized = normalizeAndValidatePhotoPaths(photos, INCIDENT_PHOTOS_BUCKET, 'photos');
    for (const path of normalized) {
      if (!/^https?:\/\//i.test(path) && !path.startsWith(`${agreementId}/`)) {
        throw new BadRequestException(
          `Ảnh '${path}' không thuộc hợp đồng '${agreementId}'; vui lòng tải ảnh qua API cấp link tải ảnh sự cố`,
        );
      }
    }
    return normalized;
  }

  /** Link xem có thời hạn cho từng ảnh; ảnh nào không ký được thì để null, không làm hỏng cả biên bản. */
  private async signIncidentPhotos(photos: string[] | null | undefined): Promise<Array<string | null>> {
    const list = photos || [];
    if (list.length === 0 || !this.storageService) {
      return list.map((p) => (/^https?:\/\//i.test(p) ? p : null));
    }
    const storage = this.storageService;
    return Promise.all(
      list.map(async (p) => {
        try {
          return await storage.createSignedViewUrl(
            INCIDENT_PHOTOS_BUCKET,
            p,
            INCIDENT_PHOTO_URL_TTL_SECONDS,
          );
        } catch {
          return null;
        }
      }),
    );
  }

  async findAll(query: QueryIncidentDto = {}, user?: BranchScopedUser): Promise<IncidentReport[]> {
    const branchId = resolveScopedBranchId(user, query.branchId);
    const client = this.supabaseService.getClient();
    let req = client
      .from('incident_reports')
      .select(
        '*, agreement:rental_agreements(*), vehicle:vehicles(*, model:vehicle_models(*), branch:branches(*))',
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

    const items: any[] = agreement.items || [];
    let resolvedItemId: string | null = dto.item_id || null;
    let resolvedVehicleId: string | null = dto.vehicle_id || null;

    if (resolvedItemId) {
      const matchedItem = items.find((it) => it.item_id === resolvedItemId);
      if (!matchedItem) {
        throw new BadRequestException(
          `Hạng mục '${resolvedItemId}' không thuộc hợp đồng '${dto.agreement_id}'`,
        );
      }
      resolvedVehicleId = resolvedVehicleId || matchedItem.vehicle_id || null;
    } else if (resolvedVehicleId) {
      const matchedItem = items.find((it) => it.vehicle_id === resolvedVehicleId);
      if (matchedItem) {
        resolvedItemId = matchedItem.item_id;
      }
    } else if (items.length === 1) {
      resolvedItemId = items[0].item_id;
      resolvedVehicleId = items[0].vehicle_id || null;
    }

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
        },
        min_rows: 1,
        values: { status: 'INCIDENT_PROCESSING' },
      },
      {
        op: 'insert',
        table: 'incident_reports',
        values: {
          agreement_id: dto.agreement_id,
          item_id: resolvedItemId,
          vehicle_id: resolvedVehicleId,
          reported_by: dto.reported_by || user?.profile?.id || null,
          occurred_at: dto.occurred_at || new Date().toISOString(),
          location: dto.location || null,
          description: dto.description,
          photos: this.normalizeIncidentPhotos(dto.photos, dto.agreement_id) || [],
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
      payload.photos = this.normalizeIncidentPhotos(dto.photos, existing.agreement_id);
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

    return data as IncidentReport;
  }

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

    const faultParty = dto.fault_party ?? existing.fault_party;
    const resolvedAt = new Date();
    const resolvedAtIso = resolvedAt.toISOString();
    const items: any[] = agreement.items || [];
    const matchedItem = existing.item_id
      ? items.find((it) => it.item_id === existing.item_id)
      : items[0];

    const targetVehicleIds = existing.vehicle_id
      ? [existing.vehicle_id]
      : items.map((it) => it.vehicle_id).filter(Boolean);

    let compensationAmount = Number(dto.compensation_amount ?? 0);
    let refundAmount = Number(dto.refund_amount ?? 0);

    // Mọi thay đổi của việc xử lý sự cố được gom vào MỘT transaction (fn_apply_write_plan).
    const ops: WritePlanOp[] = [];
    const debtOp = (amount: number, itemId: string | null | undefined, description: string): WritePlanOp => ({
      op: 'insert',
      table: 'receivable_debts',
      values: {
        customer_id: agreement.customer_id,
        agreement_id: agreement.agreement_id,
        item_id: itemId || null,
        debt_type: 'DAMAGE_COMPENSATION',
        amount,
        description,
        due_date: incidentDebtDueDate(resolvedAt),
        status: 'UNPAID',
      },
    });
    const refundOp = (amount: number): WritePlanOp => ({
      op: 'insert',
      table: 'payment_transactions',
      values: {
        agreement_id: agreement.agreement_id,
        branch_id: agreement.pickup_branch_id,
        transaction_type: 'REFUND',
        payment_method: 'BANK_TRANSFER',
        amount,
        // BE1-17: khoản chờ hoàn, nhân viên chuyển khoản rồi xác nhận mới thành SUCCESS
        status: 'PENDING',
        reason: `REFUND_REQUIRED: Incident refund (${incidentId})`,
      },
    });
    const completeAgreementOp = (values: Record<string, any>): WritePlanOp => ({
      op: 'update',
      table: 'rental_agreements',
      label: 'complete agreement',
      match: { agreement_id: agreement.agreement_id, status: { neq: 'COMPLETED' } },
      min_rows: 1,
      values: { status: 'COMPLETED', ...values },
    });
    const checkInItemsOp: WritePlanOp = {
      op: 'update',
      table: 'rental_agreement_items',
      match: { agreement_id: agreement.agreement_id, status: { neq: 'CANCELLED' } },
      values: { status: 'CHECKED_IN', actual_return_at: resolvedAtIso },
    };
    const vehiclesOps = (status: string): WritePlanOp[] =>
      targetVehicleIds.map((vehicleId: string) => ({
        op: 'update' as const,
        table: 'vehicles' as const,
        match: { vehicle_id: vehicleId },
        values: { status },
      }));

    if (dto.resolution_type === 'CONTINUE') {
      refundAmount = 0;
      if (compensationAmount > 0) {
        ops.push(
          debtOp(compensationAmount, existing.item_id, dto.resolution_note || `Incident compensation (${incidentId})`),
        );
      }
      const revertOp = await this.buildRevertToCheckedOutOp(agreement.agreement_id, incidentId);
      if (revertOp) ops.push(revertOp);
    } else if (dto.resolution_type === 'SWAP_VEHICLE') {
      const targetItemId = existing.item_id || matchedItem?.item_id;
      if (!dto.new_vehicle_id || !targetItemId) {
        throw new BadRequestException(
          'Cần new_vehicle_id và hạng mục hợp đồng để xử lý SWAP_VEHICLE',
        );
      }

      // Đổi xe dùng lại kiểm tra của API đổi xe (chi nhánh, trạng thái xe mới), còn các bước ghi
      // được gộp vào cùng transaction với công nợ + đóng sự cố bên dưới.
      const swap = await this.rentalAgreementsService.prepareSwapVehicle(
        agreement.agreement_id,
        {
          item_id: targetItemId,
          new_vehicle_id: dto.new_vehicle_id,
          reason: dto.resolution_note || existing.description,
          mark_old_vehicle_maintenance: dto.mark_old_vehicle_maintenance ?? true,
        },
        user,
      );
      ops.push(...swap.ops);

      refundAmount = 0;
      if (compensationAmount > 0) {
        ops.push(
          debtOp(
            compensationAmount,
            targetItemId,
            dto.resolution_note || `Incident compensation on swap (${incidentId})`,
          ),
        );
      }
    } else if (dto.resolution_type === 'TERMINATE_TRIP') {
      const activeItems = items.filter((it) => it.status !== 'CANCELLED');

      if (faultParty === 'VEHICLE_TECHNICAL') {
        compensationAmount = 0;
        const startIso = matchedItem?.actual_pickup_at || agreement.expected_pickup_at;
        const elapsedHours = Math.max(0, (resolvedAt.getTime() - new Date(startIso).getTime()) / HOUR_MS);
        const plannedDays = Math.max(
          1,
          ...activeItems.map((it) => Number(it.rental_days || 1)),
        );
        const usedDays =
          elapsedHours < 2
            ? 0
            : Math.min(plannedDays, Math.max(1, Math.ceil(elapsedHours / 24)));
        const dailySum = activeItems.reduce((sum, it) => sum + Number(it.daily_price || 0), 0);
        const usedAmount = Math.round(usedDays * dailySum);

        const paidAmount = await this.computeAgreementPaidAmount(
          agreement.agreement_id,
          Number(agreement.total_rental_amount || 0),
          Number(agreement.remaining_amount || 0),
        );

        refundAmount =
          dto.refund_amount !== undefined
            ? Number(dto.refund_amount)
            : Math.max(0, Math.round(paidAmount - usedAmount));

        if (refundAmount > 0) ops.push(refundOp(refundAmount));

        // Agreement -> COMPLETED trước, rồi mới đặt xe MAINTENANCE để ghi đè trigger (CLEANING)
        ops.push(
          completeAgreementOp({
            total_rental_amount: usedAmount,
            remaining_amount: 0,
            payment_status: 'FULLY_PAID',
          }),
        );
        ops.push(checkInItemsOp);
        ops.push(...vehiclesOps('MAINTENANCE'));
      } else {
        compensationAmount = Number(dto.compensation_amount ?? existing.garage_quote_amount ?? 0);
        refundAmount = Number(dto.refund_amount ?? 0);

        if (refundAmount > 0) ops.push(refundOp(refundAmount));

        if (compensationAmount > 0) {
          ops.push(
            debtOp(
              compensationAmount,
              existing.item_id,
              dto.resolution_note || `Early trip termination incident compensation (${incidentId})`,
            ),
          );
        }

        ops.push(completeAgreementOp({}));
        ops.push(checkInItemsOp);

        const markMaintenance = dto.mark_old_vehicle_maintenance ?? faultParty === 'CUSTOMER';
        if (markMaintenance) ops.push(...vehiclesOps('MAINTENANCE'));
      }
    } else if (dto.resolution_type === 'VEHICLE_LOST') {
      compensationAmount = Number(dto.compensation_amount ?? existing.garage_quote_amount ?? 0);
      if (compensationAmount <= 0) {
        throw new BadRequestException(
          'Cần compensation_amount (> 0) khi xử lý VEHICLE_LOST',
        );
      }
      refundAmount = 0;

      // Agreement -> COMPLETED first, then vehicles -> LOST to override trigger CLEANING
      ops.push(completeAgreementOp({}));
      ops.push(checkInItemsOp);
      ops.push(...vehiclesOps('LOST'));
      ops.push({
        op: 'update',
        table: 'customers',
        match: { customer_id: agreement.customer_id },
        values: { is_restricted: true },
      });
      ops.push(
        debtOp(compensationAmount, existing.item_id, dto.resolution_note || `Vehicle lost compensation (${incidentId})`),
      );
    }

    // Đóng sự cố là bước "chặn" đặt đầu kế hoạch: xử lý trùng (hai lần bấm) -> 409, không sinh công nợ / hoàn tiền lặp
    const resolveIncidentOp: WritePlanOp = {
      op: 'update',
      table: 'incident_reports',
      label: 'resolve incident',
      match: { incident_id: incidentId, status: { in: ['OPEN', 'IN_PROGRESS'] } },
      min_rows: 1,
      values: {
        resolution_type: dto.resolution_type,
        fault_party: faultParty,
        compensation_amount: compensationAmount,
        refund_amount: refundAmount,
        resolution_note: dto.resolution_note || null,
        status: 'RESOLVED',
        resolved_at: resolvedAtIso,
        resolved_by: user?.profile?.id || null,
      },
    };

    // [BE1-22] Có công nợ sự cố thì khóa khách như công nợ lúc trả xe (trước đây chỉ khi mất xe)
    const hasDebt = ops.some((o) => o.op === 'insert' && o.table === 'receivable_debts');
    const alreadyRestricted = ops.some((o) => o.op === 'update' && o.table === 'customers');
    if (hasDebt && !alreadyRestricted) {
      ops.push({
        op: 'update',
        table: 'customers',
        match: { customer_id: agreement.customer_id },
        values: { is_restricted: true },
      });
    }

    await applyWritePlan(client, [resolveIncidentOp, ...ops]);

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

    await this.revertAgreementToCheckedOutIfNoOtherOpenIncidents(
      existing.agreement_id,
      incidentId,
    );

    return {
      success: true,
      message: `Đã xóa báo cáo sự cố '${incidentId}'`,
    };
  }

  /**
   * [BE1-22] Số tiền khách đã trả thực tế: DEPOSIT + RENTAL_PAYMENT thành công, trừ khoản hoàn
   * (đã chuyển hoặc đang chờ chuyển) và khoản đảo; đảo một khoản hoàn thì cộng lại.
   * Không có giao dịch nào thì suy ra từ tổng tiền và số còn lại như trước.
   */
  private async computeAgreementPaidAmount(
    agreementId: string,
    totalRentalAmount: number,
    remainingAmount: number,
  ): Promise<number> {
    const { data: txs, error } = await this.supabaseService
      .getClient()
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
      return Math.max(0, totalRentalAmount - remainingAmount);
    }
    return Math.max(0, Math.round(net));
  }

  private async buildRevertToCheckedOutOp(
    agreementId: string,
    excludingIncidentId: string,
  ): Promise<WritePlanOp | null> {
    const { data: openIncidents } = await this.supabaseService
      .getClient()
      .from('incident_reports')
      .select('incident_id')
      .eq('agreement_id', agreementId)
      .in('status', ['OPEN', 'IN_PROGRESS'])
      .neq('incident_id', excludingIncidentId);

    if (openIncidents && openIncidents.length > 0) return null;
    return {
      op: 'update',
      table: 'rental_agreements',
      match: { agreement_id: agreementId, status: 'INCIDENT_PROCESSING' },
      values: { status: 'CHECKED_OUT' },
    };
  }

  private async revertAgreementToCheckedOutIfNoOtherOpenIncidents(
    agreementId: string,
    excludingIncidentId: string,
  ): Promise<void> {
    const client = this.supabaseService.getClient();
    const { data: openIncidents, error: readError } = await client
      .from('incident_reports')
      .select('incident_id')
      .eq('agreement_id', agreementId)
      .in('status', ['OPEN', 'IN_PROGRESS'])
      .neq('incident_id', excludingIncidentId);
    // [BE1-13] Lỗi đọc thì báo lỗi, không coi như "không còn sự cố nào"
    if (readError) {
      throw new BadRequestException(`Không đọc được các sự cố của hợp đồng: ${readError.message}`);
    }

    if (!openIncidents || openIncidents.length === 0) {
      const { error } = await client
        .from('rental_agreements')
        .update({ status: 'CHECKED_OUT' })
        .eq('agreement_id', agreementId)
        .eq('status', 'INCIDENT_PROCESSING');
      if (error) {
        throw new BadRequestException(
          `Không đưa được hợp đồng về trạng thái đang thuê: ${error.message}`,
        );
      }
    }
  }
}
