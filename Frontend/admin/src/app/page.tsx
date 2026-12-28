'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Plus,
  ArrowUpRight,
  CheckCircle2,
  RefreshCw,
  Building2,
  Bike,
  TrendingUp,
  FileText,
  RotateCcw,
} from 'lucide-react';
import { fetchDashboardSummary, fetchSchedulerAlerts } from '@/services/report.service';
import { fetchBranches, fetchBranchCapacity } from '@/services/branch.service';
import { fetchRentalAgreements } from '@/services/rental.service';
import { getAdminUser, getLockedBranchId } from '@/services/api-client';
import { IS_DEMO_MODE, resetDemoDb } from '@/services/demo-store';
import { AGREEMENT_STATUS_META, DEBT_TYPE_META, StatusBadge } from '@/lib/labels';
import { AlertBanner } from '@/components/AlertBanner';
import ConfirmModal from '@/components/ConfirmModal';
import { useToast } from '@/components/ToastProvider';
import type {
  DashboardSummaryResponse,
  Branch,
  BranchCapacityResponse,
  ReceivableDebt,
  RentalAgreement,
  SchedulerAlertsSummary,
  Vehicle,
} from '@shared/types';

const DAY_MS = 86_400_000;
const ALERT_ROWS_SHOWN = 4;
/** Mốc backend dùng khi xe chưa khai báo maintenance_interval_km */
const DEFAULT_MAINTENANCE_KM = 2000;

interface AlertCard {
  title: string;
  href: string;
  rows: { key: string; title: string; detail: string; urgent: boolean; href?: string }[];
}

const formatDay = (day: string) => new Date(`${day.slice(0, 10)}T00:00:00`).toLocaleDateString('vi-VN');

function describeLateness(expectedReturnAt: string): string {
  const hours = Math.floor((Date.now() - new Date(expectedReturnAt).getTime()) / 3_600_000);
  if (hours < 1) return 'Trễ dưới 1 giờ';
  return hours < 24 ? `Trễ ${hours} giờ` : `Trễ ${Math.floor(hours / 24)} ngày`;
}

/** [FE-ADMIN-18] Xếp các cảnh báo gấp nhất lên đầu mỗi nhóm */
function buildAlertCards(
  alerts: SchedulerAlertsSummary,
  branches: Branch[],
  agreements: RentalAgreement[],
): AlertCard[] {
  const branchName = (id: string) => branches.find((b) => b.branch_id === id)?.branch_name || 'Chưa rõ trạm';
  const customerName = (agreementId?: string | null) =>
    agreements.find((a) => a.agreement_id === agreementId)?.customer?.full_name;
  const todayMs = Date.parse(new Date().toLocaleDateString('en-CA'));

  const insurance = (alerts.insuranceExpiring as (Vehicle & { insurance_expiry_date: string })[])
    .map((v) => ({
      v,
      daysLeft: Math.round((Date.parse(v.insurance_expiry_date.slice(0, 10)) - todayMs) / DAY_MS),
    }))
    .sort((a, b) => a.daysLeft - b.daysLeft);

  const maintenance = (alerts.maintenanceDue as Vehicle[])
    .map((v) => ({
      v,
      overKm:
        Number(v.odometer) -
        (Number(v.last_maintenance_odo) || 0) -
        (Number(v.maintenance_interval_km) || DEFAULT_MAINTENANCE_KM),
    }))
    .sort((a, b) => b.overKm - a.overKm);

  const overdue = [...(alerts.overdueAgreements as RentalAgreement[])].sort((a, b) =>
    a.expected_return_at.localeCompare(b.expected_return_at),
  );
  const debts = [...(alerts.overdueDebts as (ReceivableDebt & { due_date: string })[])].sort((a, b) =>
    a.due_date.localeCompare(b.due_date),
  );

  return [
    {
      title: 'Quá hạn trả xe',
      href: '/rentals',
      rows: overdue.map((ag) => ({
        key: ag.agreement_id,
        title: customerName(ag.agreement_id) || `#${ag.agreement_id.slice(0, 8).toUpperCase()}`,
        detail: `${describeLateness(ag.expected_return_at)} · trả tại ${branchName(ag.return_branch_id)}`,
        urgent: true,
        href: `/rentals?q=${ag.agreement_id}`,
      })),
    },
    {
      title: 'Công nợ quá hạn',
      href: '/debts',
      rows: debts.map((d) => ({
        key: d.debt_id,
        title: `${Number(d.amount).toLocaleString('vi-VN')} đ · ${DEBT_TYPE_META[d.debt_type]?.label || d.debt_type}`,
        detail: `${customerName(d.agreement_id) || 'Khách hàng'} · hạn trả ${formatDay(d.due_date)}`,
        urgent: true,
      })),
    },
    {
      title: 'Bảo hiểm xe',
      href: '/fleet/vehicles',
      rows: insurance.map(({ v, daysLeft }) => ({
        key: v.vehicle_id,
        title: v.license_plate,
        detail: `${
          daysLeft < 0
            ? `Đã hết hạn ${formatDay(v.insurance_expiry_date)}`
            : daysLeft === 0
              ? 'Hết hạn hôm nay'
              : `Còn ${daysLeft} ngày`
        } · ${branchName(v.current_branch_id)}`,
        urgent: daysLeft < 0,
      })),
    },
    {
      title: 'Đến hạn bảo dưỡng',
      href: '/fleet/vehicles',
      rows: maintenance.map(({ v, overKm }) => ({
        key: v.vehicle_id,
        title: v.license_plate,
        detail: `${overKm > 0 ? `Quá mốc ${overKm.toLocaleString('vi-VN')} km` : 'Vừa đến mốc'} · ${branchName(v.current_branch_id)}`,
        urgent: false,
      })),
    },
  ];
}

