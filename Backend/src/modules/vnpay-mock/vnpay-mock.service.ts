import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomInt, randomUUID } from 'crypto';
import { readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  REFUND_REQUEST_FIELDS,
  REFUND_RESPONSE_FIELDS,
  formatVnPayDateGmt7,
  isSameVnPayHash,
  isValidVnPayQuery,
  vnPayHash,
  vnPayQuery,
  vnPayRefundHash,
} from '../payments/vnpay-protocol';

export type VnPayParams = Record<string, string>;

/** Mã kết quả theo bảng mã của VNPAY: 00 thành công, 12 thẻ bị khóa, 13 sai OTP, 24 khách hủy, 51 không đủ số dư. */
export const TEST_CARDS = [
  { number: '9704 0000 0000 0001', label: 'Đủ tiền', code: '00', offline: false },
  { number: '9704 0000 0000 0002', label: 'Không đủ số dư', code: '51', offline: false },
  { number: '9704 0000 0000 0003', label: 'Thẻ bị khóa', code: '12', offline: false },
  { number: '9704 0000 0000 0004', label: 'Trả xong nhưng mất kết nối, không quay về web', code: '00', offline: true },
] as const;
export type TestCard = (typeof TEST_CARDS)[number];

export const TEST_OTP = '123456';
const MAX_OTP_ATTEMPTS = 3;

export const REFUND_OUTCOMES = {
  success: 'Thành công',
  processing: 'Đang xử lý (mã 94)',
  rejected: 'Từ chối (mã 95)',
  silent: 'Không trả lời',
  'bad-signature': 'Trả lời sai chữ ký',
} as const;
export type RefundOutcome = keyof typeof REFUND_OUTCOMES;

interface MockOrder {
  code: string;
  amount: number;
  transactionNo: string;
  createDate: string;
  refunded: number;
  refundProcessing?: boolean;
}
interface MockState {
  refundOutcome: RefundOutcome;
  orders: Record<string, MockOrder>;
}

const newTransactionNo = () => `${Date.now()}${randomInt(10, 100)}`;

@Injectable()
export class VnPayMockService {
  private readonly logger = new Logger(VnPayMockService.name);
  /** Lưu ra file để backend khởi động lại vẫn hoàn được giao dịch cũ. Không chứa thông tin khách nhập. */
  private readonly file = join(tmpdir(), 'se100-vnpay-mock.json');
  private readonly wrongOtps = new Map<string, number>();

  constructor(private readonly config: ConfigService) {}

  private get secretKey(): string {
    return this.config.get<string>('VNP_HASH_SECRET') || '';
  }

  private load(): MockState {
    try {
      return JSON.parse(readFileSync(this.file, 'utf-8'));
    } catch {
      return { refundOutcome: 'success', orders: {} };
    }
  }

  private save(state: MockState): void {
    writeFileSync(this.file, JSON.stringify(state));
  }

  get refundOutcome(): RefundOutcome {
    return this.load().refundOutcome;
  }

  set refundOutcome(refundOutcome: RefundOutcome) {
    this.save({ ...this.load(), refundOutcome });
  }

  /** Lý do không nhận link thanh toán này, hoặc null nếu link dùng được. */
  rejectReason(params: VnPayParams): string | null {
    if (!this.secretKey || !isValidVnPayQuery(this.secretKey, params)) return 'Link sai chữ ký hoặc đã bị sửa';
    if (params.vnp_TmnCode !== this.config.get<string>('VNP_TMN_CODE')) return 'Sai mã website (vnp_TmnCode)';
    if (this.load().orders[params.vnp_TxnRef]) return 'Giao dịch này đã kết thúc, hãy quay lại web để tạo lần thanh toán mới';
    if (params.vnp_ExpireDate < formatVnPayDateGmt7(new Date())) return 'Link đã hết hạn';
    return null;
  }

  findCard(number?: string): TestCard | undefined {
    const digits = (number || '').replace(/\D/g, '');
    return TEST_CARDS.find((card) => card.number.replace(/\D/g, '') === digits);
  }

  /** Số lần nhập OTP còn lại, 0 là hết lượt. */
  countWrongOtp(txnRef: string): number {
    const wrong = (this.wrongOtps.get(txnRef) || 0) + 1;
    this.wrongOtps.set(txnRef, wrong);
    return Math.max(0, MAX_OTP_ATTEMPTS - wrong);
  }

