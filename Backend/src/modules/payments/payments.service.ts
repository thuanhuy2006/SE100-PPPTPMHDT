import {
  Injectable,
  Logger,
  Optional,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { VnPayCallbackDto } from './dto/vnpay-callback.dto';
import { QueryPaymentDto } from './dto/query-payment.dto';
import { ConfirmRefundDto } from './dto/confirm-refund.dto';
import { PaymentTransaction, VnPayCallbackResult, VnPayIpnResponse } from '@shared/types';
import { RentalAgreementsService } from '../rental-agreements/rental-agreements.service';
import { DebtsService } from '../debts/debts.service';
import { hasOtherUnpaidDebts } from '../debts/unpaid-debts';
import { PromotionsService } from '../promotions/promotions.service';
import {
  assertBranchAccess,
  getRestrictedBranchId,
  resolveScopedBranchId,
} from '../../core/auth/branch-scope.helper';
import { applyWritePlan, WritePlanOp } from '../../core/supabase/write-plan';
import { AuditActor, auditLogOp } from '../audit-logs/audit-log.op';
import { refundInsertOps, splitRefund } from './refund-plan';
import { formatVnPayDateGmt7, isValidVnPayQuery, vnPayHash, vnPayQuery } from './vnpay-protocol';
import { requestVnPayRefund } from './vnpay-refund.client';
import { publishChange } from '../../core/realtime/realtime-hub';

const DEFAULT_VNPAY_EXPIRE_MINUTES = 15;
const MAX_MANUAL_SURCHARGE_AMOUNT = 50_000_000;
/** Lý do thất bại khách hay gặp, theo bảng mã `vnp_ResponseCode` của VNPAY. */
const VNPAY_FAILURE_REASONS: Record<string, string> = {
  '11': 'đã hết thời gian chờ thanh toán',
  '12': 'thẻ hoặc tài khoản bị khóa',
  '13': 'nhập sai mã OTP',
  '24': 'bạn đã hủy giao dịch',
  '51': 'tài khoản không đủ số dư',
};
const vnPayFailureMessage = (code: string) =>
  `Thanh toán VNPAY thất bại: ${VNPAY_FAILURE_REASONS[code] ?? 'ngân hàng hoặc VNPAY từ chối'} (mã ${code})`;
/** [NV-03] Quá thời gian này mà lệnh hoàn chưa ghi kết quả thì coi như backend đã dừng giữa chừng. */
const REFUND_IN_FLIGHT_MS = 60_000;

/**
 * Chuẩn hóa số thập phân khớp cột numeric(12,2)::text trong Postgres (fn_apply_write_plan).
 */
export function formatNumericMatch(value: number | string | null | undefined): string {
  return Number(value || 0).toFixed(2);
}

function normalizeStartBoundVn(startDate?: string): string | undefined {
  if (!startDate) return undefined;
  return startDate.length === 10 ? `${startDate}T00:00:00+07:00` : startDate;
}

function normalizeEndBoundVn(endDate?: string): string | undefined {
  if (!endDate) return undefined;
  return endDate.length === 10 ? `${endDate}T23:59:59.999+07:00` : endDate;
}

function normalizeClientIp(ip?: string): string {
  if (!ip) return '127.0.0.1';
  const cleaned = ip.split(',')[0].trim().replace(/^::ffff:/, '');
  if (!cleaned || cleaned === '::1') return '127.0.0.1';
  return cleaned;
}

/** [NV-06] Dòng nhật ký thu tiền, ghi cùng transaction với khoản thu. Không có `user`: VNPAY báo về. */
function collectAuditOp(tx: any, user?: AuditActor | null): WritePlanOp {
  return auditLogOp({
    user,
    action: 'COLLECT_PAYMENT',
    entityType: 'PAYMENT_TRANSACTION',
    entityId: tx.transaction_id,
    branchId: tx.branch_id,
    after: {
      transaction_type: tx.transaction_type,
      payment_method: tx.payment_method,
      amount: Number(tx.amount),
      agreement_id: tx.agreement_id ?? null,
      debt_id: tx.debt_id ?? null,
    },
  });
}

type VnPayOutcomeCode =
  | 'CONFIG_MISSING'
  | 'MISSING_HASH'
  | 'INVALID_SIGNATURE'
  | 'MISSING_TXN_REF'
  | 'ORDER_NOT_FOUND'
  | 'INVALID_METHOD'
  | 'ALREADY_PROCESSED'
  | 'INVALID_AMOUNT'
  | 'GATEWAY_FAILED'
  | 'CONFIRMED_SUCCESS'
  | 'CONFIRMED_LATE_REFUND_REQUIRED'
  | 'CONFIRMED_OVERPAYMENT_REFUND_REQUIRED'
  | 'INTERNAL_ERROR';

interface VnPaySettlementOutcome {
  code: VnPayOutcomeCode;
  transactionStatus?: string;
  responseCode?: string;
  overpaidAmount?: number;
  detail?: string;
}

/**
 * ============================================================================
 * PAYMENTS SERVICE (MEDIUM COMPLEXITY - FINANCIAL TRANSACTIONS & VNPAY)
 * ============================================================================
 * Assigned to: TRẠNG
 * Domain: Cash, Bank Transfer, and VNPAY Payment Gateway Integration
 * ============================================================================
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private supabaseService: SupabaseService,
    private rentalAgreementsService: RentalAgreementsService,
    private debtsService: DebtsService,
    private configService: ConfigService,
    @Optional() private promotionsService?: PromotionsService,
  ) {}

  private getPromotionsService(): PromotionsService {
    return this.promotionsService ?? new PromotionsService(this.supabaseService);
  }

  /**
   * TODO [PAYMENT-01] Initialize Payment Transaction
   * Assigned to: TRẠNG
   *
   * Objective:
   * Record payment attempt for Deposit, Rental Payment, Surcharge, or Debt.
   * If VNPAY is selected, generate checkout URL (GMT+7 + vnp_ExpireDate + real IP).
   * If CASH/TRANSFER, validate status & amount first, then commit transaction + agreement/debt
   * atomically in a single applyWritePlan (BE2-14, BE2-21, BE2-25).
   *
   * Input: `dto: CreatePaymentDto`
   */
  async createPayment(dto: CreatePaymentDto, callerUser?: any, clientIp?: string): Promise<any> {
    const staffRoles = ['ADMIN', 'MANAGER', 'STAFF'];

    if (dto.payment_method === 'CASH' || dto.payment_method === 'BANK_TRANSFER') {
      if (callerUser && !staffRoles.includes(callerUser.role)) {
        throw new ForbiddenException(
          'Chỉ nhân viên trạm hoặc quản trị viên mới được xác nhận thanh toán trực tiếp (Tiền mặt / Chuyển khoản)',
        );
      }

      // Nhân viên / quản lý chỉ ghi nhận tiền mặt cho hợp đồng thuộc chi nhánh mình, và giao dịch luôn ghi đúng chi nhánh của họ
      const resolvedBranchId = await this.resolveDirectPaymentBranch(dto, callerUser);
      const effectiveDto = { ...dto, branch_id: resolvedBranchId ?? undefined };

      return this.processDirectPaymentAtomically(effectiveDto, callerUser);
    }

    if (dto.payment_method === 'VNPAY') {
      // Kiểm tra cấu hình VNPAY trước khi ghi giao dịch
      this.getVnPayConfig();

      // Số tiền, chi nhánh & hạn giữ chỗ do server quyết định theo hợp đồng / công nợ
      const resolved = await this.resolveOnlinePayment(dto, callerUser);
      const now = new Date();
      const expireAt = resolved.expiresAt ?? new Date(now.getTime() + DEFAULT_VNPAY_EXPIRE_MINUTES * 60 * 1000);
      dto = { ...dto, amount: resolved.amount, branch_id: resolved.branch_id ?? dto.branch_id };

      // 1. Insert pending transaction kèm hạn link VNPAY (expires_at)
      const { data: transaction, error } = await this.supabaseService
        .getClient()
        .from('payment_transactions')
        .insert({
          agreement_id: dto.agreement_id || null,
          debt_id: dto.debt_id || null,
          branch_id: dto.branch_id || null,
          transaction_type: dto.transaction_type,
          payment_method: 'VNPAY',
          amount: dto.amount,
          status: 'PENDING',
          expires_at: expireAt.toISOString(),
          // [NV-03] VNPAY đòi lại đúng ngày tạo link này khi hoàn tiền
          provider_request_date: formatVnPayDateGmt7(now),
        })
        .select()
        .single();

      if (error) {
        throw new BadRequestException(`Không thể khởi tạo thanh toán VNPAY: ${error.message}`);
      }
      void publishChange(this.supabaseService.getClient(), [{ table: 'payment_transactions', values: transaction }]);

      // 2. Generate secure payment URL (GMT+7 create/expire date + client IP)
      const orderInfo = `Payment_${dto.transaction_type}_${transaction.transaction_id.slice(0, 8)}`;
      const paymentUrl = await this.generateVnPayUrl(transaction.transaction_id, dto.amount, orderInfo, {
        ipAddr: clientIp,
        expireAt,
        now,
      });

      return {
        ...transaction,
        paymentUrl,
      };
    }

    throw new BadRequestException(`Phương thức thanh toán không được hỗ trợ: ${dto.payment_method}`);
  }

  /**
   * [BE2-14] + [BE2-21] + [BE2-25] Xác thực trạng thái & số tiền trước, sau đó ghi giao dịch
   * thanh toán trực tiếp (CASH / BANK_TRANSFER) cùng cập nhật hợp đồng / công nợ trong MỘT applyWritePlan.
   */
  private async processDirectPaymentAtomically(
    dto: CreatePaymentDto,
    user?: AuditActor | null,
  ): Promise<PaymentTransaction> {
    const client = this.supabaseService.getClient();
    const nowIso = new Date().toISOString();
    const paidAmount = Math.round(Number(dto.amount) || 0);
    if (paidAmount <= 0) {
      throw new BadRequestException('Số tiền thanh toán phải lớn hơn 0');
    }

    const txInsertOp: WritePlanOp = {
      op: 'insert',
      table: 'payment_transactions',
      values: {
        transaction_id: randomUUID(),
        agreement_id: dto.agreement_id || null,
        debt_id: dto.debt_id || null,
        branch_id: dto.branch_id || null,
        transaction_type: dto.transaction_type,
        payment_method: dto.payment_method,
        amount: paidAmount,
        status: 'SUCCESS',
        provider_transaction_id: dto.provider_transaction_id || null,
      },
    };

    const ops: WritePlanOp[] = [];
    let txResultIndex = 0;
    let depositPromotionId: string | null = null;

    if (dto.transaction_type === 'DEPOSIT') {
      if (!dto.agreement_id) {
        throw new BadRequestException('Thiếu agreement_id cho thanh toán tiền cọc');
      }
      const { data: agreement, error } = await client
        .from('rental_agreements')
        .select('agreement_id, status, deposit_amount, remaining_amount, pickup_branch_id, promotion_id')
        .eq('agreement_id', dto.agreement_id)
        .single();

      if (error || !agreement) {
        throw new NotFoundException(`Không tìm thấy hợp đồng '${dto.agreement_id}'`);
      }
      if (agreement.status !== 'PENDING_DEPOSIT') {
        throw new BadRequestException(
          `Hợp đồng đang ở trạng thái '${agreement.status}', không thể xác nhận đặt cọc`,
        );
      }

      const expectedDeposit = Math.round(Number(agreement.deposit_amount) || 0);
      if (expectedDeposit <= 0 || paidAmount !== expectedDeposit) {
        throw new BadRequestException(
          `Số tiền cọc thanh toán (${paidAmount} đ) phải khớp chính xác tiền cọc hợp đồng (${expectedDeposit} đ)`,
        );
      }

      depositPromotionId = agreement.promotion_id || null;

      ops.push({
        op: 'update',
        table: 'rental_agreements',
        label: 'confirm deposit on direct payment',
        match: { agreement_id: dto.agreement_id, status: 'PENDING_DEPOSIT' },
        min_rows: 1,
        values: {
          status: 'CONFIRMED',
          payment_status: 'DEPOSITED',
          booking_expires_at: null,
          updated_at: nowIso,
        },
      });
      txResultIndex = ops.length;
      ops.push(txInsertOp);
    } else if (dto.transaction_type === 'RENTAL_PAYMENT') {
      if (!dto.agreement_id) {
        throw new BadRequestException('Thiếu agreement_id cho thanh toán tiền thuê');
      }
      const { data: agreement, error } = await client
        .from('rental_agreements')
        .select('agreement_id, status, remaining_amount, pickup_branch_id')
        .eq('agreement_id', dto.agreement_id)
        .single();

      if (error || !agreement) {
        throw new NotFoundException(`Không tìm thấy hợp đồng '${dto.agreement_id}'`);
      }
      if (agreement.status === 'CANCELLED') {
        throw new BadRequestException('Không thể thu tiền thuê cho hợp đồng đã hủy');
      }

      const remaining = Math.round(Number(agreement.remaining_amount) || 0);
      if (remaining <= 0) {
        throw new BadRequestException('Hợp đồng đã thanh toán đủ');
      }
      if (paidAmount > remaining) {
        throw new BadRequestException(
          `Số tiền thanh toán (${paidAmount} đ) vượt quá số còn lại của hợp đồng (${remaining} đ)`,
        );
      }

      const newRemaining = Math.max(0, remaining - paidAmount);
      const paymentStatus = newRemaining === 0 ? 'FULLY_PAID' : 'DEPOSITED';

      // [BE2-21] Khóa lạc quan theo remaining_amount cũ để hai yêu cầu thu đồng thời không ghi đè nhau
      ops.push({
        op: 'update',
        table: 'rental_agreements',
        label: 'apply rental payment',
        match: {
          agreement_id: dto.agreement_id,
          status: agreement.status,
          remaining_amount: formatNumericMatch(agreement.remaining_amount),
        },
        min_rows: 1,
        values: {
          remaining_amount: newRemaining,
          payment_status: paymentStatus,
          updated_at: nowIso,
        },
      });
      txResultIndex = ops.length;
      ops.push(txInsertOp);
    } else if (dto.transaction_type === 'DEBT_PAYMENT') {
      if (!dto.debt_id) {
        throw new BadRequestException('Thiếu debt_id cho thanh toán công nợ');
      }
      const { data: debt, error } = await client
        .from('receivable_debts')
        .select('debt_id, customer_id, amount, status')
        .eq('debt_id', dto.debt_id)
        .single();

      if (error || !debt) {
        throw new NotFoundException(`Không tìm thấy khoản nợ '${dto.debt_id}'`);
      }
      if (debt.status !== 'UNPAID') {
        throw new BadRequestException(`Khoản nợ đang ở trạng thái '${debt.status}', không thể thanh toán`);
      }

      const expectedDebt = Math.round(Number(debt.amount) || 0);
      if (paidAmount !== expectedDebt) {
        throw new BadRequestException(
          `Số tiền thanh toán (${paidAmount} đ) phải khớp chính xác số tiền công nợ (${expectedDebt} đ)`,
        );
      }

      const hasOtherUnpaid = await hasOtherUnpaidDebts(client, debt.customer_id, [dto.debt_id]);

      ops.push({
        op: 'update',
        table: 'receivable_debts',
        label: 'settle debt on direct payment',
        match: { debt_id: dto.debt_id, status: 'UNPAID' },
        min_rows: 1,
        values: {
          status: 'PAID',
          updated_at: nowIso,
        },
      });
      txResultIndex = ops.length;
      ops.push(txInsertOp);

      if (!hasOtherUnpaid) {
        ops.push({
          op: 'update',
          table: 'customers',
          match: { customer_id: debt.customer_id },
          values: { is_restricted: false, updated_at: nowIso },
        });
      }
    } else {
      // [BE2-25] SURCHARGE nhập tay bắt buộc gắn hợp đồng đang hợp lệ và có giới hạn số tiền trần
      if (!dto.agreement_id) {
        throw new BadRequestException('Khoản thu phụ thu phải gắn với hợp đồng thuê xe (agreement_id)');
      }
      if (paidAmount > MAX_MANUAL_SURCHARGE_AMOUNT) {
        throw new BadRequestException(
          `Số tiền phụ thu nhập tay (${paidAmount} đ) vượt quá hạn mức cho phép (${MAX_MANUAL_SURCHARGE_AMOUNT} đ)`,
        );
      }
      const { data: agreement, error } = await client
        .from('rental_agreements')
        .select('agreement_id, status, pickup_branch_id')
        .eq('agreement_id', dto.agreement_id)
        .single();
      if (error || !agreement) {
        throw new NotFoundException(`Không tìm thấy hợp đồng '${dto.agreement_id}'`);
      }
      if (agreement.status === 'CANCELLED') {
        throw new BadRequestException('Không thể thu phụ thu cho hợp đồng đã hủy');
      }

      if (!txInsertOp.values.branch_id && agreement.pickup_branch_id) {
        txInsertOp.values.branch_id = agreement.pickup_branch_id;
      }
      txResultIndex = 0;
      ops.push(txInsertOp);
    }

    // [BE3-16] Giữ lượt mã khuyến mãi bằng optimistic incrementUsage trước khi ghi giao dịch cọc
    if (depositPromotionId) {
      await this.getPromotionsService().incrementUsage(depositPromotionId);
    }

    let results: any[];
    try {
      results = await applyWritePlan(client, [...ops, collectAuditOp(txInsertOp.values, user)]);
    } catch (err) {
      if (depositPromotionId) {
        await this.getPromotionsService()
          .decrementUsage(depositPromotionId)
          .catch(() => undefined);
      }
      throw err;
    }
    return (results[txResultIndex] || txInsertOp.values) as PaymentTransaction;
  }

  private async incrementAgreementPromotionSafely(agreementId: string): Promise<void> {
    try {
      const client = this.supabaseService.getClient();
      const { data: ag } = await client
        .from('rental_agreements')
        .select('promotion_id')
        .eq('agreement_id', agreementId)
        .single();
      if (!ag?.promotion_id) return;

      // [BE3-16] Dùng incrementUsage có điều kiện để không bao giờ tăng vượt usage_limit
      await this.getPromotionsService().incrementUsage(ag.promotion_id);
    } catch (err: any) {
      // Non-blocking cho VNPAY IPN sau khi tiền đã thu & giao dịch đã commit
      this.logger.warn(
        `Không thể tăng lượt dùng khuyến mãi cho hợp đồng ${agreementId}: ${err?.message || err}`,
      );
    }
  }

  /**
   * [BE2-07] + [BE2-25] List Payment Transactions with Filters (ngày lọc theo giờ Việt Nam UTC+7)
   * Phục vụ trang Frontend/admin/src/app/finance/transactions.
   */
  async findAll(query: QueryPaymentDto = {}, callerUser?: any): Promise<PaymentTransaction[]> {
    let q = this.supabaseService.getClient().from('payment_transactions').select('*');

    // MANAGER / STAFF chỉ thấy giao dịch của chi nhánh mình (xin chi nhánh khác -> 403)
    const branchId = resolveScopedBranchId(callerUser, query.branchId);
    if (branchId) q = q.eq('branch_id', branchId);
    if (query.paymentMethod) q = q.eq('payment_method', query.paymentMethod);
    if (query.transactionType) q = q.eq('transaction_type', query.transactionType);
    if (query.status) q = q.eq('status', query.status);
    if (query.agreementId) q = q.eq('agreement_id', query.agreementId);

    const startBound = normalizeStartBoundVn(query.startDate);
    if (startBound) q = q.gte('created_at', startBound);

    const endBound = normalizeEndBoundVn(query.endDate);
    if (endBound) q = q.lte('created_at', endBound);

    const { data, error } = await q.order('created_at', { ascending: false });

    if (error) {
      throw new BadRequestException(`Không thể lấy danh sách thanh toán: ${error.message}`);
    }

    return (data || []) as PaymentTransaction[];
  }

  /**
   * [BE2-07] Get Payment Transaction Detail
   */
  async findOne(transactionId: string, callerUser?: any): Promise<PaymentTransaction> {
    const { data, error } = await this.supabaseService
      .getClient()
      .from('payment_transactions')
      .select('*')
      .eq('transaction_id', transactionId)
      .single();

    if (error || !data) {
      throw new NotFoundException(`Không tìm thấy giao dịch thanh toán ${transactionId}`);
    }

    await this.assertTransactionBranchAccess(data as PaymentTransaction, callerUser);
    return data as PaymentTransaction;
  }

  /** Đọc khoản hoàn đang chờ xử lý, trong phạm vi chi nhánh của người gọi. Đã hoàn rồi thì 409. */
  private async findPendingRefund(transactionId: string, callerUser?: any): Promise<PaymentTransaction> {
    const existing = await this.findOne(transactionId, callerUser);
    if (existing.transaction_type !== 'REFUND') {
      throw new BadRequestException('Chỉ có thể xác nhận hoàn tiền cho giao dịch loại REFUND');
    }
    if (existing.status === 'SUCCESS') {
      throw new ConflictException('Khoản hoàn tiền này đã được xác nhận trước đó');
    }
    if (existing.status !== 'PENDING') {
      throw new BadRequestException(
        `Không thể xác nhận hoàn tiền cho giao dịch ở trạng thái '${existing.status}'`,
      );
    }
    return existing;
  }

  /**
   * [NV-03] Quản lý bấm hoàn qua VNPAY. `refund_requested_at` là khóa: đã gửi thì không gửi lại, trừ khi
   * VNPAY từ chối. Chưa rõ kết quả thì giữ khóa để không hoàn hai lần, quản lý xem trang VNPAY rồi xác nhận tay.
   */
  async refundViaVnPay(
    transactionId: string,
    staffId?: string | null,
    callerUser?: any,
    clientIp?: string,
  ): Promise<PaymentTransaction> {
    const refund = await this.findPendingRefund(transactionId, callerUser);
    if (refund.payment_method !== 'VNPAY' || !refund.refund_source_transaction_id) {
      throw new BadRequestException('Khoản này không thu qua VNPAY, hãy xác nhận hoàn tại quầy');
    }
    if (refund.refund_requested_at) {
      throw new ConflictException('Đã gửi lệnh hoàn sang VNPAY, không gửi lại để tránh hoàn hai lần');
    }

    const client = this.supabaseService.getClient();
    const { data: source } = await client
      .from('payment_transactions')
      .select('*')
      .eq('transaction_id', refund.refund_source_transaction_id)
      .single();
    if (!source?.provider_request_date) {
      throw new BadRequestException(
        'Lần thanh toán gốc không lưu ngày gửi sang VNPAY nên không hoàn tự động được, hãy xác nhận hoàn tại quầy',
      );
    }
    const { apiUrl, tmnCode, secretKey } = this.getVnPayConfig();

    const requestedAt = new Date().toISOString();
    await applyWritePlan(client, [
      {
        op: 'update',
        table: 'payment_transactions',
        label: `request vnpay refund ${transactionId}`,
        match: { transaction_id: transactionId, status: 'PENDING', refund_requested_at: null },
        min_rows: 1,
        values: { refund_requested_at: requestedAt, provider_message: null, updated_at: requestedAt },
      },
    ]);

    const result = await requestVnPayRefund(
      { apiUrl, tmnCode, secretKey },
      {
        txnRef: source.transaction_id,
        amount: Number(refund.amount),
        sourceAmount: Number(source.amount),
        transactionNo: source.provider_transaction_id,
        transactionDate: source.provider_request_date,
        createdBy: staffId || 'admin',
        ipAddr: normalizeClientIp(clientIp),
        orderInfo: `Refund_${transactionId.slice(0, 8)}`,
      },
    );

    const values: Record<string, any> = { provider_message: result.message, updated_at: new Date().toISOString() };
    if (result.outcome === 'SUCCESS') {
      values.status = 'SUCCESS';
      values.provider_transaction_id = `RF-${result.transactionNo || transactionId}`;
      values.created_by = staffId || refund.created_by || null;
    } else if (result.outcome === 'REJECTED') {
      values.refund_requested_at = null;
    }
    try {
      await applyWritePlan(client, [
        {
          op: 'update',
          table: 'payment_transactions',
          label: `record vnpay refund ${transactionId}`,
          match: { transaction_id: transactionId, status: 'PENDING' },
          min_rows: 1,
          values,
        },
        auditLogOp({
          user: callerUser,
          action: 'REFUND_PAYMENT',
          entityType: 'PAYMENT_TRANSACTION',
          entityId: transactionId,
          branchId: refund.branch_id,
          before: { status: refund.status },
          after: {
            status: values.status ?? refund.status,
            payment_method: 'VNPAY',
            amount: Number(refund.amount),
            agreement_id: refund.agreement_id ?? null,
            provider_message: result.message,
          },
        }),
      ]);
    } catch (err: any) {
      this.logger.error(
        `[VNPAY Refund] Khoản hoàn ${transactionId}: VNPAY trả lời ${result.outcome} (${result.message}) nhưng không ghi được: ${err?.message || err}`,
      );
      throw err;
    }
    return { ...refund, refund_requested_at: requestedAt, ...values };
  }

  /**
   * [BE2-19] + [NV-03] Xác nhận đã hoàn tiền xong (REFUND PENDING -> SUCCESS): trả tại quầy bằng tiền mặt hoặc
   * chuyển khoản, hoặc xác nhận tay một khoản VNPAY sau khi xem trang của VNPAY.
   * - Lệnh hoàn đã gửi sang VNPAY mà chưa rõ kết quả: trả tại quầy phải kèm `vnpay_checked` để không hoàn hai lần.
   * - Chỉ ADMIN và MANAGER (MANAGER bị giới hạn theo chi nhánh).
   * - Xác nhận lần hai bị chặn (409 Conflict).
   */
  async confirmRefund(
    transactionId: string,
    dto: ConfirmRefundDto,
    staffId?: string | null,
    callerUser?: any,
  ): Promise<PaymentTransaction> {
    const existing = await this.findPendingRefund(transactionId, callerUser);
    const paymentMethod = dto.payment_method ?? existing.payment_method;
    let refCode = dto.provider_transaction_id?.trim() || null;
    if (!refCode && paymentMethod !== 'CASH') {
      throw new BadRequestException(
        paymentMethod === 'VNPAY'
          ? 'Bắt buộc nhập mã giao dịch hoàn trên trang của VNPAY khi xác nhận tay'
          : 'Bắt buộc nhập mã giao dịch ngân hàng khi xác nhận hoàn tiền',
      );
    }
    // Cột mã giao dịch là UNIQUE và khoản thu gốc đã giữ mã của nó
    if (refCode && paymentMethod === 'VNPAY' && !refCode.startsWith('RF-')) refCode = `RF-${refCode}`;

    if (
      existing.refund_requested_at &&
      !existing.provider_message &&
      Date.now() - new Date(existing.refund_requested_at).getTime() < REFUND_IN_FLIGHT_MS
    ) {
      throw new ConflictException('Đang chờ VNPAY trả lời lệnh hoàn, vui lòng thử lại sau một phút');
    }
    const needsVnPayCheck = Boolean(existing.refund_requested_at) && paymentMethod !== 'VNPAY';
    if (needsVnPayCheck && dto.vnpay_checked !== true) {
      throw new BadRequestException(
        'Đã gửi lệnh hoàn sang VNPAY mà chưa rõ kết quả. Chỉ trả tại quầy khi xác nhận đã kiểm tra trên trang của VNPAY và tiền chưa được hoàn ở đó',
      );
    }

    const nowIso = new Date().toISOString();
    const note = dto.note?.trim();
    const updatedReason = note
      ? existing.reason
        ? `${existing.reason} | Confirmed: ${note}`
        : note
      : existing.reason ?? null;

    const updateValues = {
      status: 'SUCCESS' as const,
      payment_method: paymentMethod,
      provider_transaction_id: refCode,
      reason: updatedReason,
      created_by: staffId || existing.created_by || null,
      updated_at: nowIso,
    };

    await applyWritePlan(this.supabaseService.getClient(), [
      {
        op: 'update',
        table: 'payment_transactions',
        label: `confirm refund ${transactionId}`,
        match: {
          transaction_id: transactionId,
          transaction_type: 'REFUND',
          status: 'PENDING',
          // Lệnh hoàn VNPAY vừa được gửi sau lúc đọc thì không xác nhận tay nữa
          ...(existing.refund_requested_at === null ? { refund_requested_at: null } : {}),
        },
        min_rows: 1,
        values: updateValues,
      },
      auditLogOp({
        user: callerUser,
        action: 'REFUND_PAYMENT',
        entityType: 'PAYMENT_TRANSACTION',
        entityId: transactionId,
        branchId: existing.branch_id,
        before: { status: existing.status, ...(needsVnPayCheck && { provider_message: existing.provider_message ?? null }) },
        after: {
          status: updateValues.status,
          payment_method: paymentMethod,
          amount: Number(existing.amount),
          agreement_id: existing.agreement_id ?? null,
          provider_transaction_id: refCode,
          ...(needsVnPayCheck && { vnpay_checked: true }),
        },
      }),
    ]);

    return {
      ...existing,
      ...updateValues,
    };
  }

  /**
   * [BE2-07] + [BE2-20] Reverse Payment Transaction (Giao dịch đảo nguyên tử)
   * Không xóa bản ghi gốc. Sinh bản ghi REVERSAL liên kết related_transaction_id và hoàn ngược
   * hiệu ứng lên hợp đồng / công nợ / khóa khách trong MỘT `applyWritePlan` nguyên tử:
   * một bước lỗi thì toàn bộ rollback.
   */
  async reversePayment(
    transactionId: string,
    reason: string,
    staffId?: string | null,
    callerUser?: any,
  ): Promise<PaymentTransaction> {
    if (!reason || !reason.trim()) {
      throw new BadRequestException('Bắt buộc nhập lý do đảo giao dịch');
    }

    const original = await this.findOne(transactionId, callerUser);

    if (original.transaction_type === 'REVERSAL') {
      throw new BadRequestException('Không thể đảo một giao dịch đảo');
    }
    if (original.status !== 'SUCCESS') {
      throw new BadRequestException('Chỉ có thể đảo giao dịch đã thành công (SUCCESS)');
    }

    const client = this.supabaseService.getClient();
    const { count, error: countError } = await client
      .from('payment_transactions')
      .select('transaction_id', { count: 'exact', head: true })
      .eq('related_transaction_id', transactionId)
      .eq('transaction_type', 'REVERSAL');

    if (countError) {
      throw new BadRequestException(`Không thể kiểm tra lịch sử đảo giao dịch: ${countError.message}`);
    }
    if ((count || 0) > 0) {
      throw new ConflictException('Giao dịch này đã bị đảo trước đó');
    }

    const nowIso = new Date().toISOString();
    const amount = Math.round(Number(original.amount) || 0);
    const reversalValues = {
      agreement_id: original.agreement_id || null,
      debt_id: original.debt_id || null,
      branch_id: original.branch_id || null,
      transaction_type: 'REVERSAL' as const,
      payment_method: original.payment_method,
      amount: original.amount,
      status: 'SUCCESS' as const,
      related_transaction_id: original.transaction_id,
      reason: reason.trim(),
      created_by: staffId || null,
    };

    const ops: WritePlanOp[] = [
      {
        op: 'insert',
        table: 'payment_transactions',
        values: reversalValues,
      },
    ];

    if (
      (original.transaction_type === 'DEPOSIT' || original.transaction_type === 'RENTAL_PAYMENT') &&
      original.agreement_id
    ) {
      const { data: agreement, error: agErr } = await client
        .from('rental_agreements')
        .select('agreement_id, remaining_amount, deposit_amount')
        .eq('agreement_id', original.agreement_id)
        .single();

      if (agErr || !agreement) {
        throw new NotFoundException(
          `Không tìm thấy hợp đồng '${original.agreement_id}' để hoàn ngược số dư`,
        );
      }

      const newRemaining = Math.round(Number(agreement.remaining_amount) || 0) + amount;
      ops.push({
        op: 'update',
        table: 'rental_agreements',
        label: `rollback agreement ${original.agreement_id} balance on reversal`,
        match: {
          agreement_id: original.agreement_id,
          remaining_amount: formatNumericMatch(agreement.remaining_amount),
        },
        min_rows: 1,
        values: {
          remaining_amount: newRemaining,
          payment_status: original.transaction_type === 'DEPOSIT' ? 'UNPAID' : 'DEPOSITED',
          updated_at: nowIso,
        },
      });
    } else if (original.transaction_type === 'DEBT_PAYMENT' && original.debt_id) {
      const { data: debt, error: debtErr } = await client
        .from('receivable_debts')
        .select('debt_id, customer_id, status')
        .eq('debt_id', original.debt_id)
        .single();

      if (debtErr || !debt) {
        throw new NotFoundException(`Không tìm thấy khoản nợ '${original.debt_id}' để mở lại`);
      }

      ops.push(
        {
          op: 'update',
          table: 'receivable_debts',
          label: `reopen debt ${original.debt_id} on reversal`,
          match: { debt_id: original.debt_id },
          min_rows: 1,
          values: { status: 'UNPAID', updated_at: nowIso },
        },
        {
          op: 'update',
          table: 'customers',
          label: `re-restrict customer ${debt.customer_id} on debt payment reversal`,
          match: { customer_id: debt.customer_id },
          min_rows: 1,
          values: { is_restricted: true, updated_at: nowIso },
        },
      );
    }

    ops.push(
      auditLogOp({
        user: callerUser,
        action: 'REVERSE_PAYMENT',
        entityType: 'PAYMENT_TRANSACTION',
        entityId: original.transaction_id,
        branchId: original.branch_id,
        before: {
          transaction_type: original.transaction_type,
          payment_method: original.payment_method,
          amount,
          agreement_id: original.agreement_id ?? null,
          debt_id: original.debt_id ?? null,
        },
        after: { reason: reason.trim() },
      }),
    );
    const [reversal] = await applyWritePlan(client, ops);
    return (reversal || reversalValues) as PaymentTransaction;
  }

  /**
   * Chi nhánh được phép xem / đảo / xác nhận hoàn một giao dịch: chi nhánh ghi trên giao dịch,
   * hoặc (giao dịch cũ không ghi chi nhánh) trạm nhận / trạm trả của hợp đồng.
   */
  private async assertTransactionBranchAccess(
    transaction: PaymentTransaction,
    callerUser?: any,
  ): Promise<void> {
    const ownBranchId = getRestrictedBranchId(callerUser);
    if (!ownBranchId || transaction.branch_id === ownBranchId) return;

    const branches: Array<string | null | undefined> = [transaction.branch_id];
    if (!transaction.branch_id && transaction.agreement_id) {
      const { data: agreement } = await this.supabaseService
        .getClient()
        .from('rental_agreements')
        .select('pickup_branch_id, return_branch_id')
        .eq('agreement_id', transaction.agreement_id)
        .single();
      branches.push(agreement?.pickup_branch_id, agreement?.return_branch_id);
    }

    assertBranchAccess(callerUser, branches, 'Bạn không có quyền truy cập giao dịch của chi nhánh khác');
  }

  /**
   * Chi nhánh ghi cho giao dịch tiền mặt / chuyển khoản:
   * - ADMIN: giữ nguyên chi nhánh gửi lên.
   * - MANAGER / STAFF: luôn là chi nhánh của mình; hợp đồng phải có trạm nhận hoặc trạm trả là chi nhánh đó.
   */
  private async resolveDirectPaymentBranch(
    dto: CreatePaymentDto,
    callerUser?: any,
  ): Promise<string | null> {
    const ownBranchId = getRestrictedBranchId(callerUser);
    if (!ownBranchId) return dto.branch_id || null;

    if (dto.branch_id && dto.branch_id !== ownBranchId) {
      throw new ForbiddenException('Bạn chỉ được ghi nhận thanh toán cho chi nhánh mình phụ trách');
    }

    // Chỉ thu nợ mới xét theo khoản nợ. Các loại khác ghi vào hợp đồng nên xét đúng hợp đồng đó.
    let agreementId = dto.agreement_id;
    if (dto.debt_id && (dto.transaction_type === 'DEBT_PAYMENT' || !agreementId)) {
      const { data: debt } = await this.supabaseService
        .getClient()
        .from('receivable_debts')
        .select('debt_id, agreement_id, branch_id')
        .eq('debt_id', dto.debt_id)
        .single();
      if (!debt) throw new NotFoundException(`Không tìm thấy khoản nợ '${dto.debt_id}'`);
      // [NV-01] Trạm phát sinh khoản nợ (nhận xe của hợp đồng trạm khác) cũng được thu
      if (debt.branch_id === ownBranchId) return ownBranchId;
      agreementId = debt.agreement_id || undefined;
    }

    if (agreementId) {
      const { data: agreement } = await this.supabaseService
        .getClient()
        .from('rental_agreements')
        .select('pickup_branch_id, return_branch_id')
        .eq('agreement_id', agreementId)
        .single();
      if (!agreement) throw new NotFoundException(`Rental agreement ${agreementId} not found`);
      assertBranchAccess(
        callerUser,
        [agreement.pickup_branch_id, agreement.return_branch_id],
        'Bạn không có quyền ghi nhận thanh toán cho hợp đồng của chi nhánh khác',
      );
    }

    return ownBranchId;
  }

  /**
   * Đọc cấu hình VNPAY. Bắt buộc có VNP_TMN_CODE và VNP_HASH_SECRET:
   * không còn khóa mặc định 'DEMOHASHSECRET' (ai biết khóa này cũng giả được callback).
   */
  private getVnPayConfig(): {
    tmnCode: string;
    secretKey: string;
    vnpUrl: string;
    returnUrl: string;
    apiUrl: string;
  } {
    const tmnCode = this.configService.get<string>('VNP_TMN_CODE');
    const secretKey = this.configService.get<string>('VNP_HASH_SECRET');
    if (!tmnCode || !secretKey) {
      throw new ServiceUnavailableException(
        'Cổng VNPAY chưa được cấu hình (thiếu VNP_TMN_CODE / VNP_HASH_SECRET trong .env)',
      );
    }
    return {
      tmnCode,
      secretKey,
      vnpUrl:
        this.configService.get<string>('VNP_URL') || 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',
      returnUrl:
        this.configService.get<string>('VNP_RETURN_URL') || 'http://localhost:5000/api/v1/payments/vnpay-callback',
      apiUrl:
        this.configService.get<string>('VNP_API_URL') ||
        'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction',
    };
  }

  /**
   * Xác định số tiền, chi nhánh & hạn link hợp lệ cho thanh toán online (VNPAY):
   * - DEPOSIT: đúng bằng deposit_amount của hợp đồng đang PENDING_DEPOSIT và chưa quá hạn giữ chỗ.
   * - RENTAL_PAYMENT: không vượt quá remaining_amount của hợp đồng.
   * - DEBT_PAYMENT: đúng bằng số tiền khoản nợ UNPAID, kèm branch_id của khoản nợ hoặc hợp đồng (BE2-25).
   * CUSTOMER chỉ được thanh toán hợp đồng / công nợ của chính mình.
   */
  private async resolveOnlinePayment(
    dto: CreatePaymentDto,
    callerUser?: any,
  ): Promise<{ amount: number; branch_id?: string | null; expiresAt?: Date }> {
    const client = this.supabaseService.getClient();
    const isCustomer = callerUser?.role === 'CUSTOMER';
    const ownCustomerId = isCustomer
      ? callerUser.profile?.id ?? callerUser.profile?.customer_id
      : undefined;

    if (isCustomer && !ownCustomerId) {
      throw new ForbiddenException('Không xác định được hồ sơ khách hàng của tài khoản');
    }
    if (isCustomer && !['DEPOSIT', 'RENTAL_PAYMENT', 'DEBT_PAYMENT'].includes(dto.transaction_type)) {
      throw new ForbiddenException('Khách hàng chỉ được thanh toán cọc, tiền thuê hoặc công nợ');
    }

    if (dto.transaction_type === 'DEBT_PAYMENT') {
      if (!dto.debt_id) {
        throw new BadRequestException('Thiếu debt_id cho thanh toán công nợ');
      }
      const { data: debt } = await client
        .from('receivable_debts')
        .select(
          'debt_id, customer_id, agreement_id, branch_id, amount, status, agreement:rental_agreements(pickup_branch_id, return_branch_id)',
        )
        .eq('debt_id', dto.debt_id)
        .single();
      if (!debt) {
        throw new NotFoundException(`Không tìm thấy khoản nợ '${dto.debt_id}'`);
      }
      if (isCustomer && debt.customer_id !== ownCustomerId) {
        throw new ForbiddenException('Bạn chỉ được thanh toán công nợ của chính mình');
      }
      if (debt.status !== 'UNPAID') {
        throw new BadRequestException(`Khoản nợ đang ở trạng thái '${debt.status}', không thể thanh toán`);
      }

      // [BE2-25] + [NV-01] Khoản thu nợ VNPAY ghi cho trạm phát sinh nợ; nợ cũ chưa ghi trạm thì theo hợp đồng
      const joinedAgreement: {
        pickup_branch_id?: string | null;
        return_branch_id?: string | null;
      } | null = Array.isArray(debt.agreement)
        ? (debt.agreement[0] ?? null)
        : (debt.agreement ?? null);
      let resolvedBranchId: string | null =
        debt.branch_id || joinedAgreement?.return_branch_id || joinedAgreement?.pickup_branch_id || null;
      if (!resolvedBranchId && debt.agreement_id) {
        const { data: linkedAg } = await client
          .from('rental_agreements')
          .select('pickup_branch_id, return_branch_id')
          .eq('agreement_id', debt.agreement_id)
          .single();
        resolvedBranchId = linkedAg?.return_branch_id || linkedAg?.pickup_branch_id || null;
      }

      return { amount: Number(debt.amount), branch_id: resolvedBranchId };
    }

    if (!dto.agreement_id) {
      if (isCustomer || dto.transaction_type === 'SURCHARGE') {
        throw new BadRequestException('Thiếu agreement_id cho giao dịch thanh toán hợp đồng');
      }
      return { amount: dto.amount };
    }

    const { data: ag } = await client
      .from('rental_agreements')
      .select(
        'agreement_id, customer_id, pickup_branch_id, status, deposit_amount, remaining_amount, booking_expires_at',
      )
      .eq('agreement_id', dto.agreement_id)
      .single();
    if (!ag) {
      throw new NotFoundException(`Không tìm thấy hợp đồng '${dto.agreement_id}'`);
    }
    if (isCustomer && ag.customer_id !== ownCustomerId) {
      throw new ForbiddenException('Bạn chỉ được khởi tạo thanh toán cho hợp đồng của chính mình');
    }

    if (dto.transaction_type === 'DEPOSIT') {
      if (ag.status !== 'PENDING_DEPOSIT') {
        throw new BadRequestException(`Hợp đồng đang ở trạng thái '${ag.status}', không cần đặt cọc`);
      }
      let expiresAt: Date | undefined;
      if (ag.booking_expires_at) {
        const parsed = new Date(ag.booking_expires_at);
        if (!Number.isNaN(parsed.getTime())) {
          if (parsed.getTime() <= Date.now()) {
            throw new BadRequestException('Đơn đặt xe đã quá hạn giữ chỗ, vui lòng đặt lại');
          }
          expiresAt = parsed;
        }
      }
      return { amount: Number(ag.deposit_amount), branch_id: ag.pickup_branch_id, expiresAt };
    }

    if (dto.transaction_type === 'RENTAL_PAYMENT') {
      if (ag.status === 'CANCELLED') {
        throw new BadRequestException('Hợp đồng đã bị hủy, không thể thanh toán tiền thuê');
      }
      const remaining = Number(ag.remaining_amount) || 0;
      if (remaining <= 0) {
        throw new BadRequestException('Hợp đồng đã thanh toán đủ');
      }
      if (dto.amount > remaining) {
        throw new BadRequestException(
          `Số tiền thanh toán (${dto.amount}) vượt quá số còn lại của hợp đồng (${remaining})`,
        );
      }
      return { amount: dto.amount, branch_id: ag.pickup_branch_id };
    }

    if (dto.transaction_type === 'SURCHARGE') {
      if (ag.status === 'CANCELLED') {
        throw new BadRequestException('Không thể thu phụ thu cho hợp đồng đã hủy');
      }
      if (dto.amount > MAX_MANUAL_SURCHARGE_AMOUNT) {
        throw new BadRequestException(
          `Số tiền phụ thu (${dto.amount} đ) vượt quá hạn mức cho phép (${MAX_MANUAL_SURCHARGE_AMOUNT} đ)`,
        );
      }
    }

    return { amount: dto.amount, branch_id: ag.pickup_branch_id };
  }

  /**
   * TODO [PAYMENT-02] Build VNPAY Payment Gateway URL
   * Assigned to: TRẠNG
   *
   * Objective:
   * Construct the query params, sort keys, and compute SHA512 signature hash
   * according to official VNPAY developer documentation (BE2-13: GMT+7 create/expire date + client IP).
   *
   * Input: `transactionId: string`, `amount: number`, `orderInfo: string`
   */
  async generateVnPayUrl(
    transactionId: string,
    amount: number,
    orderInfo: string,
    options?: { ipAddr?: string; expireAt?: Date; now?: Date },
  ): Promise<string> {
    const { tmnCode, secretKey, vnpUrl, returnUrl } = this.getVnPayConfig();

    const now = options?.now ?? new Date();
    const expireAt =
      options?.expireAt && options.expireAt.getTime() > now.getTime()
        ? options.expireAt
        : new Date(now.getTime() + DEFAULT_VNPAY_EXPIRE_MINUTES * 60 * 1000);

    const vnpParams: Record<string, string> = {
      vnp_Version: '2.1.0',
      vnp_Command: 'pay',
      vnp_TmnCode: tmnCode,
      vnp_Locale: 'vn',
      vnp_CurrCode: 'VND',
      vnp_TxnRef: transactionId,
      vnp_OrderInfo: orderInfo,
      vnp_OrderType: 'other',
      vnp_Amount: (Math.round(amount) * 100).toString(),
      vnp_ReturnUrl: returnUrl,
      vnp_IpAddr: normalizeClientIp(options?.ipAddr),
      vnp_CreateDate: formatVnPayDateGmt7(now),
      vnp_ExpireDate: formatVnPayDateGmt7(expireAt),
    };

    const signData = vnPayQuery(vnpParams);
    return `${vnpUrl}?${signData}&vnp_SecureHash=${vnPayHash(secretKey, signData)}`;
  }

  /**
   * [BE2-13] Official VNPAY Server-to-Server IPN Handler (`GET /payments/vnpay-ipn`)
   * Luôn trả JSON `{ RspCode, Message }` theo tài liệu VNPAY:
   * - 00: Confirm Success
   * - 01: Order not found
   * - 02: Order already confirmed
   * - 04: Invalid amount
   * - 97: Invalid Checksum
   * - 99: Other / internal error
   */
  async handleVnPayIpn(query: VnPayCallbackDto & Record<string, any>): Promise<VnPayIpnResponse> {
    try {
      const outcome = await this.settleVnPayNotification(query);
      switch (outcome.code) {
        case 'CONFIRMED_SUCCESS':
        case 'CONFIRMED_LATE_REFUND_REQUIRED':
        case 'CONFIRMED_OVERPAYMENT_REFUND_REQUIRED':
        case 'GATEWAY_FAILED':
          return { RspCode: '00', Message: 'Confirm Success' };
        case 'MISSING_TXN_REF':
        case 'ORDER_NOT_FOUND':
          return { RspCode: '01', Message: 'Order not found' };
        case 'ALREADY_PROCESSED':
          return { RspCode: '02', Message: 'Order already confirmed' };
        case 'INVALID_AMOUNT':
          return { RspCode: '04', Message: 'Invalid amount' };
        case 'MISSING_HASH':
        case 'INVALID_SIGNATURE':
          return { RspCode: '97', Message: 'Invalid Checksum' };
        default:
          return { RspCode: '99', Message: outcome.detail || 'Unknown error' };
      }
    } catch (err: any) {
      this.logger.error(`[VNPAY IPN] Unexpected error: ${err?.message || err}`);
      return { RspCode: '99', Message: 'Unknown error' };
    }
  }

  /**
   * TODO [PAYMENT-03] Process VNPAY Return / IPN Callback
   * Assigned to: TRẠNG
   *
   * Objective:
   * Verify signature hash from VNPAY callback. Shares core idempotent processing with `handleVnPayIpn`.
   * If valid and paid: update transaction status, confirm deposit/payment/debt, or create refund request
   * when payment arrives after booking cancellation or exceeds remaining balance.
   *
   * Input: `query: VnPayCallbackDto`
   */
  async handleVnPayCallback(
    query: VnPayCallbackDto & Record<string, any>,
  ): Promise<VnPayCallbackResult> {
    const outcome = await this.settleVnPayNotification(query);

    switch (outcome.code) {
      case 'CONFIG_MISSING':
        throw new ServiceUnavailableException(
          'Cổng VNPAY chưa được cấu hình (thiếu VNP_TMN_CODE / VNP_HASH_SECRET trong .env)',
        );
      case 'MISSING_HASH':
        throw new BadRequestException('Thiếu vnp_SecureHash trong callback');
      case 'INVALID_SIGNATURE':
        throw new BadRequestException('Chữ ký checksum VNPAY không hợp lệ');
      case 'MISSING_TXN_REF':
        throw new BadRequestException('Thiếu vnp_TxnRef');
      case 'ORDER_NOT_FOUND':
        throw new NotFoundException(`Không tìm thấy giao dịch ${query.vnp_TxnRef}`);
      case 'INVALID_METHOD':
        throw new BadRequestException('Giao dịch không phải thanh toán VNPAY');
      case 'ALREADY_PROCESSED':
        // [NV-03] VNPAY thường báo trước (IPN), khách quay lại web sau: vẫn phải nói cho khách biết khoản chờ hoàn
        if (outcome.transactionStatus === 'SUCCESS' && (await this.hasRefundFor(query.vnp_TxnRef))) {
          return {
            success: true,
            refund_required: true,
            message: 'Thanh toán VNPAY đã được ghi nhận. Hệ thống đã tạo khoản cần hoàn tiền để nhân viên xử lý.',
          };
        }
        if (outcome.transactionStatus === 'FAILED' && query.vnp_ResponseCode && query.vnp_ResponseCode !== '00') {
          return { success: false, message: vnPayFailureMessage(query.vnp_ResponseCode) };
        }
        return {
          success: outcome.transactionStatus === 'SUCCESS',
          message: `Transaction already processed with status ${outcome.transactionStatus || 'UNKNOWN'}`,
        };
      case 'INVALID_AMOUNT':
        return {
          success: false,
          message: 'VNPAY amount does not match the initiated transaction',
        };
      case 'GATEWAY_FAILED':
        return {
          success: false,
          message: vnPayFailureMessage(outcome.responseCode || ''),
        };
      case 'CONFIRMED_LATE_REFUND_REQUIRED':
        return {
          success: true,
          refund_required: true,
          message:
            'Thanh toán VNPAY đã được ghi nhận nhưng hợp đồng đã bị hủy trước đó. Hệ thống đã tạo khoản cần hoàn tiền để nhân viên xử lý.',
        };
      case 'CONFIRMED_OVERPAYMENT_REFUND_REQUIRED':
        return {
          success: true,
          refund_required: true,
          message: `Thanh toán VNPAY thành công. Phần thanh toán thừa ${outcome.overpaidAmount || 0} đ đã được tạo khoản chờ hoàn tiền để nhân viên xử lý.`,
        };
      case 'CONFIRMED_SUCCESS':
        return {
          success: true,
          message: 'Thanh toán VNPAY đã được xác nhận thành công',
        };
      default:
        throw new BadRequestException(outcome.detail || 'Không thể xử lý kết quả thanh toán VNPAY');
    }
  }

  /** [NV-03] Khoản thu này có dòng hoàn nào (đã hoàn hoặc đang chờ) không. */
  private async hasRefundFor(transactionId?: string): Promise<boolean> {
    if (!transactionId) return false;
    const { data } = await this.supabaseService
      .getClient()
      .from('payment_transactions')
      .select('*')
      .eq('refund_source_transaction_id', transactionId);
    return (data || []).some((tx: PaymentTransaction) => tx.status === 'PENDING' || tx.status === 'SUCCESS');
  }

  /**
   * Core idempotent VNPAY settlement logic shared by `handleVnPayIpn` and `handleVnPayCallback`.
   */
  private async settleVnPayNotification(
    query: Record<string, any>,
  ): Promise<VnPaySettlementOutcome> {
    let secretKey: string;
    try {
      secretKey = this.getVnPayConfig().secretKey;
    } catch {
      return { code: 'CONFIG_MISSING', detail: 'Payment gateway not configured' };
    }

    if (!query?.vnp_SecureHash) {
      return { code: 'MISSING_HASH' };
    }
    if (!isValidVnPayQuery(secretKey, query)) {
      return { code: 'INVALID_SIGNATURE' };
    }

    const transactionId = query.vnp_TxnRef;
    if (!transactionId) {
      return { code: 'MISSING_TXN_REF' };
    }

    const client = this.supabaseService.getClient();

    // Retrieve original transaction
    const { data: transaction, error: txError } = await client
      .from('payment_transactions')
      .select('*')
      .eq('transaction_id', transactionId)
      .single();

    if (txError || !transaction) {
      return { code: 'ORDER_NOT_FOUND' };
    }

    if (transaction.payment_method !== 'VNPAY') {
      return { code: 'INVALID_METHOD' };
    }

    // Idempotent: chỉ xử lý giao dịch VNPAY còn PENDING. IPN gửi lại / tải lại trang return không ghi tiền lần 2.
    if (transaction.status !== 'PENDING') {
      return { code: 'ALREADY_PROCESSED', transactionStatus: transaction.status };
    }

    const isGatewaySuccess =
      query.vnp_ResponseCode === '00' &&
      (!query.vnp_TransactionStatus || query.vnp_TransactionStatus === '00');

    const nowIso = new Date().toISOString();

    if (!isGatewaySuccess) {
      await client
        .from('payment_transactions')
        .update({
          status: 'FAILED',
          // Giao dịch không thành công có thể mang mã 0, mà cột này là UNIQUE nên lần hủy thứ hai sẽ không ghi được
          provider_transaction_id: Number(query.vnp_TransactionNo) ? query.vnp_TransactionNo : null,
          updated_at: nowIso,
        })
        .eq('transaction_id', transactionId)
        .eq('status', 'PENDING');
      void publishChange(client, [{ table: 'payment_transactions', values: transaction }]);

      return { code: 'GATEWAY_FAILED', responseCode: String(query.vnp_ResponseCode || '') };
    }

    // Số tiền VNPAY báo về (x100) phải khớp số tiền đã khởi tạo
    const expectedAmount = Math.round(Number(transaction.amount)) * 100;
    if (!query.vnp_Amount || Number(query.vnp_Amount) !== expectedAmount) {
      await client
        .from('payment_transactions')
        .update({ status: 'FAILED', updated_at: nowIso })
        .eq('transaction_id', transactionId)
        .eq('status', 'PENDING');
      void publishChange(client, [{ table: 'payment_transactions', values: transaction }]);
      return { code: 'INVALID_AMOUNT' };
    }

    const claimTxOp: WritePlanOp = {
      op: 'update',
      table: 'payment_transactions',
      label: `claim vnpay transaction ${transactionId}`,
      match: { transaction_id: transactionId, status: 'PENDING' },
      min_rows: 1,
      values: {
        status: 'SUCCESS',
        provider_transaction_id: query.vnp_TransactionNo || null,
        updated_at: nowIso,
      },
    };

    // Case 1A: Agreement DEPOSIT
    if (transaction.transaction_type === 'DEPOSIT' && transaction.agreement_id) {
      const { data: agreement } = await client
        .from('rental_agreements')
        .select('agreement_id, status, pickup_branch_id, remaining_amount, deposit_amount')
        .eq('agreement_id', transaction.agreement_id)
        .single();

      // BE2-13 #4: Tiền đến khi đơn đã bị hủy (hoặc cọc trùng trên đơn đã xác nhận) -> ghi nhận đã thu + tạo phiếu cần hoàn tiền
      if (!agreement || agreement.status !== 'PENDING_DEPOSIT') {
        const refundReason =
          !agreement || agreement.status === 'CANCELLED'
            ? 'REFUND_REQUIRED: Khách thanh toán VNPAY sau khi hợp đồng đã bị hủy'
            : `REFUND_REQUIRED: Thanh toán cọc VNPAY đến khi hợp đồng đã ở trạng thái ${agreement.status}`;

        return this.recordLatePaymentAndRefund({
          claimTxOp,
          transaction,
          branchId: transaction.branch_id || agreement?.pickup_branch_id || null,
          reason: refundReason,
        });
      }

      // Đơn được sửa (đổi xe, đổi ngày) sau khi khách mở link cọc: số tiền cọc của đơn đã khác số tiền của link.
      // Không xác nhận cọc bằng số tiền cũ; ghi nhận tiền đã thu, tạo phiếu chờ hoàn, đơn vẫn chờ cọc
      // để khách trả đúng số mới bằng link mới.
      const currentDeposit = Math.round(Number(agreement.deposit_amount) || 0);
      if (currentDeposit !== Math.round(Number(transaction.amount) || 0)) {
        return this.recordLatePaymentAndRefund({
          claimTxOp,
          transaction,
          branchId: transaction.branch_id || agreement.pickup_branch_id || null,
          reason: `REFUND_REQUIRED: Tiền cọc VNPAY (${Math.round(Number(transaction.amount) || 0)} đ) khác số tiền cọc hiện tại của đơn (${currentDeposit} đ) do đơn đã được sửa`,
        });
      }

      const agUpdateOp: WritePlanOp = {
        op: 'update',
        table: 'rental_agreements',
        label: `confirm deposit for agreement ${transaction.agreement_id}`,
        match: { agreement_id: transaction.agreement_id, status: 'PENDING_DEPOSIT' },
        min_rows: 1,
        values: {
          status: 'CONFIRMED',
          payment_status: 'DEPOSITED',
          booking_expires_at: null,
          updated_at: nowIso,
        },
      };

      try {
        await applyWritePlan(client, [claimTxOp, agUpdateOp, collectAuditOp(transaction)]);
        await this.incrementAgreementPromotionSafely(transaction.agreement_id);
        return { code: 'CONFIRMED_SUCCESS' };
      } catch (err: any) {
        if (err instanceof ConflictException) {
          const { data: latestTx } = await client
            .from('payment_transactions')
            .select('status')
            .eq('transaction_id', transactionId)
            .single();
          if (latestTx && latestTx.status !== 'PENDING') {
            return { code: 'ALREADY_PROCESSED', transactionStatus: latestTx.status };
          }
          const { data: latestAg } = await client
            .from('rental_agreements')
            .select('status, pickup_branch_id')
            .eq('agreement_id', transaction.agreement_id)
            .single();
          if (latestAg && latestAg.status !== 'PENDING_DEPOSIT') {
            return this.recordLatePaymentAndRefund({
              claimTxOp,
              transaction,
              branchId: transaction.branch_id || latestAg.pickup_branch_id || null,
              reason: `REFUND_REQUIRED: Khách thanh toán cọc VNPAY đúng lúc hợp đồng chuyển sang ${latestAg.status}`,
            });
          }
          return { code: 'ALREADY_PROCESSED', transactionStatus: 'SUCCESS' };
        }
        throw err;
      }
    }

    // Case 1B: Agreement RENTAL_PAYMENT (BE2-21: optimistic remaining_amount guard + overpayment PENDING refund)
    if (transaction.transaction_type === 'RENTAL_PAYMENT' && transaction.agreement_id) {
      return this.settleVnPayRentalPayment(claimTxOp, transaction, nowIso);
    }

    // Case 2: Debt payment via VNPAY
    if (transaction.transaction_type === 'DEBT_PAYMENT' && transaction.debt_id) {
      const { data: debt } = await client
        .from('receivable_debts')
        .select('debt_id, customer_id, status')
        .eq('debt_id', transaction.debt_id)
        .single();

      if (!debt || debt.status !== 'UNPAID') {
        return this.recordLatePaymentAndRefund({
          claimTxOp,
          transaction,
          branchId: transaction.branch_id || null,
          reason: `REFUND_REQUIRED: Thanh toán công nợ VNPAY đến khi khoản nợ đã ở trạng thái ${debt?.status || 'UNKNOWN'}`,
        });
      }

      const hasOtherUnpaid = await hasOtherUnpaidDebts(client, debt.customer_id, [transaction.debt_id]);
      const ops: WritePlanOp[] = [
        claimTxOp,
        {
          op: 'update',
          table: 'receivable_debts',
          label: `settle debt ${transaction.debt_id}`,
          match: { debt_id: transaction.debt_id, status: 'UNPAID' },
          min_rows: 1,
          values: { status: 'PAID', updated_at: nowIso },
        },
      ];
      if (!hasOtherUnpaid) {
        ops.push({
          op: 'update',
          table: 'customers',
          match: { customer_id: debt.customer_id },
          values: { is_restricted: false, updated_at: nowIso },
        });
      }

      try {
        await applyWritePlan(client, [...ops, collectAuditOp(transaction)]);
        return { code: 'CONFIRMED_SUCCESS' };
      } catch (err: any) {
        if (err instanceof ConflictException) {
          return { code: 'ALREADY_PROCESSED', transactionStatus: 'SUCCESS' };
        }
        throw err;
      }
    }

    // Case 3: Standalone VNPAY payment (e.g. SURCHARGE)
    try {
      await applyWritePlan(client, [claimTxOp, collectAuditOp(transaction)]);
      return { code: 'CONFIRMED_SUCCESS' };
    } catch (err: any) {
      if (err instanceof ConflictException) {
        return { code: 'ALREADY_PROCESSED', transactionStatus: 'SUCCESS' };
      }
      throw err;
    }
  }

  /**
   * [BE2-21] Xử lý thanh toán tiền thuê VNPAY với khóa lạc quan trên `remaining_amount`:
   * - Nếu trả thừa so với `remaining_amount` hiện tại: trừ hết phần còn lại và tạo phiếu hoàn `PENDING` cho đúng phần thừa.
   * - Nếu đụng độ đồng thời (`remaining_amount` vừa đổi): đọc lại hợp đồng và thử lại 1 lần để không mất tiền đã thu.
   */
  private async settleVnPayRentalPayment(
    claimTxOp: WritePlanOp,
    transaction: any,
    nowIso: string,
    attempt = 0,
  ): Promise<VnPaySettlementOutcome> {
    const client = this.supabaseService.getClient();
    const { data: agreement } = await client
      .from('rental_agreements')
      .select('agreement_id, status, pickup_branch_id, remaining_amount')
      .eq('agreement_id', transaction.agreement_id)
      .single();

    if (!agreement || agreement.status === 'CANCELLED') {
      return this.recordLatePaymentAndRefund({
        claimTxOp,
        transaction,
        branchId: transaction.branch_id || agreement?.pickup_branch_id || null,
        reason: 'REFUND_REQUIRED: Khách thanh toán tiền thuê VNPAY sau khi hợp đồng đã bị hủy',
      });
    }

    const prevAgreementStatus = agreement.status;
    const prevRemainingMatch = formatNumericMatch(agreement.remaining_amount);
    const currentRemaining = Math.round(Number(agreement.remaining_amount) || 0);
    const paidAmount = Math.round(Number(transaction.amount) || 0);

    // Hợp đồng đã thanh toán đủ từ trước -> toàn bộ số tiền VNPAY vừa thu cần hoàn lại
    if (currentRemaining <= 0) {
      return this.recordLatePaymentAndRefund({
        claimTxOp,
        transaction,
        branchId: transaction.branch_id || agreement.pickup_branch_id || null,
        amount: paidAmount,
        reason: `REFUND_REQUIRED: Khách thanh toán tiền thuê VNPAY thừa (${paidAmount} đ) khi hợp đồng đã thanh toán đủ`,
        overpaymentOutcome: true,
      });
    }

    const overpaidAmount = Math.max(0, paidAmount - currentRemaining);
    const newRemaining = Math.max(0, currentRemaining - paidAmount);
    const paymentStatus = newRemaining === 0 ? 'FULLY_PAID' : 'DEPOSITED';

    const ops: WritePlanOp[] = [
      claimTxOp,
      {
        op: 'update',
        table: 'rental_agreements',
        label: `apply vnpay rental payment ${transaction.agreement_id}`,
        match: {
          agreement_id: transaction.agreement_id,
          status: prevAgreementStatus,
          remaining_amount: prevRemainingMatch,
        },
        min_rows: 1,
        values: {
          remaining_amount: newRemaining,
          payment_status: paymentStatus,
          updated_at: nowIso,
        },
      },
    ];

    if (overpaidAmount > 0) {
      ops.push(
        ...refundInsertOps(splitRefund(overpaidAmount, [{ ...transaction, status: 'SUCCESS' }]), {
          agreement_id: transaction.agreement_id,
          branch_id: transaction.branch_id || agreement.pickup_branch_id || null,
          reason: `REFUND_REQUIRED: Khách thanh toán tiền thuê VNPAY vượt số còn lại (${overpaidAmount} đ)`,
        }),
      );
    }

    try {
      await applyWritePlan(client, [...ops, collectAuditOp(transaction)]);
      if (overpaidAmount > 0) {
        this.logger.warn(
          `[VNPAY Overpayment Alert] Transaction ${transaction.transaction_id} overpaid agreement ` +
            `${transaction.agreement_id} by ${overpaidAmount} VND. Created PENDING REFUND.`,
        );
        return { code: 'CONFIRMED_OVERPAYMENT_REFUND_REQUIRED', overpaidAmount };
      }
      return { code: 'CONFIRMED_SUCCESS' };
    } catch (err: any) {
      if (err instanceof ConflictException) {
        const { data: latestTx } = await client
          .from('payment_transactions')
          .select('status')
          .eq('transaction_id', transaction.transaction_id)
          .single();
        if (latestTx && latestTx.status !== 'PENDING') {
          return { code: 'ALREADY_PROCESSED', transactionStatus: latestTx.status };
        }
        // Kiểm tra xem hợp đồng vừa bị sửa song song (remaining_amount / status đổi) hay claimTxOp đã bị tranh chấp
        const { data: latestAg } = await client
          .from('rental_agreements')
          .select('status, remaining_amount')
          .eq('agreement_id', transaction.agreement_id)
          .single();
        const agreementChanged =
          !latestAg ||
          latestAg.status !== prevAgreementStatus ||
          formatNumericMatch(latestAg.remaining_amount) !== prevRemainingMatch;
        if (!agreementChanged) {
          return { code: 'ALREADY_PROCESSED', transactionStatus: 'SUCCESS' };
        }
        if (attempt < 2) {
          return this.settleVnPayRentalPayment(claimTxOp, transaction, nowIso, attempt + 1);
        }
        throw err;
      }
      throw err;
    }
  }

  /**
   * Ghi nhận giao dịch VNPAY đã thu thành công + tạo bản ghi REFUND trạng thái PENDING
   * để quản lý hoàn qua VNPAY hoặc tại quầy (Section 5.1 #4, BE2-21, NV-03).
   */
  private async recordLatePaymentAndRefund(params: {
    claimTxOp: WritePlanOp;
    transaction: any;
    branchId: string | null;
    reason: string;
    amount?: number;
    overpaymentOutcome?: boolean;
  }): Promise<VnPaySettlementOutcome> {
    const client = this.supabaseService.getClient();
    const refundAmount = params.amount ?? Number(params.transaction.amount);
    // Hoàn đúng khoản vừa thu: giao dịch này sẽ thành SUCCESS ở bước đầu của kế hoạch ghi
    const refundOps = refundInsertOps(splitRefund(refundAmount, [{ ...params.transaction, status: 'SUCCESS' }]), {
      agreement_id: params.transaction.agreement_id || null,
      debt_id: params.transaction.debt_id || null,
      branch_id: params.branchId,
      reason: params.reason,
    });

    try {
      await applyWritePlan(client, [params.claimTxOp, ...refundOps, collectAuditOp(params.transaction)]);
    } catch (err: any) {
      if (err instanceof ConflictException) {
        return { code: 'ALREADY_PROCESSED', transactionStatus: 'SUCCESS' };
      }
      throw err;
    }

    this.logger.warn(
      `[VNPAY Refund Alert] Transaction ${params.transaction.transaction_id} (${refundAmount} VND) ` +
        `requires manual refund (agreement=${params.transaction.agreement_id || 'none'}). ` +
        `Created PENDING REFUND record for staff follow-up.`,
    );

    return params.overpaymentOutcome
      ? { code: 'CONFIRMED_OVERPAYMENT_REFUND_REQUIRED', overpaidAmount: refundAmount }
      : { code: 'CONFIRMED_LATE_REFUND_REQUIRED' };
  }
}