export default function AdminDashboardPage() {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  const [summary, setSummary] = useState<DashboardSummaryResponse | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  /** capacity = null: không tải được sức chứa của trạm đó */
  const [capacities, setCapacities] = useState<
    { branch: Branch; capacity: BranchCapacityResponse | null }[]
  >([]);
  const [activeAgreements, setActiveAgreements] = useState<RentalAgreement[]>([]);
  const [alerts, setAlerts] = useState<SchedulerAlertsSummary | null>(null);
  const [alertsError, setAlertsError] = useState<string | null>(null);
  const [canSeeAlerts, setCanSeeAlerts] = useState(false);

  const loadAlerts = async () => {
    // Backend không cho STAFF xem; chế độ demo không có tác vụ định kỳ nên không có cảnh báo
    const allowed = !IS_DEMO_MODE && ['ADMIN', 'MANAGER'].includes(getAdminUser()?.role);
    setCanSeeAlerts(allowed);
    if (!allowed) return;
    try {
      setAlerts(await fetchSchedulerAlerts());
      setAlertsError(null);
    } catch (err: any) {
      setAlerts(null);
      setAlertsError(err.message || 'Lỗi không xác định');
    }
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [summaryData, branchList, agreements] = await Promise.all([
        fetchDashboardSummary(),
        fetchBranches(),
        fetchRentalAgreements(),
      ]);
      setSummary(summaryData);
      setBranches(branchList || []);
      setActiveAgreements(agreements || []);
      setLoadError(null);

      // ADMIN xem mọi chi nhánh; quản lý, nhân viên chỉ xem chi nhánh mình
      const lockedId = getLockedBranchId();
      const visible = (branchList || []).filter((b) => !lockedId || b.branch_id === lockedId);
      const results = await Promise.allSettled(visible.map((b) => fetchBranchCapacity(b.branch_id)));
      setCapacities(
        results.map((res, i) => ({
          branch: visible[i],
          capacity: res.status === 'fulfilled' ? res.value : null,
        })),
      );
    } catch (err: any) {
      setLoadError(err.message || 'Lỗi không xác định');
    } finally {
      setLoading(false);
    }
  };

  const refresh = () => {
    loadData();
    loadAlerts();
  };

  useEffect(() => {
    refresh();
  }, []);

  const alertCards = alerts ? buildAlertCards(alerts, branches, activeAgreements) : [];

  const pendingPickupCount = activeAgreements.filter((a) => a.status === 'CONFIRMED').length;
  const activeCount = activeAgreements.filter((a) =>
    ['PENDING_DEPOSIT', 'CONFIRMED', 'CHECKED_OUT', 'INCIDENT_PROCESSING'].includes(a.status),
  ).length;

  return (
    <div className="space-y-8 font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-semibold text-ink tracking-tight">
            Bảng điều khiển trung tâm
          </h1>
          <p className="text-sm text-muted mt-1">
            Tổng quan đội xe, hiệu suất khai thác và các hợp đồng cần xử lý trong ca trực
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {IS_DEMO_MODE && (
            <button
              onClick={() => setResetConfirmOpen(true)}
              className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-muted hover:text-ink text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset dữ liệu Demo</span>
            </button>
          )}
          <button
            onClick={refresh}
            disabled={loading}
            className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
            <span>Đồng bộ</span>
          </button>
          <Link
            href="/operations/checkout"
            className="h-10 px-4 rounded-md bg-primary hover:bg-primary-active text-on-primary text-sm font-medium inline-flex items-center gap-1.5 transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Bàn giao xe (Check-out)</span>
          </Link>
        </div>
      </div>

      {loadError && (
        <AlertBanner variant="danger" title="Không tải được số liệu tổng quan">
          {loadError}
        </AlertBanner>
      )}

      {/* KPI Section */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-ink">Chỉ số vận hành thời gian thực</h2>
          <Link href="/reports" className="text-xs text-link hover:underline font-medium inline-flex items-center gap-1">
            <span>Xem biểu đồ thống kê</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-canvas border border-hairline border-t-2 border-t-info-border rounded-md p-5 shadow-subtle flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted">Tổng đội xe toàn chuỗi</span>
              <div className="w-8 h-8 rounded-md bg-info-bg text-info flex items-center justify-center">
                <Bike className="w-4 h-4" />
              </div>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-semibold text-ink tabular-nums">
                {loading ? '--' : summary?.total_vehicles ?? 0}
              </span>
              <span className="text-xs text-subtle">xe vật lý</span>
            </div>
            <div className="text-xs text-subtle flex items-center gap-1.5 pt-2 border-t border-hairline/60">
              <span className="w-2 h-2 rounded-full bg-info-border" />
              <span>{summary?.rented_vehicles ?? 0} xe đang lưu hành trên đường</span>
            </div>
          </div>

          <div className="bg-canvas border border-hairline border-t-2 border-t-success-border rounded-md p-5 shadow-subtle flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted">Tỷ lệ khai thác đội xe</span>
              <div className="w-8 h-8 rounded-md bg-success-bg text-success flex items-center justify-center">
                <TrendingUp className="w-4 h-4" />
              </div>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-semibold text-success tabular-nums">
                {loading ? '--%' : `${summary?.utilization_rate ?? 0}%`}
              </span>
              <span className="text-xs text-subtle">Mục tiêu &ge; 65%</span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-surface-strong overflow-hidden">
              <div
                className="h-full bg-success-border rounded-full transition-all"
                style={{ width: `${Math.min(100, summary?.utilization_rate ?? 0)}%` }}
              />
            </div>
          </div>

          <div className="bg-canvas border border-hairline border-t-2 border-t-warning-border rounded-md p-5 shadow-subtle flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted">Hợp đồng đang hoạt động</span>
              <div className="w-8 h-8 rounded-md bg-warning-bg text-warning flex items-center justify-center">
                <FileText className="w-4 h-4" />
              </div>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-semibold text-ink tabular-nums">
                {loading ? '--' : activeCount}
              </span>
              <span className="text-xs text-subtle">hợp đồng</span>
            </div>
            <div className="text-xs text-subtle flex items-center gap-1.5 pt-2 border-t border-hairline/60">
              <span className="w-2 h-2 rounded-full bg-warning-border" />
              <span>{pendingPickupCount} đơn đã cọc chờ khách nhận</span>
            </div>
          </div>

          <div className="bg-canvas border border-hairline border-t-2 border-t-primary rounded-md p-5 shadow-subtle flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted">Điểm trạm Đà Lạt</span>
              <div className="w-8 h-8 rounded-md bg-surface-soft text-ink border border-hairline flex items-center justify-center">
                <Building2 className="w-4 h-4" />
              </div>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-semibold text-ink tabular-nums">
                {loading ? '--' : branches.length}
              </span>
              <span className="text-xs text-subtle">trạm hoạt động</span>
            </div>
            <div className="text-xs text-subtle truncate pt-2 border-t border-hairline/60">
              {branches[0]?.branch_name || 'Chưa có chi nhánh'}
            </div>
          </div>
        </div>
      </section>

      {/* Cảnh báo tự động (FE-ADMIN-18) */}
      {canSeeAlerts && (
        <section className="space-y-3.5">
          <h2 className="text-base font-semibold text-ink">Cảnh báo cần xử lý</h2>
          {alertsError ? (
            <AlertBanner variant="danger" title="Không tải được cảnh báo">
              {alertsError}
            </AlertBanner>
          ) : !alerts ? (
            <p className="text-xs text-subtle">Đang tải cảnh báo...</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {alertCards.map((card) => (
                <div
                  key={card.title}
                  className="bg-canvas border border-hairline rounded-md p-5 shadow-subtle flex flex-col gap-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-ink">{card.title}</span>
                    <span
                      className={`px-2 py-0.5 rounded-sm border text-xs font-medium tabular-nums ${
                        card.rows.length === 0
                          ? 'bg-success-bg text-success border-success-border'
                          : card.rows.some((r) => r.urgent)
                            ? 'bg-danger-bg text-danger border-danger-border'
                            : 'bg-warning-bg text-warning border-warning-border'
                      }`}
                    >
                      {card.rows.length}
                    </span>
                  </div>
                  {card.rows.length === 0 ? (
                    <p className="text-xs text-subtle">Không có mục nào.</p>
                  ) : (
                    <ul className="space-y-2 text-xs">
                      {card.rows.slice(0, ALERT_ROWS_SHOWN).map((row) => (
                        <li key={row.key}>
                          <Link href={row.href || card.href} className="block font-medium text-ink hover:underline">
                            {row.title}
                          </Link>
                          <span className={`block mt-0.5 ${row.urgent ? 'text-danger' : 'text-muted'}`}>
                            {row.detail}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {card.rows.length > ALERT_ROWS_SHOWN && (
                    <Link href={card.href} className="mt-auto text-xs text-link hover:underline font-medium">
                      Còn {card.rows.length - ALERT_ROWS_SHOWN} mục khác
                    </Link>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Active Agreements Table */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-ink">Hợp đồng gần đây trong ca</h2>
          <Link
            href="/rentals"
            className="text-xs text-link hover:text-link-active font-medium inline-flex items-center gap-1"
          >
            <span>Xem toàn bộ ({activeAgreements.length})</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {activeAgreements.length === 0 ? (
          <div className="bg-canvas border border-hairline rounded-md p-10 text-center">
            <CheckCircle2 className="w-6 h-6 text-muted mx-auto mb-2" />
            <h3 className="text-sm font-medium text-ink">Chưa có hợp đồng cần xử lý</h3>
          </div>
        ) : (
          <div className="bg-canvas border border-hairline rounded-md overflow-hidden shadow-subtle">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-surface-soft border-b border-hairline text-xs font-medium text-muted">
                  <tr>
                    <th className="px-4 py-3 text-left whitespace-nowrap">Mã đơn</th>
                    <th className="px-4 py-3 text-left whitespace-nowrap">Thời gian nhận</th>
                    <th className="px-4 py-3 text-left whitespace-nowrap">Khách hàng</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Tiền cọc (30%)</th>
                    <th className="px-4 py-3 text-center whitespace-nowrap">Trạng thái</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {activeAgreements.slice(0, 5).map((ag) => (
                    <tr key={ag.agreement_id} className="hover:bg-surface-soft/60 transition-colors">
                      <td className="px-4 py-3 text-left whitespace-nowrap">
                        <span className="inline-block font-mono text-link font-semibold text-xs bg-info-bg/60 border border-info-border/40 px-1.5 py-0.5 rounded-xs">
                          #{ag.agreement_id.slice(0, 8).toUpperCase()}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-left text-xs text-body font-mono tabular-nums whitespace-nowrap">
                        {new Date(ag.expected_pickup_at).toLocaleString('vi-VN', {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="px-4 py-3 text-left text-xs text-ink font-medium whitespace-nowrap">
                        {ag.customer?.full_name || ag.customer_id.slice(0, 8)}
                      </td>
                      <td className="px-4 py-3 text-xs font-mono font-semibold text-ink tabular-nums text-right whitespace-nowrap">
                        {Number(ag.deposit_amount).toLocaleString('vi-VN')}&nbsp;đ
                      </td>
                      <td className="px-4 py-3 text-xs text-center whitespace-nowrap">
                        <StatusBadge meta={AGREEMENT_STATUS_META[ag.status]} fallback={ag.status} />
                      </td>
                      <td className="px-4 py-3 text-xs text-right whitespace-nowrap">
                        <Link
                          href="/rentals"
                          className="px-2.5 py-1 rounded-sm bg-info-bg text-info border border-info-border hover:bg-info-bg/80 text-xs font-medium inline-block transition-colors"
                        >
                          Xử lý &rarr;
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Capacity & Transfers */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-canvas border border-hairline rounded-md p-5 space-y-5 shadow-subtle">
          <h2 className="text-sm font-semibold text-ink">Sức chứa bãi xe</h2>
          {capacities.length === 0 && (
            <p className="text-xs text-subtle">{loading ? 'Đang tải sức chứa...' : 'Chưa có dữ liệu sức chứa.'}</p>
          )}
          {capacities.map(({ branch, capacity }) => {
            const threshold = Number(branch.target_capacity_rate) || 85;
            const rate = capacity
              ? Math.round((capacity.currentCount / Math.max(1, capacity.maxCapacity)) * 100)
              : 0;
            return (
              <div key={branch.branch_id} className="space-y-2">
                <div className="flex justify-between items-center gap-3 text-xs">
                  <span className="font-medium text-ink">{branch.branch_name}</span>
                  {capacity && (
                    <span className="text-subtle font-mono tabular-nums shrink-0">
                      {capacity.currentCount} / {capacity.maxCapacity} xe ({rate}%)
                    </span>
                  )}
                </div>
                {capacity ? (
                  <>
                    <div className="w-full h-2.5 rounded-full bg-surface-strong overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          rate >= 100 ? 'bg-danger' : rate >= threshold ? 'bg-warning-border' : 'bg-success-border'
                        }`}
                        style={{ width: `${Math.min(100, rate)}%` }}
                      />
                    </div>
                    <p className="text-xs text-subtle">
                      Còn trống {capacity.remainingSlots} chỗ đỗ
                      {capacity.incomingCount ? `, đã trừ ${capacity.incomingCount} xe đang tới` : ''} (ngưỡng cảnh báo {threshold}%).
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-danger">Không tải được sức chứa của trạm này.</p>
                )}
              </div>
            );
          })}
        </div>

        <div className="bg-canvas border border-hairline rounded-md p-5 flex items-center justify-between shadow-subtle">
          <div className="space-y-1">
            <span className="text-xs font-medium text-muted block">Điều phối & Giám sát GPS</span>
            <span className="text-sm font-semibold text-ink block">
              Cân bằng xe tải giữa 3 trạm Đà Lạt
            </span>
            <span className="text-xs text-subtle block">
              Kiểm soát sức chứa bãi đỗ & định vị 4G theo thời gian thực
            </span>
          </div>
          <div className="flex gap-2 shrink-0 ml-4">
            <Link
              href="/fleet/gps"
              className="text-xs px-3 py-2 rounded-sm bg-info-bg hover:bg-info-bg/80 border border-info-border text-info font-medium"
            >
              Bản đồ GPS
            </Link>
            <Link
              href="/transfers"
              className="text-xs px-3 py-2 rounded-sm bg-surface-soft hover:bg-surface-strong border border-hairline text-ink font-medium"
            >
              Điều chuyển
            </Link>
          </div>
        </div>
      </section>

      <ConfirmModal
        open={resetConfirmOpen}
        variant="warning"
        title="Khôi phục dữ liệu Demo ban đầu?"
        description="Toàn bộ các thay đổi bạn vừa thao tác (hợp đồng mới, Check-out, Check-in, công nợ, điều chuyển) sẽ được đặt lại về dữ liệu mẫu ban đầu của 3 trạm Đà Lạt."
        confirmLabel="Khôi phục ngay"
        onCancel={() => setResetConfirmOpen(false)}
        onConfirm={() => {
          resetDemoDb();
          setResetConfirmOpen(false);
          refresh();
          toast.success('Đã khôi phục dữ liệu mẫu Đà Lạt', 'Toàn bộ hợp đồng, xe và công nợ đã trở về trạng thái ban đầu.');
        }}
      />
    </div>
  );
}
