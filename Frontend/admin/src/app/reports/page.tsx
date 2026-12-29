'use client';

import React, { useEffect, useState } from 'react';
import {
  RefreshCw,
  DollarSign,
  Bike,
  TrendingUp,
  AlertCircle,
  BarChart3,
  PieChart,
} from 'lucide-react';
import {
  fetchDashboardSummary,
  fetchRecentDailyRevenue,
  fetchRevenueByBranch,
} from '@/services/report.service';
import { fetchVehicles } from '@/services/fleet.service';
import { fetchDebtSummary } from '@/services/debt.service';
import { getAdminUser } from '@/services/api-client';
import DetailedReports from './DetailedReports';
import type {
  DashboardSummaryResponse,
  RevenueByBranchResponse,
  Vehicle,
} from '@shared/types';
import { useLiveRefresh } from '@/lib/realtime';

const BAR_COLORS = ['#2563eb', '#059669', '#d97706', '#7c3aed'];

interface ChartTip {
  key: string;
  x: number;
  y: number;
  title: string;
  value: string;
  note?: string;
}

/** Ô thông tin đi theo con trỏ khi rê chuột trên biểu đồ. */
function ChartTooltip({ tip }: { tip: ChartTip }) {
  const flip = tip.x > window.innerWidth - 240;
  return (
    <div
      role="tooltip"
      className="fixed !mt-0 z-[70] pointer-events-none rounded-md bg-ink text-white px-3 py-2 shadow-overlay max-w-[220px]"
      style={{
        left: flip ? tip.x - 14 : tip.x + 14,
        top: Math.max(80, tip.y - 12),
        transform: `translate(${flip ? '-100%' : '0'}, -100%)`,
      }}
    >
      <div className="text-[11px] text-white/75">{tip.title}</div>
      <div className="text-sm font-semibold font-mono tabular-nums">{tip.value}</div>
      {tip.note && <div className="text-[11px] text-white/75">{tip.note}</div>}
    </div>
  );
}

