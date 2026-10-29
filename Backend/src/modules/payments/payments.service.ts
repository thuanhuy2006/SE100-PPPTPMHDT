import { Injectable } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { VnPayCallbackDto } from './dto/vnpay-callback.dto';
import { RentalAgreementsService } from '../rental-agreements/rental-agreements.service';

/**
 * ============================================================================
 * PAYMENTS SERVICE (FINANCIAL TRANSACTIONS & VNPAY)
 * ============================================================================
 * Domain: Cash, Bank Transfer, and VNPAY Payment Gateway Integration
 * ============================================================================
 */
@Injectable()
export class PaymentsService {
  constructor(
    private supabaseService: SupabaseService,
    private rentalAgreementsService: RentalAgreementsService,
  ) {}

  /**
   * [PAYMENT-01] Initialize Payment Transaction
   */
  async createPayment(dto: CreatePaymentDto): Promise<any> {
    const txnId = `txn-${Date.now()}`;
    const txn = {
      transaction_id: txnId,
      agreement_id: dto.agreement_id,
      amount: dto.amount,
      payment_method: dto.payment_method,
      transaction_type: dto.transaction_type,
      status: dto.payment_method === 'VNPAY' ? 'PENDING' : 'SUCCESS',
      created_at: new Date().toISOString(),
    };

    try {
      const client = this.supabaseService.getClient();
      await client.from('payment_transactions').insert([txn]);
    } catch {}

    if (dto.payment_method === 'VNPAY') {
      const paymentUrl = `https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?vnp_Amount=${dto.amount * 100}&vnp_TxnRef=${txnId}`;
      return {
        ...txn,
        paymentUrl,
      };
    }

    return txn;
  }

  /**
   * [PAYMENT-03] Handle VNPAY IPN / Webhook Callback
   */
  async handleVnPayCallback(query: VnPayCallbackDto): Promise<any> {
    const success = query.vnp_ResponseCode === '00';
    return {
      success,
      message: success ? 'Giao dịch VNPAY thành công' : 'Giao dịch VNPAY thất bại',
      transaction_id: query.vnp_TxnRef,
    };
  }
}
