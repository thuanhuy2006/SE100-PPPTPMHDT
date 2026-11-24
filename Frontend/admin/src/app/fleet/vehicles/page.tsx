'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Bike,
  Search,
  Filter,
  RefreshCw,
  Plus,
  Wrench,
  Sparkles,
  Building2,
  Calendar,
  AlertTriangle,
  X,
  CheckCircle,
} from 'lucide-react';
import {
  fetchVehicles,
  fetchVehicleModels,
  updateVehicle,
  logThirdPartyMaintenance,
} from '@/services/fleet.service';
import { fetchBranches } from '@/services/branch.service';
import {
  VEHICLE_STATUS_META,
  VEHICLE_TYPE_LABELS,
  StatusBadge,
} from '@/lib/labels';
import type {
  Vehicle,
  VehicleStatus,
  Branch,
  VehicleModel,
} from '@shared/types';

const STATUS_FILTERS: { label: string; value?: VehicleStatus }[] = [
  { label: 'Tất cả trạng thái' },
  { label: 'Sẵn sàng', value: 'AVAILABLE' },
  { label: 'Đang thuê', value: 'RENTED' },
  { label: 'Chờ vệ sinh', value: 'CLEANING' },
  { label: 'Bảo dưỡng', value: 'MAINTENANCE' },
  { label: 'Đang chuyển trạm', value: 'IN_TRANSIT' },
];

