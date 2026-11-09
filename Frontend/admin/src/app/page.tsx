'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Plus,
  ArrowUpRight,
  Clock,
  ShieldCheck,
  CheckCircle2,
  RefreshCw,
  AlertCircle,
  Wifi,
  WifiOff,
  Building2,
} from 'lucide-react';
import { fetchDashboardSummary } from '@/services/report.service';
import { fetchBranches, fetchBranchCapacity } from '@/services/branch.service';
import { fetchRentalAgreements } from '@/services/rental.service';
import type {
  DashboardSummaryResponse,
  Branch,
  BranchCapacityResponse,
  RentalAgreement,
} from '@shared/types';

/**
 * ============================================================================
 * ADMIN DASHBOARD (CONNECTED TO NESTJS BACKEND API PORT 5000)
 * ============================================================================
 * Design System: DESIGN.md
 * - Fetches real KPI from GET /api/v1/reports/dashboard
 * - Fetches real branches and capacities from GET /api/v1/branches
 * - Fetches active agreements from GET /api/v1/rental-agreements
 * ============================================================================
 */
export default function AdminDashboardPage() {
  const [loading, setLoading] = useState(true);
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Real data states from Backend
  const [summary, setSummary] = useState<DashboardSummaryResponse | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [capacity, setCapacity] = useState<BranchCapacityResponse | null>(null);
  const [activeAgreements, setActiveAgreements] = useState<RentalAgreement[]>([]);

  const loadData = async () => {
    setLoading(true);
    setErrorMessage(null);

    try {
      // 1. Fetch dashboard KPI summary
      const summaryData = await fetchDashboardSummary();
      setSummary(summaryData);
      setBackendOnline(true);

      // 2. Fetch branches list
      const branchList = await fetchBranches();
      setBranches(branchList);

      // 3. Fetch capacity for the first active branch if available
      if (branchList.length > 0) {
        const primaryBranch = branchList[0];
        const cap = await fetchBranchCapacity(primaryBranch.branch_id);
        setCapacity(cap);
      }

      // 4. Fetch confirmed/active agreements
      const agreements = await fetchRentalAgreements();
      setActiveAgreements(agreements || []);
    } catch (err: any) {
      console.warn('Backend connection state:', err.message);
      setBackendOnline(false);
      setErrorMessage(err.message || 'Không thể kết nối đến máy chủ Backend.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Compute pending pickup count
  const pendingPickupCount = activeAgreements.filter(
    (a) => a.status === 'CONFIRMED',
  ).length;

  return (
    <div className="space-y-8 font-sans">
      {/* -------------------------------------------------------------------------
          PAGE HEADER & BACKEND STATUS
         ------------------------------------------------------------------------- */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-hairline">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-medium text-ink tracking-tight">
              Bảng điều khiển trung tâm
            </h1>
            {/* Live Backend Connection Indicator */}
            {backendOnline ? (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-xs text-xs font-medium bg-success-bg text-success border border-success-border">
                <Wifi className="w-3 h-3 text-success" />
                <span>Backend Port 5000: Trực tuyến</span>
              </span>
            ) : backendOnline === false ? (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-xs text-xs font-medium bg-warning-bg text-warning border border-warning-border">
                <WifiOff className="w-3 h-3 text-warning" />
                <span>Backend: Ngoại tuyến</span>
              </span>
            ) : null}
          </div>
          <p className="text-sm text-muted mt-1">
            Dữ liệu đồng bộ trực tiếp từ cơ sở dữ liệu Supabase qua RESTful API
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2.5">
          <button
            onClick={loadData}
            disabled={loading}
            className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5 transition-colors duration-150 disabled:opacity-60"
            title="Tải lại dữ liệu từ Backend"
          >
            <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
            <span>Đồng bộ</span>
          </button>

          <Link
            href="/rentals"
            className="h-10 px-4 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5 transition-colors duration-150"
          >
            <span>Tra cứu đơn</span>
          </Link>

          <Link
            href="/operations/checkout"
            className="h-10 px-4 rounded-md bg-primary hover:bg-primary-active text-on-primary text-sm font-medium inline-flex items-center gap-1.5 transition-colors duration-150 shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Tạo hợp đồng mới</span>
          </Link>
        </div>
      </div>

      {/* Backend Offline Notice if needed */}
      {backendOnline === false && (
        <div className="p-4 rounded-md bg-warning-bg border border-warning-border text-warning text-sm flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-warning" />
            <div>
              <span className="font-medium block">Chưa phát hiện máy chủ Backend chạy tại cổng 5000</span>
              <span className="text-xs text-warning/90 block mt-0.5">
                Bạn có thể khởi động Backend qua lệnh: <code className="font-mono bg-white/50 px-1 py-0.5 rounded">npm run dev:backend</code>
              </span>
            </div>
          </div>
          <button
            onClick={loadData}
            className="text-xs px-3 py-1.5 bg-canvas border border-warning-border rounded-sm text-ink hover:bg-surface-soft font-medium shrink-0"
          >
            Thử kết nối lại
          </button>
        </div>
      )}

      {/* -------------------------------------------------------------------------
          SECTION 1: CHỈ SỐ VẬN HÀNH THỜI GIAN THỰC (REAL KPI FROM BACKEND)
         ------------------------------------------------------------------------- */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-medium text-ink">
            Chỉ số vận hành thời gian thực
          </h2>
          <span className="text-xs text-subtle font-normal">
            Cập nhật từ GET /api/v1/reports/dashboard
          </span>
        </div>

        {/* Live KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Card 1: Tổng số xe */}
          <div className="bg-canvas border border-hairline rounded-md p-5 flex flex-col justify-between h-32">
            <span className="text-xs font-medium text-muted">Tổng số xe tại trạm</span>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-medium text-ink tabular-nums">
                {loading ? '--' : summary?.total_vehicles ?? 0}
              </span>
              <span className="text-xs text-subtle">xe vật lý</span>
            </div>
            <div className="text-xs text-subtle flex items-center gap-1.5 pt-2 border-t border-hairline/60">
              <span className="w-2 h-2 rounded-full bg-success inline-block" />
              <span>
                {loading ? 'Đang tải...' : `${summary?.rented_vehicles ?? 0} xe đang cho thuê`}
              </span>
            </div>
          </div>

          {/* Card 2: Tỷ lệ khai thác */}
          <div className="bg-canvas border border-hairline rounded-md p-5 flex flex-col justify-between h-32">
            <span className="text-xs font-medium text-muted">Tỷ lệ khai thác đội xe</span>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-medium text-ink tabular-nums">
                {loading ? '--%' : `${summary?.utilization_rate ?? 0}%`}
              </span>
              <span className="text-xs text-subtle">Mục tiêu: &ge; 65%</span>
            </div>
            <div className="text-xs text-subtle flex items-center gap-1.5 pt-2 border-t border-hairline/60">
              <span
                className={`w-2 h-2 rounded-full inline-block ${
                  (summary?.utilization_rate ?? 0) >= 65 ? 'bg-success' : 'bg-warning'
                }`}
              />
              <span>
                {(summary?.utilization_rate ?? 0) >= 65 ? 'Đạt chỉ tiêu khai thác' : 'Cần kích cầu'}
              </span>
            </div>
          </div>

          {/* Card 3: Hợp đồng đang hoạt động */}
          <div className="bg-canvas border border-hairline rounded-md p-5 flex flex-col justify-between h-32">
            <span className="text-xs font-medium text-muted">Hợp đồng đang hoạt động</span>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-medium text-ink tabular-nums">
                {loading ? '--' : summary?.active_agreements ?? 0}
              </span>
              <span className="text-xs text-subtle">hợp đồng</span>
            </div>
            <div className="text-xs text-subtle flex items-center gap-1.5 pt-2 border-t border-hairline/60">
              <span className="w-2 h-2 rounded-full bg-attention inline-block" />
              <span>
                {loading ? 'Đang tải...' : `${pendingPickupCount} đơn chờ khách nhận`}
              </span>
            </div>
          </div>

          {/* Card 4: Chi nhánh kết nối */}
          <div className="bg-canvas border border-hairline rounded-md p-5 flex flex-col justify-between h-32">
            <span className="text-xs font-medium text-muted">Chi nhánh hoạt động</span>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-medium text-ink tabular-nums">
                {loading ? '--' : branches.length}
              </span>
              <span className="text-xs text-subtle">trạm toàn quốc</span>
            </div>
            <div className="text-xs text-subtle flex items-center gap-1.5 pt-2 border-t border-hairline/60">
              <span className="w-2 h-2 rounded-full bg-info inline-block" />
              <span className="truncate">
                {branches.length > 0 ? branches[0].branch_name : 'Chưa có chi nhánh'}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* -------------------------------------------------------------------------
          SECTION 2: ĐƠN CẦN XỬ LÝ GẤP TRONG CA (REAL CONFIRMED AGREEMENTS)
         ------------------------------------------------------------------------- */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-medium text-ink">
            Đơn cần xử lý gấp trong ca
          </h2>
          <Link
            href="/rentals"
            className="text-xs text-link hover:text-link-active transition-colors font-medium flex items-center gap-1"
          >
            <span>Xem toàn bộ danh sách hợp đồng ({activeAgreements.length})</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {activeAgreements.length === 0 ? (
          <div className="bg-canvas border border-hairline rounded-md p-10 text-center">
            <div className="w-10 h-10 rounded-full bg-surface-soft border border-hairline text-subtle flex items-center justify-center mx-auto mb-3">
              <CheckCircle2 className="w-5 h-5 text-muted" />
            </div>
            <h3 className="text-sm font-medium text-ink">
              Ca trực hiện tại đã sẵn sàng
            </h3>
            <p className="text-xs text-muted max-w-sm mx-auto mt-1">
              Chưa phát hiện hợp đồng cần xử lý gấp. Bạn có thể tra cứu đơn hoặc thực hiện giao nhận xe.
            </p>
            <div className="mt-5 flex justify-center gap-3">
              <Link
                href="/operations/checkout"
                className="text-xs font-medium px-3 py-2 rounded-sm bg-surface-soft hover:bg-surface-strong border border-hairline text-ink transition-colors"
              >
                Quy trình bàn giao xe (Check-out)
              </Link>
              <Link
                href="/operations/checkin"
                className="text-xs font-medium px-3 py-2 rounded-sm bg-surface-soft hover:bg-surface-strong border border-hairline text-ink transition-colors"
              >
                Quy trình tiếp nhận xe (Check-in)
              </Link>
            </div>
          </div>
        ) : (
          <div className="bg-canvas border border-hairline rounded-md overflow-hidden">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface-soft border-b border-hairline text-xs font-medium text-muted">
                <tr>
                  <th className="px-4 py-2.5">Mã đơn</th>
                  <th className="px-4 py-2.5">Thời gian nhận</th>
                  <th className="px-4 py-2.5">Khách hàng</th>
                  <th className="px-4 py-2.5">Tiền cọc</th>
                  <th className="px-4 py-2.5">Trạng thái</th>
                  <th className="px-4 py-2.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {activeAgreements.slice(0, 5).map((ag) => (
                  <tr key={ag.agreement_id} className="hover:bg-surface-soft/60 transition-colors">
                    <td className="px-4 py-3 font-mono text-link font-medium text-xs">
                      #{ag.agreement_id.slice(0, 8).toUpperCase()}
                    </td>
                    <td className="px-4 py-3 text-xs text-body">
                      {new Date(ag.expected_pickup_at).toLocaleString('vi-VN', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="px-4 py-3 text-xs text-ink font-medium">
                      {ag.customer?.full_name || ag.customer_id.slice(0, 8)}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono text-ink tabular-nums">
                      {Number(ag.deposit_amount).toLocaleString('vi-VN')} đ
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className="px-2 py-0.5 rounded-sm text-xs font-medium bg-success-bg text-success border border-success-border">
                        {ag.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-right">
                      <Link
                        href={`/rentals`}
                        className="text-xs font-medium text-link hover:text-link-active"
                      >
                        Chi tiết &rarr;
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* -------------------------------------------------------------------------
          SECTION 3: SỨC CHỨA BÃI XE & ĐIỀU PHỐI (LIVE CAPACITY MONITOR)
         ------------------------------------------------------------------------- */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-medium text-ink">
            Sức chứa bãi xe & Lệnh điều chuyển
          </h2>
          <span className="text-xs text-subtle font-normal">
            Ngưỡng cảnh báo: 85% sức chứa tối đa
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Capacity monitoring */}
          <div className="bg-canvas border border-hairline rounded-md p-5 space-y-3">
            <div className="flex justify-between items-center text-xs">
              <span className="font-medium text-ink">
                {branches.length > 0 ? branches[0].branch_name : 'Chi nhánh trực thuộc'}
              </span>
              <span className="text-subtle font-mono tabular-nums">
                {capacity
                  ? `${capacity.currentCount} / ${capacity.maxCapacity} xe (${Math.round((capacity.currentCount / Math.max(1, capacity.maxCapacity)) * 100)}%)`
                  : branches.length > 0
                  ? `0 / ${branches[0]?.max_capacity ?? 0} xe (0%)`
                  : '0 xe'}
              </span>
            </div>

            {/* Capacity Bar */}
            <div className="w-full h-2 rounded-full bg-surface-strong overflow-hidden">
              <div
                className="h-full bg-success-border rounded-full transition-all duration-300"
                style={{
                  width: capacity && capacity.maxCapacity > 0
                    ? `${Math.min(100, Math.round((capacity.currentCount / Math.max(1, capacity.maxCapacity)) * 100))}%`
                    : '0%',
                }}
              />
            </div>
            <p className="text-xs text-subtle">
              {branches.length === 0
                ? 'Chưa có dữ liệu chi nhánh trong cơ sở dữ liệu Supabase.'
                : capacity && capacity.remainingSlots > 0
                ? `Còn trống ${capacity.remainingSlots} chỗ đỗ xe tại bãi, đủ điều kiện tiếp nhận trả xe.`
                : 'Bãi xe hoạt động bình thường.'}
            </p>
          </div>

          {/* Inter-branch transfers slot */}
          <div className="bg-canvas border border-hairline rounded-md p-5 flex items-center justify-between">
            <div className="space-y-1">
              <span className="text-xs font-medium text-muted block">Lệnh điều chuyển liên trạm</span>
              <span className="text-sm font-medium text-ink block">
                Cân bằng đội xe giữa các chi nhánh
              </span>
              <span className="text-xs text-subtle block">
                Tự động kiểm tra sức chứa trạm đích trước khi xuất bến
              </span>
            </div>
            <Link
              href="/transfers"
              className="text-xs px-3 py-2 rounded-sm bg-surface-soft hover:bg-surface-strong border border-hairline text-ink font-medium shrink-0 ml-4 transition-colors"
            >
              Xem lệnh điều chuyển
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