  /** Chốt kết quả: báo thẳng cho backend (IPN) rồi trả về link đưa trình duyệt về web, như VNPAY. */
  async finish(params: VnPayParams, code: string, ipnUrl: string): Promise<string> {
    const state = this.load();
    const paid = code === '00';
    const transactionNo = paid ? newTransactionNo() : '0';
    state.orders[params.vnp_TxnRef] = {
      code,
      amount: Number(params.vnp_Amount),
      transactionNo,
      createDate: params.vnp_CreateDate,
      refunded: 0,
    };
    this.save(state);
    this.wrongOtps.delete(params.vnp_TxnRef);

    const query = vnPayQuery({
      vnp_TmnCode: params.vnp_TmnCode,
      vnp_TxnRef: params.vnp_TxnRef,
      vnp_Amount: params.vnp_Amount,
      vnp_OrderInfo: params.vnp_OrderInfo,
      vnp_ResponseCode: code,
      vnp_TransactionStatus: paid ? '00' : '02',
      vnp_TransactionNo: transactionNo,
      vnp_BankCode: 'TESTBANK',
      vnp_CardType: 'ATM',
      vnp_PayDate: formatVnPayDateGmt7(new Date()),
    });
    const signed = `${query}&vnp_SecureHash=${vnPayHash(this.secretKey, query)}`;

    try {
      const response = await fetch(`${ipnUrl}?${signed}`, { signal: AbortSignal.timeout(10_000) });
      this.logger.log(`IPN ${params.vnp_TxnRef} (mã ${code}): ${await response.text()}`);
    } catch (err: any) {
      this.logger.warn(`Không gọi được IPN ${params.vnp_TxnRef}: ${err?.message || err}`);
    }

    const separator = params.vnp_ReturnUrl.includes('?') ? '&' : '?';
    return `${params.vnp_ReturnUrl}${separator}${signed}`;
  }

  /** API hoàn tiền. Trả null nghĩa là cố tình không trả lời, để thử trường hợp quá giờ. */
  refund(body: VnPayParams): VnPayParams | null {
    const state = this.load();
    const order = state.orders[body.vnp_TxnRef];
    const amount = Number(body.vnp_Amount);
    const outcome = state.refundOutcome;

    const reply = (code: string, message: string, status = ''): VnPayParams => {
      const result: VnPayParams = {
        vnp_ResponseId: randomUUID().replace(/-/g, ''),
        vnp_Command: 'refund',
        vnp_ResponseCode: code,
        vnp_Message: message,
        vnp_TmnCode: body.vnp_TmnCode ?? '',
        vnp_TxnRef: body.vnp_TxnRef ?? '',
        vnp_Amount: body.vnp_Amount ?? '',
        vnp_BankCode: 'TESTBANK',
        vnp_PayDate: formatVnPayDateGmt7(new Date()),
        vnp_TransactionNo: code === '00' ? newTransactionNo() : '',
        vnp_TransactionType: body.vnp_TransactionType ?? '',
        vnp_TransactionStatus: status,
        vnp_OrderInfo: body.vnp_OrderInfo ?? '',
      };
      result.vnp_SecureHash = vnPayRefundHash(this.secretKey, REFUND_RESPONSE_FIELDS, result);
      return result;
    };

    const expected = vnPayRefundHash(this.secretKey, REFUND_REQUEST_FIELDS, body);
    if (!this.secretKey || !isSameVnPayHash(expected, body.vnp_SecureHash)) return reply('97', 'Checksum không hợp lệ');
    if (!order || order.createDate !== body.vnp_TransactionDate) {
      return reply('91', 'Không tìm thấy giao dịch yêu cầu hoàn trả');
    }
    if (order.code !== '00') return reply('95', 'Giao dịch này không thành công, từ chối yêu cầu hoàn');
    if (order.refundProcessing) return reply('94', 'Yêu cầu hoàn trước đó đang được xử lý');
    if (!(amount > 0) || order.refunded + amount > order.amount) {
      return reply('99', 'Tổng số tiền hoàn lớn hơn số tiền đã thu');
    }

    if (outcome === 'rejected') return reply('95', 'Cổng mô phỏng được đặt để từ chối');
    if (outcome === 'processing') {
      order.refundProcessing = true;
      this.save(state);
      return reply('94', 'Yêu cầu hoàn đang được xử lý');
    }
    // Từ đây tiền đã được hoàn, kể cả khi trả lời không tới nơi
    order.refunded += amount;
    this.save(state);
    if (outcome === 'silent') return null;
    const result = reply('00', 'Yêu cầu thành công', '05');
    return outcome === 'bad-signature' ? { ...result, vnp_SecureHash: 'sai-chu-ky' } : result;
  }
}
