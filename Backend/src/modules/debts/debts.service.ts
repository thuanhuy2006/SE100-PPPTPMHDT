import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreateDebtDto } from './dto/create-debt.dto';
import { UpdateDebtDto } from './dto/update-debt.dto';
import { CancelDebtDto } from './dto/cancel-debt.dto';
import { DebtEvidenceUploadUrlDto } from './dto/debt-evidence-upload-url.dto';
import { ReceivableDebt, SignedUploadUrlResponse } from '@shared/types';
import { StorageService } from '../../core/supabase/storage.service';
import { buildStorageObjectPath } from '../../core/supabase/storage.helper';
import {
  INCIDENT_PHOTOS_BUCKET,
  normalizeIncidentPhotos,
  signIncidentPhoto,
} from '../incidents/incident-photos';
import { applyWritePlan, WritePlanOp } from '../../core/supabase/write-plan';
import {
  assertBranchAccess,
  BranchScopedUser,
  getRestrictedBranchId,
} from '../../core/auth/branch-scope.helper';
import { AuditActor, auditLogOp } from '../audit-logs/audit-log.op';
import { debtDueDate } from '../operations/return-money';
import { SystemSettingsService } from '../system-settings/system-settings.service';
import { withProcessingFee } from './traffic-fine-amount';
import { isFineRecorded } from './traffic-fine-duplicate';
import { publishChange } from '../../core/realtime/realtime-hub';

/**
 * ============================================================================
 * DEBTS SERVICE (MEDIUM COMPLEXITY - PENALTIES & RESTRICTIONS)
 * ============================================================================
 * Assigned to: TRẠNG
 * Domain: Outstanding Penalties, Damage Compensations, & Blacklist Toggling
 * ============================================================================
 */
@Injectable()
export class DebtsService {
  constructor(
    private supabaseService: SupabaseService,
    private systemSettingsService: SystemSettingsService,
    @Optional() private storageService?: StorageService,
  ) {}

  /**
   * TODO [DEBT-01] Query Debts with Filters
   * Assigned to: TRẠNG
   * [BE2-22] Cô lập theo chi nhánh cho MANAGER / STAFF: công nợ gắn hợp đồng của chi nhánh mình,
   * hoặc phát sinh tại chi nhánh mình (NV-01: nhận xe của hợp đồng trạm khác).
   */
  async findAll(
    filters?: { customerId?: string; status?: string },
    callerUser?: BranchScopedUser,
  ): Promise<ReceivableDebt[]> {
    const restrictedBranchId = getRestrictedBranchId(callerUser);
    const selectCols = restrictedBranchId
      ? '*, agreement:rental_agreements(pickup_branch_id, return_branch_id)'
      : '*';

    let query = this.supabaseService.getClient().from('receivable_debts').select(selectCols);

    if (filters?.customerId) {
      query = query.eq('customer_id', filters.customerId);
    }
    if (filters?.status) {
      query = query.eq('status', filters.status);
    }

    const { data, error } = await query.order('created_at', { ascending: false });

    if (error) {
      throw new BadRequestException(`Không thể lấy danh sách công nợ: ${error.message}`);
    }

    const rows: any[] = data || [];
    if (!restrictedBranchId) {
      return this.withEvidenceViewUrls(rows);
    }

    return this.withEvidenceViewUrls(
      rows
        .filter((d) => this.matchesBranch(d, restrictedBranchId))
        .map(({ agreement: _ag, ...debt }) => debt as ReceivableDebt),
    );
  }

  /** [FE-ADMIN-19] Ảnh bằng chứng nằm trong kho riêng tư: trả kèm link xem có thời hạn. */
  private withEvidenceViewUrls(debts: ReceivableDebt[]): Promise<ReceivableDebt[]> {
    return Promise.all(
      debts.map(async (d) =>
        d.evidence_url
          ? { ...d, evidence_view_url: await signIncidentPhoto(this.storageService, d.evidence_url) }
          : d,
      ),
    );
  }

  /** [FE-ADMIN-19] Cấp link tải ảnh bằng chứng vào thư mục của hợp đồng, kể cả hợp đồng đã xong. */
  async createEvidenceUploadUrl(
    dto: DebtEvidenceUploadUrlDto,
    callerUser?: BranchScopedUser,
  ): Promise<SignedUploadUrlResponse> {
    await this.loadAccessibleAgreement(dto.agreement_id, callerUser);
    if (!this.storageService) {
      throw new BadRequestException('Kho lưu trữ ảnh chưa được cấu hình');
    }
    const objectPath = buildStorageObjectPath({
      segments: [dto.agreement_id],
      prefix: 'debt',
      contentType: dto.content_type || 'image/jpeg',
    });
    return this.storageService.createSignedUploadUrl(INCIDENT_PHOTOS_BUCKET, objectPath);
  }

