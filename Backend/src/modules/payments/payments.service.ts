import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  NotImplementedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { VnPayCallbackDto } from './dto/vnpay-callback.dto';
import { RentalAgreementsService } from '../rental-agreements/rental-agreements.service';
import { DebtsService } from '../debts/debts.service';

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
        throw new BadRequestException(`Failed to record transaction: ${error.message}`);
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
      if (callerUser?.role === 'CUSTOMER' && dto.agreement_id) {
        const { data: ag } = await this.supabaseService
          .getClient()
          .from('rental_agreements')
          .select('customer_id')
          .eq('agreement_id', dto.agreement_id)
          .single();

        if (!ag || ag.customer_id !== callerUser.profile?.customer_id) {
          throw new ForbiddenException('Bạn chỉ được khởi tạo thanh toán cho hợp đồng của chính mình');
        }
      }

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
        throw new BadRequestException(`Failed to initiate VNPAY payment: ${error.message}`);
      }

      // 2. Generate secure payment URL
      const orderInfo = `Payment_${dto.transaction_type}_${transaction.transaction_id.slice(0, 8)}`;
      const paymentUrl = await this.generateVnPayUrl(transaction.transaction_id, dto.amount, orderInfo);

      return {
        ...transaction,
        paymentUrl,
      };
    }

    throw new BadRequestException(`Unsupported payment method: ${dto.payment_method}`);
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
    const tmnCode = this.configService.get<string>('VNP_TMN_CODE') || 'DEMOTMNCODE';
    const secretKey = this.configService.get<string>('VNP_HASH_SECRET') || 'DEMOHASHSECRET';
    const vnpUrl = this.configService.get<string>('VNP_URL') || 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html';
    const returnUrl =
      this.configService.get<string>('VNP_RETURN_URL') || 'http://localhost:5000/api/v1/payments/vnpay-callback';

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
    const secretKey = this.configService.get<string>('VNP_HASH_SECRET') || 'DEMOHASHSECRET';
    const receivedHash = query.vnp_SecureHash;

    if (!receivedHash) {
      throw new BadRequestException('Missing vnp_SecureHash in callback');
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

    if (calculatedHash.toLowerCase() !== receivedHash.toLowerCase()) {
      throw new BadRequestException('Invalid VNPAY checksum signature');
    }

    const transactionId = query.vnp_TxnRef;
    if (!transactionId) {
      throw new BadRequestException('Missing vnp_TxnRef');
    }

    // Retrieve original transaction
    const { data: transaction, error: txError } = await this.supabaseService
      .getClient()
      .from('payment_transactions')
      .select('*')
      .eq('transaction_id', transactionId)
      .single();

    if (txError || !transaction) {
      throw new NotFoundException(`Transaction ${transactionId} not found`);
    }

    if (query.vnp_ResponseCode === '00') {
      // 1. Mark transaction as SUCCESS
      await this.supabaseService
        .getClient()
        .from('payment_transactions')
        .update({
          status: 'SUCCESS',
          provider_transaction_id: query.vnp_TransactionNo || null,
          updated_at: new Date().toISOString(),
        })
        .eq('transaction_id', transactionId);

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

      return { success: true, message: 'Payment confirmed successfully via VNPAY' };
    }

    // If response code indicates failure
    await this.supabaseService
      .getClient()
      .from('payment_transactions')
      .update({
        status: 'FAILED',
        updated_at: new Date().toISOString(),
      })
      .eq('transaction_id', transactionId);

    return { success: false, message: `Payment failed with VNPAY response code: ${query.vnp_ResponseCode}` };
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
