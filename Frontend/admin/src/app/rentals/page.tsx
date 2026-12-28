'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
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
  MoreVertical,
  KeyRound,
  ClipboardCheck,
  CalendarPlus,
  AlertTriangle,
  Clock,
  XCircle,
} from 'lucide-react';
import {
  fetchRentalAgreements,
  assignVehicleToAgreement,
  confirmAgreementDeposit,
  cancelRentalAgreement,
  createWalkInBooking,
  recordAgreementPayment,
  extendRentalAgreement,
  markAgreementOverdue,
} from '@/services/rental.service';
import { fetchVehicles, fetchVehicleModels } from '@/services/fleet.service';
import { fetchCustomers, verifyCustomerOriginal } from '@/services/customer.service';
import { getLockedBranchId } from '@/services/api-client';
import { fetchBranches } from '@/services/branch.service';
import { fetchPublicSettings } from '@/services/settings.service';
import {
  AGREEMENT_STATUS_META,
  CANCEL_REASON_LABELS,
  PAYMENT_METHOD_LABELS,
  StatusBadge,
} from '@/lib/labels';
import { AlertBanner } from '@/components/AlertBanner';
import ConfirmModal from '@/components/ConfirmModal';
import Modal from '@/components/Modal';
import { useToast } from '@/components/ToastProvider';
import type {
  RentalAgreement,
  AgreementStatus,
  CancelBookingResponse,
  CancelReason,
  Vehicle,
  Customer,
  Branch,
  VehicleModel,
  PaymentMethod,
  PublicSettings,
} from '@shared/types';

const STATUS_TABS: { label: string; value?: AgreementStatus }[] = [
  { label: 'Tất cả đơn' },
  { label: 'Chờ cọc', value: 'PENDING_DEPOSIT' },
  { label: 'Đã cọc (Chờ giao)', value: 'CONFIRMED' },
  { label: 'Đang thuê', value: 'CHECKED_OUT' },
  { label: 'Xử lý sự cố', value: 'INCIDENT_PROCESSING' },
  { label: 'Hoàn thành', value: 'COMPLETED' },
  { label: 'Đã hủy', value: 'CANCELLED' },
];

const formatVnd = (amount: number | string) => `${Number(amount || 0).toLocaleString('vi-VN')} đ`;

/** [FE-ADMIN-12] Lý do nhân viên được chọn. Backend ghi khách hủy sau giờ hẹn nhận xe là NO_SHOW. */
function getCancelReasons(ag: RentalAgreement): CancelReason[] {
  if (ag.status === 'PENDING_DEPOSIT') {
    return ['CUSTOMER_CANCELLED', 'PAYMENT_FAILED', 'COMPANY_FAULT'];
  }
  const pickupPassed = Date.now() >= new Date(ag.expected_pickup_at).getTime();
  return [pickupPassed ? 'NO_SHOW' : 'CUSTOMER_CANCELLED', 'CUSTOMER_FAULT', 'COMPANY_FAULT'];
}

function describeCancelEffect(ag: RentalAgreement, reason: CancelReason): string {
  if (ag.status === 'PENDING_DEPOSIT') return 'Khách chưa cọc nên không có tiền hoàn.';
  const keepsDeposit = reason !== 'CUSTOMER_CANCELLED' && reason !== 'COMPANY_FAULT';
  return keepsDeposit && Number(ag.deposit_amount) > 0
    ? `Khách mất tiền cọc ${formatVnd(ag.deposit_amount)}, chỉ được hoàn phần trả thêm ngoài tiền cọc.`
    : 'Khách được hoàn toàn bộ số tiền đã trả.';
}

// useSearchParams cần Suspense để Next.js build được trang tĩnh
export default function RentalsAdminPage() {
  return (
    <Suspense fallback={null}>
      <RentalsContent />
    </Suspense>
  );
}