  /** Ảnh bằng chứng là URL, hoặc đường dẫn trong thư mục của hợp đồng gắn với khoản nợ. */
  private normalizeEvidence(evidenceUrl: string, agreementId?: string | null): string {
    if (!agreementId && !/^https?:\/\//i.test(evidenceUrl)) {
      throw new BadRequestException('Phải chọn hợp đồng để đính kèm ảnh bằng chứng');
    }
    return normalizeIncidentPhotos([evidenceUrl], agreementId || '')[0];
  }

  /**
   * [BE2-09] Customer Ownership Scope
   * Staff (ADMIN/MANAGER/STAFF) được xem mọi khách trong phạm vi chi nhánh.
   * CUSTOMER chỉ được xem nợ của chính mình:
   * - Không truyền customerId -> tự gán customerId của chính khách.
   * - Truyền customerId của người khác -> 403.
   */
  resolveCustomerScope(
    user: { role?: string; profile?: { id?: string } },
    requestedCustomerId?: string,
  ): string | undefined {
    if (user?.role !== 'CUSTOMER') {
      return requestedCustomerId;
    }

    const ownCustomerId = user.profile?.id;
    if (!ownCustomerId || (requestedCustomerId && requestedCustomerId !== ownCustomerId)) {
      throw new ForbiddenException('Bạn chỉ được xem công nợ của chính mình');
    }
    return ownCustomerId;
  }

  /**
   * [BE2-09] + [BE2-22] Debt Summary
   * Tổng số tiền & số lượng công nợ UNPAID (lọc theo chi nhánh với MANAGER / STAFF).
   */
  async getSummary(
    customerId?: string,
    callerUser?: BranchScopedUser,
  ): Promise<{ total_unpaid_amount: number; count: number }> {
    const restrictedBranchId = getRestrictedBranchId(callerUser);
    const selectCols = restrictedBranchId
      ? 'amount, branch_id, agreement:rental_agreements(pickup_branch_id, return_branch_id)'
      : 'amount';

    let query = this.supabaseService
      .getClient()
      .from('receivable_debts')
      .select(selectCols)
      .eq('status', 'UNPAID');

    if (customerId) {
      query = query.eq('customer_id', customerId);
    }

    const { data, error } = await query;

    if (error) {
      throw new BadRequestException(`Không thể tổng hợp công nợ: ${error.message}`);
    }

    const rows: any[] = restrictedBranchId
      ? (data || []).filter((d: any) => this.matchesBranch(d, restrictedBranchId))
      : data || [];

    return {
      total_unpaid_amount: rows.reduce((sum, d) => sum + Number(d.amount || 0), 0),
      count: rows.length,
    };
  }

  /**
   * TODO [DEBT-02] Get Debt Detail
   * Assigned to: TRẠNG
   * [BE2-22] Kiểm tra quyền chi nhánh cho MANAGER / STAFF.
   */
  async findOne(debtId: string, callerUser?: BranchScopedUser): Promise<ReceivableDebt> {
    const { data, error } = await this.supabaseService
      .getClient()
      .from('receivable_debts')
      .select('*')
      .eq('debt_id', debtId)
      .single();

    if (error || !data) {
      throw new NotFoundException(`Không tìm thấy công nợ có ID ${debtId}`);
    }

    await this.assertDebtBranchAccess(data as ReceivableDebt, callerUser);
    const [debt] = await this.withEvidenceViewUrls([data as ReceivableDebt]);
    return debt;
  }

