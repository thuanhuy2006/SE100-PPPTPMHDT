'use client';

import React, { useEffect, useState } from 'react';
import { RefreshCw, DollarSign, CreditCard, Wallet } from 'lucide-react';
import { fetchPaymentTransactions } from '@/services/finance.service';
import {
  TRANSACTION_TYPE_META,
  PAYMENT_METHOD_LABELS,
  TRANSACTION_STATUS_META,
  StatusBadge,
} from '@/lib/labels';
import type { PaymentTransaction, PaymentMethod } from '@shared/types';

export default function FinanceTransactionsPage() {
  const [transactions, setTransactions] = useState<PaymentTransaction[]>([]);
  const [methodFilter, setMethodFilter] = useState<'ALL' | PaymentMethod>('ALL');
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    setLoading(true);
    try {
      setTransactions((await fetchPaymentTransactions()) || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filtered = transactions.filter((t) =>
    methodFilter === 'ALL' ? true : t.payment_method === methodFilter,
  );
  const successList = filtered.filter((t) => t.status === 'SUCCESS');
  const totalAmount = successList.reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const cashTotal = transactions
    .filter((t) => t.status === 'SUCCESS' && t.payment_method === 'CASH')
    .reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const onlineTotal = transactions
    .filter((t) => t.status === 'SUCCESS' && t.payment_method !== 'CASH')
    .reduce((sum, t) => sum + Number(t.amount || 0), 0);

  return (
    <div className="space-y-6 font-sans">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-semibold text-ink tracking-tight">
            Nhật ký giao dịch tài chính
          </h1>
          <p className="text-sm text-muted mt-0.5">
            Theo dõi dòng tiền đặt cọc 30%, thanh toán thuê xe, phụ thu và thu hồi công nợ
          </p>
        </div>
        <button
          onClick={loadData}
          className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
          <span>Làm mới</span>
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-canvas border border-hairline border-t-2 border-t-info-border rounded-md p-5 shadow-subtle space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted">Tổng thực thu (theo bộ lọc)</span>
            <DollarSign className="w-4 h-4 text-info" />
          </div>
          <div className="text-2xl font-semibold font-mono text-ink tabular-nums">
            {totalAmount.toLocaleString('vi-VN')}&nbsp;đ
          </div>
          <div className="text-[11px] text-subtle">{successList.length} giao dịch thành công</div>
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
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {filtered.map((tx) => (
                <tr key={tx.transaction_id} className="hover:bg-surface-soft/60 transition-colors">
                  <td className="px-3 py-3 text-left whitespace-nowrap">
                    <span className="inline-block font-mono text-xs text-link font-semibold bg-info-bg/60 border border-info-border/40 px-1.5 py-0.5 rounded-xs">
                      #{tx.transaction_id.slice(0, 8).toUpperCase()}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-left text-xs whitespace-nowrap">
                    <StatusBadge
                      meta={TRANSACTION_TYPE_META[tx.transaction_type]}
                      fallback={tx.transaction_type}
                    />
                  </td>
                  <td className="px-3 py-3 text-left text-xs text-body whitespace-nowrap">
                    {PAYMENT_METHOD_LABELS[tx.payment_method] || tx.payment_method}
                  </td>
                  <td className="px-3 py-3 text-left text-xs font-mono text-subtle whitespace-nowrap">
                    {tx.agreement_id
                      ? `HĐ #${tx.agreement_id.slice(0, 8).toUpperCase()}`
                      : tx.debt_id
                        ? `Nợ #${tx.debt_id.slice(0, 8).toUpperCase()}`
                        : '--'}
                  </td>
                  <td
                    className={`px-3 py-3 text-xs text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                      tx.transaction_type === 'REFUND' ? 'text-danger' : 'text-ink'
                    }`}
                  >
                    {tx.transaction_type === 'REFUND' ? '-' : '+'}
                    {Number(tx.amount).toLocaleString('vi-VN')}&nbsp;đ
                  </td>
                  <td className="px-3 py-3 text-xs text-center whitespace-nowrap">
                    <StatusBadge
                      meta={TRANSACTION_STATUS_META[tx.status]}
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
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
