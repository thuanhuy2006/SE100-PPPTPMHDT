'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  FileText,
  Search,
  Filter,
  RefreshCw,
  Plus,
  Bike,
  CheckCircle,
  AlertCircle,
  X,
  ExternalLink,
} from 'lucide-react';
import {
  fetchRentalAgreements,
  assignVehicleToAgreement,
} from '@/services/rental.service';
import { fetchVehicles } from '@/services/fleet.service';
import type {
  RentalAgreement,
  AgreementStatus,
  Vehicle,
} from '@shared/types';

const STATUS_TABS: { label: string; value?: AgreementStatus }[] = [
  { label: 'Tất cả đơn' },
  { label: 'Chờ cọc (15p)', value: 'PENDING_DEPOSIT' },
  { label: 'Đã cọc (Chờ giao)', value: 'CONFIRMED' },
  { label: 'Đang thuê', value: 'CHECKED_OUT' },
  { label: 'Hoàn thành', value: 'COMPLETED' },
  { label: 'Đã hủy', value: 'CANCELLED' },
];

export default function RentalsAdminPage() {
  const [agreements, setAgreements] = useState<RentalAgreement[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<AgreementStatus | undefined>(undefined);
  const [searchQuery, setSearchQuery] = useState('');

  // Assign vehicle modal state
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [selectedAgreement, setSelectedAgreement] = useState<RentalAgreement | null>(null);
  const [availableVehicles, setAvailableVehicles] = useState<Vehicle[]>([]);
  const [selectedVehicleId, setSelectedVehicleId] = useState('');
  const [assigning, setAssigning] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [actionSuccessMessage, setActionSuccessMessage] = useState<string | null>(null);

  const loadAgreements = async () => {
    setLoading(true);
    try {
      const data = await fetchRentalAgreements(activeTab ? { status: activeTab } : undefined);
      setAgreements(data || []);
    } catch (err: any) {
      console.warn('Lỗi tải danh sách hợp đồng:', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAgreements();
  }, [activeTab]);

  const handleOpenAssignModal = async (agreement: RentalAgreement) => {
    setSelectedAgreement(agreement);
    setSelectedVehicleId('');
    setModalError(null);
    setAssignModalOpen(true);

    try {
      // Find model_id from first item if present
      const firstItem = agreement.items?.[0];
      const modelId = firstItem?.model_id;

      const vehicles = await fetchVehicles({
        branchId: agreement.pickup_branch_id,
        modelId,
        status: 'AVAILABLE',
      });
      setAvailableVehicles(vehicles || []);
      if (vehicles && vehicles.length > 0) {
        setSelectedVehicleId(vehicles[0].vehicle_id);
      }
    } catch (err: any) {
      setModalError('Không thể tải danh sách xe sẵn sàng tại trạm.');
    }
  };

  const handleConfirmAssign = async () => {
    if (!selectedAgreement || !selectedVehicleId) return;

    const firstItem = selectedAgreement.items?.[0];
    if (!firstItem) {
      setModalError('Hợp đồng không có chi tiết xe cần gán.');
      return;
    }

    setAssigning(true);
    setModalError(null);

    try {
      await assignVehicleToAgreement({
        item_id: firstItem.item_id,
        vehicle_id: selectedVehicleId,
      });

      setAssignModalOpen(false);
      setActionSuccessMessage(
        `Gán xe thành công cho đơn #${selectedAgreement.agreement_id.slice(0, 8).toUpperCase()}`,
      );
      setTimeout(() => setActionSuccessMessage(null), 4000);
      loadAgreements();
    } catch (err: any) {
      setModalError(err.message || 'Lỗi khi gán xe vật lý.');
    } finally {
      setAssigning(false);
    }
  };

  const filteredAgreements = agreements.filter((ag) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    const matchId = ag.agreement_id.toLowerCase().includes(q);
    const matchName = ag.customer?.full_name?.toLowerCase().includes(q);
    const matchPhone = ag.customer?.phone?.toLowerCase().includes(q);
    return matchId || matchName || matchPhone;
  });

  const getStatusBadge = (status: AgreementStatus) => {
    switch (status) {
      case 'CONFIRMED':
        return (
          <span className="px-2 py-0.5 rounded-sm text-xs font-medium bg-success-bg text-success border border-success-border">
            Đã cọc 30%
          </span>
        );
      case 'CHECKED_OUT':
        return (
          <span className="px-2 py-0.5 rounded-sm text-xs font-medium bg-info-bg text-info border border-info-border">
            Đang thuê
          </span>
        );
      case 'PENDING_DEPOSIT':
        return (
          <span className="px-2 py-0.5 rounded-sm text-xs font-medium bg-warning-bg text-warning border border-warning-border">
            Chờ cọc 15p
          </span>
        );
      case 'COMPLETED':
        return (
          <span className="px-2 py-0.5 rounded-sm text-xs font-medium bg-surface-strong text-muted border border-hairline">
            Hoàn tất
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
          <span className="px-2 py-0.5 rounded-sm text-xs font-medium bg-surface-strong text-body">
            {status}
          </span>
        );
    }
  };

  return (
    <div className="space-y-6 font-sans">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-medium text-ink tracking-tight">
            Quản lý hợp đồng thuê xe
          </h1>
          <p className="text-sm text-muted mt-0.5">
            Dữ liệu trực tiếp từ API Backend: tra cứu tiến độ đơn, gán xe vật lý và kiểm tra thanh toán
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={loadAgreements}
            disabled={loading}
            className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
            title="Tải lại từ Backend"
          >
            <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
          <Link
            href="/operations/checkout"
            className="h-10 px-4 rounded-md bg-primary hover:bg-primary-active text-on-primary text-sm font-medium inline-flex items-center gap-1.5 transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Tạo hợp đồng</span>
          </Link>
        </div>
      </div>

      {/* Success Notification Alert */}
      {actionSuccessMessage && (
        <div className="p-3 rounded-sm bg-success-bg border border-success-border text-success text-sm flex items-center gap-2">
          <CheckCircle className="w-4 h-4" />
          <span>{actionSuccessMessage}</span>
        </div>
      )}

      {/* Status Filter Tabs & Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        {/* Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto pb-1 md:pb-0">
          {STATUS_TABS.map((tab) => {
            const isActive = activeTab === tab.value;
            return (
              <button
                key={tab.label}
                onClick={() => setActiveTab(tab.value)}
                className={`
                  px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap
                  ${
                    isActive
                      ? 'bg-ink text-white font-medium'
                      : 'text-muted hover:text-ink hover:bg-surface-soft'
                  }
                `}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Search Input */}
        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-subtle absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo mã đơn, tên khách, SĐT..."
            className="w-full h-9 pl-9 pr-3 text-xs bg-canvas border border-hairline rounded-sm text-ink placeholder:text-subtle focus:border-info-border transition-colors"
          />
        </div>
      </div>

      {/* Data Table */}
      <div className="bg-canvas border border-hairline rounded-md overflow-hidden shadow-subtle">
        <table className="w-full text-left text-sm">
          <thead className="bg-surface-soft border-b border-hairline text-xs font-medium text-muted">
            <tr>
              <th className="px-4 py-3">Mã đơn</th>
              <th className="px-4 py-3">Khách hàng</th>
              <th className="px-4 py-3">Chi nhánh</th>
              <th className="px-4 py-3">Thời gian thuê</th>
              <th className="px-4 py-3">Xe vật lý</th>
              <th className="px-4 py-3 text-right">Tổng tiền & Cọc</th>
              <th className="px-4 py-3">Trạng thái</th>
              <th className="px-4 py-3 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline">
            {loading ? (
              <tr>
                <td colSpan={8} className="px-4 py-12 text-center text-xs text-subtle">
                  <div className="flex flex-col items-center justify-center gap-2">
                    <RefreshCw className="w-5 h-5 text-muted animate-spin" />
                    <span>Đang tải dữ liệu từ Backend NestJS (Port 5000)...</span>
                  </div>
                </td>
              </tr>
            ) : filteredAgreements.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-12 text-center text-xs text-subtle">
                  Chưa có hợp đồng nào phù hợp với bộ lọc hiện tại.
                </td>
              </tr>
            ) : (
              filteredAgreements.map((ag) => {
                const firstItem = ag.items?.[0];
                const hasAssignedVehicle = !!firstItem?.vehicle_id;

                return (
                  <tr key={ag.agreement_id} className="hover:bg-surface-soft/60 transition-colors">
                    {/* Agreement ID */}
                    <td className="px-4 py-3 font-mono text-link font-medium text-xs">
                      #{ag.agreement_id.slice(0, 8).toUpperCase()}
                    </td>

                    {/* Customer */}
                    <td className="px-4 py-3 text-xs">
                      <div className="font-medium text-ink">
                        {ag.customer?.full_name || 'Khách vãng lai'}
                      </div>
                      <div className="text-subtle text-[11px]">
                        {ag.customer?.phone || 'Chưa có SĐT'}
                      </div>
                    </td>

                    {/* Branches */}
                    <td className="px-4 py-3 text-xs text-muted">
                      <div>Trạm nhận: {ag.pickup_branch?.branch_name || ag.pickup_branch_id.slice(0, 8)}</div>
                      <div className="text-[11px] text-subtle">Trạm trả: {ag.return_branch?.branch_name || ag.return_branch_id.slice(0, 8)}</div>
                    </td>

                    {/* Rental Period */}
                    <td className="px-4 py-3 text-xs text-body">
                      <div>{new Date(ag.expected_pickup_at).toLocaleDateString('vi-VN')}</div>
                      <div className="text-[11px] text-subtle">đến {new Date(ag.expected_return_at).toLocaleDateString('vi-VN')}</div>
                    </td>

                    {/* Assigned Vehicle */}
                    <td className="px-4 py-3 text-xs">
                      {hasAssignedVehicle ? (
                        <span className="font-mono px-2 py-0.5 rounded-xs bg-canvas border border-border-strong text-ink text-xs">
                          {firstItem?.vehicle?.license_plate || 'Đã gán xe'}
                        </span>
                      ) : ag.status === 'CONFIRMED' ? (
                        <button
                          onClick={() => handleOpenAssignModal(ag)}
                          className="px-2 py-0.5 rounded-xs text-xs font-medium bg-warning-bg text-warning border border-warning-border hover:bg-warning-bg/80 transition-colors"
                        >
                          + Gán xe ngay
                        </button>
                      ) : (
                        <span className="text-subtle text-xs">Chưa gán xe</span>
                      )}
                    </td>

                    {/* Financials */}
                    <td className="px-4 py-3 text-xs text-right font-mono tabular-nums">
                      <div className="font-medium text-ink">
                        {Number(ag.total_rental_amount).toLocaleString('vi-VN')} đ
                      </div>
                      <div className="text-[11px] text-subtle">
                        Cọc: {Number(ag.deposit_amount).toLocaleString('vi-VN')} đ
                      </div>
                    </td>

                    {/* Status */}
                    <td className="px-4 py-3 text-xs">
                      {getStatusBadge(ag.status)}
                    </td>

                    {/* Quick Action */}
                    <td className="px-4 py-3 text-xs text-right">
                      {ag.status === 'CONFIRMED' && hasAssignedVehicle ? (
                        <Link
                          href={`/operations/checkout?id=${ag.agreement_id}`}
                          className="text-xs font-medium px-2.5 py-1 rounded-sm bg-primary text-on-primary hover:bg-primary-active transition-colors inline-block"
                        >
                          Giao xe &rarr;
                        </Link>
                      ) : ag.status === 'CHECKED_OUT' ? (
                        <Link
                          href={`/operations/checkin?id=${ag.agreement_id}`}
                          className="text-xs font-medium px-2.5 py-1 rounded-sm bg-canvas border border-hairline text-ink hover:bg-surface-soft transition-colors inline-block"
                        >
                          Nhận xe &rarr;
                        </Link>
                      ) : (
                        <span className="text-subtle">--</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* =========================================================================
          MODAL: GÁN BIỂN SỐ XE VẬT LÝ CHO HỢP ĐỒNG (ASSIGN VEHICLE)
         ========================================================================= */}
      {assignModalOpen && selectedAgreement && (
        <div className="fixed inset-0 z-50 bg-ink/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-canvas border border-hairline rounded-lg w-full max-w-lg p-6 space-y-5 shadow-overlay">
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-3 border-b border-hairline">
              <div>
                <h3 className="text-base font-medium text-ink">
                  Gán xe vật lý cho hợp đồng #{selectedAgreement.agreement_id.slice(0, 8).toUpperCase()}
                </h3>
                <p className="text-xs text-muted">
                  Khách: {selectedAgreement.customer?.full_name || 'Khách hàng'} &middot; Dòng xe: {selectedAgreement.items?.[0]?.model?.model_name || 'Xe máy'}
                </p>
              </div>
              <button
                onClick={() => setAssignModalOpen(false)}
                className="text-subtle hover:text-ink p-1 rounded-sm"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Error */}
            {modalError && (
              <div className="p-3 rounded-sm bg-danger-bg border border-danger-border text-danger text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{modalError}</span>
              </div>
            )}

            {/* Vehicle Options */}
            <div className="space-y-3">
              <label className="block text-xs font-medium text-muted">
                Chọn biển số xe sẵn sàng (`AVAILABLE`) tại trạm:
              </label>

              {availableVehicles.length === 0 ? (
                <div className="p-4 rounded-sm bg-surface-soft text-center text-xs text-subtle border border-hairline">
                  Hiện không có xe trống phù hợp tại trạm nhận này. Bạn có thể tạo lệnh điều chuyển xe từ trạm khác đến.
                </div>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {availableVehicles.map((v) => (
                    <label
                      key={v.vehicle_id}
                      className={`
                        flex items-center justify-between p-3 rounded-sm border cursor-pointer transition-colors text-xs
                        ${
                          selectedVehicleId === v.vehicle_id
                            ? 'bg-info-bg border-info-border text-ink'
                            : 'border-hairline bg-canvas hover:bg-surface-soft text-body'
                        }
                      `}
                    >
                      <div className="flex items-center gap-3">
                        <input
                          type="radio"
                          name="assignedVehicle"
                          value={v.vehicle_id}
                          checked={selectedVehicleId === v.vehicle_id}
                          onChange={() => setSelectedVehicleId(v.vehicle_id)}
                          className="w-4 h-4 text-primary focus:ring-0 cursor-pointer"
                        />
                        <div>
                          <span className="font-mono font-medium text-ink block text-xs">
                            {v.license_plate}
                          </span>
                          <span className="text-[11px] text-subtle">
                            ODO: {Number(v.odometer).toLocaleString('vi-VN')} km
                          </span>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-xs bg-success-bg text-success border border-success-border font-medium text-[11px]">
                        Sẵn sàng
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-hairline">
              <button
                type="button"
                onClick={() => setAssignModalOpen(false)}
                className="h-9 px-4 rounded-md bg-canvas border border-hairline text-ink text-xs font-medium hover:bg-surface-soft transition-colors"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={assigning || !selectedVehicleId || availableVehicles.length === 0}
                onClick={handleConfirmAssign}
                className="h-9 px-4 rounded-md bg-primary hover:bg-primary-active text-on-primary text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5 shadow-sm"
              >
                {assigning ? (
                  <span>Đang xử lý...</span>
                ) : (
                  <>
                    <Bike className="w-3.5 h-3.5" />
                    <span>Xác nhận gán xe</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