  /**
   * TODO [DEBT-03] Create Receivable Debt
   * Assigned to: TRẠNG
   *
   * Objective:
   * Create an outstanding claim against a customer for damages, lost helmets/accessories,
   * late return, or traffic camera violations.
   *
   * Hardening (BE2-16, BE2-22):
   * - [FIX-04] MANAGER bắt buộc chọn hợp đồng của chi nhánh mình, nếu không sẽ không thấy lại khoản vừa tạo.
   * - Hợp đồng gắn kèm phải là của khách chịu nợ, xe gắn kèm phải thuộc hợp đồng đó.
   * - Gán due_date mặc định (theo số ngày trong cấu hình, giờ Việt Nam) nếu không truyền.
   * - Ghi công nợ UNPAID và bật customers.is_restricted = true trong cùng một applyWritePlan.
   */
  async create(dto: CreateDebtDto, callerUser?: BranchScopedUser): Promise<ReceivableDebt> {
    const restrictedBranchId = getRestrictedBranchId(callerUser);
    if (restrictedBranchId && !dto.agreement_id) {
      throw new BadRequestException('Quản lý trạm phải chọn hợp đồng liên quan đến khoản nợ');
    }
    let itemIds: string[] = [];
    if (dto.agreement_id) {
      const agreement = await this.loadAccessibleAgreement(dto.agreement_id, callerUser);
      if (agreement.customer_id !== dto.customer_id) {
        throw new BadRequestException('Hợp đồng này không phải của khách hàng đã chọn');
      }
      itemIds = (agreement.items || []).map((i) => i.item_id);
    }
    if (dto.item_id && !itemIds.includes(dto.item_id)) {
      throw new BadRequestException('Xe này không thuộc hợp đồng đã chọn');
    }
    const fine = dto.debt_type === 'TRAFFIC_FINE' ? await this.checkManualFine(dto, itemIds) : null;
    const lostIncident =
      dto.debt_type === 'DAMAGE_COMPENSATION' && dto.agreement_id
        ? await this.findUncompensatedLostIncident(dto.agreement_id, dto.item_id, itemIds.length)
        : null;

    const now = new Date();
    const settings = await this.systemSettingsService.get();
    // [NV-06] Phạt nguội nhập tay cũng cộng phí xử lý như quét tự động: `dto.amount` là tiền phạt
    const { amount, description } = withProcessingFee(
      dto.amount,
      dto.debt_type === 'TRAFFIC_FINE' ? settings.traffic_fine_processing_fee : 0,
      dto.description,
    );
    const debtValues = {
      customer_id: dto.customer_id,
      agreement_id: dto.agreement_id || null,
      item_id: dto.item_id || fine?.item_id || lostIncident?.item_id || null,
      incident_id: lostIncident?.incident_id || null,
      debt_type: dto.debt_type,
      amount,
      due_date: dto.due_date || debtDueDate(now, settings.debt_due_days),
      description,
      evidence_url: dto.evidence_url ? this.normalizeEvidence(dto.evidence_url, dto.agreement_id) : null,
      status: 'UNPAID',
      source: 'ENTERED',
      branch_id: restrictedBranchId || null,
      // [NV-06] Quét tự động so trùng theo mã này, nên vi phạm đã nhập tay không bị ghi nợ lần hai
      provider_violation_id: (dto.debt_type === 'TRAFFIC_FINE' && dto.provider_violation_id) || null,
      violated_at: fine?.violated_at || null,
    };

    const [created] = await applyWritePlan(this.supabaseService.getClient(), [
      {
        op: 'insert',
        table: 'receivable_debts',
        values: debtValues,
      },
      {
        op: 'update',
        table: 'customers',
        match: { customer_id: dto.customer_id },
        values: { is_restricted: true, updated_at: now.toISOString() },
      },
    ]).catch((err: Error) => {
      if (err.message.includes('uq_debts_provider_violation')) {
        throw new ConflictException(`Vi phạm ${dto.provider_violation_id} đã được ghi nợ, không ghi thêm lần nữa`);
      }
      throw err;
    });

    return (created || debtValues) as ReceivableDebt;
  }

  /**
   * [NV-06] Phạt nguội nhập tay phải nhận ra được ở lần quét sau: có mã vi phạm, hoặc đủ hợp đồng, xe và
   * thời điểm vi phạm. Vi phạm đã có công nợ thì từ chối.
   */
  private async checkManualFine(
    dto: CreateDebtDto,
    itemIds: string[],
  ): Promise<{ item_id: string | null; violated_at: string | null }> {
    const itemId = dto.item_id || (itemIds.length === 1 ? itemIds[0] : null);
    if (!dto.provider_violation_id) {
      if (!dto.agreement_id || !dto.violated_at) {
        throw new BadRequestException('Không có mã vi phạm thì phải chọn hợp đồng và nhập thời điểm vi phạm');
      }
      if (!itemId && itemIds.length > 1) {
        throw new BadRequestException('Hợp đồng có nhiều xe, hãy chọn xe vi phạm');
      }
    }
    if (!dto.violated_at) return { item_id: itemId, violated_at: null };

    const violatedAt = new Date(dto.violated_at).toISOString();
    if (
      dto.agreement_id &&
      (await isFineRecorded(this.supabaseService.getClient(), dto.agreement_id, itemId, violatedAt))
    ) {
      throw new ConflictException('Vi phạm của xe này ở thời điểm đó đã được ghi nợ, không ghi thêm lần nữa');
    }
    return { item_id: itemId, violated_at: violatedAt };
  }