export default function FleetVehiclesPage() {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [models, setModels] = useState<VehicleModel[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [selectedStatus, setSelectedStatus] = useState<VehicleStatus | undefined>(undefined);
  const [searchPlate, setSearchPlate] = useState<string>('');

  // Status Change & 3rd-Party Garage Maintenance Modal
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [targetVehicle, setTargetVehicle] = useState<Vehicle | null>(null);
  const [newStatus, setNewStatus] = useState<VehicleStatus>('AVAILABLE');
  const [garageName, setGarageName] = useState('Gara Honda Phát Tiến Đà Lạt (Bên thứ 3)');
  const [workSummary, setWorkSummary] = useState('Bảo dưỡng định kỳ / thay nhớt, kiểm tra phanh');
  const [maintCost, setMaintCost] = useState<number>(350000);
  const [updating, setUpdating] = useState(false);
  const [successToast, setSuccessToast] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [vehicleList, branchList, modelList] = await Promise.all([
        fetchVehicles({
          branchId: selectedBranchId || undefined,
          status: selectedStatus,
          licensePlate: searchPlate || undefined,
        }),
        fetchBranches(),
        fetchVehicleModels(),
      ]);

      setVehicles(vehicleList || []);
      setBranches(branchList || []);
      setModels(modelList || []);
    } catch (err: any) {
      console.warn('Lỗi tải danh mục xe từ Backend:', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [selectedBranchId, selectedStatus]);

  const handleOpenStatusModal = (vehicle: Vehicle) => {
    setTargetVehicle(vehicle);
    setNewStatus(vehicle.status === 'CLEANING' ? 'AVAILABLE' : vehicle.status === 'AVAILABLE' ? 'MAINTENANCE' : 'AVAILABLE');
    setStatusModalOpen(true);
  };

  const handleConfirmStatusChange = async () => {
    if (!targetVehicle) return;

    setUpdating(true);
    try {
      const isMaintenanceFlow =
        newStatus === 'MAINTENANCE' || targetVehicle.status === 'MAINTENANCE';
      if (isMaintenanceFlow && (newStatus === 'MAINTENANCE' || newStatus === 'AVAILABLE')) {
        await logThirdPartyMaintenance({
          vehicle_id: targetVehicle.vehicle_id,
          target_status: newStatus,
          garage_name: garageName.trim() || 'Gara đối tác bên thứ 3',
          work_summary: workSummary.trim() || 'Bảo dưỡng / sửa chữa xe',
          cost: Number(maintCost) || 0,
          next_maintenance_odo: targetVehicle.odometer + (targetVehicle.maintenance_interval_km || 2000),
        });
      } else {
        await updateVehicle(targetVehicle.vehicle_id, {
          status: newStatus,
        });
      }

      setStatusModalOpen(false);
      setSuccessToast(`Đã cập nhật trạng thái xe ${targetVehicle.license_plate} sang ${newStatus}`);
      setTimeout(() => setSuccessToast(null), 4000);
      loadData();
    } catch (err: any) {
      alert(err.message || 'Lỗi cập nhật trạng thái xe');
    } finally {
      setUpdating(false);
    }
  };

  const filteredVehicles = vehicles.filter((v) => {
    if (!searchPlate.trim()) return true;
    return v.license_plate.toLowerCase().includes(searchPlate.toLowerCase());
  });

  const getStatusBadge = (status: VehicleStatus) => {
    switch (status) {
      case 'AVAILABLE':
        return (
          <span className="px-2 py-0.5 rounded-sm text-xs font-medium bg-success-bg text-success border border-success-border">
            Sẵn sàng
          </span>
        );
      case 'RENTED':
        return (
          <span className="px-2 py-0.5 rounded-sm text-xs font-medium bg-info-bg text-info border border-info-border">
            Đang thuê
          </span>
        );
      case 'CLEANING':
        return (
          <span className="px-2 py-0.5 rounded-sm text-xs font-medium bg-attention-bg text-attention border border-attention-border">
            Chờ vệ sinh
          </span>
        );
      case 'MAINTENANCE':
        return (
          <span className="px-2 py-0.5 rounded-sm text-xs font-medium bg-danger-bg text-danger border border-danger-border">
            Bảo dưỡng
          </span>
        );
      case 'IN_TRANSIT':
        return (
          <span className="px-2 py-0.5 rounded-sm text-xs font-medium bg-link-active text-on-dark font-medium">
            Chuyển trạm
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
            Quản lý đội xe vật lý
          </h1>
          <p className="text-sm text-muted mt-0.5">
            Dữ liệu trực tiếp: kiểm soát biển số xe, số km ODO, trạm đỗ và hạn bảo hiểm bắt buộc TNDS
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
        </div>
      </div>

      {/* Success Notification */}
      {successToast && (
        <div className="p-3 rounded-sm bg-success-bg border border-success-border text-success text-sm flex items-center gap-2">
          <CheckCircle className="w-4 h-4" />
          <span>{successToast}</span>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-canvas p-3 border border-hairline rounded-md">
        <div className="flex flex-wrap items-center gap-2">
          {/* Branch Dropdown */}
          <select
            value={selectedBranchId}
            onChange={(e) => setSelectedBranchId(e.target.value)}
            className="h-9 px-3 text-xs bg-surface-soft border border-hairline rounded-sm text-ink focus:border-info-border"
          >
            <option value="">Tất cả chi nhánh ({branches.length})</option>
            {branches.map((b) => (
              <option key={b.branch_id} value={b.branch_id}>
                {b.branch_name}
              </option>
            ))}
          </select>

          {/* Status Dropdown */}
          <select
            value={selectedStatus || ''}
            onChange={(e) => setSelectedStatus(e.target.value ? (e.target.value as VehicleStatus) : undefined)}
            className="h-9 px-3 text-xs bg-surface-soft border border-hairline rounded-sm text-ink focus:border-info-border"
          >
            {STATUS_FILTERS.map((s) => (
              <option key={s.label} value={s.value || ''}>
                {s.label}
              </option>
            ))}
          </select>
        </div>

        {/* Plate Search */}
        <div className="relative w-full md:w-64">
          <Search className="w-4 h-4 text-subtle absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchPlate}
            onChange={(e) => setSearchPlate(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadData()}
            placeholder="Tìm biển số (VD: 59-B1)..."
            className="w-full h-9 pl-9 pr-3 text-xs bg-surface-soft border border-hairline rounded-sm text-ink placeholder:text-subtle focus:bg-canvas focus:border-info-border transition-colors"
          />
        </div>
      </div>

      {/* Vehicle Data Table */}
      <div className="bg-canvas border border-hairline rounded-md overflow-hidden shadow-subtle">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm min-w-[860px]">
            <thead className="bg-surface-soft border-b border-hairline text-xs font-medium text-muted">
              <tr>
                <th className="px-4 py-3 whitespace-nowrap">Biển số</th>
                <th className="px-4 py-3 whitespace-nowrap">Dòng xe & Phân khúc</th>
                <th className="px-4 py-3 whitespace-nowrap">Chi nhánh đỗ xe</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Số km ODO</th>
                <th className="px-4 py-3 whitespace-nowrap">Bảo hiểm TNDS</th>
                <th className="px-4 py-3 whitespace-nowrap">Trạng thái</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Thao tác nhanh</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-xs text-subtle">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <RefreshCw className="w-5 h-5 text-muted animate-spin" />
                      <span>Đang tải danh sách đội xe...</span>
                    </div>
                  </td>
                </tr>
              ) : filteredVehicles.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-xs text-subtle">
                    Không tìm thấy xe vật lý nào theo điều kiện lọc.
                  </td>
                </tr>
              ) : (
                filteredVehicles.map((v) => {
                  return (
                    <tr key={v.vehicle_id} className="hover:bg-surface-soft/60 transition-colors">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="inline-block whitespace-nowrap font-mono font-medium text-ink text-xs px-2 py-0.5 bg-canvas border border-border-strong rounded-xs">
                          {v.license_plate}
                        </span>
                      </td>

                      <td className="px-4 py-3 text-xs whitespace-nowrap">
                        <div className="font-medium text-ink">
                          {v.model?.model_name || 'Đang cập nhật'}
                        </div>
                        <div className="text-[11px] text-subtle">
                          {v.model?.vehicle_type ? VEHICLE_TYPE_LABELS[v.model.vehicle_type] : 'Xe máy'} &middot; {v.model?.brand || 'Honda'}
                        </div>
                      </td>

                      <td className="px-4 py-3 text-xs text-body whitespace-nowrap">
                        {v.branch?.branch_name || 'Chưa gán trạm'}
                      </td>

                      <td className="px-4 py-3 text-xs text-right font-mono tabular-nums text-ink whitespace-nowrap">
                        <div>{Number(v.odometer).toLocaleString('vi-VN')} km</div>
                        {v.odometer - (v.last_maintenance_odo || 0) >=
                          (v.maintenance_interval_km || 2000) - 200 && (
                          <div className="text-[10px] text-warning font-sans font-medium">
                            Sắp đến kỳ bảo dưỡng
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3 text-xs text-subtle whitespace-nowrap">
                        {v.insurance_expiry_date ? (
                          <span>{new Date(v.insurance_expiry_date).toLocaleDateString('vi-VN')}</span>
                        ) : (
                          <span className="text-warning flex items-center gap-1">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>Cần cập nhật</span>
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3 text-xs whitespace-nowrap">
                        <StatusBadge meta={VEHICLE_STATUS_META[v.status]} fallback={v.status} />
                      </td>

                      <td className="px-4 py-3 text-xs text-right space-x-2 whitespace-nowrap">
                        <Link
                          href="/fleet/gps"
                          className="text-xs font-medium text-muted hover:text-ink"
                        >
                          GPS
                        </Link>
                        <button
                          onClick={() => handleOpenStatusModal(v)}
                          className="text-xs font-medium text-link hover:text-link-active"
                        >
                          Đổi trạng thái
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* =========================================================================
          MODAL: CẬP NHẬT TRẠNG THÁI XE
         ========================================================================= */}
      {statusModalOpen && targetVehicle && (
        <div className="fixed inset-0 z-50 bg-ink/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-canvas border border-hairline rounded-lg w-full max-w-md p-6 space-y-4 shadow-overlay">
            <div className="flex items-center justify-between pb-3 border-b border-hairline">
              <h3 className="text-base font-medium text-ink">
                Đổi trạng thái xe {targetVehicle.license_plate}
              </h3>
              <button
                onClick={() => setStatusModalOpen(false)}
                className="text-subtle hover:text-ink p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <label className="block text-xs font-medium text-muted">
                Chọn trạng thái mới:
              </label>
              <select
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as VehicleStatus)}
                className="w-full h-10 px-3 text-sm bg-canvas border border-hairline rounded-sm text-ink focus:border-info-border"
              >
                <option value="AVAILABLE">Sẵn sàng cho thuê</option>
                <option value="CLEANING">Chờ rửa & vệ sinh</option>
                <option value="MAINTENANCE">Gửi bảo dưỡng / Gara bên thứ 3</option>
                <option value="RENTED">Đang cho thuê</option>
              </select>

              {(newStatus === 'MAINTENANCE' || targetVehicle.status === 'MAINTENANCE') && (
                <div className="p-3 bg-surface-soft border border-hairline rounded-sm space-y-2.5 text-xs">
                  <div className="font-medium text-ink">
                    Thông tin Gara bên thứ 3 (không cần tài khoản đối tác)
                  </div>
                  <div>
                    <label className="block text-muted mb-1">Tên Gara / Đơn vị sửa chữa</label>
                    <input
                      value={garageName}
                      onChange={(e) => setGarageName(e.target.value)}
                      className="w-full h-8 px-2 border border-hairline rounded-xs bg-canvas text-ink"
                    />
                  </div>
                  <div>
                    <label className="block text-muted mb-1">Hạng mục sửa chữa / bảo dưỡng</label>
                    <input
                      value={workSummary}
                      onChange={(e) => setWorkSummary(e.target.value)}
                      className="w-full h-8 px-2 border border-hairline rounded-xs bg-canvas text-ink"
                    />
                  </div>
                  <div>
                    <label className="block text-muted mb-1">Chi phí dự kiến / quyết toán (VNĐ)</label>
                    <input
                      type="number"
                      value={maintCost}
                      onChange={(e) => setMaintCost(Number(e.target.value))}
                      className="w-full h-8 px-2 border border-hairline rounded-xs bg-canvas text-ink font-mono"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-hairline">
              <button
                type="button"
                onClick={() => setStatusModalOpen(false)}
                className="h-9 px-4 rounded-md bg-canvas border border-hairline text-ink text-xs font-medium hover:bg-surface-soft"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={updating}
                onClick={handleConfirmStatusChange}
                className="h-9 px-4 rounded-md bg-primary hover:bg-primary-active text-on-primary text-xs font-medium disabled:opacity-50"
              >
                {updating ? 'Đang cập nhật...' : 'Xác nhận cập nhật'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
