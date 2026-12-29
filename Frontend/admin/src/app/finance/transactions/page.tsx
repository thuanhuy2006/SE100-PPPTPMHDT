'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, DollarSign, CreditCard, Wallet, Undo2, HandCoins, X } from 'lucide-react';
import {
  fetchPaymentTransactions,
  reversePaymentTransaction,
  isOutflowTransaction,
  signedTransactionAmount,
} from '@/services/finance.service';
import { getAdminUser } from '@/services/api-client';
import Modal from '@/components/Modal';
import RefundModal from './RefundModal';
import { useToast } from '@/components/ToastProvider';
import {
  TRANSACTION_TYPE_META,
  PAYMENT_METHOD_LABELS,
  TRANSACTION_STATUS_META,
  StatusBadge,
} from '@/lib/labels';
import type { PaymentTransaction, PaymentMethod, TransactionType } from '@shared/types';
import { useLiveRefresh } from '@/lib/realtime';

const sumSigned = (list: PaymentTransaction[]) =>
  list.reduce((sum, t) => sum + signedTransactionAmount(t), 0);

const shortId = (id?: string | null) => (id ? id.slice(0, 8).toUpperCase() : '');

const isPendingRefund = (tx: PaymentTransaction) =>
  tx.transaction_type === 'REFUND' && tx.status === 'PENDING';