  /**
   * [NV-04] Hồ sơ mất xe mà ADMIN đã hủy khoản bồi thường nhập sai: khoản nhập lại phải nối với hồ sơ đó,
   * để tìm lại xe thì hủy hoặc hoàn được. Không xác định được đúng một hồ sơ thì không nối.
   */
  private async findUncompensatedLostIncident(
    agreementId: string,
    itemId?: string,
    totalItems = 1,
  ): Promise<{ incident_id: string; item_id: string | null } | null> {
    if (!itemId && totalItems > 1) return null;
    const { data, error } = await this.supabaseService
      .getClient()
      .from('incident_reports')
      .select('incident_id, item_id, vehicle_found_at, debts:receivable_debts(status)')
      .eq('agreement_id', agreementId)
      .eq('status', 'RESOLVED')
      .eq('resolution_type', 'VEHICLE_LOST');
    if (error) {
      throw new BadRequestException(`Không đọc được hồ sơ mất xe của hợp đồng: ${error.message}`);
    }
    const matches = (data || []).filter((i: any) => {
      const incidentDebts: any[] = i.debts || [];
      return (
        !i.vehicle_found_at &&
        (!itemId || i.item_id === itemId) &&
        incidentDebts.length > 0 &&
        incidentDebts.every((d: any) => d.status === 'CANCELLED')
      );
    });
    return matches.length === 1 ? matches[0] : null;
  }

  /** [NV-06] Phí xử lý đang áp dụng, để form nhập tay hiện tổng nợ trước khi lưu. */
  async getTrafficFineFee(): Promise<{ processing_fee: number }> {
    const { traffic_fine_processing_fee } = await this.systemSettingsService.get();
    return { processing_fee: traffic_fine_processing_fee };
  }

  /**
   * TODO [DEBT-04] Update Debt Info
   * Assigned to: TRẠNG
   *
   * [NV-01] Chỉ sửa được mô tả và ảnh bằng chứng của khoản chưa thu. Số tiền, loại, hạn và trạng thái
   * không sửa được: nhập sai thì ADMIN hủy (`cancel`), thu tiền thì qua `POST /payments` (DEBT_PAYMENT).
   * MANAGER chỉ được sửa công nợ thuộc chi nhánh mình.
   */
  async update(
    debtId: string,
    dto: UpdateDebtDto,
    callerUser?: BranchScopedUser,
  ): Promise<ReceivableDebt> {
    const existingDebt = await this.findOne(debtId, callerUser);

    if (existingDebt.status !== 'UNPAID') {
      throw new BadRequestException('Chỉ sửa được khoản công nợ chưa thu');
    }
    if (dto.description === undefined && dto.evidence_url === undefined) {
      throw new BadRequestException('Chỉ sửa được mô tả và ảnh bằng chứng của khoản nợ');
    }

    const updatePayload: Record<string, any> = { updated_at: new Date().toISOString() };
    if (dto.description !== undefined) updatePayload.description = dto.description;
    if (dto.evidence_url !== undefined) {
      updatePayload.evidence_url = this.normalizeEvidence(dto.evidence_url, existingDebt.agreement_id);
    }

    const { data: updatedDebt, error } = await this.supabaseService
      .getClient()
      .from('receivable_debts')
      .update(updatePayload)
      .eq('debt_id', debtId)
      .select()
      .single();

    if (error) {
      throw new BadRequestException(`Không thể cập nhật công nợ: ${error.message}`);
    }
    void publishChange(this.supabaseService.getClient(), [{ table: 'receivable_debts', values: updatedDebt }]);

    return updatedDebt as ReceivableDebt;
  }

