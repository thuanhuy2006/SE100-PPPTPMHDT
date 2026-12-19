import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
  NotImplementedException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { VnPayCallbackDto } from './dto/vnpay-callback.dto';
import { QueryPaymentDto } from './dto/query-payment.dto';
import { PaymentTransaction } from '@shared/types';
import { RentalAgreementsService } from '../rental-agreements/rental-agreements.service';
import { DebtsService } from '../debts/debts.service';
import {
  assertBranchAccess,
  getRestrictedBranchId,
  resolveScopedBranchId,
} from '../../core/auth/branch-scope.helper';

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
  constructor(
    private supabaseService: SupabaseService,
    private rentalAgreementsService: RentalAgreementsService,
    private debtsService: DebtsService,
    private configService: ConfigService,
  ) {}

  /**
   * TODO [PAYMENT-01] Initialize Payment Transaction
   * Assigned to: TRẠNG
   *
   * Objective:
   * Record payment attempt for Deposit, Rental Payment, Surcharge, or Debt.
   * If VNPAY is selected, generate checkout URL. If CASH/TRANSFER, record direct success.
   *
   * Input: `dto: CreatePaymentDto`
   */
  async createPayment(dto: CreatePaymentDto, callerUser?: any): Promise<any> {
    const staffRoles = ['ADMIN', 'MANAGER', 'STAFF'];

    if (dto.payment_method === 'CASH' || dto.payment_method === 'BANK_TRANSFER') {
      if (callerUser && !staffRoles.includes(callerUser.role)) {
        throw new ForbiddenException(
          'Chỉ nhân viên trạm hoặc quản trị viên mới được xác nhận thanh toán trực tiếp (Tiền mặt / Chuyển khoản)',
        );
      }

      // Nhân viên / quản lý chỉ ghi nhận tiền mặt cho hợp đồng thuộc chi nhánh mình, và giao dịch luôn ghi đúng chi nhánh của họ
      dto = { ...dto, branch_id: await this.resolveDirectPaymentBranch(dto, callerUser) };

      // 1. Insert direct successful payment transaction
      const { data: transaction, error } = await this.supabaseService
        .getClient()
        .from('payment_transactions')
        .insert({
          agreement_id: dto.agreement_id || null,
          debt_id: dto.debt_id || null,
          branch_id: dto.branch_id || null,
          transaction_type: dto.transaction_type,
          payment_method: dto.payment_method,
          amount: dto.amount,
          status: 'SUCCESS',
          provider_transaction_id: dto.provider_transaction_id || null,
        })
        .select()
        .single();

      if (error) {
        throw new BadRequestException(`Không thể ghi nhận giao dịch: ${error.message}`);
      }

      // 2. Cascade state updates according to transaction type
      if (dto.transaction_type === 'DEPOSIT' && dto.agreement_id) {
        try {
          await this.rentalAgreementsService.confirmDeposit(dto.agreement_id, transaction.transaction_id);
        } catch (err: any) {
          if (err instanceof NotImplementedException) {
            await this.fallbackConfirmDeposit(dto.agreement_id);
          } else {
            throw err;
          }
        }
      } else if (dto.transaction_type === 'RENTAL_PAYMENT' && dto.agreement_id) {
        try {
          await this.rentalAgreementsService.confirmRentalPayment(
            dto.agreement_id,
            dto.amount,
            transaction.transaction_id,
          );
        } catch (err: any) {
          if (err instanceof NotImplementedException) {
            await this.fallbackConfirmRentalPayment(dto.agreement_id, dto.amount);
          } else {
            throw err;
          }
        }
      } else if (dto.transaction_type === 'DEBT_PAYMENT' && dto.debt_id) {
        await this.debtsService.update(dto.debt_id, { status: 'PAID' });
      }

      return transaction;
    }

    if (dto.payment_method === 'VNPAY') {
      // Kiểm tra cấu hình VNPAY trước khi ghi giao dịch
      this.getVnPayConfig();

      // Số tiền & chi nhánh do server quyết định theo hợp đồng / công nợ, không tin số client gửi lên
      const resolved = await this.resolveOnlinePayment(dto, callerUser);
      dto = { ...dto, amount: resolved.amount, branch_id: resolved.branch_id ?? dto.branch_id };

      // 1. Insert pending transaction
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
        })
        .select()
        .single();

      if (error) {
        throw new BadRequestException(`Không thể khởi tạo thanh toán VNPAY: ${error.message}`);
      }

      // 2. Generate secure payment URL
      const orderInfo = `Payment_${dto.transaction_type}_${transaction.transaction_id.slice(0, 8)}`;
      const paymentUrl = await this.generateVnPayUrl(transaction.transaction_id, dto.amount, orderInfo);

      return {
        ...transaction,
        paymentUrl,
      };
    }

    throw new BadRequestException(`Phương thức thanh toán không được hỗ trợ: ${dto.payment_method}`);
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
   * Xác định số tiền hợp lệ cho thanh toán online (VNPAY):
   * - DEPOSIT: đúng bằng deposit_amount của hợp đồng đang PENDING_DEPOSIT.
   * - RENTAL_PAYMENT: không vượt quá remaining_amount của hợp đồng.
   * - DEBT_PAYMENT: đúng bằng số tiền khoản nợ UNPAID.
   * CUSTOMER chỉ được thanh toán hợp đồng / công nợ của chính mình và không được tạo REFUND.
   */
  private async resolveOnlinePayment(
    dto: CreatePaymentDto,
    callerUser?: any,
  ): Promise<{ amount: number; branch_id?: string | null }> {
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
      .select('agreement_id, customer_id, pickup_branch_id, status, deposit_amount, remaining_amount')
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
      return { amount: Number(ag.deposit_amount), branch_id: ag.pickup_branch_id };
    }

    if (dto.transaction_type === 'RENTAL_PAYMENT') {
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
   * according to official VNPAY developer documentation.
   *
   * Input: `transactionId: string`, `amount: number`, `orderInfo: string`
   */
  async generateVnPayUrl(transactionId: string, amount: number, orderInfo: string): Promise<string> {
    const { tmnCode, secretKey, vnpUrl, returnUrl } = this.getVnPayConfig();

    const now = new Date();
    const pad = (n: number) => n.toString().padStart(2, '0');
    const createDate = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;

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
      vnp_IpAddr: '127.0.0.1',
      vnp_CreateDate: createDate,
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
   * TODO [PAYMENT-03] Process VNPAY Return / IPN Callback
   * Assigned to: TRẠNG
   *
   * Objective:
   * Verify signature hash from VNPAY callback. If valid and paid:
   * update transaction status, confirm deposit, and update agreement.
   *
   * Input: `query: VnPayCallbackDto`
   */
  async handleVnPayCallback(query: VnPayCallbackDto): Promise<{ success: boolean; message: string }> {
    const { secretKey } = this.getVnPayConfig();
    const receivedHash = query.vnp_SecureHash;

    if (!receivedHash) {
      throw new BadRequestException('Thiếu vnp_SecureHash trong callback');
    }

    // Build signature payload excluding hash keys
    const sortedKeys = Object.keys(query)
      .filter((k) => k !== 'vnp_SecureHash' && k !== 'vnp_SecureHashType' && query[k as keyof VnPayCallbackDto])
      .sort();

    const signParts: string[] = [];
    for (const key of sortedKeys) {
      const val = query[key as keyof VnPayCallbackDto];
      if (val !== undefined && val !== null && val !== '') {
        signParts.push(`${key}=${encodeURIComponent(val).replace(/%20/g, '+')}`);
      }
    }

    const signData = signParts.join('&');
    const hmac = crypto.createHmac('sha512', secretKey);
    const calculatedHash = hmac.update(Buffer.from(signData, 'utf-8')).digest('hex');

    const calcBuf = Buffer.from(calculatedHash.toLowerCase(), 'utf-8');
    const recvBuf = Buffer.from(String(receivedHash).toLowerCase(), 'utf-8');
    if (calcBuf.length !== recvBuf.length || !crypto.timingSafeEqual(calcBuf, recvBuf)) {
      throw new BadRequestException('Chữ ký checksum VNPAY không hợp lệ');
    }

    const transactionId = query.vnp_TxnRef;
    if (!transactionId) {
      throw new BadRequestException('Thiếu vnp_TxnRef');
    }

    // Retrieve original transaction
    const { data: transaction, error: txError } = await this.supabaseService
      .getClient()
      .from('payment_transactions')
      .select('*')
      .eq('transaction_id', transactionId)
      .single();

    if (txError || !transaction) {
      throw new NotFoundException(`Không tìm thấy giao dịch ${transactionId}`);
    }

    // Idempotent: chỉ xử lý giao dịch VNPAY còn PENDING. Tải lại trang return / IPN gửi lại
    // sẽ không ghi nhận tiền lần nữa.
    if (transaction.payment_method !== 'VNPAY') {
      throw new BadRequestException('Giao dịch không phải thanh toán VNPAY');
    }
    if (transaction.status !== 'PENDING') {
      return {
        success: transaction.status === 'SUCCESS',
        message: `Transaction already processed with status ${transaction.status}`,
      };
    }

    if (query.vnp_ResponseCode === '00') {
      // Số tiền VNPAY báo về (x100) phải khớp số tiền đã khởi tạo
      const expectedAmount = Math.round(Number(transaction.amount)) * 100;
      if (!query.vnp_Amount || Number(query.vnp_Amount) !== expectedAmount) {
        await this.supabaseService
          .getClient()
          .from('payment_transactions')
          .update({ status: 'FAILED', updated_at: new Date().toISOString() })
          .eq('transaction_id', transactionId)
          .eq('status', 'PENDING');
        return { success: false, message: 'VNPAY amount does not match the initiated transaction' };
      }

      // 1. Mark transaction as SUCCESS (chỉ khi vẫn còn PENDING – chống xử lý song song)
      const { data: updatedRows, error: updateError } = await this.supabaseService
        .getClient()
        .from('payment_transactions')
        .update({
          status: 'SUCCESS',
          provider_transaction_id: query.vnp_TransactionNo || null,
          updated_at: new Date().toISOString(),
        })
        .eq('transaction_id', transactionId)
        .eq('status', 'PENDING')
        .select('transaction_id');

      if (updateError) {
        throw new BadRequestException(`Failed to update transaction: ${updateError.message}`);
      }
      if (!updatedRows || updatedRows.length === 0) {
        return { success: true, message: 'Transaction already processed' };
      }

      // 2. Cascade state updates
      if (transaction.transaction_type === 'DEPOSIT' && transaction.agreement_id) {
        try {
          await this.rentalAgreementsService.confirmDeposit(transaction.agreement_id, transaction.transaction_id);
        } catch (err: any) {
          if (err instanceof NotImplementedException) {
            await this.fallbackConfirmDeposit(transaction.agreement_id);
          } else {
            throw err;
          }
        }
      } else if (transaction.transaction_type === 'RENTAL_PAYMENT' && transaction.agreement_id) {
        try {
          await this.rentalAgreementsService.confirmRentalPayment(
            transaction.agreement_id,
            transaction.amount,
            transaction.transaction_id,
          );
        } catch (err: any) {
          if (err instanceof NotImplementedException) {
            await this.fallbackConfirmRentalPayment(transaction.agreement_id, transaction.amount);
          } else {
            throw err;
          }
        }
      } else if (transaction.transaction_type === 'DEBT_PAYMENT' && transaction.debt_id) {
        await this.debtsService.update(transaction.debt_id, { status: 'PAID' });
      }

      return { success: true, message: 'Thanh toán VNPAY đã được xác nhận thành công' };
    }

    // If response code indicates failure
    await this.supabaseService
      .getClient()
      .from('payment_transactions')
      .update({
        status: 'FAILED',
        updated_at: new Date().toISOString(),
      })
      .eq('transaction_id', transactionId)
      .eq('status', 'PENDING');

    return { success: false, message: `Thanh toán VNPAY thất bại, mã phản hồi: ${query.vnp_ResponseCode}` };
  }

  /**
   * Helper fallback when RentalAgreementsService is still implementing confirmDeposit
   */
  private async fallbackConfirmDeposit(agreementId: string): Promise<void> {
    await this.supabaseService
      .getClient()
      .from('rental_agreements')
      .update({
        status: 'CONFIRMED',
        payment_status: 'DEPOSITED',
        booking_expires_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq('agreement_id', agreementId);
  }

  /**
   * Helper fallback when RentalAgreementsService is still implementing confirmRentalPayment
   */
  private async fallbackConfirmRentalPayment(agreementId: string, paidAmount: number): Promise<void> {
    const { data: agreement } = await this.supabaseService
      .getClient()
      .from('rental_agreements')
      .select('remaining_amount')
      .eq('agreement_id', agreementId)
      .single();

    if (agreement) {
      const currentRemaining = Number(agreement.remaining_amount) || 0;
      const newRemaining = Math.max(0, currentRemaining - paidAmount);
      const paymentStatus = newRemaining === 0 ? 'FULLY_PAID' : 'DEPOSITED';

      await this.supabaseService
        .getClient()
        .from('rental_agreements')
        .update({
          remaining_amount: newRemaining,
          payment_status: paymentStatus,
          updated_at: new Date().toISOString(),
        })
        .eq('agreement_id', agreementId);
    }
  }
}
