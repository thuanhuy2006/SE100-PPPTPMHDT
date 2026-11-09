'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Truck,
  ArrowRight,
  RefreshCw,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Bike,
} from 'lucide-react';
import { adminApiClient } from '@/services/api-client';
import { approveTransferOrder } from '@/services/transfer.service';
import type { TransferOrder } from '@shared/types';

export default function TransferDetailPage({ params }: { params: { id: string } }) {
  const [order, setOrder] = useState<TransferOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);

  const loadOrder = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await adminApiClient<TransferOrder>(`/transfer-orders/${params.id}`);
      setOrder(data);
    } catch (err: any) {
      setErrorMsg(err.message || 'Không thể tải thông tin lệnh điều chuyển.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrder();
  }, [params.id]);

  const handleApprove = async () => {
    if (!order) return;
    setProcessing(true);
    try {
      await approveTransferOrder(order.transfer_order_id);
      setActionSuccess('Lệnh điều chuyển đã được phê duyệt thành công!');
      setTimeout(() => setActionSuccess(null), 4000);
      loadOrder();
    } catch (err: any) {
      alert(err.message || 'Lỗi phê duyệt lệnh');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 font-sans">
      <Link href="/transfers" className="text-xs font-medium text-link hover:text-link-active inline-flex items-center gap-1">
        &larr; Quay lại danh sách điều chuyển
      </Link>

      {/* Action Success Alert */}
      {actionSuccess && (
        <div className="p-3 bg-success-bg border border-success-border text-success text-xs rounded-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {loading ? (
        <div className="p-12 text-center text-xs text-subtle bg-canvas border border-hairline rounded-md">
          <RefreshCw className="w-5 h-5 text-muted animate-spin mx-auto mb-2" />
          <span>Đang tải chi tiết lệnh điều chuyển từ Backend...</span>
        </div>
      ) : errorMsg || !order ? (
        <div className="p-8 text-center text-xs text-danger bg-danger-bg border border-danger-border rounded-md">
          {errorMsg || 'Không tìm thấy lệnh điều chuyển.'}
        </div>
      ) : (
        <div className="bg-canvas p-6 sm:p-8 rounded-md border border-hairline shadow-subtle space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-hairline">
            <div>
              <span className="text-xs font-mono text-subtle">Mã điều chuyển:</span>
              <h1 className="text-xl font-medium text-ink font-mono">
                #{order.transfer_order_id.slice(0, 8).toUpperCase()}
              </h1>
              <p className="text-xs text-subtle mt-0.5">
                Khởi tạo ngày: {new Date(order.created_at).toLocaleString('vi-VN')}
              </p>
            </div>
            <div>
              <span className="px-3 py-1 rounded-sm text-xs font-medium bg-info-bg text-info border border-info-border">
                {order.status}
              </span>
            </div>
          </div>

          {/* Journey Information */}
          <div className="p-4 bg-surface-soft border border-hairline rounded-sm space-y-3 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <span className="text-muted block text-[11px]">Trạm xuất phát:</span>
                <span className="font-medium text-ink text-sm">
                  {order.from_branch?.branch_name || order.from_branch_id.slice(0, 8)}
                </span>
              </div>
              <ArrowRight className="hidden sm:block w-4 h-4 text-subtle" />
              <div>
                <span className="text-muted block text-[11px]">Trạm đích tiếp nhận:</span>
                <span className="font-medium text-ink text-sm">
                  {order.to_branch?.branch_name || order.to_branch_id.slice(0, 8)}
                </span>
              </div>
            </div>

            <div className="pt-2 border-t border-hairline grid grid-cols-1 sm:grid-cols-3 gap-2 text-subtle">
              <div>Xe tải: <strong>{order.truck_license_plate || 'Chưa gán'}</strong></div>
              <div>Tài xế: <strong>{order.driver_name || 'Nội bộ'}</strong></div>
              <div>SĐT: <strong>{order.driver_phone || '--'}</strong></div>
            </div>
          </div>

          {/* Vehicle Items Table */}
          <div className="space-y-2">
            <h3 className="text-xs font-medium text-muted uppercase">
              Danh sách xe trong lệnh vận chuyển ({order.items?.length || 0} xe)
            </h3>

            <div className="border border-hairline rounded-sm overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-surface-soft border-b border-hairline text-muted">
                  <tr>
                    <th className="px-3 py-2">Biển số</th>
                    <th className="px-3 py-2">Dòng xe</th>
                    <th className="px-3 py-2 text-right">ODO xuất bến</th>
                    <th className="px-3 py-2 text-right">ODO nhập bến</th>
                    <th className="px-3 py-2">Trạng thái xe</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {order.items?.map((item) => (
                    <tr key={item.transfer_item_id} className="hover:bg-surface-soft/60">
                      <td className="px-3 py-2.5 font-mono font-medium text-ink">
                        {item.vehicle?.license_plate || item.vehicle_id.slice(0, 8)}
                      </td>
                      <td className="px-3 py-2.5 text-body">
                        {item.vehicle?.model?.model_name || 'Xe máy'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-subtle">
                        {item.odometer_at_dispatch ? `${Number(item.odometer_at_dispatch).toLocaleString('vi-VN')} km` : '--'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-subtle">
                        {item.odometer_at_receipt ? `${Number(item.odometer_at_receipt).toLocaleString('vi-VN')} km` : '--'}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="px-1.5 py-0.5 rounded-xs bg-surface-strong text-body text-[11px]">
                          {item.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Actions for Manager/Admin */}
          {order.status === 'PENDING' && (
            <div className="p-4 bg-surface-soft border border-hairline rounded-sm flex items-center justify-between">
              <div className="text-xs text-muted">
                Lệnh đang chờ Quản lý chi nhánh hoặc Admin phê duyệt sức chứa bãi xe.
              </div>
              <button
                onClick={handleApprove}
                disabled={processing}
                className="h-9 px-4 rounded-md bg-primary hover:bg-primary-active text-on-primary text-xs font-medium disabled:opacity-50 transition-colors"
              >
                {processing ? 'Đang duyệt...' : 'Phê duyệt lệnh'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
