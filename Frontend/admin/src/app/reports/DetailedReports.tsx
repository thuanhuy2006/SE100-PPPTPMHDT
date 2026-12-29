'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  fetchFinanceReport,
  fetchOperationsReport,
  type ReportFilters,
} from '@/services/report.service';
import { fetchBranches } from '@/services/branch.service';
import { getAdminUser, getLockedBranchId } from '@/services/api-client';
import type { Branch, FinanceReportResponse, OperationsReportResponse } from '@shared/types';
import { useLiveRefresh } from '@/lib/realtime';

/**
 * [FE-ADMIN-09] Tab Vận hành & Tài chính của trang Báo cáo, lọc theo ngày và chi nhánh.
 */

const METHOD_LABEL: Record<string, string> = {
  CASH: 'Tiền mặt',
  BANK_TRANSFER: 'Chuyển khoản',
  VNPAY: 'VNPAY',
};

const money = (n: number | null | undefined) => `${Number(n || 0).toLocaleString('vi-VN')} đ`;

function firstDayOfMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: string }) {
  return (
    <div className="bg-canvas border border-hairline rounded-md p-4 shadow-subtle space-y-1">
      <span className="text-xs font-medium text-muted block">{label}</span>
      <span className={`text-lg font-semibold font-mono tabular-nums block ${tone || 'text-ink'}`}>
        {value}
      </span>
      {hint && <span className="text-[11px] text-subtle block">{hint}</span>}
    </div>
  );
}

