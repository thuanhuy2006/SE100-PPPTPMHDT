import { randomUUID } from 'crypto';
import {
  REFUND_REQUEST_FIELDS,
  REFUND_RESPONSE_FIELDS,
  formatVnPayDateGmt7,
  isSameVnPayHash,
  vnPayRefundHash,
} from './vnpay-protocol';

export interface VnPayRefundConfig {
  apiUrl: string;
  tmnCode: string;
  secretKey: string;
  timeoutMs?: number;
}

export interface VnPayRefundInput {
  /** `vnp_TxnRef` của lần thanh toán gốc. */
  txnRef: string;
  amount: number;
  /** Số tiền của lần thanh toán gốc, để biết hoàn trọn hay hoàn một phần. */
  sourceAmount: number;
  transactionNo?: string | null;
  /** `vnp_CreateDate` của lần thanh toán gốc. */
  transactionDate: string;
  createdBy: string;
  ipAddr: string;
  orderInfo: string;
  now?: Date;
}

export interface VnPayRefundResult {
  /** UNKNOWN: không biết VNPAY đã nhận lệnh hay chưa, tuyệt đối không tự gửi lại. */
  outcome: 'SUCCESS' | 'PROCESSING' | 'REJECTED' | 'UNKNOWN';
  transactionNo?: string;
  message: string;
}

const REFUND_TIMEOUT_MS = 15_000;

/**
 * [NV-03] Gửi lệnh hoàn tiền sang VNPAY (`vnp_Command = refund`).
 * Trang tài liệu hoàn tiền không ghi thuật toán ký và không nói số tiền có nhân 100 hay không,
 * nên dùng như trang thanh toán 2.1.0: HMAC-SHA512 và nhân 100. Chưa thử với VNPAY thật.
 */
export async function requestVnPayRefund(
  config: VnPayRefundConfig,
  input: VnPayRefundInput,
): Promise<VnPayRefundResult> {
  const body: Record<string, string> = {
    vnp_RequestId: randomUUID().replace(/-/g, ''),
    vnp_Version: '2.1.0',
    vnp_Command: 'refund',
    vnp_TmnCode: config.tmnCode,
    vnp_TransactionType: Math.round(input.amount) === Math.round(input.sourceAmount) ? '02' : '03',
    vnp_TxnRef: input.txnRef,
    vnp_Amount: String(Math.round(input.amount) * 100),
    vnp_TransactionNo: input.transactionNo || '',
    vnp_TransactionDate: input.transactionDate,
    vnp_CreateBy: input.createdBy,
    vnp_CreateDate: formatVnPayDateGmt7(input.now ?? new Date()),
    vnp_IpAddr: input.ipAddr,
    vnp_OrderInfo: input.orderInfo,
  };
  body.vnp_SecureHash = vnPayRefundHash(config.secretKey, REFUND_REQUEST_FIELDS, body);

  let reply: Record<string, any>;
  try {
    const response = await fetch(config.apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(config.timeoutMs ?? REFUND_TIMEOUT_MS),
    });
    reply = ((await response.json()) ?? {}) as Record<string, any>;
  } catch {
    return { outcome: 'UNKNOWN', message: 'Không nhận được trả lời của VNPAY' };
  }

  if (!isSameVnPayHash(vnPayRefundHash(config.secretKey, REFUND_RESPONSE_FIELDS, reply), reply.vnp_SecureHash)) {
    return { outcome: 'UNKNOWN', message: 'Trả lời của VNPAY sai chữ ký' };
  }

  const code = String(reply.vnp_ResponseCode ?? '');
  const status = String(reply.vnp_TransactionStatus ?? '');
  if (code === '94') return { outcome: 'PROCESSING', message: 'VNPAY đang xử lý lệnh hoàn trước đó' };
  if (code === '00' && status !== '02' && status !== '09') {
    return {
      outcome: 'SUCCESS',
      transactionNo: reply.vnp_TransactionNo ? String(reply.vnp_TransactionNo) : undefined,
      message: 'VNPAY đã nhận lệnh hoàn',
    };
  }
  return {
    outcome: 'REJECTED',
    message: `VNPAY từ chối (mã ${code}${code === '00' ? `, trạng thái ${status}` : ''}): ${reply.vnp_Message || 'không rõ lý do'}`,
  };
}
