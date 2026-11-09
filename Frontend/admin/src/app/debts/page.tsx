'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  RefreshCw,
  Search,
  CheckCircle,
  Clock,
  Check,
} from 'lucide-react';
import { fetchDebts, fetchDebtSummary } from '@/services/debt.service';
import { adminApiClient } from '@/services/api-client';
import type { ReceivableDebt } from '@shared/types';

export default function DebtsAdminPage() {
  const [debts, setDebts] = useState<ReceivableDebt[]>([]);
  const [summary, setSummary] = useState<{ total_unpaid_amount: number; count: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'UNPAID' | 'PAID'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [debtList, debtSummary] = await Promise.all([
        fetchDebts(undefined, statusFilter === 'ALL' ? undefined : statusFilter),
        fetchDebtSummary(),
      ]);

      setDebts(debtList || []);
      setSummary(debtSummary);
    } catch (err: any) {
      console.warn('Lỗi tải danh sách công nợ:', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [statusFilter]);

  const handleSettleDebt = async (debtId: string) => {
    if (!confirm('Xác nhận khách hàng đã hoàn tất thanh toán khoản nợ vi phạm này?')) return;

    try {
      await adminApiClient(`/debts/${debtId}/pay`, {
        method: 'POST',
      });
      setActionSuccess('Đã gạch nợ thành công! Khách hàng đã được tự động mở khóa quyền thuê xe.');
      setTimeout(() => setActionSuccess(null), 4000);
      loadData();
    } catch (err: any) {
      alert(err.message || 'Lỗi khi thanh toán công nợ');
    }
  };

  const filteredDebts = debts.filter((d) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    const matchCust = d.customer_id?.toLowerCase().includes(q);
    const matchDesc = d.description?.toLowerCase().includes(q);
    const matchAg = d.agreement_id?.toLowerCase().includes(q);
    return matchCust || matchDesc || matchAg;
  });

  return (
    <div className="space-y-6 font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-medium text-ink tracking-tight">
            Quản lý công nợ bồi thường & Phạt vi phạm
          </h1>
          <p className="text-sm text-muted mt-0.5">
            Dữ liệu trực tiếp: theo dõi bồi thường hư hại, phụ kiện mất mát, tự động mở khóa khách hàng khi tất toán
          </p>
        </div>

        <button
          onClick={loadData}
          disabled={loading}
          className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
          <span>Làm mới</span>
        </button>
      </div>

      {/* Success Banner */}
      {actionSuccess && (
        <div className="p-3 rounded-sm bg-success-bg border border-success-border text-success text-sm flex items-center gap-2">
          <CheckCircle className="w-4 h-4" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-canvas border border-hairline rounded-md p-5 flex flex-col justify-between h-28">
          <span className="text-xs font-medium text-muted">Tổng nợ tồn đọng chưa thu</span>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-medium text-danger tabular-nums font-mono">
              {Number(summary?.total_unpaid_amount ?? 0).toLocaleString('vi-VN')} đ
            </span>
          </div>
          <span className="text-xs text-subtle">
            Các khách hàng có khoản nợ này đang bị hạn chế thuê xe (`is_restricted = true`)
          </span>
        </div>

        <div className="bg-canvas border border-hairline rounded-md p-5 flex flex-col justify-between h-28">
          <span className="text-xs font-medium text-muted">Số lượt vi phạm chờ xử lý</span>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-medium text-ink tabular-nums">
              {summary?.count ?? 0}
            </span>
            <span className="text-xs text-subtle">bản ghi nợ</span>
          </div>
          <span className="text-xs text-subtle">Bao gồm đền bù vỡ yếm, mất mũ bảo hiểm, trễ hạn</span>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <button
            onClick={() => setStatusFilter('ALL')}
            className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors ${
              statusFilter === 'ALL' ? 'bg-ink text-white' : 'text-muted hover:text-ink hover:bg-surface-soft'
            }`}
          >
            Tất cả
          </button>
          <button
            onClick={() => setStatusFilter('UNPAID')}
            className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors ${
              statusFilter === 'UNPAID' ? 'bg-ink text-white' : 'text-muted hover:text-ink hover:bg-surface-soft'
            }`}
          >
            Chưa thu (UNPAID)
          </button>
          <button
            onClick={() => setStatusFilter('PAID')}
            className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors ${
              statusFilter === 'PAID' ? 'bg-ink text-white' : 'text-muted hover:text-ink hover:bg-surface-soft'
            }`}
          >
            Đã thanh toán (PAID)
          </button>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-subtle absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo mô tả, mã đơn..."
            className="w-full h-9 pl-9 pr-3 text-xs bg-canvas border border-hairline rounded-sm text-ink placeholder:text-subtle focus:border-info-border"
          />
        </div>
      </div>

      {/* Debts Table */}
      <div className="bg-canvas border border-hairline rounded-md overflow-hidden shadow-subtle">
        <table className="w-full text-left text-sm">
          <thead className="bg-surface-soft border-b border-hairline text-xs font-medium text-muted">
            <tr>
              <th className="px-4 py-3">Khách hàng / Mã</th>
              <th className="px-4 py-3">Hợp đồng</th>
              <th className="px-4 py-3">Loại vi phạm & Mô tả</th>
              <th className="px-4 py-3 text-right">Số tiền nợ</th>
              <th className="px-4 py-3">Trạng thái</th>
              <th className="px-4 py-3 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-12 text-center text-xs text-subtle">
                  <RefreshCw className="w-5 h-5 text-muted animate-spin mx-auto mb-2" />
                  <span>Đang tải danh sách công nợ từ Backend...</span>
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
                  <td className="px-4 py-3 text-xs font-medium text-ink">
                    ID: {d.customer_id.slice(0, 8)}
                  </td>
                  <td className="px-4 py-3 font-mono text-link text-xs">
                    {d.agreement_id ? `#${d.agreement_id.slice(0, 8).toUpperCase()}` : '--'}
                  </td>
                  <td className="px-4 py-3 text-xs text-body">
                    <span className="font-medium text-ink block">{d.debt_type}</span>
                    <span className="text-[11px] text-subtle">{d.description || 'Chưa có mô tả chi tiết'}</span>
                  </td>
                  <td className="px-4 py-3 text-xs text-right font-mono tabular-nums font-medium text-danger">
                    {Number(d.amount).toLocaleString('vi-VN')} đ
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {d.status === 'UNPAID' ? (
                      <span className="px-2 py-0.5 rounded-sm text-xs font-medium bg-danger-bg text-danger border border-danger-border">
                        Chưa thu
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-sm text-xs font-medium bg-success-bg text-success border border-success-border">
                        Đã thanh toán
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-right">
                    {d.status === 'UNPAID' ? (
                      <button
                        onClick={() => handleSettleDebt(d.debt_id)}
                        className="px-2.5 py-1 bg-primary hover:bg-primary-active text-on-primary rounded-sm text-xs font-medium transition-colors"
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
  );
}
