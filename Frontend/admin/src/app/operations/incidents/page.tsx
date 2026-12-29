'use client';

/**
 * [FE-ADMIN-08] Bien ban su co trong thoi gian thue
 * Lap bien ban tu hop dong dang thue, dinh kem anh, muc do, ben loi va 4 huong xu ly.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertOctagon,
  Plus,
  RefreshCw,
  Camera,
  X,
  CheckCircle2,
  Pencil,
  Trash2,
  MapPin,
  RotateCcw,
} from 'lucide-react';
import type {
  Branch,
  IncidentFaultParty,
  IncidentReport,
  IncidentResolutionType,
  IncidentSeverity,
  IncidentStatus,
  RentalAgreement,
  UserRole,
  Vehicle,
} from '@shared/types';
import Highlight from '@/components/Highlight';
import {
  fetchIncidents,
  createIncident,
  updateIncident,
  resolveIncident,
  recoverIncidentVehicle,
  deleteIncident,
  fetchReplacementVehicles,
} from '@/services/incident.service';
import { fetchBranches } from '@/services/branch.service';
import { fetchRentalAgreements } from '@/services/rental.service';
import { getAdminUser } from '@/services/api-client';
import { compressImageToDataUrl } from '@/lib/image-upload';
import { StatusBadge } from '@/lib/labels';
import Modal from '@/components/Modal';
import ConfirmModal from '@/components/ConfirmModal';
import RowActionMenu from '@/components/RowActionMenu';
import { useToast } from '@/components/ToastProvider';
import NumberInput from '@/components/NumberInput';
import { MAX_MONEY, MAX_ODOMETER, toLocalInput } from '@/lib/input-rules';
import { useLiveRefresh } from '@/lib/realtime';

const SEVERITY_META: Record<IncidentSeverity, { label: string; className: string; dotClass: string }> = {
  LOW: { label: 'Nhẹ', className: 'bg-slate-100 text-slate-700 border-slate-300', dotClass: 'bg-slate-400' },
  MEDIUM: { label: 'Trung bình', className: 'bg-warning-bg text-warning border-warning-border', dotClass: 'bg-warning' },
  HIGH: { label: 'Nghiêm trọng', className: 'bg-rose-50 text-rose-700 border-rose-200', dotClass: 'bg-rose-500' },
  CRITICAL: { label: 'Rất nghiêm trọng', className: 'bg-danger-bg text-danger border-danger-border', dotClass: 'bg-danger' },
};

const STATUS_META: Record<IncidentStatus, { label: string; className: string; dotClass: string }> = {
  OPEN: { label: 'Mới lập', className: 'bg-danger-bg text-danger border-danger-border', dotClass: 'bg-danger' },
  IN_PROGRESS: { label: 'Đang xử lý', className: 'bg-warning-bg text-warning border-warning-border', dotClass: 'bg-warning' },
  RESOLVED: { label: 'Đã xử lý', className: 'bg-success-bg text-success border-success-border', dotClass: 'bg-success' },
  CANCELLED: { label: 'Đã hủy', className: 'bg-slate-100 text-slate-600 border-slate-300', dotClass: 'bg-slate-400' },
};

const FAULT_LABEL: Record<IncidentFaultParty, string> = {
  CUSTOMER: 'Lỗi khách hàng',
  VEHICLE_TECHNICAL: 'Lỗi kỹ thuật xe',
  FORCE_MAJEURE: 'Bất khả kháng',
};

const RESOLUTION_LABEL: Record<IncidentResolutionType, string> = {
  CONTINUE: 'Tiếp tục chuyến đi',
  SWAP_VEHICLE: 'Đổi xe tương đương',
  TERMINATE_TRIP: 'Dừng chuyến, thu hồi xe',
  VEHICLE_LOST: 'Xe thất lạc',
};

/** Hạng mục của xe gặp sự cố. Biên bản cũ không ghi hạng mục thì chỉ suy ra được ở hợp đồng một xe. */
function incidentItem(inc: IncidentReport) {
  const items = inc.agreement?.items || [];
  if (inc.item_id) return items.find((it) => it.item_id === inc.item_id);
  if (inc.vehicle_id) return items.find((it) => it.vehicle_id === inc.vehicle_id);
  return items.length === 1 ? items[0] : undefined;
}

/** Xe của sự cố còn ở tay khách. Đã trả hoặc đã đổi sang xe khác thì chỉ còn chốt tiền và đóng hồ sơ. */
function isVehicleOut(inc: IncidentReport): boolean {
  const item = incidentItem(inc);
  return (
    item?.status === 'CHECKED_OUT' && (!inc.vehicle_id || inc.vehicle_id === item.vehicle_id)
  );
}

/** Khách đã trả đúng xe này: lỗi kỹ thuật thì hoàn được tiền thuê chưa dùng. Xe đã đổi thì khách vẫn đi tiếp. */
function isVehicleReturned(inc: IncidentReport): boolean {
  const item = incidentItem(inc);
  return item?.status === 'CHECKED_IN' && (!inc.vehicle_id || inc.vehicle_id === item.vehicle_id);
}

const vehiclesOut = (rental?: RentalAgreement) =>
  (rental?.items || []).filter((it) => it.status === 'CHECKED_OUT');

/** Hợp đồng một xe thì chọn sẵn; nhiều xe thì bắt buộc người lập biên bản chọn. */
const onlyVehicleOut = (rental?: RentalAgreement) => {
  const out = vehiclesOut(rental);
  return out.length === 1 ? out[0].vehicle_id || '' : '';
};