  /**
   * [BE2-09] + [NV-01] Hủy khoản nhập sai (chỉ ADMIN gọi được).
   * Khoản hệ thống tính theo quy định (`source = 'RULE'`) không hủy được. Không xóa cứng bản ghi:
   * chuyển CANCELLED kèm lý do, mở khóa khách nếu hết nợ và ghi nhật ký, trong cùng một transaction.
   */
  async cancel(debtId: string, dto: CancelDebtDto, user?: AuditActor): Promise<ReceivableDebt> {
    const debt = await this.findOne(debtId);

    if (debt.status !== 'UNPAID') {
      throw new BadRequestException(
        debt.status === 'PAID' ? 'Không thể hủy khoản nợ đã thanh toán' : 'Khoản nợ này đã được hủy trước đó',
      );
    }
    if (debt.source === 'RULE') {
      throw new BadRequestException('Khoản này do hệ thống tính theo quy định, không hủy được');
    }

    const client = this.supabaseService.getClient();
    const { data: otherUnpaid, error } = await client
      .from('receivable_debts')
      .select('debt_id')
      .eq('customer_id', debt.customer_id)
      .eq('status', 'UNPAID')
      .neq('debt_id', debtId);
    // [BE2-22] Lỗi đọc công nợ thì dừng lại, không coi là hết nợ để mở khóa nhầm
    if (error || !otherUnpaid) {
      throw new BadRequestException(
        `Không thể kiểm tra công nợ còn lại của khách hàng: ${error?.message || 'Lỗi đọc công nợ'}`,
      );
    }

    const cancelled = {
      status: 'CANCELLED' as const,
      cancel_reason: dto.reason,
      updated_at: new Date().toISOString(),
      // [NV-06] Mỗi mã vi phạm chỉ gắn được một khoản: trả lại mã để nhập lại cho đúng khách
      provider_violation_id: null,
    };
    const ops: WritePlanOp[] = [
      {
        op: 'update',
        table: 'receivable_debts',
        label: 'cancel debt',
        match: { debt_id: debtId, status: 'UNPAID' },
        min_rows: 1,
        values: cancelled,
      },
    ];
    if (otherUnpaid.length === 0) {
      ops.push({
        op: 'update',
        table: 'customers',
        match: { customer_id: debt.customer_id },
        values: { is_restricted: false, updated_at: cancelled.updated_at },
      });
    }
    ops.push(
      auditLogOp({
        user,
        action: 'CANCEL_DEBT',
        entityType: 'RECEIVABLE_DEBT',
        entityId: debtId,
        branchId: debt.branch_id,
        before: {
          status: debt.status,
          debt_type: debt.debt_type,
          amount: Number(debt.amount),
          ...(debt.provider_violation_id && { violation_code: debt.provider_violation_id }),
        },
        after: { status: cancelled.status, cancel_reason: cancelled.cancel_reason },
      }),
    );
    await applyWritePlan(client, ops);

    return { ...debt, ...cancelled };
  }

  private matchesBranch(
    debt: {
      branch_id?: string | null;
      agreement?: { pickup_branch_id?: string | null; return_branch_id?: string | null } | null;
    },
    branchId: string,
  ): boolean {
    return [debt.branch_id, debt.agreement?.pickup_branch_id, debt.agreement?.return_branch_id].includes(
      branchId,
    );
  }

  private async assertDebtBranchAccess(
    debt: ReceivableDebt,
    callerUser?: BranchScopedUser,
  ): Promise<void> {
    const restrictedBranchId = getRestrictedBranchId(callerUser);
    if (!restrictedBranchId || debt.branch_id === restrictedBranchId) return;

    if (!debt.agreement_id) {
      throw new ForbiddenException('Bạn không có quyền truy cập công nợ không thuộc chi nhánh mình phụ trách');
    }
    await this.loadAccessibleAgreement(debt.agreement_id, callerUser);
  }

  private async loadAccessibleAgreement(
    agreementId: string,
    callerUser?: BranchScopedUser,
  ): Promise<{ customer_id: string; items?: { item_id: string }[] }> {
    const { data: agreement, error } = await this.supabaseService
      .getClient()
      .from('rental_agreements')
      .select('agreement_id, customer_id, pickup_branch_id, return_branch_id, items:rental_agreement_items(item_id)')
      .eq('agreement_id', agreementId)
      .single();

    if (error || !agreement) {
      throw new NotFoundException(`Không tìm thấy hợp đồng '${agreementId}' gắn với công nợ`);
    }

    assertBranchAccess(
      callerUser,
      [agreement.pickup_branch_id, agreement.return_branch_id],
      'Bạn không có quyền thao tác công nợ của chi nhánh khác',
    );
    return agreement;
  }
}