export default function ReportsAdminPage() {
  const [summary, setSummary] = useState<DashboardSummaryResponse | null>(null);
  const [revenues, setRevenues] = useState<RevenueByBranchResponse[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [unpaidDebt, setUnpaidDebt] = useState(0);
  const [dailyTrend, setDailyTrend] = useState<{ date: string; amount: number }[]>([]);
  const [trendError, setTrendError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // [FE-ADMIN-09] Tab Vận hành / Tài chính chỉ dành cho ADMIN, MANAGER (theo quyền API)
  const [tab, setTab] = useState<'overview' | 'operations' | 'finance'>('overview');
  const [canViewDetailed, setCanViewDetailed] = useState(false);
  const [tip, setTip] = useState<ChartTip | null>(null);

  const tipOn = (key: string, title: string, value: string, note?: string) => ({
    onMouseMove: (e: React.MouseEvent) => setTip({ key, x: e.clientX, y: e.clientY, title, value, note }),
    onMouseLeave: () => setTip(null),
  });

  useEffect(() => {
    const role = getAdminUser()?.role;
    setCanViewDetailed(role === 'ADMIN' || role === 'MANAGER');
  }, []);

  const loadData = async (silent = false) => {
    if (!silent) setLoading(true);
    // Tải riêng để biểu đồ này lỗi thì các số liệu khác vẫn hiện
    fetchRecentDailyRevenue()
      .then((rows) => {
        setDailyTrend(rows);
        setTrendError(null);
      })
      .catch((err: any) => {
        if (!silent) setTrendError(err.message || 'Lỗi không xác định');
      });
    try {
      const [sum, rev, vehList, debtSum] = await Promise.all([
        fetchDashboardSummary(),
        fetchRevenueByBranch(),
        fetchVehicles(),
        fetchDebtSummary(),
      ]);
      setSummary(sum);
      setRevenues(rev || []);
      setVehicles(vehList || []);
      setUnpaidDebt(debtSum?.total_unpaid_amount || 0);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useLiveRefresh(['rentals', 'payments', 'debts', 'vehicles', 'branches'], () => loadData(true));

  const totalRevenue = revenues.reduce((s, r) => s + r.total_revenue, 0);
  const maxBranchRev = Math.max(100000, ...revenues.map((r) => r.total_revenue));
  const maxTrend = Math.max(100000, ...dailyTrend.map((d) => d.amount));

  // Fleet status breakdown for Donut Chart
  const statusCounts = [
    {
      label: 'Sẵn sàng',
      count: vehicles.filter((v) => v.status === 'AVAILABLE').length,
      color: '#16a34a',
    },
    {
      label: 'Đang cho thuê',
      count: vehicles.filter((v) => v.status === 'RENTED').length,
      color: '#2563eb',
    },
    {
      label: 'Chờ vệ sinh',
      count: vehicles.filter((v) => v.status === 'CLEANING').length,
      color: '#ea580c',
    },
    {
      label: 'Bảo dưỡng',
      count: vehicles.filter((v) => v.status === 'MAINTENANCE').length,
      color: '#dc2626',
    },
    {
      label: 'Giữ chỗ / Chuyển',
      count: vehicles.filter((v) => ['RESERVED', 'IN_TRANSIT', 'LOST'].includes(v.status)).length,
      color: '#7c3aed',
    },
  ].filter((s) => s.count > 0);

  const totalVeh = Math.max(1, vehicles.length);
  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  let cumulativeOffset = 0;

  // Build SVG polyline points for 7-day trend (offset right of Y-axis labels to prevent overlap)
  const trendPoints = dailyTrend.map((d, i) => {
    const x = 66 + (i * 400) / (dailyTrend.length - 1);
    const y = 165 - (d.amount / maxTrend) * 130;
    return { x, y, amount: d.amount, day: d.date.slice(5).split('-').reverse().join('/') };
  });
  const polylineStr = trendPoints.map((p) => `${p.x},${p.y}`).join(' ');
  const areaStr = `66,165 ${polylineStr} 466,165`;

  return (
    <div className="space-y-6 font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-semibold text-ink tracking-tight">
            Báo cáo & Biểu đồ thống kê quản trị
          </h1>
          <p className="text-sm text-muted mt-0.5">
            Phân tích doanh thu theo trạm Đà Lạt, xu hướng 7 ngày và cơ cấu khai thác đội xe
          </p>
        </div>
        <button
          onClick={() => loadData()}
          disabled={loading}
          className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
          <span>Làm mới</span>
        </button>
      </div>

      {canViewDetailed && (
        <div className="flex gap-1 border-b border-hairline">
          {(
            [
              { key: 'overview', label: 'Tổng quan' },
              { key: 'operations', label: 'Vận hành' },
              { key: 'finance', label: 'Tài chính' },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`h-9 px-4 text-sm font-medium border-b-2 -mb-px ${
                tab === t.key
                  ? 'border-primary text-ink'
                  : 'border-transparent text-muted hover:text-ink'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {tab !== 'overview' && <DetailedReports tab={tab} />}

      {tab === 'overview' && (
      <>
      {/* Highlighted KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-canvas border border-hairline border-t-2 border-t-info-border rounded-md p-5 shadow-subtle space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted">Tổng doanh thu hợp đồng</span>
            <div className="w-8 h-8 rounded-md bg-info-bg text-info flex items-center justify-center">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-semibold font-mono text-ink tabular-nums">
            {totalRevenue.toLocaleString('vi-VN')}&nbsp;đ
          </div>
          <div className="text-[11px] text-subtle">Tổng tiền thuê các hợp đồng đã xác nhận</div>
        </div>

        <div className="bg-canvas border border-hairline border-t-2 border-t-success-border rounded-md p-5 shadow-subtle space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted">Tỷ lệ khai thác đội xe</span>
            <div className="w-8 h-8 rounded-md bg-success-bg text-success flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-semibold font-mono text-success tabular-nums">
            {summary?.utilization_rate ?? 0}%
          </div>
          <div className="text-[11px] text-subtle">
            {summary?.rented_vehicles ?? 0} / {summary?.total_vehicles ?? 0} xe đang cho thuê
          </div>
        </div>

        <div className="bg-canvas border border-hairline border-t-2 border-t-primary rounded-md p-5 shadow-subtle space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted">Hợp đồng đang hiệu lực</span>
            <div className="w-8 h-8 rounded-md bg-surface-soft text-ink border border-hairline flex items-center justify-center">
              <Bike className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-semibold font-mono text-ink tabular-nums">
            {summary?.active_agreements ?? 0} đơn
          </div>
          <div className="text-[11px] text-subtle">Bao gồm đơn đã cọc & đang chạy</div>
        </div>

        <div className="bg-canvas border border-hairline border-t-2 border-t-danger rounded-md p-5 shadow-subtle space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted">Công nợ chưa thu hồi</span>
            <div className="w-8 h-8 rounded-md bg-danger-bg text-danger flex items-center justify-center">
              <AlertCircle className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-semibold font-mono text-danger tabular-nums">
            {unpaidDebt.toLocaleString('vi-VN')}&nbsp;đ
          </div>
          <div className="text-[11px] text-subtle">Phạt nguội & bồi thường hư hại</div>
        </div>
      </div>

      {/* Charts Grid Row 1: Revenue Bar Chart + 7-Day Trend Area Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Vertical Bar Chart: Revenue by Branch */}
        <div className="bg-canvas border border-hairline rounded-md p-6 shadow-subtle space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-ink flex items-center gap-1.5">
                <BarChart3 className="w-4 h-4 text-info" />
                Biểu đồ doanh thu theo từng trạm
              </h2>
              <p className="text-xs text-subtle mt-0.5">So sánh tổng giá trị hợp đồng phát sinh (VNĐ)</p>
            </div>
          </div>

          <div className="w-full overflow-x-auto">
            <svg viewBox="0 0 480 220" className="w-full h-56">
              {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                const y = 175 - ratio * 135;
                return (
                  <g key={ratio}>
                    <line x1="40" y1={y} x2="465" y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
                    <text x="34" y={y + 3} textAnchor="end" fontSize="9" fill="#64748b">
                      {Math.round((maxBranchRev * ratio) / 1000)}k
                    </text>
                  </g>
                );
              })}

              {revenues.map((r, idx) => {
                const colWidth = 400 / Math.max(1, revenues.length);
                const barW = Math.min(64, colWidth * 0.52);
                const x = 55 + idx * colWidth + (colWidth - barW) / 2;
                const barH = Math.max(6, (r.total_revenue / maxBranchRev) * 135);
                const y = 175 - barH;
                const shortName = r.branch_name.replace('Trạm ', '').split(' - ')[0];
                return (
                  <g
                    key={r.branch_id}
                    {...tipOn(
                      `bar-${idx}`,
                      r.branch_name,
                      `${r.total_revenue.toLocaleString('vi-VN')} đ`,
                      `${totalRevenue > 0 ? Math.round((r.total_revenue / totalRevenue) * 100) : 0}% tổng doanh thu`,
                    )}
                  >
                    {/* Vùng bắt chuột cả cột, để cột thấp vẫn dễ rê trúng */}
                    <rect x={55 + idx * colWidth} y={25} width={colWidth} height={178} fill="transparent" />
                    <rect
                      x={x}
                      y={y}
                      width={barW}
                      height={barH}
                      rx="5"
                      fill={BAR_COLORS[idx % BAR_COLORS.length]}
                      opacity={tip?.key.startsWith('bar-') && tip.key !== `bar-${idx}` ? 0.45 : 1}
                    />
                    <text
                      x={x + barW / 2}
                      y={y - 6}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="600"
                      fill="#181d26"
                    >
                      {r.total_revenue.toLocaleString('vi-VN')}đ
                    </text>
                    <text
                      x={x + barW / 2}
                      y={196}
                      textAnchor="middle"
                      fontSize="10"
                      fill="#475569"
                    >
                      {shortName}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* Line / Area Chart: 7-day Revenue Trend */}
        <div className="bg-canvas border border-hairline rounded-md p-6 shadow-subtle space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-ink flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-success" />
              Xu hướng doanh thu 7 ngày gần nhất
            </h2>
            <p className="text-xs text-subtle mt-0.5">
              Giá trị đơn thuê tạo mỗi ngày, đã trừ khuyến mãi
            </p>
          </div>

          {trendError ? (
            <div className="h-56 flex items-center justify-center text-center text-xs text-danger">
              Không tải được doanh thu theo ngày: {trendError}
            </div>
          ) : (
            <div className="w-full overflow-x-auto">
              <svg viewBox="0 0 500 210" className="w-full h-56">
                <defs>
                  <linearGradient id="revArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#2563eb" stopOpacity="0.25" />
                    <stop offset="100%" stopColor="#2563eb" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                {[0, 0.5, 1].map((ratio) => {
                  const y = 165 - ratio * 130;
                  return (
                    <g key={ratio}>
                      <line x1="40" y1={y} x2="465" y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
                      <text x="34" y={y + 3} textAnchor="end" fontSize="9" fill="#64748b">
                        {(maxTrend * ratio / 1000000).toFixed(1)}M
                      </text>
                    </g>
                  );
                })}
                <polygon points={areaStr} fill="url(#revArea)" />
                <polyline
                  fill="none"
                  stroke="#2563eb"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={polylineStr}
                />
                {trendPoints.map((p) => (
                  <g
                    key={p.day}
                    {...tipOn(p.day, `Ngày ${p.day}`, `${p.amount.toLocaleString('vi-VN')} đ`)}
                  >
                    <rect x={p.x - 33} y={20} width={66} height={175} fill="transparent" />
                    {tip?.key === p.day && (
                      <line x1={p.x} y1={30} x2={p.x} y2={165} stroke="#2563eb" strokeDasharray="3 3" />
                    )}
                    <circle cx={p.x} cy={p.y} r={tip?.key === p.day ? 6 : 4} fill="#ffffff" stroke="#2563eb" strokeWidth="2.5" />
                    <text x={p.x} y={p.y - 9} textAnchor="middle" fontSize="9" fill="#334155" fontWeight="600">
                      {(p.amount / 1000000).toFixed(2)}M
                    </text>
                    <text x={p.x} y={188} textAnchor="middle" fontSize="10" fill="#64748b">
                      {p.day}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
          )}
        </div>
      </div>

      {/* Row 2: Fleet Donut Chart + Branch Revenue Breakdown Table */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="bg-canvas border border-hairline rounded-md p-6 shadow-subtle space-y-4">
          <h2 className="text-sm font-semibold text-ink flex items-center gap-1.5">
            <PieChart className="w-4 h-4 text-purple-600" />
            Cơ cấu trạng thái đội xe
          </h2>
          <div className="flex flex-wrap items-center justify-center gap-6">
            <svg viewBox="0 0 150 150" className="w-36 h-36 shrink-0 -rotate-90">
              {statusCounts.map((seg) => {
                const dash = (seg.count / totalVeh) * circumference;
                const el = (
                  <circle
                    key={seg.label}
                    cx="75"
                    cy="75"
                    r={radius}
                    fill="transparent"
                    stroke={seg.color}
                    strokeWidth="20"
                    strokeDasharray={`${dash} ${circumference - dash}`}
                    strokeDashoffset={-cumulativeOffset}
                    opacity={tip?.key.startsWith('seg-') && tip.key !== `seg-${seg.label}` ? 0.45 : 1}
                    {...tipOn(`seg-${seg.label}`, seg.label, `${seg.count} xe`, `${Math.round((seg.count / totalVeh) * 100)}% đội xe`)}
                  />
                );
                cumulativeOffset += dash;
                return el;
              })}
              <text
                x="75"
                y="75"
                textAnchor="middle"
                dominantBaseline="central"
                className="rotate-90 origin-center"
                fontSize="18"
                fontWeight="700"
                fill="#181d26"
              >
                {vehicles.length} xe
              </text>
            </svg>

            <div className="space-y-2 text-xs flex-1 min-w-[190px]">
              {statusCounts.map((s) => (
                <div key={s.label} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-body whitespace-nowrap">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: s.color }} />
                    {s.label}
                  </span>
                  <span className="font-mono font-semibold text-ink tabular-nums whitespace-nowrap">
                    {s.count} ({Math.round((s.count / totalVeh) * 100)}%)
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="lg:col-span-2 bg-canvas border border-hairline rounded-md p-6 shadow-subtle space-y-4">
          <h2 className="text-sm font-semibold text-ink">Chi tiết doanh thu theo chi nhánh</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-surface-soft border-b border-hairline text-muted font-medium">
                <tr>
                  <th className="px-4 py-2.5 text-left whitespace-nowrap">Chi nhánh / Điểm trạm</th>
                  <th className="px-4 py-2.5 text-right whitespace-nowrap">Doanh thu ghi nhận</th>
                  <th className="px-4 py-2.5 text-right whitespace-nowrap">Tỷ trọng</th>
                  <th className="px-4 py-2.5 text-right whitespace-nowrap">Tiền hoàn</th>
                  <th className="px-4 py-2.5 text-right whitespace-nowrap">Thực thu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {revenues.map((r, idx) => {
                  const share = totalRevenue > 0 ? Math.round((r.total_revenue / totalRevenue) * 100) : 0;
                  return (
                    <tr key={r.branch_id} className="hover:bg-surface-soft/60">
                      <td className="px-4 py-3 text-left font-medium text-ink flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: BAR_COLORS[idx % BAR_COLORS.length] }}
                        />
                        <span>{r.branch_name}</span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-ink whitespace-nowrap">
                        {r.total_revenue.toLocaleString('vi-VN')}&nbsp;đ
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-muted whitespace-nowrap">
                        {share}%
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-muted whitespace-nowrap">
                        {r.refund_amount.toLocaleString('vi-VN')}&nbsp;đ
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-ink whitespace-nowrap">
                        {r.collected_amount.toLocaleString('vi-VN')}&nbsp;đ
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      </>
      )}
      {tip && <ChartTooltip tip={tip} />}
    </div>
  );
}
