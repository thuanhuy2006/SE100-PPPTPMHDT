'use client';

import React, { useEffect, useRef, useState } from 'react';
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
  Sparkles,
  Wrench,
  CheckCircle2,
  History,
} from 'lucide-react';
import {
  fetchVehicles,
  fetchVehicleModels,
  createVehicle,
  updateVehicle,
  deleteVehicle,
  completeVehicleCleaning,
  fetchMaintenanceLogs,
  createMaintenanceRecord,
  completeMaintenanceRecord,
  cancelMaintenanceRecord,
  getMaintenanceProgress,
} from '@/services/fleet.service';
import { fetchBranches } from '@/services/branch.service';
import { getAdminUser, getLockedBranchId } from '@/services/api-client';
import {
  VEHICLE_STATUS_META,
  VEHICLE_TYPE_LABELS,
  StatusBadge,
} from '@/lib/labels';
import Modal from '@/components/Modal';
import ConfirmModal from '@/components/ConfirmModal';
import RowActionMenu from '@/components/RowActionMenu';
import { useToast } from '@/components/ToastProvider';
import NumberInput from '@/components/NumberInput';
import {
  isOdometerJump,
  MAX_MONEY,
  MAX_ODOMETER,
  NOT_BLANK_PATTERN,
  NOT_BLANK_TITLE,
  PLATE_PATTERN,
  PLATE_TITLE,
  plateChars,
} from '@/lib/input-rules';
import type {
  Vehicle,
  VehicleStatus,
  Branch,
  VehicleModel,
  MaintenanceRecord,
  UserRole,
} from '@shared/types';
import { useLiveRefresh } from '@/lib/realtime';

const MAINTENANCE_STATUS_META: Record<MaintenanceRecord['status'], { label: string; className: string; dotClass: string }> = {
  IN_PROGRESS: { label: 'Đang ở gara', className: 'bg-rose-50 text-rose-700 border-rose-200', dotClass: 'bg-rose-500' },
  COMPLETED: { label: 'Đã nghiệm thu', className: 'bg-success-bg text-success border-success-border', dotClass: 'bg-success' },
  CANCELLED: { label: 'Đã hủy', className: 'bg-slate-100 text-slate-600 border-slate-300', dotClass: 'bg-slate-400' },
};

