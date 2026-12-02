'use client';

import React, { useEffect, useState } from 'react';
import {
  Search,
  RefreshCw,
  Plus,
  AlertTriangle,
  X,
  Pencil,
  Trash2,
  Navigation,
  SlidersHorizontal,
} from 'lucide-react';
import {
  fetchVehicles,
  fetchVehicleModels,
  createVehicle,
  updateVehicle,
  deleteVehicle,
  logThirdPartyMaintenance,
} from '@/services/fleet.service';
import { fetchBranches } from '@/services/branch.service';
import {
  VEHICLE_STATUS_META,
  VEHICLE_TYPE_LABELS,
  StatusBadge,
} from '@/lib/labels';
import Modal from '@/components/Modal';
import ConfirmModal from '@/components/ConfirmModal';
import RowActionMenu from '@/components/RowActionMenu';
import { useToast } from '@/components/ToastProvider';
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
  const toast = useToast();
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [models, setModels] = useState<VehicleModel[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [selectedStatus, setSelectedStatus] = useState<VehicleStatus | undefined>(undefined);
  const [searchPlate, setSearchPlate] = useState<string>('');

  // Create / Edit Vehicle Modal
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState<Vehicle | null>(null);
  const [formPlate, setFormPlate] = useState('');
  const [formModelId, setFormModelId] = useState('');
  const [formBranchId, setFormBranchId] = useState('');
  const [formOdo, setFormOdo] = useState(0);
  const [formInsurance, setFormInsurance] = useState('');
  const [formMaintInterval, setFormMaintInterval] = useState(2000);
  const [savingForm, setSavingForm] = useState(false);

  // Delete Confirm
  const [deleteTarget, setDeleteTarget] = useState<Vehicle | null>(null);

  // Status Change & 3rd-Party Garage Maintenance Modal
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [targetVehicle, setTargetVehicle] = useState<Vehicle | null>(null);
  const [newStatus, setNewStatus] = useState<VehicleStatus>('AVAILABLE');
  const [garageName, setGarageName] = useState('Gara Honda Phát Tiến Đà Lạt (Bên thứ 3)');
  const [workSummary, setWorkSummary] = useState('Bảo dưỡng định kỳ / thay nhớt, kiểm tra phanh');
  const [maintCost, setMaintCost] = useState<number>(350000);
  const [updating, setUpdating] = useState(false);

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
      toast.error('Lỗi tải danh mục xe', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [selectedBranchId, selectedStatus]);

  const openCreateModal = () => {
    setEditingVehicle(null);
    setFormPlate('');
    setFormModelId(models[0]?.model_id || '');
    setFormBranchId(branches[0]?.branch_id || '');
    setFormOdo(0);
    setFormInsurance('');
    setFormMaintInterval(2000);
    setFormModalOpen(true);
  };

  const openEditModal = (v: Vehicle) => {
    setEditingVehicle(v);
    setFormPlate(v.license_plate);
    setFormModelId(v.model_id);
    setFormBranchId(v.current_branch_id);
    setFormOdo(v.odometer);
    setFormInsurance(v.insurance_expiry_date ? v.insurance_expiry_date.slice(0, 10) : '');
    setFormMaintInterval(v.maintenance_interval_km || 2000);
    setFormModalOpen(true);
  };

  const handleSaveVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formPlate.trim() || !formModelId || !formBranchId) return;
    setSavingForm(true);
    try {
      const payload = {
        license_plate: formPlate.trim().toUpperCase(),
        model_id: formModelId,
        current_branch_id: formBranchId,
        odometer: Math.max(0, Number(formOdo) || 0),
        insurance_expiry_date: formInsurance || undefined,
        maintenance_interval_km: Math.max(500, Number(formMaintInterval) || 2000),
      };
      if (editingVehicle) {
        await updateVehicle(editingVehicle.vehicle_id, payload);
        toast.success('Đã cập nhật xe vật lý', payload.license_plate);
      } else {
        await createVehicle(payload);
        toast.success('Đã thêm xe vật lý mới', payload.license_plate);
      }
      setFormModalOpen(false);
      loadData();
    } catch (err: any) {
      toast.error('Không thể lưu thông tin xe', err.message);
    } finally {
      setSavingForm(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteVehicle(deleteTarget.vehicle_id);
      toast.success('Đã xóa xe khỏi đội xe', deleteTarget.license_plate);
      setDeleteTarget(null);
      loadData();
    } catch (err: any) {
      toast.error('Không thể xóa xe', err.message);
      setDeleteTarget(null);
    }
  };

  const handleOpenStatusModal = (vehicle: Vehicle) => {
    setTargetVehicle(vehicle);
    setNewStatus(
      vehicle.status === 'CLEANING'
        ? 'AVAILABLE'
        : vehicle.status === 'AVAILABLE'
          ? 'MAINTENANCE'
          : 'AVAILABLE',
    );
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
          next_maintenance_odo:
            targetVehicle.odometer + (targetVehicle.maintenance_interval_km || 2000),
        });
      } else {
        await updateVehicle(targetVehicle.vehicle_id, {
          status: newStatus,
        });
      }

      setStatusModalOpen(false);
      toast.success(
        'Đã cập nhật trạng thái xe',
        `${targetVehicle.license_plate} → ${VEHICLE_STATUS_META[newStatus]?.label || newStatus}`,
      );
      loadData();
    } catch (err: any) {
      toast.error('Lỗi cập nhật trạng thái xe', err.message);
    } finally {
      setUpdating(false);
    }
  };

  const filteredVehicles = vehicles.filter((v) => {
    if (!searchPlate.trim()) return true;
    return v.license_plate.toLowerCase().includes(searchPlate.toLowerCase());
  });

  return (
    <div className="space-y-6 font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-medium text-ink tracking-tight">
            Quản lý đội xe vật lý
          </h1>
          <p className="text-sm text-muted mt-0.5">
            Kiểm soát biển số xe, số km ODO, trạm đỗ và hạn bảo hiểm bắt buộc TNDS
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
          <button
            onClick={openCreateModal}
            className="h-10 px-4 rounded-md bg-primary hover:bg-primary-active text-on-primary text-sm font-medium inline-flex items-center gap-1.5 shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Thêm xe mới</span>
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-canvas p-3 border border-hairline rounded-md">
        <div className="flex flex-wrap items-center gap-2">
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

          <select
            value={selectedStatus || ''}
            onChange={(e) =>
              setSelectedStatus(e.target.value ? (e.target.value as VehicleStatus) : undefined)
            }
            className="h-9 px-3 text-xs bg-surface-soft border border-hairline rounded-sm text-ink focus:border-info-border"
          >
            {STATUS_FILTERS.map((s) => (
              <option key={s.label} value={s.value || ''}>
                {s.label}
              </option>
            ))}
          </select>
        </div>

        <div className="relative w-full md:w-64">
          <Search className="w-4 h-4 text-subtle absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchPlate}
            onChange={(e) => setSearchPlate(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadData()}
            placeholder="Tìm biển số (VD: 49-B1)..."
            className="w-full h-9 pl-9 pr-3 text-xs bg-surface-soft border border-hairline rounded-sm text-ink placeholder:text-subtle focus:bg-canvas focus:border-info-border transition-colors"
          />
        </div>
      </div>

      {/* Vehicle Data Table */}
      <div className="bg-canvas border border-hairline rounded-md overflow-hidden shadow-subtle">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-soft border-b border-hairline text-xs font-medium text-muted">
              <tr>
                <th className="px-3 py-3 text-left whitespace-nowrap">Biển số</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">Dòng xe &amp; Phân khúc</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">Chi nhánh</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">ODO</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">Bảo hiểm TNDS</th>
                <th className="px-3 py-3 text-center whitespace-nowrap">Trạng thái</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Thao tác</th>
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
                  const needsMaint =
                    v.odometer - (v.last_maintenance_odo || 0) >=
                    (v.maintenance_interval_km || 2000) - 200;
                  const insuranceDate = v.insurance_expiry_date
                    ? new Date(v.insurance_expiry_date)
                    : null;
                  const daysToExpire = insuranceDate
                    ? Math.ceil((insuranceDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
                    : null;
                  const shortBranch =
                    v.branch?.branch_name?.replace('Trạm ', '').split(' - ')[0] || 'Chưa gán trạm';

                  return (
                    <tr key={v.vehicle_id} className="hover:bg-surface-soft/60 transition-colors">
                      <td className="px-3 py-3 text-left whitespace-nowrap">
                        <span className="inline-block whitespace-nowrap font-mono font-semibold text-ink text-xs px-2 py-0.5 bg-surface-soft border border-border-strong rounded-xs">
                          {v.license_plate}
                        </span>
                      </td>

                      <td className="px-3 py-3 text-left text-xs max-w-[180px]">
                        <div className="font-medium text-ink truncate" title={v.model?.model_name}>
                          {v.model?.model_name || 'Đang cập nhật'}
                        </div>
                        <div className="text-[11px] text-subtle mt-0.5">
                          {v.model?.vehicle_type ? VEHICLE_TYPE_LABELS[v.model.vehicle_type] : 'Xe máy'} &middot; {v.model?.brand || 'Honda'}
                        </div>
                      </td>

                      <td className="px-3 py-3 text-left text-xs text-body max-w-[140px]">
                        <span className="block truncate" title={v.branch?.branch_name || 'Chưa gán trạm'}>
                          {shortBranch}
                        </span>
                      </td>

                      <td className="px-3 py-3 text-xs text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-medium text-ink">
                          {Number(v.odometer).toLocaleString('vi-VN')}&nbsp;km
                        </div>
                        {needsMaint && (
                          <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded-xs text-[10px] font-sans font-medium bg-warning-bg text-warning border border-warning-border">
                            Sắp bảo dưỡng
                          </span>
                        )}
                      </td>

                      <td className="px-3 py-3 text-left text-xs whitespace-nowrap">
                        {insuranceDate ? (
                          <div>
                            <div className="font-mono tabular-nums text-body">
                              {insuranceDate.toLocaleDateString('vi-VN')}
                            </div>
                            {daysToExpire !== null && daysToExpire < 0 ? (
                              <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded-xs text-[10px] font-medium bg-danger-bg text-danger border border-danger-border">
                                Đã hết hạn
                              </span>
                            ) : daysToExpire !== null && daysToExpire <= 30 ? (
                              <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded-xs text-[10px] font-medium bg-warning-bg text-warning border border-warning-border">
                                Còn {daysToExpire} ngày
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs text-[11px] font-medium bg-warning-bg text-warning border border-warning-border">
                            <AlertTriangle className="w-3 h-3" />
                            <span>Cần cập nhật</span>
                          </span>
                        )}
                      </td>

                      <td className="px-3 py-3 text-xs text-center whitespace-nowrap">
                        <StatusBadge meta={VEHICLE_STATUS_META[v.status]} fallback={v.status} />
                      </td>

                      <td className="px-3 py-3 text-xs text-right whitespace-nowrap">
                        <RowActionMenu
                          header={v.license_plate}
                          ariaLabel={`Thao tác xe ${v.license_plate}`}
                          items={[
                            {
                              key: 'edit',
                              label: 'Sửa thông tin xe',
                              icon: <Pencil className="w-3.5 h-3.5 shrink-0" />,
                              onClick: () => openEditModal(v),
                            },
                            {
                              key: 'status',
                              label: 'Đổi trạng thái',
                              icon: <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />,
                              variant: 'primary',
                              disabled: v.status === 'RENTED' || v.status === 'IN_TRANSIT',
                              onClick: () => handleOpenStatusModal(v),
                            },
                            {
                              key: 'gps',
                              label: 'Xem định vị GPS',
                              icon: <Navigation className="w-3.5 h-3.5 shrink-0" />,
                              href: '/fleet/gps',
                            },
                            {
                              key: 'delete',
                              label: 'Xóa xe',
                              icon: <Trash2 className="w-3.5 h-3.5 shrink-0" />,
                              variant: 'danger',
                              dividerBefore: true,
                              onClick: () => setDeleteTarget(v),
                            },
                          ]}
                        />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL: THÊM / SỬA XE VẬT LÝ */}
      <Modal
        open={formModalOpen}
        onClose={() => setFormModalOpen(false)}
        closeDisabled={savingForm}
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={handleSaveVehicle}
          className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-4 shadow-overlay"
        >
          <div className="flex items-center justify-between pb-3 border-b border-hairline">
            <h3 className="text-base font-medium text-ink">
              {editingVehicle ? `Chỉnh sửa xe ${editingVehicle.license_plate}` : 'Thêm xe vật lý mới'}
            </h3>
            <button type="button" onClick={() => setFormModalOpen(false)} className="text-subtle hover:text-ink">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-medium text-muted mb-1">Biển số xe *</label>
              <input
                required
                value={formPlate}
                onChange={(e) => setFormPlate(e.target.value)}
                placeholder="VD: 49-B1 888.99"
                className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono uppercase"
              />
            </div>
            <div>
              <label className="block font-medium text-muted mb-1">Dòng xe *</label>
              <select
                required
                value={formModelId}
                onChange={(e) => setFormModelId(e.target.value)}
                className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas"
              >
                {models.map((m) => (
                  <option key={m.model_id} value={m.model_id}>
                    {m.model_name} ({m.brand})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-muted mb-1">Chi nhánh đỗ xe *</label>
              <select
                required
                value={formBranchId}
                onChange={(e) => setFormBranchId(e.target.value)}
                className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas"
              >
                {branches.map((b) => (
                  <option key={b.branch_id} value={b.branch_id}>
                    {b.branch_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-muted mb-1">Số km ODO hiện tại</label>
                <input
                  type="number"
                  min={0}
                  value={formOdo}
                  onChange={(e) => setFormOdo(Number(e.target.value))}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-muted mb-1">Chu kỳ bảo dưỡng (km)</label>
                <input
                  type="number"
                  min={500}
                  step={500}
                  value={formMaintInterval}
                  onChange={(e) => setFormMaintInterval(Number(e.target.value))}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium text-muted mb-1">Hạn bảo hiểm TNDS</label>
              <input
                type="date"
                value={formInsurance}
                onChange={(e) => setFormInsurance(e.target.value)}
                className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-hairline">
            <button
              type="button"
              onClick={() => setFormModalOpen(false)}
              className="h-9 px-4 rounded-md border border-hairline text-xs font-medium text-ink"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={savingForm}
              className="h-9 px-4 rounded-md bg-primary text-on-primary text-xs font-medium disabled:opacity-60"
            >
              {savingForm ? 'Đang lưu...' : editingVehicle ? 'Lưu thay đổi' : 'Thêm xe'}
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL: CẬP NHẬT TRẠNG THÁI XE */}
      <Modal
        open={statusModalOpen && !!targetVehicle}
        onClose={() => setStatusModalOpen(false)}
        closeDisabled={updating}
        maxWidthClass="max-w-md"
      >
        {targetVehicle && (
          <div className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-4 shadow-overlay">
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
                <option value="CLEANING">Chờ rửa &amp; vệ sinh</option>
                <option value="MAINTENANCE">Gửi bảo dưỡng / Gara bên thứ 3</option>
                <option value="DECOMMISSIONED">Ngừng khai thác (Thanh lý)</option>
              </select>

              {(newStatus === 'MAINTENANCE' || targetVehicle.status === 'MAINTENANCE') &&
                (newStatus === 'MAINTENANCE' || newStatus === 'AVAILABLE') && (
                  <div className="p-3 bg-surface-soft border border-hairline rounded-sm space-y-2.5 text-xs">
                    <div className="font-medium text-ink">
                      Thông tin Gara bên thứ 3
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
                        min={0}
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
        )}
      </Modal>

      <ConfirmModal
        open={!!deleteTarget}
        variant="danger"
        title={`Xóa xe ${deleteTarget?.license_plate}?`}
        description="Xe đang thuê, đã giữ chỗ hoặc đang điều chuyển sẽ không thể xóa. Thao tác này không thể hoàn tác."
        confirmLabel="Xác nhận xóa"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
