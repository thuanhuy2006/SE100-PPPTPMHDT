'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  RefreshCw,
  Search,
  CheckCircle,
  Radar,
  DollarSign,
  ShieldAlert,
} from 'lucide-react';
import {
  fetchDebts,
  fetchDebtSummary,
  settleDebt,
  runAutoTrafficFineScan,
  type HydratedDebt,
} from '@/services/debt.service';
import { DEBT_TYPE_META, StatusBadge } from '@/lib/labels';
import ConfirmModal from '@/components/ConfirmModal';
import { useToast } from '@/components/ToastProvider';

export default function DebtsAdminPage() {
  const toast = useToast();
  const [debts, setDebts] = useState<HydratedDebt[]>([]);
  const [summary, setSummary] = useState<{ total_unpaid_amount: number; count: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'UNPAID' | 'PAID'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [scanningFines, setScanningFines] = useState(false);
  const [settleTarget, setSettleTarget] = useState<HydratedDebt | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [debtList, debtSummary] = await Promise.all([
        fetchDebts(undefined, statusFilter === 'ALL' ? undefined : statusFilter),
        fetchDebtSummary(),
      ]);
      setDebts(debtList || []);
      setSummary(debtSummary);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [statusFilter]);

  const handleAutoScanFines = async () => {
    setScanningFines(true);
    try {
      const res = await runAutoTrafficFineScan();
      setActionSuccess(res.summary);
      if (res.newViolations > 0) {
        toast.warning('Phát hiện vi phạm phạt nguội mới', res.summary);
      } else {
        toast.info('Hoàn tất quét dữ liệu CSGT', res.summary);
      }
      setTimeout(() => setActionSuccess(null), 6000);
      loadData();
    } finally {
      setScanningFines(false);
    }
  };

  const handleConfirmSettle = async () => {
    if (!settleTarget) return;
    const custName = settleTarget.customer?.full_name || '';
    const amount = Number(settleTarget.amount).toLocaleString('vi-VN');
    await settleDebt(settleTarget.debt_id);
    setSettleTarget(null);
    toast.success(
      'Đã gạch nợ thành công',
      `Đã thu ${amount} đ từ ${custName} và tự động mở khóa quyền thuê xe.`,
    );
    loadData();
  };

  const filteredDebts = debts.filter((d) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      d.customer_id?.toLowerCase().includes(q) ||
      d.customer?.full_name?.toLowerCase().includes(q) ||
      d.customer?.phone?.includes(q) ||
      d.description?.toLowerCase().includes(q) ||
      d.agreement_id?.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6 font-sans">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-semibold text-ink tracking-tight">
            Quản lý công nợ bồi thường & Phạt nguội
          </h1>
          <p className="text-sm text-muted mt-0.5">
            Theo dõi bồi thường hư hại, phụ kiện mất mát, phạt nguội CSGT tự động và mở khóa khách khi tất toán
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleAutoScanFines}
            disabled={scanningFines}
            className="h-10 px-3.5 rounded-md bg-primary hover:bg-primary-active text-on-primary text-xs font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
          >
            <Radar className={`w-4 h-4 ${scanningFines ? 'animate-spin' : ''}`} />
            <span>{scanningFines ? 'Đang quét CSGT...' : 'Quét phạt nguội tự động (CSGT)'}</span>
          </button>
          <button
            onClick={loadData}
            disabled={loading}
            className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {actionSuccess && (
        <div className="p-3 rounded-sm bg-success-bg border border-success-border text-success text-sm flex items-center gap-2">
          <CheckCircle className="w-4 h-4 shrink-0" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {/* Highlighted KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-canvas border border-hairline border-t-2 border-t-danger rounded-md p-5 shadow-subtle flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted">Tổng nợ tồn đọng chưa thu</span>
            <div className="w-8 h-8 rounded-md bg-danger-bg text-danger flex items-center justify-center">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <span className="text-3xl font-semibold text-danger tabular-nums font-mono">
            {Number(summary?.total_unpaid_amount ?? 0).toLocaleString('vi-VN')}&nbsp;đ
          </span>
          <span className="text-xs text-subtle">
            Tài khoản khách có nợ quá hạn sẽ tự động bị tạm khóa quyền đặt xe
          </span>
        </div>

        <div className="bg-canvas border border-hairline border-t-2 border-t-warning-border rounded-md p-5 shadow-subtle flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted">Số khoản công nợ chờ xử lý</span>
            <div className="w-8 h-8 rounded-md bg-warning-bg text-warning flex items-center justify-center">
              <ShieldAlert className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-semibold text-ink tabular-nums">
              {summary?.count ?? 0}
            </span>
            <span className="text-xs text-subtle">bản ghi chưa tất toán</span>
          </div>
          <span className="text-xs text-subtle">
            Bao gồm bồi thường hư hại, mất phụ kiện, trả trễ và phạt nguội CSGT
          </span>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          {(
            [
              { key: 'ALL', label: 'Tất cả' },
              { key: 'UNPAID', label: 'Chưa thu' },
              { key: 'PAID', label: 'Đã thanh toán' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              onClick={() => setStatusFilter(tab.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors ${
                statusFilter === tab.key
                  ? 'bg-ink text-white'
                  : 'text-muted hover:text-ink hover:bg-surface-soft'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-subtle absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo tên khách, SĐT, mô tả..."
            className="w-full h-9 pl-9 pr-3 text-xs bg-canvas border border-hairline rounded-sm text-ink placeholder:text-subtle focus:border-info-border"
          />
        </div>
      </div>

      {/* Debts Table */}
      <div className="bg-canvas border border-hairline rounded-md overflow-hidden shadow-subtle">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-soft border-b border-hairline text-xs font-medium text-muted">
              <tr>
                <th className="px-3 py-3 text-left whitespace-nowrap">Khách hàng</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">Hợp đồng</th>
                <th className="px-3 py-3 text-left">Loại vi phạm &amp; Mô tả</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Số tiền nợ</th>
                <th className="px-3 py-3 text-center whitespace-nowrap">Trạng thái</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-xs text-subtle">
                    <RefreshCw className="w-5 h-5 text-muted animate-spin mx-auto mb-2" />
                    <span>Đang tải danh sách công nợ...</span>
                  </td>
                </tr>
              ) : filteredDebts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-xs text-subtle">
                    Hiện không có khoản nợ nào trong danh mục này.
                  </td>
                </tr>
              ) : (
                filteredDebts.map((d) => (
                  <tr key={d.debt_id} className="hover:bg-surface-soft/60 transition-colors">
                    <td className="px-3 py-3 text-left text-xs whitespace-nowrap">
                      <div className="font-medium text-ink">
                        {d.customer?.full_name || `Khách #${d.customer_id.slice(0, 6)}`}
                      </div>
                      <div className="text-[11px] text-subtle font-mono tabular-nums mt-0.5">
                        {d.customer?.phone || '--'}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-left text-xs whitespace-nowrap">
                      {d.agreement_id ? (
                        <span className="inline-block font-mono text-link font-semibold text-xs bg-info-bg/60 border border-info-border/40 px-1.5 py-0.5 rounded-xs">
                          #{d.agreement_id.slice(0, 8).toUpperCase()}
                        </span>
                      ) : (
                        <span className="text-subtle">--</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-left text-xs text-body space-y-1">
                      <div>
                        <StatusBadge meta={DEBT_TYPE_META[d.debt_type]} fallback={d.debt_type} />
                      </div>
                      <div className="text-[11px] text-subtle leading-relaxed">
                        {d.description || 'Chưa có mô tả chi tiết'}
                      </div>
                    </td>
                    <td
                      className={`px-3 py-3 text-xs text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                        d.status === 'UNPAID' ? 'text-danger' : 'text-muted line-through'
                      }`}
                    >
                      {Number(d.amount).toLocaleString('vi-VN')}&nbsp;đ
                    </td>
                    <td className="px-3 py-3 text-xs text-center whitespace-nowrap">
                      {d.status === 'UNPAID' ? (
                        <StatusBadge
                          meta={{
                            label: 'Chưa thu',
                            className: 'bg-danger-bg text-danger border-danger-border',
                            dotClass: 'bg-danger',
                          }}
                        />
                      ) : (
                        <StatusBadge
                          meta={{
                            label: 'Đã tất toán',
                            className: 'bg-success-bg text-success border-success-border',
                            dotClass: 'bg-success-border',
                          }}
                        />
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs text-right whitespace-nowrap">
                      {d.status === 'UNPAID' ? (
                        <button
                          onClick={() => setSettleTarget(d)}
                          className="px-2.5 py-1.5 bg-primary hover:bg-primary-active text-on-primary rounded-sm text-xs font-medium transition-colors"
                        >
                          Thu nợ tại quầy
                        </button>
                      ) : (
                        <span className="text-subtle text-xs">Đã gạch nợ</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmModal
        open={!!settleTarget}
        variant="primary"
        title="Xác nhận thu nợ & Gạch nợ tại quầy?"
        description={
          settleTarget
            ? `Xác nhận đã thu đủ ${Number(settleTarget.amount).toLocaleString('vi-VN')} đ từ khách hàng ${settleTarget.customer?.full_name || ''}. Nếu không còn khoản nợ nào khác, tài khoản khách sẽ được tự động mở khóa.`
            : ''
        }
        confirmLabel="Xác nhận gạch nợ"
        onCancel={() => setSettleTarget(null)}
        onConfirm={handleConfirmSettle}
      />
    </div>
  );
}