const formatVnd = (n: number) => `${Number(n || 0).toLocaleString('vi-VN')} đ`;
const todayIso = () => new Date().toISOString().slice(0, 10);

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
  // Số ODO tăng bất thường, chờ người dùng xác nhận rồi mới lưu
  const [odoConfirm, setOdoConfirm] = useState<{
    vehicle: Vehicle;
    odometer: number;
    save: () => Promise<void>;
  } | null>(null);

  // Delete Confirm
  const [deleteTarget, setDeleteTarget] = useState<Vehicle | null>(null);

  // Status Change & 3rd-Party Garage Maintenance Modal
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [targetVehicle, setTargetVehicle] = useState<Vehicle | null>(null);
  const [newStatus, setNewStatus] = useState<VehicleStatus>('AVAILABLE');
  const [updating, setUpdating] = useState(false);

  // Role hien tai (an nut theo quyen)
  const [role, setRole] = useState<UserRole>('STAFF');
  const isManagerUp = role === 'ADMIN' || role === 'MANAGER';

  // [FE-ADMIN-07] Gui gara ngoai / Nghiem thu nhan xe
  const [garageMode, setGarageMode] = useState<'SEND' | 'COMPLETE' | null>(null);
  const [garageVehicle, setGarageVehicle] = useState<Vehicle | null>(null);
  const [garageRecord, setGarageRecord] = useState<MaintenanceRecord | null>(null);
  const [garageName, setGarageName] = useState('');
  const [workSummary, setWorkSummary] = useState('');
  const [maintCost, setMaintCost] = useState<number>(0);
  const [completeOdo, setCompleteOdo] = useState<number>(0);
  const [completeDate, setCompleteDate] = useState(todayIso());
  const [garageSaving, setGarageSaving] = useState(false);

  // Lich su bao duong
  const [historyVehicle, setHistoryVehicle] = useState<Vehicle | null>(null);
  const [historyRecords, setHistoryRecords] = useState<MaintenanceRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [cancelRecordTarget, setCancelRecordTarget] = useState<MaintenanceRecord | null>(null);

  // [FE-ADMIN-01] MANAGER/STAFF bi khoa theo chi nhanh cua minh
  const [lockedBranchId, setLockedBranchId] = useState<string | null>(null);

  useEffect(() => {
    setRole((getAdminUser()?.role as UserRole) || 'STAFF');
    const locked = getLockedBranchId();
    setLockedBranchId(locked);
    if (locked) setSelectedBranchId(locked);
  }, []);

  /** Lần tải mới nhất; kết quả của lần tải cũ hơn (vd. bộ lọc trước) bị bỏ. */
  const latestLoad = useRef(0);
  /** Biển số đã bấm tìm; chữ đang gõ dở chưa được dùng để lọc khi làm mới ngầm. */
  const appliedPlate = useRef('');
  const loadData = async (silent = false) => {
    const load = ++latestLoad.current;
    if (!silent) {
      appliedPlate.current = searchPlate;
      setLoading(true);
    }
    try {
      const [vehicleList, branchList, modelList] = await Promise.all([
        fetchVehicles({
          branchId: selectedBranchId || getLockedBranchId() || undefined,
          status: selectedStatus,
          licensePlate: appliedPlate.current || undefined,
        }),
        fetchBranches(),
        fetchVehicleModels(),
      ]);

      if (load !== latestLoad.current) return;
      setVehicles(vehicleList || []);
      setBranches(branchList || []);
      setModels(modelList || []);
    } catch (err: any) {
      if (!silent) toast.error('Lỗi tải danh mục xe', err.message);
    } finally {
      if (load === latestLoad.current) setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [selectedBranchId, selectedStatus]);

  useLiveRefresh(['vehicles', 'rentals', 'transfers', 'models', 'branches'], () => loadData(true));

  const openCreateModal = () => {
    setEditingVehicle(null);
    setFormPlate('');
    setFormModelId(models[0]?.model_id || '');
    setFormBranchId(lockedBranchId || branches[0]?.branch_id || '');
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
    if (editingVehicle && isOdometerJump(formOdo, editingVehicle.odometer)) {
      setOdoConfirm({ vehicle: editingVehicle, odometer: formOdo, save: saveVehicle });
      return;
    }
    await saveVehicle();
  };

  const saveVehicle = async () => {
    setSavingForm(true);
    try {
      const payload = {
        license_plate: formPlate.trim().toUpperCase(),
        model_id: formModelId,
        current_branch_id: formBranchId,
        odometer: Math.max(0, Number(formOdo) || 0),
        insurance_expiry_date: formInsurance || null,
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
      vehicle.status === 'LOST' ? 'DECOMMISSIONED' : vehicle.status === 'AVAILABLE' ? 'CLEANING' : 'AVAILABLE',
    );
    setStatusModalOpen(true);
  };

  // [FE-ADMIN-01] Xac nhan hoan tat ve sinh (CLEANING -> AVAILABLE)
  const handleCompleteCleaning = async (vehicle: Vehicle) => {
    try {
      await completeVehicleCleaning(vehicle.vehicle_id);
      toast.success('Đã hoàn tất vệ sinh, xe sẵn sàng cho thuê', vehicle.license_plate);
      loadData();
    } catch (err: any) {
      toast.error('Không thể xác nhận hoàn tất vệ sinh', err.message);
    }
  };

  const openSendGarage = (vehicle: Vehicle) => {
    setGarageVehicle(vehicle);
    setGarageRecord(null);
    setGarageName('');
    setWorkSummary(
      getMaintenanceProgress(vehicle).level === 'OK'
        ? ''
        : 'Bảo dưỡng định kỳ 2.000 km: thay nhớt, kiểm tra phanh',
    );
    setMaintCost(0);
    setGarageMode('SEND');
  };

  const openCompleteGarage = async (vehicle: Vehicle) => {
    try {
      const records = await fetchMaintenanceLogs({
        vehicleId: vehicle.vehicle_id,
        status: 'IN_PROGRESS',
      });
      const record = records[0];
      if (!record) {
        toast.warning(
          'Không tìm thấy phiếu gửi gara đang mở',
          'Xe đang bảo dưỡng nhưng chưa có phiếu gara ngoài. Hãy dùng Đổi trạng thái nếu xe bảo dưỡng nội bộ.',
        );
        return;
      }
      setGarageVehicle(vehicle);
      setGarageRecord(record);
      setGarageName(record.garage_name);
      setWorkSummary(record.work_summary);
      setMaintCost(Number(record.cost) || 0);
      setCompleteOdo(vehicle.odometer);
      setCompleteDate(todayIso());
      setGarageMode('COMPLETE');
    } catch (err: any) {
      toast.error('Không tải được phiếu bảo dưỡng', err.message);
    }
  };

  const handleSubmitGarage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!garageVehicle || !garageMode) return;
    if (garageMode === 'COMPLETE' && isOdometerJump(completeOdo, garageVehicle.odometer)) {
      setOdoConfirm({ vehicle: garageVehicle, odometer: completeOdo, save: saveGarage });
      return;
    }
    await saveGarage();
  };

  const saveGarage = async () => {
    if (!garageVehicle || !garageMode) return;
    setGarageSaving(true);
    try {
      if (garageMode === 'SEND') {
        await createMaintenanceRecord({
          vehicle_id: garageVehicle.vehicle_id,
          branch_id: garageVehicle.current_branch_id,
          garage_name: garageName.trim(),
          work_summary: workSummary.trim(),
          cost: Math.max(0, Number(maintCost) || 0),
          odo_at_maintenance: garageVehicle.odometer,
        });
        toast.success('Đã lập phiếu gửi gara ngoài', `${garageVehicle.license_plate} → Bảo dưỡng`);
      } else if (garageRecord) {
        if (Number(completeOdo) < garageVehicle.odometer) {
          throw new Error(
            `ODO nghiệm thu (${completeOdo.toLocaleString('vi-VN')} km) không được nhỏ hơn ODO hiện tại (${garageVehicle.odometer.toLocaleString('vi-VN')} km)`,
          );
        }
        await completeMaintenanceRecord(garageRecord.record_id, {
          cost: Math.max(0, Number(maintCost) || 0),
          work_summary: workSummary.trim() || undefined,
          odo_at_maintenance: Number(completeOdo),
          completed_at: completeDate ? new Date(completeDate).toISOString() : undefined,
        });
        toast.success('Đã nghiệm thu xe từ gara', `${garageVehicle.license_plate} → Sẵn sàng`);
      }
      setGarageMode(null);
      loadData();
    } catch (err: any) {
      toast.error('Không thể lưu phiếu bảo dưỡng', err.message);
    } finally {
      setGarageSaving(false);
    }
  };

  const openHistory = async (vehicle: Vehicle) => {
    setHistoryVehicle(vehicle);
    setHistoryLoading(true);
    try {
      setHistoryRecords(await fetchMaintenanceLogs({ vehicleId: vehicle.vehicle_id }));
    } catch (err: any) {
      toast.error('Không tải được lịch sử bảo dưỡng', err.message);
      setHistoryRecords([]);
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleConfirmCancelRecord = async () => {
    if (!cancelRecordTarget) return;
    try {
      await cancelMaintenanceRecord(cancelRecordTarget.record_id);
      toast.success('Đã hủy phiếu gửi gara, xe trở về Sẵn sàng');
      setCancelRecordTarget(null);
      if (historyVehicle) openHistory(historyVehicle);
      loadData();
    } catch (err: any) {
      toast.error('Không thể hủy phiếu', err.message);
      setCancelRecordTarget(null);
    }
  };

  const handleConfirmStatusChange = async () => {
    if (!targetVehicle) return;

    setUpdating(true);
    try {
      await updateVehicle(targetVehicle.vehicle_id, {
        status: newStatus,
      });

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
            onClick={() => loadData()}
            disabled={loading}
            className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
          {isManagerUp && (
            <button
              onClick={openCreateModal}
              className="h-10 px-4 rounded-md bg-primary hover:bg-primary-active text-on-primary text-sm font-medium inline-flex items-center gap-1.5 shadow-sm"
            >
              <Plus className="w-4 h-4" />
              <span>Thêm xe mới</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-canvas p-3 border border-hairline rounded-md">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedBranchId}
            onChange={(e) => setSelectedBranchId(e.target.value)}
            disabled={!!lockedBranchId}
            title={lockedBranchId ? 'Tài khoản của bạn chỉ quản lý chi nhánh được phân công' : undefined}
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
                <th className="px-3 py-3 text-right whitespace-nowrap">ODO &amp; Bảo dưỡng</th>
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
                  const maint = getMaintenanceProgress(v);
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
                        <div
                          className="mt-1 ml-auto w-24 h-1.5 rounded-full bg-surface-soft border border-hairline overflow-hidden"
                          title={`Đã chạy ${maint.usedKm.toLocaleString('vi-VN')} / ${maint.intervalKm.toLocaleString('vi-VN')} km kể từ lần bảo dưỡng gần nhất`}
                        >
                          <div
                            className={`h-full ${
                              maint.level === 'OVERDUE'
                                ? 'bg-rose-500'
                                : maint.level === 'WARNING'
                                  ? 'bg-amber-500'
                                  : 'bg-emerald-500'
                            }`}
                            style={{ width: `${maint.percent}%` }}
                          />
                        </div>
                        <div className="text-[10px] text-subtle mt-0.5">
                          {maint.usedKm.toLocaleString('vi-VN')}/{maint.intervalKm.toLocaleString('vi-VN')} km
                        </div>
                        {maint.level === 'OVERDUE' ? (
                          <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded-xs text-[10px] font-sans font-medium bg-danger-bg text-danger border border-danger-border">
                            Quá hạn bảo dưỡng
                          </span>
                        ) : maint.level === 'WARNING' ? (
                          <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded-xs text-[10px] font-sans font-medium bg-warning-bg text-warning border border-warning-border">
                            Sắp bảo dưỡng
                          </span>
                        ) : null}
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
                            ...(v.status === 'CLEANING'
                              ? [
                                  {
                                    key: 'cleaning',
                                    label: 'Xác nhận hoàn tất vệ sinh',
                                    icon: <Sparkles className="w-3.5 h-3.5 shrink-0" />,
                                    variant: 'primary' as const,
                                    onClick: () => handleCompleteCleaning(v),
                                  },
                                ]
                              : []),
                            ...(v.status === 'MAINTENANCE'
                              ? [
                                  {
                                    key: 'garage-complete',
                                    label: 'Nghiệm thu nhận xe từ gara',
                                    icon: <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />,
                                    variant: 'primary' as const,
                                    onClick: () => openCompleteGarage(v),
                                  },
                                ]
                              : ['AVAILABLE', 'CLEANING'].includes(v.status)
                                ? [
                                    {
                                      key: 'garage-send',
                                      label: 'Gửi gara ngoài',
                                      icon: <Wrench className="w-3.5 h-3.5 shrink-0" />,
                                      onClick: () => openSendGarage(v),
                                    },
                                  ]
                                : []),
                            {
                              key: 'history',
                              label: 'Lịch sử bảo dưỡng',
                              icon: <History className="w-3.5 h-3.5 shrink-0" />,
                              onClick: () => openHistory(v),
                            },
                            ...(isManagerUp
                              ? [
                                  {
                                    key: 'status',
                                    label: 'Đổi trạng thái',
                                    icon: <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />,
                                    // [NV-04] Xe thất lạc chỉ ADMIN thanh lý được. Xe bảo dưỡng do hư hỏng
                                    // không có phiếu gara nên phải đổi ở đây; còn phiếu mở thì backend từ chối.
                                    disabled:
                                      ['RENTED', 'IN_TRANSIT', 'RESERVED'].includes(v.status) ||
                                      (v.status === 'LOST' && role !== 'ADMIN'),
                                    onClick: () => handleOpenStatusModal(v),
                                  },
                                ]
                              : []),
                            {
                              key: 'gps',
                              label: 'Xem định vị GPS',
                              icon: <Navigation className="w-3.5 h-3.5 shrink-0" />,
                              href: '/fleet/gps',
                            },
                            ...(isManagerUp
                              ? [
                                  {
                                    key: 'delete',
                                    label: 'Xóa xe',
                                    icon: <Trash2 className="w-3.5 h-3.5 shrink-0" />,
                                    variant: 'danger' as const,
                                    dividerBefore: true,
                                    onClick: () => setDeleteTarget(v),
                                  },
                                ]
                              : []),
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
                maxLength={20}
                // Xe cũ giữ nguyên biển số thì không bắt sửa lại định dạng
                pattern={formPlate === editingVehicle?.license_plate ? undefined : PLATE_PATTERN}
                title={PLATE_TITLE}
                value={formPlate}
                onChange={(e) => setFormPlate(plateChars(e.target.value))}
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
                disabled={!!lockedBranchId}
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
                <NumberInput
                  min={editingVehicle?.odometer ?? 0}
                  max={MAX_ODOMETER}
                  value={formOdo}
                  onChange={(v) => setFormOdo(v ?? 0)}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-muted mb-1">Chu kỳ bảo dưỡng (km)</label>
                <NumberInput
                  min={500}
                  step={500}
                  value={formMaintInterval}
                  onChange={(v) => setFormMaintInterval(v ?? 0)}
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
                {targetVehicle.status !== 'LOST' && (
                  <>
                    <option value="AVAILABLE">Sẵn sàng cho thuê</option>
                    <option value="CLEANING">Chờ rửa &amp; vệ sinh</option>
                  </>
                )}
                <option value="DECOMMISSIONED">Ngừng khai thác (Thanh lý)</option>
              </select>
              <p className="text-[11px] text-subtle">
                {targetVehicle.status === 'LOST'
                  ? 'Chỉ thanh lý khi không tìm lại được xe. Tìm lại được thì bấm "Đã tìm thấy xe" trong hồ sơ sự cố.'
                  : 'Gửi xe đi gara ngoài và nghiệm thu nhận lại xe được thực hiện qua phiếu bảo dưỡng (menu thao tác của từng xe) để lưu lịch sử chi phí.'}
              </p>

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

      {/* [FE-ADMIN-07] Gui gara ngoai / Nghiem thu nhan xe */}
      <Modal open={!!garageMode} onClose={() => setGarageMode(null)} closeDisabled={garageSaving} maxWidthClass="max-w-md">
        {garageMode && garageVehicle && (
          <form
            onSubmit={handleSubmitGarage}
            className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-4 shadow-overlay text-xs"
          >
            <h3 className="text-base font-medium text-ink">
              {garageMode === 'SEND' ? 'Gửi xe đi gara ngoài' : 'Nghiệm thu nhận xe từ gara'} ·{' '}
              <span className="font-mono">{garageVehicle.license_plate}</span>
            </h3>
            <p className="text-body leading-relaxed">
              {garageMode === 'SEND'
                ? 'Xe sẽ chuyển sang trạng thái Bảo dưỡng và không nhận khách cho đến khi nghiệm thu.'
                : 'Xe sẽ trở về trạng thái Sẵn sàng, mốc bảo dưỡng được tính lại từ ODO nghiệm thu.'}
            </p>
            <div className="space-y-1">
              <label className="block font-medium text-muted">Tên gara *</label>
              <input
                required
                disabled={garageMode === 'COMPLETE'}
                maxLength={150}
                pattern={NOT_BLANK_PATTERN}
                title={NOT_BLANK_TITLE}
                value={garageName}
                onChange={(e) => setGarageName(e.target.value)}
                placeholder="VD: Gara Honda Phát Tiến Đà Lạt"
                className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas disabled:bg-surface-soft"
              />
            </div>
            <div className="space-y-1">
              <label className="block font-medium text-muted">Hạng mục công việc *</label>
              <textarea
                required
                rows={2}
                value={workSummary}
                onChange={(e) => setWorkSummary(e.target.value)}
                className="w-full px-3 py-2 border border-hairline rounded-sm text-ink bg-canvas"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block font-medium text-muted">
                  {garageMode === 'SEND' ? 'Chi phí dự kiến (đ)' : 'Chi phí thực tế (đ) *'}
                </label>
                <NumberInput
                  min={0}
                  step={1000}
                  required={garageMode === 'COMPLETE'}
                  max={MAX_MONEY}
                  value={maintCost}
                  onChange={(v) => setMaintCost(v ?? 0)}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                />
              </div>
              {garageMode === 'COMPLETE' ? (
                <div className="space-y-1">
                  <label className="block font-medium text-muted">Ngày nhận xe *</label>
                  <input
                    type="date"
                    required
                    max={todayIso()}
                    value={completeDate}
                    onChange={(e) => setCompleteDate(e.target.value)}
                    className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas"
                  />
                </div>
              ) : (
                <div className="space-y-1">
                  <label className="block font-medium text-muted">ODO khi gửi</label>
                  <input
                    disabled
                    value={`${garageVehicle.odometer.toLocaleString('vi-VN')} km`}
                    className="w-full h-9 px-3 border border-hairline rounded-sm text-muted bg-surface-soft font-mono"
                  />
                </div>
              )}
            </div>
            {garageMode === 'COMPLETE' && (
              <div className="space-y-1">
                <label className="block font-medium text-muted">ODO khi nhận xe (km) *</label>
                <NumberInput
                  required
                  min={garageVehicle.odometer}
                  max={MAX_ODOMETER}
                  value={completeOdo}
                  onChange={(v) => setCompleteOdo(v ?? 0)}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                />
              </div>
            )}
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-hairline">
              <button
                type="button"
                onClick={() => setGarageMode(null)}
                disabled={garageSaving}
                className="h-9 px-3 rounded-md border border-hairline text-ink"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={garageSaving}
                className="h-9 px-3 rounded-md bg-primary hover:bg-primary-active text-on-primary font-medium disabled:opacity-60"
              >
                {garageSaving ? 'Đang lưu...' : garageMode === 'SEND' ? 'Lập phiếu gửi gara' : 'Xác nhận nghiệm thu'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Lich su bao duong */}
      <Modal open={!!historyVehicle} onClose={() => setHistoryVehicle(null)} maxWidthClass="max-w-2xl">
        {historyVehicle && (
          <div className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-4 shadow-overlay text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-medium text-ink">
                Lịch sử bảo dưỡng · <span className="font-mono">{historyVehicle.license_plate}</span>
              </h3>
              <button type="button" onClick={() => setHistoryVehicle(null)} className="text-subtle hover:text-ink">
                <X className="w-5 h-5" />
              </button>
            </div>
            {historyLoading ? (
              <div className="py-8 text-center text-subtle">Đang tải...</div>
            ) : historyRecords.length === 0 ? (
              <div className="py-8 text-center text-subtle">Xe chưa có phiếu bảo dưỡng nào</div>
            ) : (
              <div className="divide-y divide-hairline border border-hairline rounded-sm max-h-[420px] overflow-y-auto">
                {historyRecords.map((r) => (
                  <div key={r.record_id} className="p-3 flex items-start justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-medium text-ink">{r.garage_name}</div>
                      <div className="text-body">{r.work_summary}</div>
                      <div className="text-subtle">
                        Gửi {new Date(r.started_at || r.created_at).toLocaleDateString('vi-VN')}
                        {r.completed_at && ` · nhận ${new Date(r.completed_at).toLocaleDateString('vi-VN')}`}
                        {r.odo_at_maintenance ? ` · ODO ${Number(r.odo_at_maintenance).toLocaleString('vi-VN')} km` : ''}
                      </div>
                    </div>
                    <div className="text-right shrink-0 space-y-1">
                      <StatusBadge meta={MAINTENANCE_STATUS_META[r.status]} fallback={r.status} />
                      <div className="font-mono text-ink">{formatVnd(Number(r.cost))}</div>
                      {r.status === 'IN_PROGRESS' && isManagerUp && (
                        <button
                          type="button"
                          onClick={() => setCancelRecordTarget(r)}
                          className="text-danger hover:underline"
                        >
                          Hủy phiếu
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={!!cancelRecordTarget}
        variant="danger"
        title="Hủy phiếu gửi gara này?"
        description="Phiếu chuyển sang Đã hủy và xe trở về trạng thái Sẵn sàng cho thuê."
        confirmLabel="Xác nhận hủy phiếu"
        onCancel={() => setCancelRecordTarget(null)}
        onConfirm={handleConfirmCancelRecord}
      />

      <ConfirmModal
        open={!!deleteTarget}
        variant="danger"
        title={`Xóa xe ${deleteTarget?.license_plate}?`}
        description="Xe đang thuê, đã giữ chỗ hoặc đang điều chuyển sẽ không thể xóa. Thao tác này không thể hoàn tác."
        confirmLabel="Xác nhận xóa"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
      <ConfirmModal
        open={!!odoConfirm}
        variant="warning"
        title="ODO tăng nhiều bất thường, vẫn lưu?"
        description={
          odoConfirm
            ? `Xe ${odoConfirm.vehicle.license_plate} tăng từ ${odoConfirm.vehicle.odometer.toLocaleString('vi-VN')} km lên ${odoConfirm.odometer.toLocaleString('vi-VN')} km. Lưu rồi thì không giảm lại được.`
            : ''
        }
        confirmLabel="Đúng số này, lưu"
        cancelLabel="Sửa lại"
        onCancel={() => setOdoConfirm(null)}
        onConfirm={async () => {
          const save = odoConfirm?.save;
          setOdoConfirm(null);
          await save?.();
        }}
      />
    </div>
  );
}
