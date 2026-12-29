'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Truck,
  Plus,
  RefreshCw,
  Search,
  CheckCircle2,
  Clock,
  ArrowRight,
} from 'lucide-react';
import { fetchTransferOrders } from '@/services/transfer.service';
import { fetchBranches } from '@/services/branch.service';
import { AlertBanner } from '@/components/AlertBanner';
import { TRANSFER_STATUS_META, StatusBadge } from '@/lib/labels';
import type { TransferOrder, Branch } from '@shared/types';
import { useLiveRefresh } from '@/lib/realtime';

export default function TransfersListPage() {
  const [transfers, setTransfers] = useState<TransferOrder[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadData = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [orderList, branchList] = await Promise.all([
        fetchTransferOrders(),
        fetchBranches(),
      ]);

      setTransfers(orderList || []);
      setBranches(branchList || []);
      setLoadError(null);
    } catch (err: any) {
      if (!silent) setLoadError(err.message || 'Lỗi không xác định');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useLiveRefresh(['transfers'], () => loadData(true));

  const getBranchName = (branchId: string) => {
    const b = branches.find((item) => item.branch_id === branchId);
    return b ? b.branch_name.replace('Trạm ', '').split(' - ')[0] : branchId.slice(0, 8);
  };

  return (
    <div className="space-y-6 font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-medium text-ink tracking-tight">
            Lệnh điều chuyển xe giữa các chi nhánh
          </h1>
          <p className="text-sm text-muted mt-0.5">
            Theo dõi tiến độ vận chuyển xe để cân bằng cung cầu giữa các chi nhánh
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => loadData()}
            disabled={loading}
            className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
          <Link
            href="/transfers/create"
            className="h-10 px-4 rounded-md bg-primary hover:bg-primary-active text-on-primary text-sm font-medium inline-flex items-center gap-1.5 transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Tạo lệnh điều chuyển</span>
          </Link>
        </div>
      </div>

      {/* Table */}
      <div className="bg-canvas border border-hairline rounded-md overflow-hidden shadow-subtle">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-soft border-b border-hairline text-xs font-medium text-muted">
              <tr>
                <th className="px-3 py-3 text-left whitespace-nowrap">Mã lệnh</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">Hành trình</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">Xe tải &amp; Tài xế</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">SL xe</th>
                <th className="px-3 py-3 text-center whitespace-nowrap">Trạng thái</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-3 py-12 text-center text-xs text-subtle">
                    <RefreshCw className="w-5 h-5 text-muted animate-spin mx-auto mb-2" />
                    <span>Đang tải danh sách lệnh điều chuyển...</span>
                  </td>
                </tr>
              ) : loadError ? (
                <tr>
                  <td colSpan={6} className="p-4">
                    <AlertBanner
                      variant="danger"
                      title="Không tải được danh sách lệnh điều chuyển"
                      action={
                        <button
                          type="button"
                          onClick={() => loadData()}
                          className="h-8 px-3 rounded-sm border border-danger-border bg-canvas text-danger text-xs font-medium"
                        >
                          Thử lại
                        </button>
                      }
                    >
                      {loadError}
                    </AlertBanner>
                  </td>
                </tr>
              ) : transfers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-12 text-center text-xs text-subtle">
                    Chưa có lệnh điều chuyển nào đang chạy trong hệ thống.
                  </td>
                </tr>
              ) : (
                transfers.map((tr) => (
                  <tr key={tr.transfer_order_id} className="hover:bg-surface-soft/60 transition-colors">
                    <td className="px-3 py-3 text-left whitespace-nowrap">
                      <span className="inline-block font-mono text-link font-semibold text-xs bg-info-bg/60 border border-info-border/40 px-1.5 py-0.5 rounded-xs">
                        #{tr.transfer_order_id.slice(0, 8).toUpperCase()}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-left text-xs text-body whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-ink">{getBranchName(tr.from_branch_id)}</span>
                        <ArrowRight className="w-3.5 h-3.5 text-muted shrink-0" />
                        <span className="font-medium text-ink">{getBranchName(tr.to_branch_id)}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-left text-xs text-subtle whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        {tr.truck_license_plate ? (
                          <span className="font-mono font-medium text-ink bg-surface-soft border border-border-strong px-1.5 py-0.5 rounded-xs text-[11px]">
                            {tr.truck_license_plate}
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded-xs text-[11px] text-subtle bg-surface-soft border border-dashed border-hairline">
                            Chưa gán
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] mt-0.5">
                        <span className="text-body">{tr.driver_name || 'Đội vận chuyển nội bộ'}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-xs text-right font-mono tabular-nums font-semibold text-ink whitespace-nowrap">
                      {tr.items?.length || 0}&nbsp;xe
                    </td>
                    <td className="px-3 py-3 text-xs text-center whitespace-nowrap">
                      <StatusBadge meta={TRANSFER_STATUS_META[tr.status]} fallback={tr.status} />
                    </td>
                    <td className="px-3 py-3 text-xs text-right whitespace-nowrap">
                      <Link
                        href={`/transfers/${tr.transfer_order_id}`}
                        className="px-2.5 py-1 rounded-sm bg-info-bg text-info border border-info-border hover:bg-info-bg/80 text-xs font-medium inline-block transition-colors"
                      >
                        Chi tiết &rarr;
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