const MAX_PHOTOS = 6;
const shortId = (id: string) => `#${id.slice(0, 8).toUpperCase()}`;

export default function IncidentsPage() {
  const toast = useToast();
  const [incidents, setIncidents] = useState<IncidentReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<IncidentStatus | 'ALL'>('ALL');
  const [role, setRole] = useState<UserRole>('STAFF');
  const isManagerUp = role === 'ADMIN' || role === 'MANAGER';

  // Lap / sua bien ban
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<IncidentReport | null>(null);
  const [activeRentals, setActiveRentals] = useState<RentalAgreement[]>([]);
  const [agreementId, setAgreementId] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [occurredAt, setOccurredAt] = useState(toLocalInput(new Date()));
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [severity, setSeverity] = useState<IncidentSeverity>('MEDIUM');
  const [faultParty, setFaultParty] = useState<IncidentFaultParty>('CUSTOMER');
  const [garageQuote, setGarageQuote] = useState(0);
  const [photos, setPhotos] = useState<string[]>([]);
  // [BE1-13] Ảnh đã lưu là đường dẫn trong kho riêng tư: map sang link xem có thời hạn để hiển thị
  const [photoPreview, setPhotoPreview] = useState<Record<string, string>>({});
  const [photoBusy, setPhotoBusy] = useState(false);
  const [saving, setSaving] = useState(false);

  // Xu ly su co
  const [resolveTarget, setResolveTarget] = useState<IncidentReport | null>(null);
  const [resolution, setResolution] = useState<IncidentResolutionType>('CONTINUE');
  const [resolveFault, setResolveFault] = useState<IncidentFaultParty>('CUSTOMER');
  const [newVehicleId, setNewVehicleId] = useState('');
  const [markOldMaintenance, setMarkOldMaintenance] = useState(true);
  const [compensation, setCompensation] = useState(0);
  // Xe đã trả: chỉ chốt tiền, hoặc đóng hồ sơ không thu
  const [closeOnly, setCloseOnly] = useState(false);
  const [resolveNote, setResolveNote] = useState('');
  // [FE-ADMIN-16] Gắn với từng biên bản để danh sách tải chậm không lẫn sang biên bản khác
  const [replacements, setReplacements] = useState<{ incidentId: string; vehicles?: Vehicle[]; error?: string }>({
    incidentId: '',
  });
  const [resolving, setResolving] = useState(false);

  // [NV-04] Ghi nhận tìm thấy xe đã chốt mất
  const [recoverTarget, setRecoverTarget] = useState<IncidentReport | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchesError, setBranchesError] = useState('');
  const [recoverBranchId, setRecoverBranchId] = useState('');
  const [recoverOdometer, setRecoverOdometer] = useState('0');
  const [recoverDamaged, setRecoverDamaged] = useState(false);
  const [recoverNote, setRecoverNote] = useState('');
  const [recoverPhotos, setRecoverPhotos] = useState<string[]>([]);
  const [recoverPhotoBusy, setRecoverPhotoBusy] = useState(false);
  const [recovering, setRecovering] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<IncidentReport | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<string | null>(null);

  /** Lần tải mới nhất; kết quả của lần tải cũ hơn (vd. bộ lọc trước) bị bỏ. */
  const latestLoad = useRef(0);
  const loadData = useCallback(async (silent = false) => {
    const load = ++latestLoad.current;
    if (!silent) setLoading(true);
    try {
      const list = await fetchIncidents(statusFilter === 'ALL' ? {} : { status: statusFilter });
      if (load === latestLoad.current) setIncidents(list);
    } catch (err: any) {
      if (!silent) toast.error('Không tải được biên bản sự cố', err.message);
    } finally {
      if (load === latestLoad.current) setLoading(false);
    }
    // toast khong on dinh giua cac lan render -> khong dua vao deps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useLiveRefresh(['incidents'], () => loadData(true));

  const loadActiveRentals = async () => {
    const [checkedOut, processing] = await Promise.all([
      fetchRentalAgreements({ status: 'CHECKED_OUT' }),
      fetchRentalAgreements({ status: 'INCIDENT_PROCESSING' }),
    ]);
    const list = [...checkedOut, ...processing];
    setActiveRentals(list);
    return list;
  };

  const openCreate = async (presetAgreementId?: string) => {
    setEditing(null);
    setOccurredAt(toLocalInput(new Date()));
    setLocation('');
    setDescription('');
    setSeverity('MEDIUM');
    setFaultParty('CUSTOMER');
    setGarageQuote(0);
    setPhotos([]);
    setPhotoPreview({});
    try {
      const list = await loadActiveRentals();
      const preset = list.find((a) => a.agreement_id === presetAgreementId) || list[0];
      setAgreementId(preset?.agreement_id || '');
      setVehicleId(onlyVehicleOut(preset));
    } catch (err: any) {
      toast.error('Không tải được hợp đồng đang thuê', err.message);
    }
    setFormOpen(true);
  };

  // Mo nhanh tu trang hop dong: /operations/incidents?agreementId=...
  useEffect(() => {
    setRole((getAdminUser()?.role as UserRole) || 'STAFF');
    const preset = new URLSearchParams(window.location.search).get('agreementId');
    if (preset) openCreate(preset);
    // chi chay 1 lan khi vao trang
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openEdit = (inc: IncidentReport) => {
    setEditing(inc);
    setAgreementId(inc.agreement_id);
    setVehicleId(inc.vehicle_id || '');
    setOccurredAt(toLocalInput(new Date(inc.occurred_at)));
    setLocation(inc.location || '');
    setDescription(inc.description);
    setSeverity(inc.severity);
    setFaultParty(inc.fault_party);
    setGarageQuote(Number(inc.garage_quote_amount) || 0);
    setPhotos(inc.photos || []);
    setPhotoPreview(
      Object.fromEntries(
        (inc.photos || []).map((p, i) => [p, inc.photo_urls?.[i] || p] as [string, string]),
      ),
    );
    setFormOpen(true);
  };

  const handleAddPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    const room = MAX_PHOTOS - photos.length;
    if (room <= 0) {
      toast.warning(`Tối đa ${MAX_PHOTOS} ảnh mỗi biên bản`);
      return;
    }
    setPhotoBusy(true);
    try {
      const picked = Array.from(files).slice(0, room);
      const compressed = await Promise.all(picked.map((f) => compressImageToDataUrl(f)));
      setPhotos((prev) => [...prev, ...compressed]);
    } catch (err: any) {
      toast.error('Không thêm được ảnh', err.message);
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim()) return;
    setSaving(true);
    try {
      if (editing) {
        await updateIncident(editing.incident_id, {
          location: location.trim() || undefined,
          description: description.trim(),
          photos,
          severity,
          fault_party: faultParty,
          garage_quote_amount: Math.max(0, Number(garageQuote) || 0),
          status: editing.status === 'OPEN' ? 'IN_PROGRESS' : undefined,
        }, editing.agreement_id);
        toast.success('Đã cập nhật biên bản sự cố');
      } else {
        if (!agreementId) throw new Error('Vui lòng chọn hợp đồng đang thuê');
        if (!vehicleId) throw new Error('Vui lòng chọn xe gặp sự cố');
        await createIncident({
          agreement_id: agreementId,
          vehicle_id: vehicleId || undefined,
          occurred_at: new Date(occurredAt).toISOString(),
          location: location.trim() || undefined,
          description: description.trim(),
          photos,
          severity,
          fault_party: faultParty,
          garage_quote_amount: Math.max(0, Number(garageQuote) || 0),
        });
        toast.success('Đã lập biên bản sự cố', 'Hợp đồng chuyển sang trạng thái xử lý sự cố.');
      }
      setFormOpen(false);
      loadData();
    } catch (err: any) {
      toast.error('Không lưu được biên bản', err.message);
    } finally {
      setSaving(false);
    }
  };

  const openResolve = async (inc: IncidentReport) => {
    setResolveTarget(inc);
    setResolution('CONTINUE');
    setResolveFault(inc.fault_party);
    setNewVehicleId('');
    setMarkOldMaintenance(true);
    setCompensation(inc.fault_party === 'CUSTOMER' ? Number(inc.garage_quote_amount) || 0 : 0);
    setCloseOnly(false);
    setResolveNote('');

    const incidentId = inc.incident_id;
    const item = incidentItem(inc);
    setReplacements({ incidentId });
    if (!item || !isVehicleOut(inc)) return;
    let loaded: { vehicles?: Vehicle[]; error?: string };
    try {
      loaded = { vehicles: await fetchReplacementVehicles(inc.agreement_id, item.item_id) };
    } catch (err: any) {
      loaded = { error: err.message };
    }
    setReplacements((cur) => (cur.incidentId === incidentId ? { incidentId, ...loaded } : cur));
  };

  const handleResolve = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolveTarget) return;
    // Xe đã trả mà lỗi do kỹ thuật: hoàn phần tiền thuê chưa dùng, tính tới lúc khách trả xe
    const resolutionType: IncidentResolutionType = targetOut
      ? resolution
      : settles && technicalFault
        ? 'TERMINATE_TRIP'
        : 'CONTINUE';
    setResolving(true);
    try {
      await resolveIncident(resolveTarget.incident_id, {
        resolution_type: resolutionType,
        fault_party: resolveFault,
        new_vehicle_id: resolutionType === 'SWAP_VEHICLE' ? newVehicleId || undefined : undefined,
        mark_old_vehicle_maintenance:
          resolutionType === 'SWAP_VEHICLE' ? markOldMaintenance : undefined,
        compensation_amount: showCompensation ? Math.max(0, Number(compensation) || 0) : 0,
        resolution_note: resolveNote.trim() || undefined,
      });
      toast.success('Đã xử lý sự cố', targetOut ? RESOLUTION_LABEL[resolution] : 'Đã đóng hồ sơ');
      setResolveTarget(null);
      loadData();
    } catch (err: any) {
      toast.error('Không xử lý được sự cố', err.message);
    } finally {
      setResolving(false);
    }
  };

  const recoverMinOdometer = recoverTarget
    ? Math.max(
        Number(incidentItem(recoverTarget)?.checkout_odometer) || 0,
        Number(recoverTarget.vehicle?.odometer) || 0,
      )
    : 0;

  const openRecover = async (inc: IncidentReport) => {
    const minOdo = Math.max(
      Number(incidentItem(inc)?.checkout_odometer) || 0,
      Number(inc.vehicle?.odometer) || 0,
    );
    setRecoverTarget(inc);
    setRecoverOdometer(String(minOdo));
    setRecoverDamaged(false);
    setRecoverNote('');
    setRecoverPhotos([]);
    setBranchesError('');
    setRecoverBranchId(inc.agreement?.return_branch_id || inc.agreement?.pickup_branch_id || '');
    if (role !== 'ADMIN') return;
    try {
      const list = await fetchBranches(false);
      setBranches(list);
      const preferred = inc.agreement?.return_branch_id || inc.agreement?.pickup_branch_id;
      const validPreferred = list.find((b) => b.branch_id === preferred)?.branch_id;
      setRecoverBranchId(validPreferred || list[0]?.branch_id || '');
    } catch (err: any) {
      setBranchesError(err?.message || 'Không tải được danh sách chi nhánh');
    }
  };

  const handleAddRecoverPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    const room = MAX_PHOTOS - recoverPhotos.length;
    if (room <= 0) {
      toast.warning(`Tối đa ${MAX_PHOTOS} ảnh`);
      return;
    }
    setRecoverPhotoBusy(true);
    try {
      const picked = Array.from(files).slice(0, room);
      const compressed = await Promise.all(picked.map((f) => compressImageToDataUrl(f)));
      setRecoverPhotos((prev) => [...prev, ...compressed]);
    } catch (err: any) {
      toast.error('Không thêm được ảnh', err.message);
    } finally {
      setRecoverPhotoBusy(false);
    }
  };

  const handleRecover = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recoverTarget) return;
    const itemId = recoverTarget.item_id || incidentItem(recoverTarget)?.item_id;
    if (!itemId) {
      toast.error('Không xác định được hạng mục xe của biên bản này');
      return;
    }
    if (role === 'ADMIN' && !recoverBranchId) {
      toast.error('Vui lòng chọn trạm nhận xe');
      return;
    }
    const odo = Number(recoverOdometer);
    if (!Number.isInteger(odo) || odo < recoverMinOdometer) {
      toast.error(`Số ODO phải là số nguyên từ ${recoverMinOdometer.toLocaleString('vi-VN')} trở lên`);
      return;
    }
    if (recoverPhotos.length === 0) {
      toast.error('Cần tải lên ít nhất 1 ảnh chụp tình trạng xe khi tìm thấy');
      return;
    }
    setRecovering(true);
    try {
      await recoverIncidentVehicle(
        recoverTarget.incident_id,
        recoverTarget.agreement_id,
        itemId,
        {
          ...(role === 'ADMIN' ? { branch_id: recoverBranchId } : {}),
          odometer: odo,
          photos: recoverPhotos,
          is_damaged: recoverDamaged,
          note: recoverNote.trim() || undefined,
        },
      );
      toast.success(
        'Đã ghi nhận tìm thấy xe',
        recoverDamaged
          ? 'Xe đã chuyển sang Bảo dưỡng; khoản bồi thường đã được hủy hoặc tạo khoản hoàn.'
          : 'Xe đã chuyển sang Vệ sinh; khoản bồi thường đã được hủy hoặc tạo khoản hoàn.',
      );
      setRecoverTarget(null);
      loadData();
    } catch (err: any) {
      toast.error('Không ghi nhận được tìm thấy xe', err.message);
    } finally {
      setRecovering(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteIncident(deleteTarget.incident_id);
      toast.success('Đã xóa biên bản sự cố');
      loadData();
    } catch (err: any) {
      toast.error('Không xóa được biên bản', err.message);
    } finally {
      setDeleteTarget(null);
    }
  };

  const selectedOut = vehiclesOut(activeRentals.find((a) => a.agreement_id === agreementId));
  const pickedUpAt = selectedOut.find((it) => it.vehicle_id === vehicleId)?.actual_pickup_at;
  const targetOut = !!resolveTarget && isVehicleOut(resolveTarget);
  const technicalFault = resolveFault === 'VEHICLE_TECHNICAL';
  // Hồ sơ của xe không còn ở tay khách: thu bồi thường, hoặc hoàn tiền thuê nếu xe đã trả vì lỗi kỹ thuật
  const canSettle = !technicalFault || (!!resolveTarget && isVehicleReturned(resolveTarget));
  const settles = canSettle && !closeOnly;
  const compensationRequired = targetOut ? resolution === 'VEHICLE_LOST' : true;
  // Lỗi kỹ thuật của xe thì không thu tiền khách
  const showCompensation = targetOut
    ? resolution === 'VEHICLE_LOST' || !technicalFault
    : settles && !technicalFault;
  const inputCls = 'w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas';

  return (
    <div className="space-y-6 font-sans">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-medium text-ink tracking-tight">Biên bản sự cố khi thuê</h1>
          <p className="text-sm text-muted mt-0.5">
            Ghi nhận tai nạn, hỏng hóc, mất xe trong thời gian thuê và chọn hướng xử lý
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => openCreate()}
            className="h-10 px-4 rounded-md bg-primary hover:bg-primary-active text-on-primary text-sm font-medium inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Lập biên bản
          </button>
          <button
            onClick={() => loadData()}
            disabled={loading}
            className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
            Làm mới
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1">
        {(['ALL', 'OPEN', 'IN_PROGRESS', 'RESOLVED'] as const).map((s) => (
          <button
            key={s}
            onClick={() => setStatusFilter(s)}
            className={`px-3 py-1.5 text-xs font-medium rounded-sm ${
              statusFilter === s ? 'bg-ink text-white' : 'text-muted hover:text-ink hover:bg-surface-soft'
            }`}
          >
            {s === 'ALL' ? 'Tất cả' : STATUS_META[s].label}
          </button>
        ))}
      </div>

      <div className="bg-canvas border border-hairline rounded-md overflow-hidden shadow-subtle">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-soft border-b border-hairline text-muted">
              <tr>
                <th className="px-3 py-3">Biên bản</th>
                <th className="px-3 py-3">Hợp đồng / Xe</th>
                <th className="px-3 py-3">Mô tả</th>
                <th className="px-3 py-3 text-center">Mức độ</th>
                <th className="px-3 py-3 text-center">Trạng thái</th>
                <th className="px-3 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-3 py-10 text-center text-subtle">
                    Đang tải...
                  </td>
                </tr>
              ) : incidents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-10 text-center text-subtle">
                    Chưa có biên bản sự cố nào
                  </td>
                </tr>
              ) : (
                incidents.map((inc) => {
                  const open = inc.status === 'OPEN' || inc.status === 'IN_PROGRESS';
                  return (
                    <tr key={inc.incident_id} className="align-top hover:bg-surface-soft/40">
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="font-mono font-semibold text-ink">{shortId(inc.incident_id)}</div>
                        <div className="text-subtle mt-0.5">{new Date(inc.occurred_at).toLocaleString('vi-VN')}</div>
                        {inc.location && (
                          <div className="text-subtle mt-0.5 inline-flex items-center gap-1">
                            <MapPin className="w-3 h-3" />
                            {inc.location}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-mono text-ink">HĐ {shortId(inc.agreement_id)}</div>
                        {inc.vehicle?.license_plate && (
                          <div className="font-mono text-muted mt-0.5">{inc.vehicle.license_plate}</div>
                        )}
                        <div className="text-subtle mt-0.5">{FAULT_LABEL[inc.fault_party]}</div>
                      </td>
                      <td className="px-3 py-3 max-w-xs">
                        <div className="text-body leading-relaxed">{inc.description}</div>
                        {inc.photos?.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {inc.photos.map((path, i) => {
                              const src = inc.photo_urls?.[i] || path;
                              return (
                              <button key={i} type="button" onClick={() => setPreviewPhoto(src)}>
                                <img
                                  src={src}
                                  alt={`Ảnh sự cố ${i + 1}`}
                                  className="w-10 h-10 object-cover rounded-xs border border-hairline"
                                />
                              </button>
                              );
                            })}
                          </div>
                        )}
                        {inc.resolution_type && (
                          <div className="mt-1.5 text-[11px] text-success">
                            <Highlight>
                              {RESOLUTION_LABEL[inc.resolution_type]}
                              {Number(inc.compensation_amount) > 0 &&
                                ` · bồi thường ${Number(inc.compensation_amount).toLocaleString('vi-VN')} đ`}
                              {Number(inc.refund_amount) > 0 &&
                                ` · hoàn ${Number(inc.refund_amount).toLocaleString('vi-VN')} đ`}
                              {inc.vehicle_found_at &&
                                ` · Đã tìm thấy xe (${new Date(inc.vehicle_found_at).toLocaleString('vi-VN')})`}
                            </Highlight>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-center">
                        <StatusBadge meta={SEVERITY_META[inc.severity]} fallback={inc.severity} />
                        {Number(inc.garage_quote_amount) > 0 && (
                          <div className="text-[11px] text-subtle mt-1 font-mono">
                            Báo giá {Number(inc.garage_quote_amount).toLocaleString('vi-VN')} đ
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-center">
                        <StatusBadge meta={STATUS_META[inc.status]} fallback={inc.status} />
                      </td>
                      <td className="px-3 py-3 text-right">
                        {open ? (
                          <RowActionMenu
                            header={`Biên bản ${shortId(inc.incident_id)}`}
                            ariaLabel="Thao tác biên bản sự cố"
                            items={[
                              ...(isManagerUp
                                ? [
                                    {
                                      key: 'resolve',
                                      label: 'Xử lý sự cố',
                                      icon: <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />,
                                      variant: 'primary' as const,
                                      onClick: () => openResolve(inc),
                                    },
                                  ]
                                : []),
                              {
                                key: 'edit',
                                label: 'Cập nhật biên bản',
                                icon: <Pencil className="w-3.5 h-3.5 shrink-0" />,
                                onClick: () => openEdit(inc),
                              },
                              ...(isManagerUp
                                ? [
                                    {
                                      key: 'delete',
                                      label: 'Xóa biên bản',
                                      icon: <Trash2 className="w-3.5 h-3.5 shrink-0" />,
                                      variant: 'danger' as const,
                                      dividerBefore: true,
                                      onClick: () => setDeleteTarget(inc),
                                    },
                                  ]
                                : []),
                            ]}
                          />
                        ) : isManagerUp &&
                          inc.status === 'RESOLVED' &&
                          inc.resolution_type === 'VEHICLE_LOST' &&
                          !inc.vehicle_found_at ? (
                          <button
                            type="button"
                            onClick={() => openRecover(inc)}
                            className="h-8 px-2.5 rounded-sm bg-primary hover:bg-primary-active text-on-primary text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Đã tìm thấy xe
                          </button>
                        ) : (
                          <span className="text-subtle px-2">--</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Lap / sua bien ban */}
      <Modal open={formOpen} onClose={() => setFormOpen(false)} closeDisabled={saving} maxWidthClass="max-w-lg">
        <form
          onSubmit={handleSubmitForm}
          className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-4 shadow-overlay text-xs"
        >
          <div className="flex items-center justify-between pb-3 border-b border-hairline">
            <h3 className="text-base font-medium text-ink inline-flex items-center gap-2">
              <AlertOctagon className="w-4 h-4 text-danger" />
              {editing ? `Cập nhật biên bản ${shortId(editing.incident_id)}` : 'Lập biên bản sự cố'}
            </h3>
            <button type="button" onClick={() => setFormOpen(false)} className="text-subtle hover:text-ink">
              <X className="w-5 h-5" />
            </button>
          </div>

          {!editing && (
            <div className="space-y-1">
              <label className="block font-medium text-muted">Hợp đồng đang thuê *</label>
              <select
                required
                value={agreementId}
                onChange={(e) => {
                  setAgreementId(e.target.value);
                  const ag = activeRentals.find((a) => a.agreement_id === e.target.value);
                  setVehicleId(onlyVehicleOut(ag));
                }}
                className={inputCls}
              >
                {activeRentals.length === 0 && <option value="">Không có hợp đồng nào đang thuê</option>}
                {activeRentals.map((a) => (
                  <option key={a.agreement_id} value={a.agreement_id}>
                    {shortId(a.agreement_id)} · {a.customer?.full_name || a.customer_id.slice(0, 8)}
                  </option>
                ))}
              </select>
              {selectedOut.length > 1 && (
                <select
                  required
                  value={vehicleId}
                  onChange={(e) => setVehicleId(e.target.value)}
                  aria-label="Xe gặp sự cố"
                  className={inputCls}
                >
                  <option value="">Chọn xe gặp sự cố *</option>
                  {selectedOut.map((it) => (
                    <option key={it.item_id} value={it.vehicle_id || ''}>
                      {it.vehicle?.license_plate || it.vehicle_id?.slice(0, 8) || 'Chưa gán xe'}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block font-medium text-muted">Thời điểm xảy ra *</label>
              <input
                type="datetime-local"
                required
                min={pickedUpAt ? toLocalInput(new Date(pickedUpAt)) : undefined}
                max={toLocalInput(new Date())}
                title="Từ lúc giao xe đến hiện tại"
                value={occurredAt}
                onChange={(e) => setOccurredAt(e.target.value)}
                disabled={!!editing}
                className={inputCls}
              />
            </div>
            <div className="space-y-1">
              <label className="block font-medium text-muted">Địa điểm</label>
              <input
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="VD: Đèo Prenn, Đà Lạt"
                className={inputCls}
              />
            </div>
            <div className="space-y-1">
              <label className="block font-medium text-muted">Mức độ</label>
              <select value={severity} onChange={(e) => setSeverity(e.target.value as IncidentSeverity)} className={inputCls}>
                {(Object.keys(SEVERITY_META) as IncidentSeverity[]).map((k) => (
                  <option key={k} value={k}>
                    {SEVERITY_META[k].label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="block font-medium text-muted">Bên có lỗi</label>
              <select
                value={faultParty}
                onChange={(e) => setFaultParty(e.target.value as IncidentFaultParty)}
                className={inputCls}
              >
                {(Object.keys(FAULT_LABEL) as IncidentFaultParty[]).map((k) => (
                  <option key={k} value={k}>
                    {FAULT_LABEL[k]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label className="block font-medium text-muted">Mô tả sự cố *</label>
            <textarea
              required
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Diễn biến, hư hỏng ghi nhận, lời khai của khách..."
              className="w-full px-3 py-2 border border-hairline rounded-sm text-ink bg-canvas"
            />
          </div>

          <div className="space-y-1">
            <label className="block font-medium text-muted">Báo giá gara (đ)</label>
            <NumberInput
              min={0}
              step={1000}
              max={MAX_MONEY}
              value={garageQuote}
              onChange={(v) => setGarageQuote(v ?? 0)}
              className={`${inputCls} font-mono`}
            />
          </div>

          <div className="space-y-1.5">
            <label className="block font-medium text-muted">
              Ảnh hiện trường ({photos.length}/{MAX_PHOTOS})
            </label>
            <div className="flex flex-wrap gap-2">
              {photos.map((src, i) => (
                <div key={i} className="relative">
                  <img src={photoPreview[src] || src} alt={`Ảnh ${i + 1}`} className="w-16 h-16 object-cover rounded-xs border border-hairline" />
                  <button
                    type="button"
                    onClick={() => setPhotos((prev) => prev.filter((_, idx) => idx !== i))}
                    className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-ink text-white flex items-center justify-center"
                    aria-label="Bỏ ảnh"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
              {photos.length < MAX_PHOTOS && (
                <label
                  className={`w-16 h-16 rounded-xs border border-dashed border-hairline flex flex-col items-center justify-center text-subtle cursor-pointer hover:bg-surface-soft ${
                    photoBusy ? 'opacity-50 pointer-events-none' : ''
                  }`}
                >
                  <Camera className="w-4 h-4" />
                  <span className="text-[10px] mt-0.5">{photoBusy ? 'Đang nén' : 'Thêm ảnh'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      handleAddPhotos(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
              )}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-hairline">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              disabled={saving}
              className="h-9 px-3 rounded-md border border-hairline text-ink"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving || photoBusy || (!editing && !agreementId)}
              className="h-9 px-3 rounded-md bg-primary hover:bg-primary-active text-on-primary font-medium disabled:opacity-60"
            >
              {saving ? 'Đang lưu...' : editing ? 'Lưu thay đổi' : 'Lập biên bản'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Xu ly su co */}
      <Modal open={!!resolveTarget} onClose={() => setResolveTarget(null)} closeDisabled={resolving} maxWidthClass="max-w-md">
        {resolveTarget && (
          <form
            onSubmit={handleResolve}
            className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-4 shadow-overlay text-xs"
          >
            <h3 className="text-base font-medium text-ink">Xử lý sự cố {shortId(resolveTarget.incident_id)}</h3>
            {!targetOut && (
              <p className="text-muted">
                Xe của sự cố không còn ở tay khách, nên chỉ cần chốt tiền và đóng hồ sơ. Xe và hợp đồng giữ
                nguyên trạng thái.
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              {(targetOut
                ? (Object.keys(RESOLUTION_LABEL) as IncidentResolutionType[]).map((k) => ({
                    key: k as string,
                    label: RESOLUTION_LABEL[k],
                    active: resolution === k,
                    select: () => setResolution(k),
                  }))
                : [
                    ...(canSettle
                      ? [
                          {
                            key: 'settle',
                            label: technicalFault ? 'Hoàn tiền thuê chưa dùng' : 'Chốt tiền bồi thường',
                            active: settles,
                            select: () => setCloseOnly(false),
                          },
                        ]
                      : []),
                    {
                      key: 'close',
                      label: 'Đóng, không thu tiền',
                      active: !settles,
                      select: () => setCloseOnly(true),
                    },
                  ]
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={opt.active}
                  onClick={opt.select}
                  className={`h-9 px-2 rounded-sm border text-left ${
                    opt.active ? 'border-ink bg-surface-soft text-ink font-medium' : 'border-hairline text-muted'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="space-y-1">
              <label className="block font-medium text-muted">Bên có lỗi (chốt)</label>
              <select
                value={resolveFault}
                onChange={(e) => setResolveFault(e.target.value as IncidentFaultParty)}
                className={inputCls}
              >
                {(Object.keys(FAULT_LABEL) as IncidentFaultParty[]).map((k) => (
                  <option key={k} value={k}>
                    {FAULT_LABEL[k]}
                  </option>
                ))}
              </select>
            </div>

            {targetOut && resolution === 'SWAP_VEHICLE' && (
              <div className="space-y-1">
                <label className="block font-medium text-muted">Xe thay thế (đang sẵn sàng) *</label>
                <select required value={newVehicleId} onChange={(e) => setNewVehicleId(e.target.value)} className={inputCls}>
                  <option value="">
                    {!replacements.vehicles && !replacements.error ? 'Đang tải danh sách xe' : 'Chọn xe'}
                  </option>
                  {replacements.vehicles?.map((v) => (
                    <option key={v.vehicle_id} value={v.vehicle_id}>
                      {v.license_plate} · {v.model?.model_name || ''} · {v.branch?.branch_name || ''}
                    </option>
                  ))}
                </select>
                {replacements.error && (
                  <p className="text-danger">Không tải được xe thay thế: {replacements.error}</p>
                )}
                {replacements.vehicles?.length === 0 && (
                  <p className="text-warning">
                    Trạm nhận và trạm trả của hợp đồng không có xe sẵn sàng cùng dòng, hoặc giá bằng hay cao hơn,
                    còn bảo hiểm đến ngày trả.
                  </p>
                )}
                <label className="inline-flex items-center gap-2 text-body mt-1">
                  <input
                    type="checkbox"
                    checked={markOldMaintenance}
                    onChange={(e) => setMarkOldMaintenance(e.target.checked)}
                  />
                  Chuyển xe cũ sang Bảo dưỡng
                </label>
              </div>
            )}

            {showCompensation && (
              <div className="space-y-1">
                <label className="block font-medium text-muted">
                  Bồi thường thu khách (đ){compensationRequired ? ' *' : ''}
                </label>
                <NumberInput
                  // Khoản nợ dưới 1.000đ thì không thu được
                  min={compensationRequired || compensation > 0 ? 1000 : 0}
                  max={MAX_MONEY}
                  required={compensationRequired}
                  value={compensation}
                  onChange={(v) => setCompensation(v ?? 0)}
                  className={`${inputCls} font-mono`}
                />
                <p className="text-[11px] text-subtle">
                  Lớn hơn 0 thì ghi thành công nợ của khách và khóa quyền thuê đến khi trả hết.
                </p>
              </div>
            )}
            {targetOut && resolution === 'TERMINATE_TRIP' && !technicalFault && (
              <p className="text-[11px] text-subtle">
                Nếu lúc xảy ra sự cố xe đã quá giờ hẹn trả, hệ thống tự ghi thêm công nợ phí trả trễ.
              </p>
            )}
            {technicalFault && (targetOut ? resolution === 'TERMINATE_TRIP' : settles) && (
              <p className="text-[11px] text-subtle">
                Hệ thống tự tính tiền thuê chưa dùng của xe này: trừ vào số hợp đồng còn thiếu trước, phần dư
                thành khoản chờ hoàn cho khách.
              </p>
            )}

            <div className="space-y-1">
              <label className="block font-medium text-muted">Ghi chú xử lý</label>
              <textarea
                rows={2}
                value={resolveNote}
                onChange={(e) => setResolveNote(e.target.value)}
                className="w-full px-3 py-2 border border-hairline rounded-sm text-ink bg-canvas"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-hairline">
              <button
                type="button"
                onClick={() => setResolveTarget(null)}
                disabled={resolving}
                className="h-9 px-3 rounded-md border border-hairline text-ink"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={resolving}
                className="h-9 px-3 rounded-md bg-primary hover:bg-primary-active text-on-primary font-medium disabled:opacity-60"
              >
                {resolving ? 'Đang xử lý...' : 'Xác nhận xử lý'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={!!recoverTarget}
        onClose={() => setRecoverTarget(null)}
        closeDisabled={recovering}
        maxWidthClass="max-w-md"
      >
        {recoverTarget && (
          <form
            onSubmit={handleRecover}
            className="bg-canvas border border-hairline rounded-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-overlay text-xs"
          >
            <div className="flex items-center justify-between pb-3 border-b border-hairline">
              <h3 className="text-base font-medium text-ink inline-flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-primary" />
                Đã tìm thấy xe {recoverTarget.vehicle?.license_plate || shortId(recoverTarget.incident_id)}
              </h3>
              <button
                type="button"
                onClick={() => setRecoverTarget(null)}
                disabled={recovering}
                className="text-subtle hover:text-ink"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-muted">
              Xe được đưa về trạm để vệ sinh hoặc bảo dưỡng. Khoản bồi thường mất xe chưa trả sẽ tự hủy; đã trả
              sẽ tạo khoản chờ hoàn cho khách. Tiền thuê quá hạn giữ nguyên.
            </p>

            {role === 'ADMIN' ? (
              <div className="space-y-1">
                <label className="block font-medium text-muted">Trạm nhận xe *</label>
                <select
                  required
                  value={recoverBranchId}
                  onChange={(e) => setRecoverBranchId(e.target.value)}
                  className={inputCls}
                >
                  <option value="">Chọn chi nhánh nhận xe</option>
                  {branches.map((b) => (
                    <option key={b.branch_id} value={b.branch_id}>
                      {b.branch_name}
                    </option>
                  ))}
                </select>
                {branchesError && <p className="text-danger">{branchesError}</p>}
              </div>
            ) : (
              <p className="text-[11px] text-subtle">Xe sẽ được ghi nhận về chi nhánh bạn đang phụ trách.</p>
            )}

            <div className="space-y-1">
              <label className="block font-medium text-muted">Số ODO khi nhận lại *</label>
              <NumberInput
                required
                min={recoverMinOdometer}
                max={MAX_ODOMETER}
                value={recoverOdometer}
                onChange={(v) => setRecoverOdometer(v?.toString() ?? '')}
                className={`${inputCls} font-mono`}
              />
              <p className="text-[11px] text-subtle">
                <Highlight>Lần ghi gần nhất: {recoverMinOdometer.toLocaleString('vi-VN')} km</Highlight>
              </p>
            </div>

            <label className="inline-flex items-center gap-2 text-body">
              <input
                type="checkbox"
                checked={recoverDamaged}
                onChange={(e) => setRecoverDamaged(e.target.checked)}
              />
              Xe bị hư hỏng (đưa vào Bảo dưỡng thay vì Vệ sinh)
            </label>

            <div className="space-y-1.5">
              <label className="block font-medium text-muted">
                Ảnh tình trạng xe khi tìm thấy * ({recoverPhotos.length}/{MAX_PHOTOS})
              </label>
              <div className="flex flex-wrap gap-2">
                {recoverPhotos.map((src, i) => (
                  <div key={i} className="relative">
                    <img
                      src={src}
                      alt={`Ảnh xe tìm thấy ${i + 1}`}
                      className="w-16 h-16 object-cover rounded-xs border border-hairline"
                    />
                    <button
                      type="button"
                      onClick={() => setRecoverPhotos((prev) => prev.filter((_, idx) => idx !== i))}
                      className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-ink text-white flex items-center justify-center"
                      aria-label="Bỏ ảnh"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
                {recoverPhotos.length < MAX_PHOTOS && (
                  <label
                    className={`w-16 h-16 rounded-xs border border-dashed border-hairline flex flex-col items-center justify-center text-subtle cursor-pointer hover:bg-surface-soft ${
                      recoverPhotoBusy ? 'opacity-50 pointer-events-none' : ''
                    }`}
                  >
                    <Camera className="w-4 h-4" />
                    <span className="text-[10px] mt-0.5">{recoverPhotoBusy ? 'Đang nén' : 'Thêm ảnh'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      capture="environment"
                      className="hidden"
                      onChange={(e) => {
                        handleAddRecoverPhotos(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                )}
              </div>
            </div>

            <div className="space-y-1">
              <label className="block font-medium text-muted">Ghi chú tình trạng xe</label>
              <textarea
                rows={2}
                maxLength={500}
                value={recoverNote}
                onChange={(e) => setRecoverNote(e.target.value)}
                placeholder="Ghi chú nơi tìm thấy, tình trạng xe, phụ kiện còn lại..."
                className="w-full px-3 py-2 border border-hairline rounded-sm text-ink bg-canvas"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-hairline">
              <button
                type="button"
                onClick={() => setRecoverTarget(null)}
                disabled={recovering}
                className="h-9 px-3 rounded-md border border-hairline text-ink"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={recovering || recoverPhotoBusy || recoverPhotos.length === 0}
                className="h-9 px-3 rounded-md bg-primary hover:bg-primary-active text-on-primary font-medium disabled:opacity-60"
              >
                {recovering ? 'Đang lưu...' : 'Xác nhận đã tìm thấy'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmModal
        open={!!deleteTarget}
        variant="danger"
        title="Xóa biên bản sự cố này?"
        description="Nếu hợp đồng không còn sự cố nào đang mở, hợp đồng sẽ trở lại trạng thái đang thuê."
        confirmLabel="Xác nhận xóa"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />

      <Modal open={!!previewPhoto} onClose={() => setPreviewPhoto(null)} maxWidthClass="max-w-2xl">
        {previewPhoto && (
          <div className="bg-canvas rounded-lg p-2">
            <img src={previewPhoto} alt="Ảnh sự cố" className="w-full h-auto rounded-sm" />
          </div>
        )}
      </Modal>
    </div>
  );
}
