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
import * as crypto from 'crypto';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { VnPayCallbackDto } from './dto/vnpay-callback.dto';
import { QueryPaymentDto } from './dto/query-payment.dto';
import { PaymentTransaction, VnPayCallbackResult, VnPayIpnResponse } from '@shared/types';
import { RentalAgreementsService } from '../rental-agreements/rental-agreements.service';
import { DebtsService } from '../debts/debts.service';
import { PromotionsService } from '../promotions/promotions.service';
import {
  assertBranchAccess,
  getRestrictedBranchId,
  resolveScopedBranchId,
} from '../../core/auth/branch-scope.helper';
import { applyWritePlan, WritePlanOp } from '../../core/supabase/write-plan';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DEFAULT_VNPAY_EXPIRE_MINUTES = 15;

export function formatVnPayDateGmt7(date: Date): string {
  const vn = new Date(date.getTime() + VN_OFFSET_MS);
  const pad = (n: number) => n.toString().padStart(2, '0');
  return (
    `${vn.getUTCFullYear()}${pad(vn.getUTCMonth() + 1)}${pad(vn.getUTCDate())}` +
    `${pad(vn.getUTCHours())}${pad(vn.getUTCMinutes())}${pad(vn.getUTCSeconds())}`
  );
}

function normalizeClientIp(ip?: string): string {
  if (!ip) return '127.0.0.1';
  const cleaned = ip.split(',')[0].trim().replace(/^::ffff:/, '');
  if (!cleaned || cleaned === '::1') return '127.0.0.1';
  return cleaned;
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
  | 'INTERNAL_ERROR';

interface VnPaySettlementOutcome {
  code: VnPayOutcomeCode;
  transactionStatus?: string;
  responseCode?: string;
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
   * atomically in a single applyWritePlan (BE2-14).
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

      return this.processDirectPaymentAtomically(effectiveDto);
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
        })
        .select()
        .single();

      if (error) {
        throw new BadRequestException(`Không thể khởi tạo thanh toán VNPAY: ${error.message}`);
      }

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
   * [BE2-14] Xác thực trạng thái & số tiền trước, sau đó ghi giao dịch thanh toán trực tiếp
   * (CASH / BANK_TRANSFER) cùng cập nhật hợp đồng / công nợ trong MỘT applyWritePlan nguyên tử.
   */
  private async processDirectPaymentAtomically(dto: CreatePaymentDto): Promise<PaymentTransaction> {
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

      ops.push({
        op: 'update',
        table: 'rental_agreements',
        label: 'apply rental payment',
        match: { agreement_id: dto.agreement_id, status: agreement.status },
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

      const hasOtherUnpaid = await this.hasOtherUnpaidDebts(debt.customer_id, dto.debt_id);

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
      // SURCHARGE / REFUND
      if (dto.agreement_id) {
        const { data: agreement, error } = await client
          .from('rental_agreements')
          .select('agreement_id')
          .eq('agreement_id', dto.agreement_id)
          .single();
        if (error || !agreement) {
          throw new NotFoundException(`Không tìm thấy hợp đồng '${dto.agreement_id}'`);
        }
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
      results = await applyWritePlan(client, ops);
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

  private async hasOtherUnpaidDebts(customerId: string, excludeDebtId: string): Promise<boolean> {
    const client = this.supabaseService.getClient();
    const { data, error } = await client
      .from('receivable_debts')
      .select('debt_id')
      .eq('customer_id', customerId)
      .eq('status', 'UNPAID');

    if (error || !Array.isArray(data)) {
      return false;
    }
    return data.some((row: any) => row.debt_id !== excludeDebtId);
  }

  /**
   * [BE2-07] List Payment Transactions with Filters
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
    if (query.startDate) q = q.gte('created_at', query.startDate);
    if (query.endDate) {
      // endDate dạng YYYY-MM-DD -> bao trọn cả ngày
      const end = query.endDate.length === 10 ? `${query.endDate}T23:59:59.999Z` : query.endDate;
      q = q.lte('created_at', end);
    }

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

  /**
   * [BE2-07] Reverse Payment Transaction (Giao dịch đảo)
   * Không xóa bản ghi gốc. Sinh bản ghi REVERSAL liên kết related_transaction_id.
   * Chỉ đảo được giao dịch SUCCESS và mỗi giao dịch chỉ đảo 1 lần.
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

    const { count, error: countError } = await this.supabaseService
      .getClient()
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

    const { data: reversal, error } = await this.supabaseService
      .getClient()
      .from('payment_transactions')
      .insert({
        agreement_id: original.agreement_id || null,
        debt_id: original.debt_id || null,
        branch_id: original.branch_id || null,
        transaction_type: 'REVERSAL',
        payment_method: original.payment_method,
        amount: original.amount,
        status: 'SUCCESS',
        related_transaction_id: original.transaction_id,
        reason: reason.trim(),
        created_by: staffId || null,
      })
      .select()
      .single();

    if (error) {
      throw new BadRequestException(`Không thể tạo giao dịch đảo: ${error.message}`);
    }

    await this.rollbackReversedEffects(original);

    return reversal as PaymentTransaction;
  }

  /**
   * [BE2-07] Hoàn ngược trạng thái nghiệp vụ mà giao dịch gốc đã kích hoạt.
   * - DEPOSIT / RENTAL_PAYMENT: cộng lại remaining_amount trên hợp đồng.
   * - DEBT_PAYMENT: mở lại công nợ UNPAID và khóa lại tài khoản khách.
   */
  private async rollbackReversedEffects(original: PaymentTransaction): Promise<void> {
    const client = this.supabaseService.getClient();
    const amount = Number(original.amount) || 0;

    if (
      (original.transaction_type === 'DEPOSIT' || original.transaction_type === 'RENTAL_PAYMENT') &&
      original.agreement_id
    ) {
      const { data: agreement } = await client
        .from('rental_agreements')
        .select('remaining_amount, deposit_amount')
        .eq('agreement_id', original.agreement_id)
        .single();

      if (agreement) {
        const newRemaining = (Number(agreement.remaining_amount) || 0) + amount;
        await client
          .from('rental_agreements')
          .update({
            remaining_amount: newRemaining,
            payment_status: original.transaction_type === 'DEPOSIT' ? 'UNPAID' : 'DEPOSITED',
            updated_at: new Date().toISOString(),
          })
          .eq('agreement_id', original.agreement_id);
      }
    } else if (original.transaction_type === 'DEBT_PAYMENT' && original.debt_id) {
      const debt = await this.debtsService.update(original.debt_id, { status: 'UNPAID' });
      await client
        .from('customers')
        .update({ is_restricted: true, updated_at: new Date().toISOString() })
        .eq('customer_id', debt.customer_id);
    }
  }

  /**
   * Chi nhánh được phép xem / đảo một giao dịch: chi nhánh ghi trên giao dịch,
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

    let agreementId = dto.agreement_id;
    if (!agreementId && dto.debt_id) {
      const { data: debt } = await this.supabaseService
        .getClient()
        .from('receivable_debts')
        .select('debt_id, agreement_id')
        .eq('debt_id', dto.debt_id)
        .single();
      if (!debt) throw new NotFoundException(`Debt ${dto.debt_id} not found`);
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
  private getVnPayConfig(): { tmnCode: string; secretKey: string; vnpUrl: string; returnUrl: string } {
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
    };
  }

  /**
   * Xác định số tiền & hạn link hợp lệ cho thanh toán online (VNPAY):
   * - DEPOSIT: đúng bằng deposit_amount của hợp đồng đang PENDING_DEPOSIT và chưa quá hạn giữ chỗ.
   * - RENTAL_PAYMENT: không vượt quá remaining_amount của hợp đồng.
   * - DEBT_PAYMENT: đúng bằng số tiền khoản nợ UNPAID.
   * CUSTOMER chỉ được thanh toán hợp đồng / công nợ của chính mình và không được tạo REFUND.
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
        .select('debt_id, customer_id, amount, status')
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
      return { amount: Number(debt.amount) };
    }

    if (!dto.agreement_id) {
      if (isCustomer) {
        throw new BadRequestException('Thiếu agreement_id cho thanh toán hợp đồng');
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
            throw new BadRequestException('Đơn đặt xe đã quá hạn giữ chỗ 15 phút, vui lòng đặt lại');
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

    // Sort parameters alphabetically
    const sortedKeys = Object.keys(vnpParams).sort();
    const signParts: string[] = [];
    for (const key of sortedKeys) {
      const val = vnpParams[key];
      if (val !== undefined && val !== null && val !== '') {
        signParts.push(`${key}=${encodeURIComponent(val).replace(/%20/g, '+')}`);
      }
    }

    const signData = signParts.join('&');
    const hmac = crypto.createHmac('sha512', secretKey);
    const secureHash = hmac.update(Buffer.from(signData, 'utf-8')).digest('hex');

    return `${vnpUrl}?${signData}&vnp_SecureHash=${secureHash}`;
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
   * when payment arrives after booking cancellation.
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
          message: `Thanh toán VNPAY thất bại, mã phản hồi: ${outcome.responseCode}`,
        };
      case 'CONFIRMED_LATE_REFUND_REQUIRED':
        return {
          success: true,
          refund_required: true,
          message:
            'Thanh toán VNPAY đã được ghi nhận nhưng hợp đồng đã bị hủy trước đó. Hệ thống đã tạo khoản cần hoàn tiền để nhân viên xử lý.',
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

    const receivedHash = query?.vnp_SecureHash;
    if (!receivedHash) {
      return { code: 'MISSING_HASH' };
    }

    // Build signature payload excluding hash keys
    const sortedKeys = Object.keys(query)
      .filter(
        (k) =>
          k !== 'vnp_SecureHash' &&
          k !== 'vnp_SecureHashType' &&
          query[k] !== undefined &&
          query[k] !== null &&
          query[k] !== '',
      )
      .sort();

    const signParts: string[] = [];
    for (const key of sortedKeys) {
      const val = String(query[key]);
      signParts.push(`${key}=${encodeURIComponent(val).replace(/%20/g, '+')}`);
    }

    const signData = signParts.join('&');
    const calculatedHash = crypto
      .createHmac('sha512', secretKey)
      .update(Buffer.from(signData, 'utf-8'))
      .digest('hex');

    const calcBuf = Buffer.from(calculatedHash.toLowerCase(), 'utf-8');
    const recvBuf = Buffer.from(String(receivedHash).toLowerCase(), 'utf-8');
    if (calcBuf.length !== recvBuf.length || !crypto.timingSafeEqual(calcBuf, recvBuf)) {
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
          provider_transaction_id: query.vnp_TransactionNo || null,
          updated_at: nowIso,
        })
        .eq('transaction_id', transactionId)
        .eq('status', 'PENDING');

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

    // Case 1: Agreement-linked payment (DEPOSIT / RENTAL_PAYMENT)
    if (
      (transaction.transaction_type === 'DEPOSIT' || transaction.transaction_type === 'RENTAL_PAYMENT') &&
      transaction.agreement_id
    ) {
      const { data: agreement } = await client
        .from('rental_agreements')
        .select('agreement_id, status, pickup_branch_id, remaining_amount')
        .eq('agreement_id', transaction.agreement_id)
        .single();

      // BE2-13 #4: Tiền đến khi đơn đã bị hủy (hoặc cọc trùng trên đơn đã xác nhận) -> ghi nhận đã thu + tạo phiếu cần hoàn tiền
      if (
        !agreement ||
        agreement.status === 'CANCELLED' ||
        (transaction.transaction_type === 'DEPOSIT' && agreement.status !== 'PENDING_DEPOSIT')
      ) {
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

      const agUpdateOp: WritePlanOp =
        transaction.transaction_type === 'DEPOSIT'
          ? {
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
            }
          : (() => {
              const currentRemaining = Math.round(Number(agreement.remaining_amount) || 0);
              const newRemaining = Math.max(0, currentRemaining - Math.round(Number(transaction.amount) || 0));
              return {
                op: 'update' as const,
                table: 'rental_agreements' as const,
                label: `apply vnpay rental payment ${transaction.agreement_id}`,
                match: { agreement_id: transaction.agreement_id, status: agreement.status },
                min_rows: 1,
                values: {
                  remaining_amount: newRemaining,
                  payment_status: newRemaining === 0 ? 'FULLY_PAID' : 'DEPOSITED',
                  updated_at: nowIso,
                },
              };
            })();

      try {
        await applyWritePlan(client, [claimTxOp, agUpdateOp]);
        if (transaction.transaction_type === 'DEPOSIT' && transaction.agreement_id) {
          await this.incrementAgreementPromotionSafely(transaction.agreement_id);
        }
        return { code: 'CONFIRMED_SUCCESS' };
      } catch (err: any) {
        if (err instanceof ConflictException) {
          // Phân biệt hai tình huống race: (a) callback/IPN trùng đã xử lý xong, hoặc (b) đơn vừa bị cron hủy đúng lúc khách trả tiền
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
          if (latestAg && latestAg.status === 'CANCELLED') {
            return this.recordLatePaymentAndRefund({
              claimTxOp,
              transaction,
              branchId: transaction.branch_id || latestAg.pickup_branch_id || null,
              reason: 'REFUND_REQUIRED: Khách thanh toán VNPAY đúng lúc hợp đồng vừa bị hủy',
            });
          }
          return { code: 'ALREADY_PROCESSED', transactionStatus: 'SUCCESS' };
        }
        throw err;
      }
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

      const hasOtherUnpaid = await this.hasOtherUnpaidDebts(debt.customer_id, transaction.debt_id);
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
        await applyWritePlan(client, ops);
        return { code: 'CONFIRMED_SUCCESS' };
      } catch (err: any) {
        if (err instanceof ConflictException) {
          return { code: 'ALREADY_PROCESSED', transactionStatus: 'SUCCESS' };
        }
        throw err;
      }
    }

    // Case 3: Standalone VNPAY payment (e.g. SURCHARGE without agreement)
    try {
      await applyWritePlan(client, [claimTxOp]);
      return { code: 'CONFIRMED_SUCCESS' };
    } catch (err: any) {
      if (err instanceof ConflictException) {
        return { code: 'ALREADY_PROCESSED', transactionStatus: 'SUCCESS' };
      }
      throw err;
    }
  }

  /**
   * Ghi nhận giao dịch VNPAY đã thu thành công + tạo bản ghi REFUND trạng thái PENDING
   * để nhân viên chuyển khoản hoàn tay (Section 5.1 #4 & Section 10.3).
   */
  private async recordLatePaymentAndRefund(params: {
    claimTxOp: WritePlanOp;
    transaction: any;
    branchId: string | null;
    reason: string;
  }): Promise<VnPaySettlementOutcome> {
    const client = this.supabaseService.getClient();
    const refundInsertOp: WritePlanOp = {
      op: 'insert',
      table: 'payment_transactions',
      values: {
        agreement_id: params.transaction.agreement_id || null,
        debt_id: params.transaction.debt_id || null,
        branch_id: params.branchId,
        transaction_type: 'REFUND',
        payment_method: 'BANK_TRANSFER',
        amount: Number(params.transaction.amount),
        status: 'PENDING',
        related_transaction_id: params.transaction.transaction_id,
        reason: params.reason,
      },
    };

    try {
      await applyWritePlan(client, [params.claimTxOp, refundInsertOp]);
    } catch (err: any) {
      if (err instanceof ConflictException) {
        return { code: 'ALREADY_PROCESSED', transactionStatus: 'SUCCESS' };
      }
      throw err;
    }

    this.logger.warn(
      `[VNPAY Late Payment Alert] Transaction ${params.transaction.transaction_id} (${params.transaction.amount} VND) ` +
        `received for cancelled/ineligible target (agreement=${params.transaction.agreement_id || 'none'}). ` +
        `Created PENDING REFUND record for staff follow-up.`,
    );

    return { code: 'CONFIRMED_LATE_REFUND_REQUIRED' };
  }
}