function RentalsContent() {
  const toast = useToast();
  const [agreements, setAgreements] = useState<RentalAgreement[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AgreementStatus | undefined>(undefined);
  const [searchQuery, setSearchQuery] = useState('');

  // Assign vehicle modal state
  const [assignModalOpen, setAssignModalOpen] = useState(false);

  // Row action dropdown menu state (rendered via Portal to avoid table overflow clipping)
  const [actionMenu, setActionMenu] = useState<{
    agreement: RentalAgreement;
    top: number;
    right: number;
    openUp: boolean;
  } | null>(null);

  useEffect(() => {
    if (!actionMenu) return;
    const close = () => setActionMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [actionMenu]);

  const handleToggleActionMenu = (
    e: React.MouseEvent<HTMLButtonElement>,
    ag: RentalAgreement,
  ) => {
    e.stopPropagation();
    if (actionMenu?.agreement.agreement_id === ag.agreement_id) {
      setActionMenu(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < 210;
    setActionMenu({
      agreement: ag,
      top: openUp ? rect.top - 6 : rect.bottom + 6,
      right: window.innerWidth - rect.right,
      openUp,
    });
  };
  const [selectedAgreement, setSelectedAgreement] = useState<RentalAgreement | null>(null);
  const [selectedAssignItemId, setSelectedAssignItemId] = useState<string>('');
  const [availableVehicles, setAvailableVehicles] = useState<Vehicle[]>([]);
  const [selectedVehicleId, setSelectedVehicleId] = useState('');
  const [assigning, setAssigning] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [actionSuccessMessage, setActionSuccessMessage] = useState<string | null>(null);

  // Walk-in creation modal state
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [models, setModels] = useState<VehicleModel[]>([]);
  const [walkInCustomerId, setWalkInCustomerId] = useState('');
  const [walkInBranchId, setWalkInBranchId] = useState('');
  const [walkInModelId, setWalkInModelId] = useState('');
  const [walkInDays, setWalkInDays] = useState(2);
  // [FE-ADMIN-02] Walk-in that: tra xe, xe vat ly, nhan ngay (100%) hoac coc 30%
  const [walkInReturnBranchId, setWalkInReturnBranchId] = useState('');
  const [walkInVehicles, setWalkInVehicles] = useState<Vehicle[]>([]);
  const [walkInVehiclesFailed, setWalkInVehiclesFailed] = useState(false);
  const [walkInVehicleId, setWalkInVehicleId] = useState('');
  const [walkInImmediate, setWalkInImmediate] = useState(true);
  const [walkInPayMethod, setWalkInPayMethod] = useState<PaymentMethod>('CASH');
  const [walkInSaving, setWalkInSaving] = useState(false);
  const [walkInPaymentUrl, setWalkInPaymentUrl] = useState<string | null>(null);
  const [publicSettings, setPublicSettings] = useState<PublicSettings | null>(null);
  const [verifyingKyc, setVerifyingKyc] = useState(false);

  // Extend & Incident modals
  const [extendTarget, setExtendTarget] = useState<RentalAgreement | null>(null);
  const [extraDays, setExtraDays] = useState(1);

  // [FE-ADMIN-12] Thu cọc và hủy đơn: không chọn sẵn, vì chọn nhầm là ghi sai tiền
  const [depositTarget, setDepositTarget] = useState<RentalAgreement | null>(null);
  const [depositMethod, setDepositMethod] = useState<'CASH' | 'BANK_TRANSFER' | null>(null);
  const [cancelTarget, setCancelTarget] = useState<RentalAgreement | null>(null);
  const [cancelReason, setCancelReason] = useState<CancelReason | null>(null);
  const [cancelResult, setCancelResult] = useState<CancelBookingResponse | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  // Confirm Modal state
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    description: string;
    variant: 'danger' | 'warning' | 'primary';
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const runConfirmAction = async () => {
    if (!confirmState) return;
    setConfirmBusy(true);
    try {
      await confirmState.onConfirm();
    } catch (err: any) {
      toast.error(`Chưa thực hiện được: ${confirmState.confirmLabel}`, err.message);
    } finally {
      setConfirmBusy(false);
    }
  };

  // [FE-ADMIN-08] Bien ban su co duoc lap tai trang Bien ban su co (API /incidents)
  const handleOpenIncidentModal = (ag: RentalAgreement) => {
    window.location.href = `/operations/incidents?agreementId=${ag.agreement_id}`;
  };

  const handleConfirmExtend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extendTarget) return;
    try {
      const res = await extendRentalAgreement(extendTarget.agreement_id, Number(extraDays));
      setExtendTarget(null);
      setActionSuccessMessage(res.message);
      setTimeout(() => setActionSuccessMessage(null), 4000);
      loadAgreements();
    } catch (err: any) {
      toast.error('Không thể gia hạn hợp đồng', err.message);
    }
  };

  const handleMarkOverdue = (agreementId: string) => {
    setConfirmState({
      open: true,
      variant: 'warning',
      title: 'Quét tất cả hợp đồng quá hạn trả xe?',
      description: `Thao tác này quét toàn bộ hợp đồng đang thuê (bao gồm #${agreementId.slice(0, 8).toUpperCase()}), gắn cờ Quá hạn cho các đơn đã quá ân hạn trả trễ và mở hồ sơ sự cố cho xe vượt ngưỡng cấu hình.`,
      confirmLabel: 'Quét quá hạn',
      onConfirm: async () => {
        const res = await markAgreementOverdue(agreementId);
        setConfirmState(null);
        setActionSuccessMessage(res.message);
        setTimeout(() => setActionSuccessMessage(null), 4000);
        loadAgreements();
      },
    });
  };

  // Ô tìm kiếm trên thanh đầu trang chuyển đến /rentals?q=..., kể cả khi đang ở trang này
  const urlQuery = useSearchParams().get('q');
  useEffect(() => {
    if (!urlQuery) return;
    setSearchQuery(urlQuery);
    setActiveTab(undefined);
  }, [urlQuery]);

  const handleOpenCreateModal = async () => {
    setCreateModalOpen(true);
    let cList: Customer[], bList: Branch[], mList: VehicleModel[];
    try {
      const [custs, branchList, modelList, pubSettings] = await Promise.all([
        fetchCustomers(),
        fetchBranches(),
        fetchVehicleModels(),
        fetchPublicSettings().catch(() => null),
      ]);
      cList = custs;
      bList = branchList;
      mList = modelList;
      setPublicSettings(pubSettings);
    } catch (err: any) {
      setCreateModalOpen(false);
      toast.error('Không mở được form tạo đơn', err.message);
      return;
    }
    const eligibleCusts = (cList || []).filter((c) => !c.is_restricted);
    const activeModels = (mList || []).filter((m) => m.status === 'ACTIVE');
    setCustomers(eligibleCusts);
    setBranches(bList || []);
    setModels(activeModels);
    setWalkInImmediate(true);
    setWalkInPayMethod('CASH');
    setWalkInPaymentUrl(null);
    if (eligibleCusts.length) setWalkInCustomerId(eligibleCusts[0].customer_id);
    const branchId = getLockedBranchId() || bList?.[0]?.branch_id || '';
    setWalkInBranchId(branchId);
    setWalkInReturnBranchId(branchId);
    if (activeModels.length) setWalkInModelId(activeModels[0].model_id);
  };

  // Danh sach xe san sang cua dong xe tai chi nhanh nhan
  useEffect(() => {
    if (!createModalOpen || !walkInBranchId || !walkInModelId) return;
    let cancelled = false;
    fetchVehicles({ status: 'AVAILABLE', branchId: walkInBranchId, modelId: walkInModelId })
      .then((list) => {
        if (cancelled) return;
        setWalkInVehiclesFailed(false);
        setWalkInVehicles(list || []);
        setWalkInVehicleId(list?.[0]?.vehicle_id || '');
      })
      .catch(() => {
        if (!cancelled) {
          setWalkInVehiclesFailed(true);
          setWalkInVehicles([]);
          setWalkInVehicleId('');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [createModalOpen, walkInBranchId, walkInModelId]);

  const walkInCustomer = customers.find((c) => c.customer_id === walkInCustomerId);
  const walkInModel = models.find((m) => m.model_id === walkInModelId);
  const walkInEstimate = (Number(walkInModel?.daily_rent_price) || 0) * Math.max(1, Number(walkInDays) || 1);
  const walkInDepositRateLabel = publicSettings ? `${publicSettings.deposit_rate_percent}%` : '…';
  const walkInDepositEstimate = publicSettings
    ? Math.round((walkInEstimate * publicSettings.deposit_rate_percent) / 100)
    : null;

  const handleVerifyWalkInCustomer = async () => {
    if (!walkInCustomer) return;
    setVerifyingKyc(true);
    try {
      const updated = await verifyCustomerOriginal(walkInCustomer.customer_id);
      setCustomers((prev) => prev.map((c) => (c.customer_id === updated.customer_id ? { ...c, ...updated } : c)));
      toast.success('Đã xác nhận đối chiếu bản gốc', walkInCustomer.full_name);
    } catch (err: any) {
      toast.error('Không thể xác nhận đối chiếu bản gốc', err.message);
    } finally {
      setVerifyingKyc(false);
    }
  };

  // [FE-ADMIN-02] POST /rental-agreements/booking (WALK_IN) roi thu tien qua POST /payments
  const handleCreateWalkIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!walkInCustomerId || !walkInBranchId || !walkInModelId) return;
    if (walkInCustomer?.kyc_status !== 'ORIGINAL_VERIFIED') {
      toast.warning('Cần đối chiếu bản gốc giấy tờ trước khi giao xe tại quầy');
      return;
    }
    setWalkInSaving(true);
    let createdId: string | null = null;
    try {
      const pickupAt = new Date();
      const returnAt = new Date(pickupAt.getTime() + Math.max(1, Number(walkInDays) || 1) * 86_400_000);
      const booking = await createWalkInBooking({
        customer_id: walkInCustomerId,
        pickup_branch_id: walkInBranchId,
        return_branch_id: walkInReturnBranchId || walkInBranchId,
        expected_pickup_at: pickupAt.toISOString(),
        expected_return_at: returnAt.toISOString(),
        rental_channel: 'WALK_IN',
        immediate_checkout: walkInImmediate,
        items: [{ model_id: walkInModelId, vehicle_id: walkInVehicleId || undefined }],
      });
      createdId = booking.agreement_id;
      const amount = walkInImmediate ? Number(booking.remaining_amount) : Number(booking.deposit_amount);
      const payment = await recordAgreementPayment({
        agreement_id: booking.agreement_id,
        transaction_type: walkInImmediate ? 'RENTAL_PAYMENT' : 'DEPOSIT',
        payment_method: walkInPayMethod,
        amount,
      });
      loadAgreements();
      if (payment.paymentUrl) {
        setWalkInPaymentUrl(payment.paymentUrl);
        toast.info('Đã tạo hợp đồng, chờ khách thanh toán VNPAY', `${amount.toLocaleString('vi-VN')} đ`);
        return;
      }
      setCreateModalOpen(false);
      toast.success(
        'Tạo hợp đồng tại quầy thành công',
        walkInImmediate
          ? `Đã thu đủ ${amount.toLocaleString('vi-VN')} đ, có thể bàn giao xe ngay.`
          : `Đã thu cọc (${amount.toLocaleString('vi-VN')} đ).`,
      );
    } catch (err: any) {
      if (createdId) {
        toast.error(
          `Đã tạo hợp đồng #${createdId.slice(0, 8).toUpperCase()} nhưng chưa ghi nhận được thanh toán`,
          err.message,
        );
        setCreateModalOpen(false);
        loadAgreements();
      } else {
        toast.error('Không thể tạo hợp đồng tại quầy', err.message);
      }
    } finally {
      setWalkInSaving(false);
    }
  };

  const handleConfirmDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!depositTarget || !depositMethod) return;
    setActionBusy(true);
    try {
      await confirmAgreementDeposit(depositTarget.agreement_id, depositMethod);
      toast.success(
        `Đã ghi nhận tiền cọc (${PAYMENT_METHOD_LABELS[depositMethod]})`,
        `Hợp đồng #${depositTarget.agreement_id.slice(0, 8).toUpperCase()} đã sẵn sàng gán xe.`,
      );
      setDepositTarget(null);
      loadAgreements();
    } catch (err: any) {
      toast.error('Không ghi nhận được tiền cọc', err.message);
    } finally {
      setActionBusy(false);
    }
  };

  const handleCancelAgreement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget || !cancelReason) return;
    setActionBusy(true);
    try {
      setCancelResult(
        await cancelRentalAgreement(cancelTarget.agreement_id, { cancel_reason: cancelReason }),
      );
      loadAgreements();
    } catch (err: any) {
      toast.error('Không hủy được hợp đồng', err.message);
    } finally {
      setActionBusy(false);
    }
  };

  const openCancelModal = (ag: RentalAgreement) => {
    setCancelReason(null);
    setCancelResult(null);
    setCancelTarget(ag);
  };

  const loadAgreements = async () => {
    setLoading(true);
    try {
      const data = await fetchRentalAgreements(activeTab ? { status: activeTab } : undefined);
      setAgreements(data || []);
      setLoadError(null);
    } catch (err: any) {
      setLoadError(err.message || 'Lỗi không xác định');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAgreements();
  }, [activeTab]);

  const loadVehiclesForAssignItem = async (agreement: RentalAgreement, itemId: string) => {
    setSelectedAssignItemId(itemId);
    setSelectedVehicleId('');
    setModalError(null);
    const targetItem = (agreement.items || []).find((i) => i.item_id === itemId);
    try {
      const vehicles = await fetchVehicles({
        branchId: agreement.pickup_branch_id,
        modelId: targetItem?.model_id,
        status: 'AVAILABLE',
      });
      setAvailableVehicles(vehicles || []);
      if (vehicles && vehicles.length > 0) {
        setSelectedVehicleId(vehicles[0].vehicle_id);
      }
    } catch {
      setModalError('Không thể tải danh sách xe sẵn sàng tại trạm.');
    }
  };

  const handleOpenAssignModal = async (agreement: RentalAgreement) => {
    setSelectedAgreement(agreement);
    setAssignModalOpen(true);
    const items = agreement.items || [];
    const targetItem = items.find((i) => !i.vehicle_id) || items[0];
    if (!targetItem) {
      setModalError('Hợp đồng không có chi tiết xe cần gán.');
      setAvailableVehicles([]);
      return;
    }
    await loadVehiclesForAssignItem(agreement, targetItem.item_id);
  };

  const handleConfirmAssign = async () => {
    if (!selectedAgreement || !selectedVehicleId || !selectedAssignItemId) return;

    setAssigning(true);
    setModalError(null);

    try {
      await assignVehicleToAgreement({
        item_id: selectedAssignItemId,
        vehicle_id: selectedVehicleId,
      });

      setAssignModalOpen(false);
      toast.success(
        'Gán xe vật lý thành công',
        `Đơn #${selectedAgreement.agreement_id.slice(0, 8).toUpperCase()}`,
      );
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
            Đã cọc
          </span>
        );
      case 'CHECKED_OUT':
        return (
          <span className="px-2 py-0.5 rounded-sm text-xs font-medium bg-info-bg text-info border border-info-border">
            Đang thuê
          </span>
        );
      case 'INCIDENT_PROCESSING':
        return (
          <span className="px-2 py-0.5 rounded-sm text-xs font-medium bg-danger-bg text-danger border border-danger-border">
            Đang xử lý sự cố
          </span>
        );
      case 'PENDING_DEPOSIT':
        return (
          <span className="px-2 py-0.5 rounded-sm text-xs font-medium bg-warning-bg text-warning border border-warning-border">
            Chờ cọc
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
            Tra cứu tiến độ đơn, gán xe vật lý, gia hạn và xử lý sự cố trong ca trực
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={loadAgreements}
            disabled={loading}
            className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
            title="Làm mới danh sách"
          >
            <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
          <button
            type="button"
            onClick={handleOpenCreateModal}
            className="h-10 px-4 rounded-md bg-primary hover:bg-primary-active text-on-primary text-sm font-medium inline-flex items-center gap-1.5 transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Tạo đơn tại quầy</span>
          </button>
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
            onChange={(e) => {
              setSearchQuery(e.target.value);
              // Bỏ ?q= cũ để tìm lại đúng từ khóa đó từ thanh đầu trang vẫn có tác dụng
              if (urlQuery) window.history.replaceState(null, '', '/rentals');
            }}
            placeholder="Tìm theo mã đơn, tên khách, SĐT..."
            className="w-full h-9 pl-9 pr-3 text-xs bg-canvas border border-hairline rounded-sm text-ink placeholder:text-subtle focus:border-info-border transition-colors"
          />
        </div>
      </div>

      {/* Data Table */}
      <div className="bg-canvas border border-hairline rounded-md overflow-hidden shadow-subtle">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-soft border-b border-hairline text-xs font-medium text-muted">
              <tr>
                <th className="px-3 py-3 text-left whitespace-nowrap">Mã đơn</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">Khách hàng</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">Trạm nhận &rarr; trả</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">Thời gian thuê</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">Xe vật lý</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Tổng &amp; Cọc</th>
                <th className="px-3 py-3 text-center whitespace-nowrap">Trạng thái</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-xs text-subtle">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <RefreshCw className="w-5 h-5 text-muted animate-spin" />
                      <span>Đang tải danh sách hợp đồng...</span>
                    </div>
                  </td>
                </tr>
              ) : loadError ? (
                <tr>
                  <td colSpan={8} className="p-4">
                    <AlertBanner
                      variant="danger"
                      title="Không tải được danh sách hợp đồng"
                      action={
                        <button
                          type="button"
                          onClick={loadAgreements}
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
              ) : filteredAgreements.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-xs text-subtle">
                    Chưa có hợp đồng nào phù hợp với bộ lọc hiện tại.
                  </td>
                </tr>
              ) : (
                filteredAgreements.map((ag) => {
                  const items = ag.items || [];
                  const assignedItems = items.filter((it) => !!it.vehicle_id);
                  const allAssigned = items.length > 0 && assignedItems.length === items.length;
                  const pickupLabel =
                    ag.pickup_branch?.branch_name?.replace('Trạm ', '').split(' - ')[0] ||
                    ag.pickup_branch_id.slice(0, 8);
                  const returnLabel =
                    ag.return_branch?.branch_name?.replace('Trạm ', '').split(' - ')[0] ||
                    ag.return_branch_id.slice(0, 8);
                  const startDate = new Date(ag.expected_pickup_at);
                  const endDate = new Date(ag.expected_return_at);
                  const rentalDays = Math.max(
                    1,
                    Math.ceil((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)),
                  );

                  return (
                    <tr key={ag.agreement_id} className="hover:bg-surface-soft/60 transition-colors">
                      {/* Agreement ID */}
                      <td className="px-3 py-3 text-left whitespace-nowrap">
                        <span className="inline-block font-mono text-link font-semibold text-xs bg-info-bg/60 border border-info-border/40 px-1.5 py-0.5 rounded-xs">
                          #{ag.agreement_id.slice(0, 8).toUpperCase()}
                        </span>
                      </td>

                      {/* Customer */}
                      <td className="px-3 py-3 text-left text-xs max-w-[155px]">
                        <div className="font-medium text-ink truncate" title={ag.customer?.full_name}>
                          {ag.customer?.full_name || 'Khách vãng lai'}
                        </div>
                        <div className="text-subtle text-[11px] font-mono tabular-nums mt-0.5">
                          {ag.customer?.phone || 'Chưa có SĐT'}
                        </div>
                      </td>

                      {/* Branches */}
                      <td className="px-3 py-3 text-left text-xs max-w-[170px]">
                        <div className="flex items-center gap-1.5 truncate" title={`Nhận: ${ag.pickup_branch?.branch_name || pickupLabel}`}>
                          <span className="w-1.5 h-1.5 rounded-full bg-info-border shrink-0" />
                          <span className="font-medium text-ink truncate">{pickupLabel}</span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-subtle truncate mt-0.5" title={`Trả: ${ag.return_branch?.branch_name || returnLabel}`}>
                          <span className="text-muted shrink-0">&rarr;</span>
                          <span className="truncate">{returnLabel}</span>
                        </div>
                      </td>

                      {/* Rental Period */}
                      <td className="px-3 py-3 text-left text-xs whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium text-ink tabular-nums">
                            {startDate.toLocaleDateString('vi-VN')}
                          </span>
                          <span className="px-1.5 py-0.5 rounded-xs bg-surface-soft border border-hairline text-[10px] font-medium text-muted tabular-nums">
                            {rentalDays} ngày
                          </span>
                        </div>
                        <div className="text-[11px] text-subtle tabular-nums mt-0.5">
                          &rarr; {endDate.toLocaleDateString('vi-VN')}
                        </div>
                      </td>

                      {/* Assigned Vehicle(s) */}
                      <td className="px-3 py-3 text-left text-xs whitespace-nowrap">
                        {allAssigned ? (
                          <div className="flex flex-col gap-1">
                            {assignedItems.slice(0, 2).map((it) => (
                              <span
                                key={it.item_id}
                                className="inline-block w-fit whitespace-nowrap font-mono font-semibold px-2 py-0.5 rounded-xs bg-surface-soft border border-border-strong text-ink text-xs"
                              >
                                {it.vehicle?.license_plate || 'Đã gán xe'}
                              </span>
                            ))}
                            {assignedItems.length > 2 && (
                              <span className="text-[10px] text-subtle">
                                +{assignedItems.length - 2} xe khác
                              </span>
                            )}
                          </div>
                        ) : ag.status === 'CONFIRMED' ? (
                          <button
                            onClick={() => handleOpenAssignModal(ag)}
                            className="inline-flex items-center whitespace-nowrap px-2 py-1 rounded-xs text-xs font-medium bg-warning-bg text-warning border border-warning-border hover:bg-warning-bg/80 transition-colors"
                          >
                            + Gán xe ({assignedItems.length}/{items.length || 1})
                          </button>
                        ) : (
                          <span className="inline-block whitespace-nowrap px-2 py-0.5 rounded-xs text-[11px] font-medium text-subtle bg-surface-soft border border-dashed border-hairline">
                            Chưa gán
                          </span>
                        )}
                      </td>

                      {/* Financials */}
                      <td className="px-3 py-3 text-xs text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-ink">
                          {Number(ag.total_rental_amount).toLocaleString('vi-VN')}&nbsp;đ
                        </div>
                        <div className="text-[11px] text-subtle mt-0.5">
                          <span className="font-sans">Tiền cọc:</span>{' '}
                          <span className="text-body font-medium">
                            {Number(ag.deposit_amount).toLocaleString('vi-VN')}&nbsp;đ
                          </span>
                        </div>
                      </td>

                      {/* Status */}
                      <td className="px-3 py-3 text-xs text-center whitespace-nowrap">
                        <div className="inline-flex flex-col items-center gap-1">
                          <StatusBadge meta={AGREEMENT_STATUS_META[ag.status]} fallback={ag.status} />
                          {ag.note?.includes('[QUÁ HẠN]') && (
                            <span className="inline-flex items-center whitespace-nowrap px-1.5 py-0.5 rounded-xs text-[10px] font-medium bg-danger text-white">
                              QUÁ HẠN
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Quick Action Dropdown Trigger */}
                      <td className="px-3 py-3 text-xs text-right whitespace-nowrap">
                        {ag.status === 'COMPLETED' || ag.status === 'CANCELLED' ? (
                          <span className="text-subtle px-2">--</span>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => handleToggleActionMenu(e, ag)}
                            aria-label={`Thao tác hợp đồng #${ag.agreement_id.slice(0, 8).toUpperCase()}`}
                            aria-expanded={actionMenu?.agreement.agreement_id === ag.agreement_id}
                            title="Mở danh sách thao tác"
                            className={`w-8 h-8 rounded-sm border inline-flex items-center justify-center transition-colors ${
                              actionMenu?.agreement.agreement_id === ag.agreement_id
                                ? 'bg-ink text-white border-ink'
                                : 'bg-canvas border-hairline text-muted hover:text-ink hover:bg-surface-soft'
                            }`}
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>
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

      {/* PORTAL DROPDOWN MENU: THAO TÁC HỢP ĐỒNG */}
      {actionMenu &&
        typeof document !== 'undefined' &&
        createPortal(
          <>
            <div
              className="fixed inset-0 z-[80]"
              onMouseDown={() => setActionMenu(null)}
            />
            <div
              role="menu"
              style={{
                position: 'fixed',
                top: actionMenu.top,
                right: actionMenu.right,
                transform: actionMenu.openUp ? 'translateY(-100%)' : undefined,
              }}
              className="z-[90] w-52 bg-canvas border border-hairline rounded-md shadow-overlay py-1.5 text-xs animate-dropdown-in"
            >
              <div className="px-3 py-1.5 border-b border-hairline text-[11px] font-mono font-semibold text-muted">
                HĐ #{actionMenu.agreement.agreement_id.slice(0, 8).toUpperCase()}
              </div>

              {actionMenu.agreement.status === 'PENDING_DEPOSIT' && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setDepositMethod(null);
                      setDepositTarget(actionMenu.agreement);
                      setActionMenu(null);
                    }}
                    className="w-full px-3 py-2 text-left flex items-center gap-2 text-success hover:bg-success-bg/60 font-medium transition-colors"
                  >
                    <CheckCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>Xác nhận đã cọc</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      openCancelModal(actionMenu.agreement);
                      setActionMenu(null);
                    }}
                    className="w-full px-3 py-2 text-left flex items-center gap-2 text-danger hover:bg-danger-bg/60 font-medium transition-colors"
                  >
                    <XCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>Hủy hợp đồng</span>
                  </button>
                </>
              )}

              {actionMenu.agreement.status === 'CONFIRMED' && (
                <>
                  {(actionMenu.agreement.items || []).length > 0 &&
                  (actionMenu.agreement.items || []).every((it) => !!it.vehicle_id) ? (
                    <Link
                      role="menuitem"
                      href={`/operations/checkout?id=${actionMenu.agreement.agreement_id}`}
                      onClick={() => setActionMenu(null)}
                      className="w-full px-3 py-2 text-left flex items-center gap-2 text-ink hover:bg-surface-soft font-medium transition-colors"
                    >
                      <KeyRound className="w-3.5 h-3.5 shrink-0 text-primary" />
                      <span>Bàn giao xe (Check-out)</span>
                    </Link>
                  ) : (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const ag = actionMenu.agreement;
                        setActionMenu(null);
                        handleOpenAssignModal(ag);
                      }}
                      className="w-full px-3 py-2 text-left flex items-center gap-2 text-warning hover:bg-warning-bg/60 font-medium transition-colors"
                    >
                      <Bike className="w-3.5 h-3.5 shrink-0" />
                      <span>Gán xe vật lý</span>
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      openCancelModal(actionMenu.agreement);
                      setActionMenu(null);
                    }}
                    className="w-full px-3 py-2 text-left flex items-center gap-2 text-danger hover:bg-danger-bg/60 font-medium transition-colors"
                  >
                    <XCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>Hủy hợp đồng</span>
                  </button>
                </>
              )}

              {actionMenu.agreement.status === 'CHECKED_OUT' && (
                <>
                  <Link
                    role="menuitem"
                    href={`/operations/checkin?id=${actionMenu.agreement.agreement_id}`}
                    onClick={() => setActionMenu(null)}
                    className="w-full px-3 py-2 text-left flex items-center gap-2 text-ink hover:bg-surface-soft font-medium transition-colors"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5 shrink-0 text-primary" />
                    <span>Tiếp nhận trả xe (Check-in)</span>
                  </Link>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const ag = actionMenu.agreement;
                      setActionMenu(null);
                      setExtendTarget(ag);
                      setExtraDays(1);
                    }}
                    className="w-full px-3 py-2 text-left flex items-center gap-2 text-info hover:bg-info-bg/60 font-medium transition-colors"
                  >
                    <CalendarPlus className="w-3.5 h-3.5 shrink-0" />
                    <span>Gia hạn ngày thuê</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const ag = actionMenu.agreement;
                      setActionMenu(null);
                      handleOpenIncidentModal(ag);
                    }}
                    className="w-full px-3 py-2 text-left flex items-center gap-2 text-warning hover:bg-warning-bg/60 font-medium transition-colors"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>Ghi nhận sự cố</span>
                  </button>
                  {!actionMenu.agreement.note?.includes('[QUÁ HẠN]') && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const id = actionMenu.agreement.agreement_id;
                        setActionMenu(null);
                        handleMarkOverdue(id);
                      }}
                      className="w-full px-3 py-2 text-left flex items-center gap-2 text-danger hover:bg-danger-bg/60 font-medium transition-colors border-t border-hairline mt-1 pt-2"
                    >
                      <Clock className="w-3.5 h-3.5 shrink-0" />
                      <span>Đánh dấu quá hạn</span>
                    </button>
                  )}
                </>
              )}

              {actionMenu.agreement.status === 'INCIDENT_PROCESSING' && (
                <Link
                  role="menuitem"
                  href={`/operations/checkin?id=${actionMenu.agreement.agreement_id}`}
                  onClick={() => setActionMenu(null)}
                  className="w-full px-3 py-2 text-left flex items-center gap-2 text-ink hover:bg-surface-soft font-medium transition-colors"
                >
                  <ClipboardCheck className="w-3.5 h-3.5 shrink-0 text-primary" />
                  <span>Quyết toán sự cố</span>
                </Link>
              )}
            </div>
          </>,
          document.body,
        )}

      {/* =========================================================================
          MODAL: GÁN BIỂN SỐ XE VẬT LÝ CHO HỢP ĐỒNG (ASSIGN VEHICLE)
         ========================================================================= */}
      <Modal
        open={assignModalOpen && !!selectedAgreement}
        onClose={() => setAssignModalOpen(false)}
        closeDisabled={assigning}
        maxWidthClass="max-w-lg"
      >
        {selectedAgreement && (
          <div className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-5 shadow-overlay">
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

            {/* Multi-item selector when agreement has > 1 vehicle */}
            {(selectedAgreement.items || []).length > 1 && (
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-muted">
                  Chọn xe trong hợp đồng cần gán ({(selectedAgreement.items || []).length} xe):
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {(selectedAgreement.items || []).map((it, idx) => (
                    <button
                      key={it.item_id}
                      type="button"
                      onClick={() => loadVehiclesForAssignItem(selectedAgreement, it.item_id)}
                      className={`px-2.5 py-1.5 rounded-sm border text-xs font-medium transition-colors ${
                        selectedAssignItemId === it.item_id
                          ? 'bg-ink text-white border-ink'
                          : 'bg-surface-soft border-hairline text-ink hover:bg-canvas'
                      }`}
                    >
                      Xe #{idx + 1}: {it.model?.model_name || 'Xe máy'}{' '}
                      {it.vehicle?.license_plate ? `(${it.vehicle.license_plate})` : '(Chưa gán)'}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Vehicle Options */}
            <div className="space-y-3">
              <label className="block text-xs font-medium text-muted">
                Chọn biển số xe sẵn sàng tại trạm:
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
        )}
      </Modal>

      {/* MODAL: TẠO HỢP ĐỒNG WALK-IN TẠI QUẦY */}
      <Modal
        open={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={handleCreateWalkIn}
          className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-4 shadow-overlay"
        >
            <div className="flex items-center justify-between pb-3 border-b border-hairline">
              <h3 className="text-base font-medium text-ink">Tạo hợp đồng thuê tại quầy (Walk-in)</h3>
              <button type="button" onClick={() => setCreateModalOpen(false)} className="text-subtle hover:text-ink">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-muted mb-1">Khách hàng hợp lệ (không bị khóa nợ)</label>
                <select
                  value={walkInCustomerId}
                  onChange={(e) => setWalkInCustomerId(e.target.value)}
                  className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas"
                >
                  {customers.map((c) => (
                    <option key={c.customer_id} value={c.customer_id}>
                      {c.full_name} ({c.phone}){c.kyc_status === 'ORIGINAL_VERIFIED' ? '' : ' · chưa đối chiếu bản gốc'}
                    </option>
                  ))}
                </select>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
                  {walkInCustomer && walkInCustomer.kyc_status !== 'ORIGINAL_VERIFIED' ? (
                    <>
                      <span className="text-warning">Khách chưa được đối chiếu CCCD/GPLX bản gốc.</span>
                      <button
                        type="button"
                        onClick={handleVerifyWalkInCustomer}
                        disabled={verifyingKyc}
                        className="text-link hover:underline disabled:opacity-50"
                      >
                        {verifyingKyc ? 'Đang xác nhận...' : 'Xác nhận đã đối chiếu bản gốc'}
                      </button>
                    </>
                  ) : walkInCustomer ? (
                    <span className="text-success">Đã đối chiếu bản gốc giấy tờ</span>
                  ) : null}
                  <Link href="/customers" className="text-link hover:underline ml-auto">
                    Khách mới? Thêm hồ sơ (có quét OCR)
                  </Link>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium text-muted mb-1">Chi nhánh nhận xe</label>
                  <select
                    value={walkInBranchId}
                    onChange={(e) => setWalkInBranchId(e.target.value)}
                    disabled={!!getLockedBranchId()}
                    className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas"
                  >
                    {branches.map((b) => (
                      <option key={b.branch_id} value={b.branch_id}>
                        {b.branch_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-muted mb-1">Chi nhánh trả xe</label>
                  <select
                    value={walkInReturnBranchId}
                    onChange={(e) => setWalkInReturnBranchId(e.target.value)}
                    className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas"
                  >
                    {branches.map((b) => (
                      <option key={b.branch_id} value={b.branch_id}>
                        {b.branch_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="block font-medium text-muted mb-1">Dòng xe</label>
                  <select
                    value={walkInModelId}
                    onChange={(e) => setWalkInModelId(e.target.value)}
                    className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas"
                  >
                    {models.map((m) => (
                      <option key={m.model_id} value={m.model_id}>
                        {m.model_name} ({Number(m.daily_rent_price).toLocaleString('vi-VN')}đ)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-muted mb-1">Số ngày</label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={walkInDays}
                    onChange={(e) => setWalkInDays(Number(e.target.value))}
                    className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-muted mb-1">Xe giao cho khách</label>
                <select
                  value={walkInVehicleId}
                  onChange={(e) => setWalkInVehicleId(e.target.value)}
                  className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                >
                  <option value="">Gán biển số sau</option>
                  {walkInVehicles.map((v) => (
                    <option key={v.vehicle_id} value={v.vehicle_id}>
                      {v.license_plate} · ODO {v.odometer.toLocaleString('vi-VN')} km
                    </option>
                  ))}
                </select>
                {walkInVehicles.length === 0 && (
                  <p className="mt-1 text-[11px] text-warning">
                    {walkInVehiclesFailed
                      ? 'Không tải được danh sách xe. Chọn lại dòng xe hoặc chi nhánh để thử lại.'
                      : 'Chi nhánh hiện không còn xe sẵn sàng của dòng này.'}
                  </p>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label
                  className={`p-2 rounded-sm border cursor-pointer ${
                    walkInImmediate ? 'border-ink bg-surface-soft' : 'border-hairline'
                  }`}
                >
                  <input
                    type="radio"
                    className="mr-1.5"
                    checked={walkInImmediate}
                    onChange={() => setWalkInImmediate(true)}
                  />
                  <span className="font-medium text-ink">Nhận xe ngay</span>
                  <span className="block text-subtle mt-0.5">Thu 100% tiền thuê</span>
                </label>
                <label
                  className={`p-2 rounded-sm border cursor-pointer ${
                    !walkInImmediate ? 'border-ink bg-surface-soft' : 'border-hairline'
                  }`}
                >
                  <input
                    type="radio"
                    className="mr-1.5"
                    checked={!walkInImmediate}
                    onChange={() => setWalkInImmediate(false)}
                  />
                  <span className="font-medium text-ink">Giữ chỗ</span>
                  <span className="block text-subtle mt-0.5">Thu cọc {walkInDepositRateLabel}</span>
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2 items-end">
                <div>
                  <label className="block font-medium text-muted mb-1">Phương thức thu</label>
                  <select
                    value={walkInPayMethod}
                    onChange={(e) => setWalkInPayMethod(e.target.value as PaymentMethod)}
                    className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas"
                  >
                    <option value="CASH">Tiền mặt</option>
                    <option value="BANK_TRANSFER">Chuyển khoản</option>
                    <option value="VNPAY">VNPAY</option>
                  </select>
                </div>
                <div className="text-right">
                  <div className="text-subtle">Tạm tính (chưa gồm khuyến mãi)</div>
                  <div className="font-mono font-semibold text-ink">
                    {walkInImmediate
                      ? `${walkInEstimate.toLocaleString('vi-VN')} đ`
                      : walkInDepositEstimate !== null
                        ? `${walkInDepositEstimate.toLocaleString('vi-VN')} đ`
                        : '…'}
                  </div>
                </div>
              </div>
              {walkInPaymentUrl && (
                <div className="p-2 rounded-sm bg-info-bg/50 border border-info-border text-[11px] space-y-1">
                  <div className="text-ink">Hợp đồng đã tạo. Mở trang VNPAY để khách thanh toán:</div>
                  <a href={walkInPaymentUrl} target="_blank" rel="noreferrer" className="text-link hover:underline break-all">
                    Mở cổng thanh toán VNPAY
                  </a>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-hairline">
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                disabled={walkInSaving}
                className="h-9 px-4 rounded-md border border-hairline text-xs font-medium text-ink"
              >
                {walkInPaymentUrl ? 'Đóng' : 'Hủy'}
              </button>
              {!walkInPaymentUrl && (
                <button
                  type="submit"
                  disabled={walkInSaving || walkInCustomer?.kyc_status !== 'ORIGINAL_VERIFIED'}
                  className="h-9 px-4 rounded-md bg-primary text-on-primary text-xs font-medium disabled:opacity-50"
                >
                  {walkInSaving
                    ? 'Đang tạo...'
                    : walkInImmediate
                      ? 'Tạo hợp đồng & thu 100%'
                      : `Tạo hợp đồng & thu cọc ${walkInDepositRateLabel}`}
                </button>
              )}
            </div>
          </form>
      </Modal>

      {/* MODAL: GIA HẠN NGÀY THUÊ (FR-12) */}
      <Modal
        open={!!extendTarget}
        onClose={() => setExtendTarget(null)}
        maxWidthClass="max-w-sm"
      >
        {extendTarget && (
          <form
            onSubmit={handleConfirmExtend}
            className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-4 shadow-overlay"
          >
            <div className="flex items-center justify-between pb-3 border-b border-hairline">
              <h3 className="text-base font-medium text-ink">
                Gia hạn hợp đồng #{extendTarget.agreement_id.slice(0, 8).toUpperCase()}
              </h3>
              <button type="button" onClick={() => setExtendTarget(null)} className="text-subtle hover:text-ink">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <p className="text-muted">
                Hệ thống tự kiểm tra hạn bảo hiểm TNDS của xe trước khi duyệt gia hạn.
              </p>
              <div>
                <label className="block font-medium text-muted mb-1">Số ngày gia hạn thêm</label>
                <input
                  type="number"
                  min={1}
                  max={14}
                  value={extraDays}
                  onChange={(e) => setExtraDays(Number(e.target.value))}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                />
              </div>
              <div className="p-3 bg-surface-soft rounded-sm border border-hairline flex justify-between">
                <span className="text-muted">Tiền thuê thu bổ sung:</span>
                <strong className="font-mono text-ink">
                  {((extendTarget.items?.[0]?.daily_price || 150000) * extraDays).toLocaleString('vi-VN')} đ
                </strong>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-hairline">
              <button
                type="button"
                onClick={() => setExtendTarget(null)}
                className="h-9 px-4 rounded-md border border-hairline text-xs font-medium text-ink"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="h-9 px-4 rounded-md bg-primary text-on-primary text-xs font-medium"
              >
                Xác nhận gia hạn
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL: XÁC NHẬN THU CỌC (FE-ADMIN-12) */}
      <Modal
        open={!!depositTarget}
        onClose={() => setDepositTarget(null)}
        closeDisabled={actionBusy}
        maxWidthClass="max-w-sm"
      >
        {depositTarget && (
          <form
            onSubmit={handleConfirmDeposit}
            className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-4 shadow-overlay"
          >
            <h3 className="text-base font-medium text-ink pb-3 border-b border-hairline">
              Xác nhận đã nhận tiền cọc #{depositTarget.agreement_id.slice(0, 8).toUpperCase()}
            </h3>
            <div className="space-y-3 text-xs">
              <div className="p-3 bg-surface-soft rounded-sm border border-hairline flex justify-between">
                <span className="text-muted">Số tiền cọc:</span>
                <strong className="font-mono text-ink">{formatVnd(depositTarget.deposit_amount)}</strong>
              </div>
              <fieldset className="space-y-2">
                <legend className="font-medium text-muted mb-1">Khách trả bằng</legend>
                {(['CASH', 'BANK_TRANSFER'] as const).map((method) => (
                  <label
                    key={method}
                    className={`flex items-center gap-2 p-2.5 rounded-sm border cursor-pointer ${
                      depositMethod === method ? 'border-ink bg-surface-soft' : 'border-hairline'
                    }`}
                  >
                    <input
                      type="radio"
                      name="depositMethod"
                      required
                      checked={depositMethod === method}
                      onChange={() => setDepositMethod(method)}
                    />
                    <span className="font-medium text-ink">{PAYMENT_METHOD_LABELS[method]}</span>
                  </label>
                ))}
              </fieldset>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-hairline">
              <button
                type="button"
                onClick={() => setDepositTarget(null)}
                disabled={actionBusy}
                className="h-9 px-4 rounded-md border border-hairline text-xs font-medium text-ink"
              >
                Đóng
              </button>
              <button
                type="submit"
                disabled={actionBusy || !depositMethod}
                className="h-9 px-4 rounded-md bg-primary text-on-primary text-xs font-medium disabled:opacity-50"
              >
                {actionBusy ? 'Đang ghi nhận...' : 'Xác nhận cọc'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL: HỦY HỢP ĐỒNG THEO LÝ DO (FE-ADMIN-12) */}
      <Modal
        open={!!cancelTarget}
        onClose={() => setCancelTarget(null)}
        closeDisabled={actionBusy}
        maxWidthClass="max-w-md"
      >
        {cancelTarget && (
          <form
            onSubmit={handleCancelAgreement}
            className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-4 shadow-overlay"
          >
            <h3 className="text-base font-medium text-ink pb-3 border-b border-hairline">
              {cancelResult ? 'Đã hủy hợp đồng' : 'Hủy hợp đồng'} #
              {cancelTarget.agreement_id.slice(0, 8).toUpperCase()}
            </h3>
            {cancelResult ? (
              <div className="space-y-2 text-xs">
                {cancelResult.cancel_reason && (
                  <div className="flex justify-between gap-4">
                    <span className="text-muted shrink-0">Lý do ghi nhận:</span>
                    <span className="text-ink text-right">{CANCEL_REASON_LABELS[cancelResult.cancel_reason]}</span>
                  </div>
                )}
                {cancelResult.refund_amount === undefined ? (
                  <p className="text-body">{cancelResult.message}</p>
                ) : (
                  <>
                    <div className="flex justify-between">
                      <span className="text-muted">Hoàn lại khách:</span>
                      <strong className="font-mono text-ink">{formatVnd(cancelResult.refund_amount)}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">Khách mất cọc:</span>
                      <strong className="font-mono text-danger">
                        {formatVnd(cancelResult.forfeited_amount || 0)}
                      </strong>
                    </div>
                    {cancelResult.refund_amount > 0 && (
                      <AlertBanner variant="warning" title="Tiền chưa được chuyển cho khách">
                        Khoản hoàn đang ở trạng thái chờ, cần quản lý chuyển tiền rồi xác nhận.
                      </AlertBanner>
                    )}
                  </>
                )}
              </div>
            ) : (
              <fieldset className="space-y-2 text-xs">
                <legend className="font-medium text-muted mb-1">Lý do hủy</legend>
                {getCancelReasons(cancelTarget).map((reason) => (
                  <label
                    key={reason}
                    className={`flex items-start gap-2 p-2.5 rounded-sm border cursor-pointer ${
                      cancelReason === reason ? 'border-ink bg-surface-soft' : 'border-hairline'
                    }`}
                  >
                    <input
                      type="radio"
                      name="cancelReason"
                      required
                      className="mt-0.5"
                      checked={cancelReason === reason}
                      onChange={() => setCancelReason(reason)}
                    />
                    <span>
                      <span className="block font-medium text-ink">{CANCEL_REASON_LABELS[reason]}</span>
                      <span className="block text-subtle mt-0.5">{describeCancelEffect(cancelTarget, reason)}</span>
                    </span>
                  </label>
                ))}
                <p className="text-subtle">Hủy xong không khôi phục được. Xe đã gán được trả về trạm.</p>
              </fieldset>
            )}
            <div className="flex justify-end gap-2 pt-3 border-t border-hairline">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                disabled={actionBusy}
                className="h-9 px-4 rounded-md border border-hairline text-xs font-medium text-ink"
              >
                Đóng
              </button>
              {!cancelResult && (
                <button
                  type="submit"
                  disabled={actionBusy || !cancelReason}
                  className="h-9 px-4 rounded-md bg-danger hover:bg-red-800 text-white text-xs font-medium disabled:opacity-50"
                >
                  {actionBusy ? 'Đang hủy...' : 'Hủy hợp đồng'}
                </button>
              )}
            </div>
          </form>
        )}
      </Modal>

      {confirmState && (
        <ConfirmModal
          open={confirmState.open}
          variant={confirmState.variant}
          title={confirmState.title}
          description={confirmState.description}
          confirmLabel={confirmState.confirmLabel}
          loading={confirmBusy}
          onCancel={() => setConfirmState(null)}
          onConfirm={runConfirmAction}
        />
      )}
    </div>
  );
}
