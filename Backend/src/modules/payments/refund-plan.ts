import { BadRequestException } from '@nestjs/common';
import { PaymentTransaction } from '@shared/types';
import { WritePlanOp } from '../../core/supabase/write-plan';

export interface RefundLine {
  amount: number;
  payment_method: 'VNPAY' | 'CASH';
  refund_source_transaction_id: string | null;
}

type RefundTransaction = Omit<PaymentTransaction, 'created_at'> & { created_at?: string };

const INFLOW_TYPES = new Set(['DEPOSIT', 'RENTAL_PAYMENT', 'SURCHARGE', 'DEBT_PAYMENT']);

/**
 * [NV-03] Chia một khoản hoàn theo nơi đã thu: các khoản VNPAY của hợp đồng trước (mới nhất trước, mỗi khoản
 * gốc một dòng, không quá phần chưa hoàn / chưa hứa hoàn), phần còn lại hoàn tiền mặt tại quầy.
 */
export function splitRefund(amount: number, transactions: RefundTransaction[]): RefundLine[] {
  const reversed = new Map<string, number>();
  const refunded = new Map<string, number>();
  const add = (map: Map<string, number>, key: string | null | undefined, value: number) => {
    if (key) map.set(key, (map.get(key) || 0) + value);
  };

  for (const tx of transactions) {
    if (tx.transaction_type === 'REVERSAL' && tx.status === 'SUCCESS') {
      add(reversed, tx.related_transaction_id, Number(tx.amount));
    }
  }
  for (const tx of transactions) {
    if (tx.transaction_type === 'REFUND' && (tx.status === 'SUCCESS' || tx.status === 'PENDING')) {
      // Khoản hoàn tạo trước NV-03 nối với khoản gốc bằng related_transaction_id
      const source = tx.refund_source_transaction_id ?? tx.related_transaction_id;
      add(refunded, source, Number(tx.amount) - (reversed.get(tx.transaction_id) || 0));
    }
  }

  const sources = transactions
    .filter((tx) => tx.payment_method === 'VNPAY' && tx.status === 'SUCCESS' && INFLOW_TYPES.has(tx.transaction_type))
    .sort((a, b) => (Date.parse(b.created_at || '') || 0) - (Date.parse(a.created_at || '') || 0));

  const lines: RefundLine[] = [];
  let left = Math.round(amount);
  for (const tx of sources) {
    const used = (reversed.get(tx.transaction_id) || 0) + (refunded.get(tx.transaction_id) || 0);
    const part = Math.min(left, Math.round(Number(tx.amount) - used));
    if (part <= 0) continue;
    lines.push({ amount: part, payment_method: 'VNPAY', refund_source_transaction_id: tx.transaction_id });
    left -= part;
  }
  if (left > 0) lines.push({ amount: left, payment_method: 'CASH', refund_source_transaction_id: null });
  return lines;
}

/** Mỗi dòng hoàn là một khoản REFUND chờ xử lý: quản lý hoàn qua VNPAY hoặc xác nhận hoàn tại quầy (BE1-17). */
export function refundInsertOps(
  lines: RefundLine[],
  base: { agreement_id: string | null; debt_id?: string | null; branch_id: string | null; reason: string },
): WritePlanOp[] {
  return lines.map((line) => ({
    op: 'insert',
    table: 'payment_transactions',
    values: { ...base, ...line, transaction_type: 'REFUND', status: 'PENDING' },
  }));
}

/**
 * Đọc các giao dịch liên quan rồi chia khoản hoàn.
 * [NV-04] Hoàn một khoản nợ (`debt_id`) chỉ đọc giao dịch của chính khoản nợ đó, không trộn tiền cọc /
 * tiền thuê VNPAY của hợp đồng vào khoản hoàn công nợ.
 */
export async function planAgreementRefund(
  client: any,
  amount: number,
  base: { agreement_id: string; debt_id?: string; branch_id: string | null; reason: string },
): Promise<WritePlanOp[]> {
  if (amount <= 0) return [];
  const read = async (column: string, value: string): Promise<RefundTransaction[]> => {
    const { data, error } = await client.from('payment_transactions').select('*').eq(column, value);
    if (error) {
      throw new BadRequestException(`Không đọc được giao dịch của hợp đồng để chia khoản hoàn: ${error.message}`);
    }
    return Array.isArray(data) ? data : [];
  };
  const rows = base.debt_id
    ? await read('debt_id', base.debt_id)
    : await read('agreement_id', base.agreement_id);
  const unique = [...new Map(rows.map((tx) => [tx.transaction_id, tx])).values()];
  return refundInsertOps(splitRefund(amount, unique), base);
}