export default function DetailedReports({ tab }: { tab: 'operations' | 'finance' }) {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [lockedBranchId, setLockedBranchId] = useState<string | null>(null);
  const [filters, setFilters] = useState<ReportFilters>({
    startDate: firstDayOfMonth(),
    endDate: today(),
  });
  const [ops, setOps] = useState<OperationsReportResponse | null>(null);
  const [fin, setFin] = useState<FinanceReportResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const locked = getAdminUser()?.role === 'ADMIN' ? null : getLockedBranchId();
    setLockedBranchId(locked);
    if (locked) setFilters((prev) => ({ ...prev, branchId: locked }));
    fetchBranches()
      .then((list) => setBranches(list || []))
      .catch(() => setBranches([]));
  }, []);

  /** Lần tải mới nhất; kết quả của lần tải cũ hơn (vd. bộ lọc trước) bị bỏ. */
  const latestLoad = useRef(0);
  const load = useCallback(async (silent = false) => {
    if (filters.startDate && filters.endDate && filters.startDate > filters.endDate) {
      setErrorMsg('Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.');
      return;
    }
    const current = ++latestLoad.current;
    if (!silent) {
      setLoading(true);
      setErrorMsg(null);
    }
    try {
      if (tab === 'operations') {
        const report = await fetchOperationsReport(filters);
        if (current === latestLoad.current) setOps(report);
      } else {
        const report = await fetchFinanceReport(filters);
        if (current === latestLoad.current) setFin(report);
      }
    } catch (err: unknown) {
      if (!silent && current === latestLoad.current) {
        setErrorMsg(err instanceof Error ? err.message : 'Không tải được báo cáo.');
      }
    } finally {
      if (current === latestLoad.current) setLoading(false);
    }
  }, [tab, filters]);

  useEffect(() => {
    load();
  }, [load]);

  useLiveRefresh(['rentals', 'payments', 'debts', 'incidents', 'vehicles'], () => load(true));

  return (
    <div className="space-y-5">
      {/* Bộ lọc */}
      <div className="bg-canvas border border-hairline rounded-md p-4 shadow-subtle flex flex-wrap items-end gap-3">
        <label className="space-y-1">
          <span className="text-xs font-medium text-muted block">Từ ngày</span>
          <input
            type="date"
            value={filters.startDate || ''}
            onChange={(e) => setFilters((prev) => ({ ...prev, startDate: e.target.value || undefined }))}
            className="h-9 px-3 border border-hairline rounded-sm text-xs text-ink bg-canvas"
          />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-medium text-muted block">Đến ngày</span>
          <input
            type="date"
            value={filters.endDate || ''}
            onChange={(e) => setFilters((prev) => ({ ...prev, endDate: e.target.value || undefined }))}
            className="h-9 px-3 border border-hairline rounded-sm text-xs text-ink bg-canvas"
          />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-medium text-muted block">Chi nhánh</span>
          <select
            value={filters.branchId || ''}
            disabled={!!lockedBranchId}
            onChange={(e) => setFilters((prev) => ({ ...prev, branchId: e.target.value || undefined }))}
            className="h-9 px-3 border border-hairline rounded-sm text-xs text-ink bg-canvas disabled:opacity-60"
          >
            {!lockedBranchId && <option value="">Tất cả chi nhánh</option>}
            {branches.map((b) => (
              <option key={b.branch_id} value={b.branch_id}>
                {b.branch_name}
              </option>
            ))}
          </select>
        </label>
        <button
          onClick={() => load()}
          disabled={loading}
          className="h-9 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-xs font-medium inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-muted ${loading ? 'animate-spin' : ''}`} />
          Tải lại
        </button>
      </div>

      {errorMsg && (
        <div className="p-3 bg-danger-bg border border-danger-border text-danger text-xs rounded-sm">
          {errorMsg}
        </div>
      )}

      {tab === 'operations' && ops && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Stat
              label="Chuyến điều chuyển"
              value={`${ops.transfer_summary.total_trips}`}
              hint={`${ops.transfer_summary.completed_trips} chuyến đã hoàn tất`}
            />
            <Stat
              label="Xe đã điều chuyển"
              value={`${ops.transfer_summary.total_vehicles_transferred} xe`}
            />
            <Stat
              label="Chi phí bảo dưỡng gara ngoài"
              value={money(ops.maintenance_summary.total_maintenance_cost)}
              hint={`${ops.maintenance_summary.completed_records_count} phiếu đã nghiệm thu`}
              tone="text-danger"
            />
            <Stat
              label="Xe đang ở gara"
              value={`${ops.maintenance_summary.in_progress_records_count} phiếu`}
            />
          </div>

          <div className="bg-canvas border border-hairline rounded-md p-5 shadow-subtle space-y-3">
            <h3 className="text-sm font-medium text-ink">Số xe thực tế so với sức chứa từng trạm</h3>
            {ops.branch_occupancy.length === 0 ? (
              <p className="text-xs text-subtle">Chưa có dữ liệu chi nhánh.</p>
            ) : (
              <div className="space-y-3">
                {ops.branch_occupancy.map((b) => {
                  const rate = Math.min(100, Number(b.occupancy_rate) || 0);
                  const tone = rate >= 85 ? 'bg-danger' : rate >= 70 ? 'bg-warning' : 'bg-success';
                  return (
                    <div key={b.branch_id} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-medium text-ink">{b.branch_name}</span>
                        <span className="font-mono text-muted">
                          {b.actual_vehicles}/{b.max_capacity} xe trong bãi · {b.rented_vehicles} đang cho thuê ·{' '}
                          <strong className={rate >= 85 ? 'text-danger' : 'text-ink'}>{b.occupancy_rate}%</strong>
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-surface-strong overflow-hidden">
                        <div className={`h-2 ${tone}`} style={{ width: `${rate}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="bg-canvas border border-hairline rounded-md p-5 shadow-subtle space-y-3">
            <h3 className="text-sm font-medium text-ink">Khai thác theo dòng xe (Online và tại quầy)</h3>
            <div className="border border-hairline rounded-sm overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-surface-soft text-muted">
                  <tr>
                    <th className="px-3 py-2 text-left">Dòng xe</th>
                    <th className="px-3 py-2 text-right">Lượt thuê</th>
                    <th className="px-3 py-2 text-right">Online</th>
                    <th className="px-3 py-2 text-right">Tại quầy</th>
                    <th className="px-3 py-2 text-right">Tổng ngày thuê</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {ops.model_utilization.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-4 text-center text-subtle">
                        Không có lượt thuê trong khoảng thời gian này.
                      </td>
                    </tr>
                  ) : (
                    ops.model_utilization.map((m) => (
                      <tr key={m.model_id}>
                        <td className="px-3 py-2 text-ink">
                          {m.model_name} {m.brand && <span className="text-subtle">· {m.brand}</span>}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">{m.total_rentals}</td>
                        <td className="px-3 py-2 text-right font-mono">{m.online_rentals}</td>
                        <td className="px-3 py-2 text-right font-mono">{m.walk_in_rentals}</td>
                        <td className="px-3 py-2 text-right font-mono">{m.total_rental_days}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'finance' && fin && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Stat label="Doanh thu thuê thuần" value={money(fin.revenue.net_rental_revenue)} hint={`Gộp ${money(fin.revenue.gross_rental_revenue)}`} />
            <Stat label="Giá trị khuyến mãi" value={money(fin.revenue.total_discount_amount)} tone="text-warning" />
            <Stat label="Doanh thu phụ thu" value={money(fin.revenue.surcharge_revenue)} />
            <Stat label="Tổng doanh thu thuần" value={money(fin.revenue.total_net_revenue)} tone="text-success" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-canvas border border-hairline rounded-md p-5 shadow-subtle space-y-2 text-xs">
              <h3 className="text-sm font-medium text-ink">Tiền cọc giữ chỗ chưa cấn trừ</h3>
              <div className="flex justify-between">
                <span className="text-muted">Hợp đồng đã cọc, chưa nhận xe</span>
                <span className="font-mono text-ink">{fin.unapplied_deposits.confirmed_agreements_count}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Tổng tiền cọc đang giữ</span>
                <span className="font-mono text-ink">{money(fin.unapplied_deposits.total_deposit_amount)}</span>
              </div>
            </div>

            <div className="bg-canvas border border-hairline rounded-md p-5 shadow-subtle space-y-2 text-xs">
              <h3 className="text-sm font-medium text-ink">Công nợ phải thu</h3>
              <table className="w-full">
                <thead className="text-muted">
                  <tr>
                    <th className="text-left font-medium py-1">Loại</th>
                    <th className="text-right font-medium py-1">Chưa thu</th>
                    <th className="text-right font-medium py-1">Đã thu</th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  <tr>
                    <td className="font-sans text-ink py-1">Phạt nguội</td>
                    <td className="text-right text-danger">{money(fin.debts.traffic_fine_unpaid)}</td>
                    <td className="text-right">{money(fin.debts.traffic_fine_paid)}</td>
                  </tr>
                  <tr>
                    <td className="font-sans text-ink py-1">Phụ thu, đền bù, khác</td>
                    <td className="text-right text-danger">{money(fin.debts.other_debts_unpaid)}</td>
                    <td className="text-right">{money(fin.debts.other_debts_paid)}</td>
                  </tr>
                  <tr className="border-t border-hairline font-semibold">
                    <td className="font-sans text-ink py-1">Tổng</td>
                    <td className="text-right text-danger">{money(fin.debts.unpaid_total)}</td>
                    <td className="text-right">{money(fin.debts.paid_total)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-canvas border border-hairline rounded-md p-5 shadow-subtle space-y-3">
            <div className="flex flex-wrap justify-between gap-2">
              <h3 className="text-sm font-medium text-ink">Đối soát quỹ theo phương thức (đã trừ hoàn tiền và giao dịch đảo)</h3>
              <span className="text-xs text-muted">
                Thực thu: <strong className="font-mono text-success">{money(fin.cashflow.net_collected)}</strong>
              </span>
            </div>
            <div className="border border-hairline rounded-sm overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-surface-soft text-muted">
                  <tr>
                    <th className="px-3 py-2 text-left">Phương thức</th>
                    <th className="px-3 py-2 text-right">Tiền vào</th>
                    <th className="px-3 py-2 text-right">Hoàn tiền</th>
                    <th className="px-3 py-2 text-right">Giao dịch đảo</th>
                    <th className="px-3 py-2 text-right">Thực thu</th>
                    <th className="px-3 py-2 text-right">Số giao dịch</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline font-mono">
                  {fin.cashflow.by_method.map((m) => (
                    <tr key={m.payment_method}>
                      <td className="px-3 py-2 font-sans text-ink">{METHOD_LABEL[m.payment_method] || m.payment_method}</td>
                      <td className="px-3 py-2 text-right">{money(m.gross_inflow)}</td>
                      <td className="px-3 py-2 text-right">{money(m.refund_amount)}</td>
                      <td className="px-3 py-2 text-right">{money(m.reversal_amount)}</td>
                      <td className="px-3 py-2 text-right font-semibold">{money(m.net_amount)}</td>
                      <td className="px-3 py-2 text-right">{m.transaction_count}</td>
                    </tr>
                  ))}
                  <tr className="bg-surface-soft font-semibold">
                    <td className="px-3 py-2 font-sans text-ink">Tổng</td>
                    <td className="px-3 py-2 text-right">{money(fin.cashflow.gross_inflow)}</td>
                    <td className="px-3 py-2 text-right">{money(fin.cashflow.total_refunds)}</td>
                    <td className="px-3 py-2 text-right">{money(fin.cashflow.total_reversals)}</td>
                    <td className="px-3 py-2 text-right">{money(fin.cashflow.net_collected)}</td>
                    <td className="px-3 py-2 text-right">
                      {fin.cashflow.by_method.reduce((s, m) => s + m.transaction_count, 0)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
