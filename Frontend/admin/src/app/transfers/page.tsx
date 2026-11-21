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
import type { TransferOrder, Branch } from '@shared/types';

export default function TransfersListPage() {
  const [transfers, setTransfers] = useState<TransferOrder[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    setLoading(true);
    try {
      const [orderList, branchList] = await Promise.all([
        fetchTransferOrders(),
        fetchBranches(),
      ]);

      setTransfers(orderList || []);
      setBranches(branchList || []);
    } catch (err: any) {
      console.warn('Lỗi tải danh sách lệnh điều chuyển:', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const getBranchName = (branchId: string) => {
    const b = branches.find((item) => item.branch_id === branchId);
    return b ? b.branch_name : branchId.slice(0, 8);
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'PENDING':
        return (
          <span className="px-2 py-0.5 rounded-sm text-xs font-medium bg-warning-bg text-warning border border-warning-border">
            Chờ duyệt
          </span>
        );
      case 'APPROVED':
        return (
          <span className="px-2 py-0.5 rounded-sm text-xs font-medium bg-info-bg text-info border border-info-border">
            Đã duyệt (Chờ xuất bến)
          </span>
        );
      case 'IN_TRANSIT':
        return (
          <span className="px-2 py-0.5 rounded-sm text-xs font-medium bg-link-active text-on-dark font-medium">
            Đang vận chuyển
          </span>
        );
      case 'COMPLETED':
        return (
          <span className="px-2 py-0.5 rounded-sm text-xs font-medium bg-success-bg text-success border border-success-border">
            Đã hoàn thành
          </span>
        );
      case 'CANCELLED':
        return (
          <span className="px-2 py-0.5 rounded-sm text-xs font-medium bg-danger-bg text-danger border border-danger-border">
            Đã hủy
          </span>
        );
      default:
        return (
          <span className="px-2 py-0.5 rounded-sm text-xs font-medium bg-surface-strong text-muted">
            {status}
          </span>
        );
    }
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
            Dữ liệu trực tiếp: theo dõi tiến độ xe tải vận chuyển để cân bằng cung cầu các bãi xe
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={loadData}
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
        <table className="w-full text-left text-sm">
          <thead className="bg-surface-soft border-b border-hairline text-xs font-medium text-muted">
            <tr>
              <th className="px-4 py-3">Mã lệnh</th>
              <th className="px-4 py-3">Hành trình vận chuyển</th>
              <th className="px-4 py-3">Phương tiện & Tài xế</th>
              <th className="px-4 py-3">Số lượng xe</th>
              <th className="px-4 py-3">Trạng thái</th>
              <th className="px-4 py-3 text-right">Chi tiết</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-12 text-center text-xs text-subtle">
                  <RefreshCw className="w-5 h-5 text-muted animate-spin mx-auto mb-2" />
                  <span>Đang tải danh sách lệnh điều chuyển từ Backend...</span>
                </td>
              </tr>
            ) : transfers.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-12 text-center text-xs text-subtle">
                  Chưa có lệnh điều chuyển nào đang chạy trong hệ thống.
                </td>
              </tr>
            ) : (
              transfers.map((tr) => (
                <tr key={tr.transfer_order_id} className="hover:bg-surface-soft/60 transition-colors">
                  <td className="px-4 py-3 font-mono text-link font-medium text-xs">
                    #{tr.transfer_order_id.slice(0, 8).toUpperCase()}
                  </td>
                  <td className="px-4 py-3 text-xs text-body">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-ink">{getBranchName(tr.from_branch_id)}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-muted" />
                      <span className="font-medium text-ink">{getBranchName(tr.to_branch_id)}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-subtle">
                    <div>Xe tải: {tr.truck_license_plate || 'Chưa gán'}</div>
                    <div className="text-[11px]">Tài xế: {tr.driver_name || 'Đội vận chuyển nội bộ'}</div>
                  </td>
                  <td className="px-4 py-3 text-xs font-mono font-medium text-ink">
                    {tr.items?.length || 0} xe
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {getStatusBadge(tr.status)}
                  </td>
                  <td className="px-4 py-3 text-xs text-right">
                    <Link
                      href={`/transfers/${tr.transfer_order_id}`}
                      className="text-xs font-medium text-link hover:text-link-active"
                    >
                      Xử lý lệnh &rarr;
                    </Link>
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