export default function FinanceTransactionsPage() {
  const toast = useToast();
  const [transactions, setTransactions] = useState<PaymentTransaction[]>([]);
  const [methodFilter, setMethodFilter] = useState<'ALL' | PaymentMethod>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | TransactionType>('ALL');
  const [pendingRefundsOnly, setPendingRefundsOnly] = useState(false);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Đảo giao dịch và hoàn tiền: chỉ ADMIN, MANAGER
  const [canManage, setCanManage] = useState(false);
  const [refundTarget, setRefundTarget] = useState<PaymentTransaction | null>(null);

  const [reverseTarget, setReverseTarget] = useState<PaymentTransaction | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reversing, setReversing] = useState(false);

  useEffect(() => {
    const role = getAdminUser()?.role;
    setCanManage(role === 'ADMIN' || role === 'MANAGER');
  }, []);

  /** Lần tải mới nhất; kết quả của lần tải cũ hơn (vd. bộ lọc trước) bị bỏ. */
  const latestLoad = useRef(0);
  const loadData = useCallback(async (silent = false) => {
    const load = ++latestLoad.current;
    if (!silent) {
      setLoading(true);
      setLoadError(null);
    }
    try {
      const list = await fetchPaymentTransactions({
        paymentMethod: methodFilter === 'ALL' ? undefined : methodFilter,
        transactionType: pendingRefundsOnly ? 'REFUND' : typeFilter === 'ALL' ? undefined : typeFilter,
        status: pendingRefundsOnly ? 'PENDING' : undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      });
      if (load !== latestLoad.current) return;
      setTransactions(list || []);
      setLoadError(null);
    } catch (err: any) {
      if (!silent && load === latestLoad.current) setLoadError(err?.message || 'Không tải được nhật ký giao dịch');
    } finally {
      if (load === latestLoad.current) setLoading(false);
    }
  }, [methodFilter, typeFilter, pendingRefundsOnly, startDate, endDate]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useLiveRefresh(['payments'], () => loadData(true));

  // Giao dich goc da bi dao (co dong REVERSAL tro toi)
  const reversedIds = new Set(
    transactions
      .filter((t) => t.transaction_type === 'REVERSAL' && t.related_transaction_id)
      .map((t) => t.related_transaction_id as string),
  );

  // [FE-ADMIN-05] KPI tu dong tru REVERSAL & REFUND
  const successList = transactions.filter((t) => t.status === 'SUCCESS');
  const totalAmount = sumSigned(successList);
  const cashTotal = sumSigned(successList.filter((t) => t.payment_method === 'CASH'));
  const onlineTotal = sumSigned(successList.filter((t) => t.payment_method !== 'CASH'));

  const isReversible = (tx: PaymentTransaction) =>
    canManage &&
    tx.status === 'SUCCESS' &&
    tx.transaction_type !== 'REVERSAL' &&
    !reversedIds.has(tx.transaction_id);

  const openReverse = (tx: PaymentTransaction) => {
    setReverseTarget(tx);
    setReverseReason('');
  };

  const handleReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget) return;
    if (!reverseReason.trim()) {
      toast.warning('Vui lòng nhập lý do đảo giao dịch');
      return;
    }
    setReversing(true);
    try {
      await reversePaymentTransaction(reverseTarget.transaction_id, reverseReason);
      toast.success(`Đã đảo giao dịch #${shortId(reverseTarget.transaction_id)}`);
      setReverseTarget(null);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Không thể đảo giao dịch');
    } finally {
      setReversing(false);
    }
  };

  return (
    <div className="space-y-6 font-sans">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-semibold text-ink tracking-tight">
            Nhật ký giao dịch tài chính
          </h1>
          <p className="text-sm text-muted mt-0.5">
            Theo dõi dòng tiền đặt cọc, thanh toán thuê xe, phụ thu, thu hồi công nợ và giao dịch đảo
          </p>
        </div>
        <button
          onClick={() => loadData()}
          className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
          <span>Làm mới</span>
        </button>
      </div>

      {/* KPI Cards (da tru REVERSAL & REFUND) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-canvas border border-hairline border-t-2 border-t-info-border rounded-md p-5 shadow-subtle space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted">Tổng thực thu (theo bộ lọc)</span>
            <DollarSign className="w-4 h-4 text-info" />
          </div>
          <div className="text-2xl font-semibold font-mono text-ink tabular-nums">
            {totalAmount.toLocaleString('vi-VN')}&nbsp;đ
          </div>
          <div className="text-[11px] text-subtle">
            {successList.length} giao dịch thành công, đã trừ giao dịch đảo & hoàn tiền
          </div>
        </div>

        <div className="bg-canvas border border-hairline border-t-2 border-t-success-border rounded-md p-5 shadow-subtle space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted">Chuyển khoản & VNPAY</span>
            <CreditCard className="w-4 h-4 text-success" />
          </div>
          <div className="text-2xl font-semibold font-mono text-success tabular-nums">
            {onlineTotal.toLocaleString('vi-VN')}&nbsp;đ
          </div>
          <div className="text-[11px] text-subtle">Thanh toán trực tuyến & QR ngân hàng</div>
        </div>

        <div className="bg-canvas border border-hairline border-t-2 border-t-warning-border rounded-md p-5 shadow-subtle space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted">Quỹ tiền mặt tại quầy</span>
            <Wallet className="w-4 h-4 text-warning" />
          </div>
          <div className="text-2xl font-semibold font-mono text-ink tabular-nums">
            {cashTotal.toLocaleString('vi-VN')}&nbsp;đ
          </div>
          <div className="text-[11px] text-subtle">Thu trực tiếp lúc giao/trả xe & gạch nợ</div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              { key: 'ALL', label: 'Tất cả phương thức' },
              { key: 'VNPAY', label: 'Cổng VNPAY' },
              { key: 'BANK_TRANSFER', label: 'Chuyển khoản' },
              { key: 'CASH', label: 'Tiền mặt tại quầy' },
            ] as const
          ).map((m) => (
            <button
              key={m.key}
              onClick={() => setMethodFilter(m.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-sm ${
                methodFilter === m.key ? 'bg-ink text-white' : 'text-muted hover:bg-surface-soft'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 lg:ml-auto text-xs">
          <button
            type="button"
            aria-pressed={pendingRefundsOnly}
            onClick={() => setPendingRefundsOnly((on) => !on)}
            className={`h-8 px-3 rounded-sm border font-medium inline-flex items-center gap-1.5 ${
              pendingRefundsOnly
                ? 'bg-ink border-ink text-white'
                : 'border-hairline text-ink bg-canvas hover:bg-surface-soft'
            }`}
          >
            <HandCoins className="w-3.5 h-3.5" />
            Chờ hoàn
          </button>
          <select
            value={pendingRefundsOnly ? 'REFUND' : typeFilter}
            disabled={pendingRefundsOnly}
            onChange={(e) => setTypeFilter(e.target.value as 'ALL' | TransactionType)}
            aria-label="Loại giao dịch"
            className="h-8 px-2 border border-hairline rounded-sm text-ink bg-canvas disabled:opacity-60"
          >
            <option value="ALL">Tất cả loại giao dịch</option>
            {(Object.keys(TRANSACTION_TYPE_META) as TransactionType[]).map((type) => (
              <option key={type} value={type}>
                {TRANSACTION_TYPE_META[type].label}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            aria-label="Từ ngày"
            className="h-8 px-2 border border-hairline rounded-sm text-ink bg-canvas font-mono"
          />
          <span className="text-subtle">đến</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            aria-label="Đến ngày"
            className="h-8 px-2 border border-hairline rounded-sm text-ink bg-canvas font-mono"
          />
        </div>
      </div>

      {loadError && (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          {loadError}
        </div>
      )}

      {/* Table */}
      <div className="bg-canvas border border-hairline rounded-md overflow-hidden shadow-subtle">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-soft border-b border-hairline text-xs font-medium text-muted">
              <tr>
                <th className="px-3 py-3 text-left whitespace-nowrap">Mã giao dịch</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">Loại giao dịch</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">Phương thức</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">Tham chiếu</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Số tiền</th>
                <th className="px-3 py-3 text-center whitespace-nowrap">Trạng thái</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">Thời gian</th>
                {canManage && <th className="px-3 py-3 text-right whitespace-nowrap">Thao tác</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {!loading && transactions.length === 0 && (
                <tr>
                  <td colSpan={canManage ? 8 : 7} className="px-3 py-10 text-center text-xs text-subtle">
                    {pendingRefundsOnly
                      ? 'Không còn khoản nào chờ hoàn trong bộ lọc này'
                      : 'Không có giao dịch nào khớp bộ lọc'}
                  </td>
                </tr>
              )}
              {transactions.map((tx) => (
                <tr key={tx.transaction_id} className="hover:bg-surface-soft/60 transition-colors">
                  <td className="px-3 py-3 text-left whitespace-nowrap">
                    <span className="inline-block font-mono text-xs text-link font-semibold bg-info-bg/60 border border-info-border/40 px-1.5 py-0.5 rounded-xs">
                      #{shortId(tx.transaction_id)}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-left text-xs whitespace-nowrap">
                    <StatusBadge
                      meta={TRANSACTION_TYPE_META[tx.transaction_type]}
                      fallback={tx.transaction_type}
                    />
                    {reversedIds.has(tx.transaction_id) && (
                      <div className="text-[11px] text-danger mt-1">Đã bị đảo</div>
                    )}
                  </td>
                  <td className="px-3 py-3 text-left text-xs text-body whitespace-nowrap">
                    {PAYMENT_METHOD_LABELS[tx.payment_method] || tx.payment_method}
                  </td>
                  <td className="px-3 py-3 text-left text-xs font-mono text-subtle">
                    <div className="whitespace-nowrap">
                      {tx.agreement_id
                        ? `HĐ #${shortId(tx.agreement_id)}`
                        : tx.debt_id
                          ? `Nợ #${shortId(tx.debt_id)}`
                          : '--'}
                    </div>
                    {tx.transaction_type === 'REVERSAL' && tx.related_transaction_id && (
                      <div className="font-sans text-[11px] text-danger mt-0.5 max-w-[240px]">
                        Đảo GD #{shortId(tx.related_transaction_id)}
                        {tx.reason ? `: ${tx.reason}` : ''}
                      </div>
                    )}
                    {isPendingRefund(tx) && (tx.refund_requested_at || tx.provider_message) && (
                      <div className="font-sans text-[11px] text-warning mt-0.5 max-w-[240px]">
                        {tx.provider_message || 'Đã gửi lệnh hoàn sang VNPAY, đang chờ trả lời'}
                      </div>
                    )}
                  </td>
                  <td
                    className={`px-3 py-3 text-xs text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                      isOutflowTransaction(tx) ? 'text-danger' : 'text-ink'
                    }`}
                  >
                    {isOutflowTransaction(tx) ? '-' : '+'}
                    {Number(tx.amount).toLocaleString('vi-VN')}&nbsp;đ
                  </td>
                  <td className="px-3 py-3 text-xs text-center whitespace-nowrap">
                    <StatusBadge
                      meta={
                        isPendingRefund(tx)
                          ? { ...TRANSACTION_STATUS_META.PENDING, label: 'Chờ hoàn' }
                          : TRANSACTION_STATUS_META[tx.status]
                      }
                      fallback={tx.status}
                    />
                  </td>
                  <td className="px-3 py-3 text-left text-xs text-subtle font-mono tabular-nums whitespace-nowrap">
                    {new Date(tx.created_at).toLocaleString('vi-VN', {
                      day: '2-digit',
                      month: '2-digit',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </td>
                  {canManage && (
                    <td className="px-3 py-3 text-right whitespace-nowrap">
                      {isPendingRefund(tx) && (
                        <button
                          onClick={() => setRefundTarget(tx)}
                          className="h-7 px-2.5 rounded-sm bg-ink text-white hover:opacity-90 text-[11px] font-medium inline-flex items-center gap-1"
                        >
                          <HandCoins className="w-3.5 h-3.5" />
                          Hoàn tiền
                        </button>
                      )}
                      {isReversible(tx) && (
                        <button
                          onClick={() => openReverse(tx)}
                          className="h-7 px-2.5 rounded-sm border border-rose-200 text-rose-700 hover:bg-rose-50 text-[11px] font-medium inline-flex items-center gap-1"
                        >
                          <Undo2 className="w-3.5 h-3.5" />
                          Đảo giao dịch
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {refundTarget && (
        <RefundModal refund={refundTarget} onClose={() => setRefundTarget(null)} onDone={loadData} />
      )}

      <Modal
        open={!!reverseTarget}
        onClose={() => setReverseTarget(null)}
        closeDisabled={reversing}
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={handleReverse}
          className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-4 shadow-overlay"
        >
          <div className="flex items-center justify-between pb-3 border-b border-hairline">
            <h3 className="text-base font-medium text-ink">Đảo giao dịch nhập sai</h3>
            <button
              type="button"
              onClick={() => setReverseTarget(null)}
              className="text-subtle hover:text-ink"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          {reverseTarget && (
            <div className="text-xs space-y-3">
              <div className="rounded-sm bg-surface-soft border border-hairline p-3 space-y-1">
                <div>
                  Giao dịch{' '}
                  <span className="font-mono font-semibold">#{shortId(reverseTarget.transaction_id)}</span>
                  {' · '}
                  {TRANSACTION_TYPE_META[reverseTarget.transaction_type]?.label}
                </div>
                <div className="font-mono font-semibold text-ink">
                  {Number(reverseTarget.amount).toLocaleString('vi-VN')}&nbsp;đ ·{' '}
                  {PAYMENT_METHOD_LABELS[reverseTarget.payment_method]}
                </div>
              </div>
              <p className="text-muted">
                Hệ thống giữ nguyên bản ghi gốc và tạo một dòng giao dịch đảo (REVERSAL) cùng số tiền.
                Tổng quỹ thực thu sẽ giảm tương ứng.
              </p>
              <div>
                <label className="block font-medium text-muted mb-1">Lý do đảo giao dịch *</label>
                <textarea
                  required
                  rows={3}
                  maxLength={500}
                  value={reverseReason}
                  onChange={(e) => setReverseReason(e.target.value)}
                  placeholder="VD: Nhân viên nhập sai số tiền thu cọc"
                  className="w-full p-2.5 border border-hairline rounded-sm text-ink bg-canvas"
                />
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-3 border-t border-hairline">
            <button
              type="button"
              onClick={() => setReverseTarget(null)}
              className="h-9 px-4 rounded-md border border-hairline text-xs font-medium text-ink"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={reversing || !reverseReason.trim()}
              className="h-9 px-4 rounded-md bg-rose-600 text-white text-xs font-medium disabled:opacity-60"
            >
              {reversing ? 'Đang đảo...' : 'Xác nhận đảo giao dịch'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
