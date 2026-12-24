'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Search,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import {
  fetchRentalAgreements,
  fetchRentalAgreementById,
  recordAgreementPayment,
} from '@/services/rental.service';
import {
  checkinRentalAgreement,
  calculateCheckinSurcharge,
  fetchAgreementInspection,
} from '@/services/operation.service';
import { fetchDebts, settleDebt, type HydratedDebt } from '@/services/debt.service';
import VehiclePhotoGrid, {
  VEHICLE_PHOTO_ANGLES,
  countVehiclePhotos,
  vehiclePhotoList,
  type VehiclePhotoMap,
} from '@/components/VehiclePhotoGrid';
import SignaturePad from '@/components/SignaturePad';
import ConfirmModal from '@/components/ConfirmModal';
import { AlertBanner, ValidationMessage } from '@/components/AlertBanner';
import { useToast } from '@/components/ToastProvider';
import { AGREEMENT_STATUS_META, DEBT_TYPE_META, StatusBadge } from '@/lib/labels';
import type {
  AgreementInspection,
  RentalAgreement,
  SurchargeCalculationResult,
} from '@shared/types';

/** Số giờ trễ tính đến hiện tại, cùng cách backend tính khi nhận xe (POST /operations/checkin) */
function getHoursLate(expectedReturnAt: string): number {
  return Math.max(0, (Date.now() - new Date(expectedReturnAt).getTime()) / 3_600_000);
}

function formatLate(hours: number): string {
  const minutes = Math.floor(hours * 60);
  if (minutes < 1) return 'Đúng hạn';
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  return d > 0 ? `${d} ngày ${h} giờ` : `${h} giờ ${minutes % 60} phút`;
}

export default function CheckinWizardPage() {
  const toast = useToast();
  const [step, setStep] = useState(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [activeRentals, setActiveRentals] = useState<RentalAgreement[]>([]);
  const [agreement, setAgreement] = useState<RentalAgreement | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Return inspection & surcharge data (supports multi-vehicle agreements)
  const [itemCheckinOdos, setItemCheckinOdos] = useState<Record<string, number>>({});
  const [hoursLate, setHoursLate] = useState<number>(0);
  const [hasDamage, setHasDamage] = useState<boolean>(false);
  // Chỉ xe bị hư hại mới chuyển sang Bảo dưỡng, nên đơn nhiều xe phải chọn đúng xe
  const [damagedItemId, setDamagedItemId] = useState<string>('');
  const [damagePenalty, setDamagePenalty] = useState<number>(250000);
  const [penaltyReason, setPenaltyReason] = useState<string>('');
  const [missingHelmets, setMissingHelmets] = useState<number>(0);
  const [missingRaincoats, setMissingRaincoats] = useState<number>(0);
  const [missingPhoneHolders, setMissingPhoneHolders] = useState<number>(0);
  const [isHeavyDirt, setIsHeavyDirt] = useState<boolean>(false);
  const [surchargePreview, setSurchargePreview] = useState<SurchargeCalculationResult | null>(null);
  const [surchargeError, setSurchargeError] = useState<string | null>(null);
  const [surchargeRetry, setSurchargeRetry] = useState(0);
  // [FE-ADMIN-03] Ảnh thật 4 góc lúc nhận lại, phương thức thu tiền tại quầy, biên bản lúc giao
  const [itemPhotos, setItemPhotos] = useState<Record<string, VehiclePhotoMap>>({});
  const [counterMethod, setCounterMethod] = useState<'CASH' | 'BANK_TRANSFER'>('CASH');
  const [inspection, setInspection] = useState<AgreementInspection | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Sau khi nhận xe: tiền thuê còn lại chưa ghi được, và các khoản phụ thu chờ nhân viên xác nhận thu
  const [rentalPaymentError, setRentalPaymentError] = useState<string | null>(null);
  const [retryingRentalPayment, setRetryingRentalPayment] = useState(false);
  const [surchargeDebts, setSurchargeDebts] = useState<HydratedDebt[]>([]);
  const [debtsLoading, setDebtsLoading] = useState(false);
  const [settlingDebtId, setSettlingDebtId] = useState<string | null>(null);
  const [staffSignature, setStaffSignature] = useState<string | null>(null);
  const [customerSignature, setCustomerSignature] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const loadActiveRentals = async () => {
    try {
      const [checkedOutList, incidentList] = await Promise.all([
        fetchRentalAgreements({ status: 'CHECKED_OUT' }),
        fetchRentalAgreements({ status: 'INCIDENT_PROCESSING' }),
      ]);
      const list = [...(checkedOutList || []), ...(incidentList || [])];
      setActiveRentals(list);
      const preselectId =
        typeof window !== 'undefined'
          ? new URLSearchParams(window.location.search).get('id')
          : null;
      if (preselectId && list.length > 0) {
        const found = list.find((a) => a.agreement_id === preselectId);
        if (found) selectAgreement(found);
      }
    } catch {
      setActiveRentals([]);
    }
  };

  useEffect(() => {
    loadActiveRentals();
  }, []);

  const resetSignatures = () => {
    setStaffSignature(null);
    setCustomerSignature(null);
  };

  const selectAgreement = (ag: RentalAgreement) => {
    setAgreement(ag);
    setDamagedItemId(ag.items?.[0]?.item_id || '');
    resetSignatures();
    setItemCheckinOdos({});
    setHoursLate(getHoursLate(ag.expected_return_at));
    setHasDamage(false);
    setMissingHelmets(0);
    setMissingRaincoats(0);
    setMissingPhoneHolders(0);
    setIsHeavyDirt(false);
    setPenaltyReason('');
    setItemPhotos({});
    setCounterMethod('CASH');
    setInspection(null);
    setRentalPaymentError(null);
    setSurchargeDebts([]);
    fetchAgreementInspection(ag.agreement_id)
      .then(setInspection)
      .catch(() => setInspection(null));
    setErrorMsg(null);
    setStep(2);
  };

  // Recompute surcharge preview whenever inspection inputs change
  useEffect(() => {
    if (!agreement) return;
    // Backend tính phí trễ cho từng xe theo đơn giá của xe đó, nên báo giá dùng tổng đơn giá
    const dailyPrice = (agreement.items || []).reduce((sum, i) => sum + Number(i.daily_price || 0), 0);
    calculateCheckinSurcharge(
      {
        dailyPrice,
        hoursLate,
        hasNewDamage: hasDamage,
        garageRepairQuoteAmount: hasDamage ? damagePenalty : 0,
        missingHelmets,
        missingRaincoats,
        missingPhoneHolders,
        isHeavyDirt,
      },
      agreement.return_branch_id,
    )
      .then((res) => {
        setSurchargePreview(res);
        setSurchargeError(null);
      })
      .catch((err: any) => {
        setSurchargePreview(null);
        setSurchargeError(err.message || 'Lỗi không xác định');
      });
  }, [
    agreement,
    hoursLate,
    hasDamage,
    damagePenalty,
    missingHelmets,
    missingRaincoats,
    missingPhoneHolders,
    isHeavyDirt,
    surchargeRetry,
  ]);

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!searchQuery.trim()) return;

    setSearching(true);
    setErrorMsg(null);
    setAgreement(null);

    try {
      const all = await fetchRentalAgreements();
      const match = all.find(
        (a) =>
          (a.status === 'CHECKED_OUT' || a.status === 'INCIDENT_PROCESSING') &&
          (a.agreement_id.toLowerCase().includes(searchQuery.toLowerCase()) ||
            a.customer?.phone?.includes(searchQuery.trim()) ||
            a.customer?.full_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
            a.items?.[0]?.vehicle?.license_plate
              ?.toLowerCase()
              .includes(searchQuery.toLowerCase())),
      );

      if (!match) {
        setErrorMsg('Không tìm thấy hợp đồng đang thuê hoặc đang xử lý sự cố phù hợp với thông tin tra cứu.');
      } else {
        selectAgreement(match);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Lỗi tra cứu đơn trả xe.');
    } finally {
      setSearching(false);
    }
  };

  const handleCheckinSubmit = async () => {
    if (!agreement) return;

    const agItems = agreement.items || [];
    if (agItems.length === 0) {
      toast.error('Không tìm thấy chi tiết xe thuê.');
      return;
    }

    if (!surchargePreview) return;
    const accessoryReason = [
      missingHelmets > 0 && `Thiếu ${missingHelmets} mũ BH`,
      missingRaincoats > 0 && `Thiếu ${missingRaincoats} áo mưa`,
      missingPhoneHolders > 0 && `Thiếu ${missingPhoneHolders} giá đỡ ĐT`,
    ]
      .filter(Boolean)
      .join(', ');

    if (!allPhotosReady) {
      toast.warning('Thiếu ảnh nhận xe', 'Bắt buộc chụp đủ 4 góc cho từng xe khi nhận lại.');
      return;
    }

    if (!staffSignature || !customerSignature) {
      toast.warning('Thiếu chữ ký', 'Nhân viên và khách hàng phải cùng ký phiếu nhận xe.');
      return;
    }

    setSubmitting(true);
    try {
      // 1. Nhận xe trước. Chỉ khi backend nhận xe thành công mới ghi tiền, để thử lại
      //    sau lỗi không thu khách hai lần.
      // Backend tự tính phí trễ hạn theo giờ trả thực tế nên không gửi để khỏi tính trùng.
      await checkinRentalAgreement({
        agreement_id: agreement.agreement_id,
        staff_signature: staffSignature,
        customer_signature: customerSignature,
        items: agItems.map((item, idx) => {
          const damaged = hasDamage && item.item_id === damagedItemId;
          // Phụ kiện và vệ sinh nhập chung cho cả đơn, ghi vào xe đầu tiên
          const first = idx === 0;
          const notes = [
            hoursLate > 2 && `Trễ ${formatLate(hoursLate)}`,
            damaged && penaltyReason.trim(),
            first && accessoryReason,
            first && isHeavyDirt && 'Vệ sinh bùn đất nặng',
          ].filter(Boolean);
          return {
            item_id: item.item_id,
            checkin_odometer: itemCheckinOdos[item.item_id],
            checkin_condition:
              notes.length > 0 ? `Phát sinh: ${notes.join(', ')}` : 'Ngoại quan bình thường',
            checkin_photos: vehiclePhotoList(itemPhotos[item.item_id] || {}),
            damage_penalty: damaged ? surchargePreview.damageFee : 0,
            penalty_reason: damaged ? penaltyReason.trim() : undefined,
            accessory_fee: first ? surchargePreview.accessoryFee : 0,
            accessory_reason: (first && accessoryReason) || undefined,
            cleaning_fee: first ? surchargePreview.cleaningFee : 0,
            cleaning_reason: first && isHeavyDirt ? 'Vệ sinh bùn đất nặng' : undefined,
          };
        }),
      });
    } catch (err: any) {
      toast.error('Lỗi nhận xe', err.message || 'Vui lòng kiểm tra lại thông tin.');
      setSubmitting(false);
      return;
    }

    toast.success('Đã nhận xe', returnedStatusText);

    // 2. Thu nốt tiền thuê còn lại tại quầy (POST /payments RENTAL_PAYMENT)
    const remaining = Number(agreement.remaining_amount || 0);
    if (remaining > 0) {
      try {
        await recordAgreementPayment({
          agreement_id: agreement.agreement_id,
          transaction_type: 'RENTAL_PAYMENT',
          payment_method: counterMethod,
          amount: remaining,
        });
        setRentalPaymentError(null);
      } catch (err: any) {
        setRentalPaymentError(err.message || 'Không ghi được tiền thuê còn lại.');
        toast.error(
          'Đã nhận xe nhưng chưa ghi được tiền thuê còn lại',
          'Bấm Ghi lại khoản thu ở màn hình kết quả, không nhận xe lại.',
        );
      }
    }

    // 3. Phụ thu backend vừa ghi thành công nợ: nhân viên xác nhận thu từng khoản ở bước 4
    await loadSurchargeDebts(agreement);
    await loadActiveRentals();
    setStep(4);
    setSubmitting(false);
  };

  const loadSurchargeDebts = async (ag: RentalAgreement) => {
    setDebtsLoading(true);
    try {
      const debts = await fetchDebts(ag.customer_id, 'UNPAID');
      setSurchargeDebts(debts.filter((d) => d.agreement_id === ag.agreement_id));
    } catch {
      setSurchargeDebts([]);
    } finally {
      setDebtsLoading(false);
    }
  };

  const retryRentalPayment = async () => {
    if (!agreement) return;
    setRetryingRentalPayment(true);
    try {
      // Kiểm tra lại trước khi ghi, phòng lần trước đã ghi được nhưng không nhận được phản hồi
      const fresh = await fetchRentalAgreementById(agreement.agreement_id);
      const remaining = Number(fresh?.remaining_amount ?? agreement.remaining_amount ?? 0);
      if (remaining > 0) {
        await recordAgreementPayment({
          agreement_id: agreement.agreement_id,
          transaction_type: 'RENTAL_PAYMENT',
          payment_method: counterMethod,
          amount: remaining,
        });
      }
      setRentalPaymentError(null);
      toast.success('Đã ghi nhận tiền thuê còn lại');
    } catch (err: any) {
      setRentalPaymentError(err.message || 'Không ghi được tiền thuê còn lại.');
      toast.error('Vẫn chưa ghi được tiền thuê còn lại', err.message);
    } finally {
      setRetryingRentalPayment(false);
    }
  };

  const confirmDebtCollected = async (debt: HydratedDebt) => {
    setSettlingDebtId(debt.debt_id);
    try {
      await settleDebt(debt.debt_id, counterMethod, Number(debt.amount));
      setSurchargeDebts((prev) => prev.filter((d) => d.debt_id !== debt.debt_id));
      toast.success(
        'Đã thu khoản phụ thu',
        `${Number(debt.amount).toLocaleString('vi-VN')} đ (${DEBT_TYPE_META[debt.debt_type]?.label || debt.debt_type})`,
      );
    } catch (err: any) {
      toast.error('Không ghi nhận được khoản thu', err.message);
    } finally {
      setSettlingDebtId(null);
    }
  };

  const photoItems = agreement?.items || [];
  const allPhotosReady =
    photoItems.length > 0 &&
    photoItems.every(
      (i) => countVehiclePhotos(itemPhotos[i.item_id] || {}) === VEHICLE_PHOTO_ANGLES.length,
    );
  const damagedPlate = photoItems.find((i) => i.item_id === damagedItemId)?.vehicle?.license_plate;
  const returnedStatusText = !hasDamage
    ? 'Xe đã chuyển sang Chờ vệ sinh.'
    : `Xe ${damagedPlate || ''} đã chuyển sang Bảo dưỡng${
        photoItems.length > 1 ? ', các xe còn lại Chờ vệ sinh' : ''
      }.`;
  const isOtherBranchReturn =
    !!agreement && agreement.return_branch_id !== agreement.pickup_branch_id;

  const hasInvalidCheckinOdo = (agreement?.items || []).some((item) => {
    const odo = itemCheckinOdos[item.item_id];
    return odo === undefined || odo < (item.checkout_odometer ?? 0);
  });

  return (
    <div className="max-w-4xl mx-auto space-y-8 font-sans">
      <div>
        <h1 className="text-2xl font-medium text-ink tracking-tight">
          Tiếp nhận trả xe & Giám định (Check-in)
        </h1>
        <p className="text-sm text-muted mt-0.5">
          Kiểm tra số km ODO, trễ hạn, phụ kiện và tình trạng hư hại trước khi quyết toán đóng đơn
        </p>
      </div>

      {/* Stepper Header */}
      <div className="grid grid-cols-4 gap-2 text-center text-xs font-medium">
        <div className={`p-2.5 rounded-sm border ${step === 1 ? 'bg-primary text-on-primary border-primary' : step > 1 ? 'bg-success-bg text-success border-success-border' : 'bg-canvas text-muted border-hairline'}`}>
          1. Tìm đơn xe trả
        </div>
        <div className={`p-2.5 rounded-sm border ${step === 2 ? 'bg-primary text-on-primary border-primary' : step > 2 ? 'bg-success-bg text-success border-success-border' : 'bg-canvas text-muted border-hairline'}`}>
          2. Số km ODO
        </div>
        <div className={`p-2.5 rounded-sm border ${step === 3 ? 'bg-primary text-on-primary border-primary' : step > 3 ? 'bg-success-bg text-success border-success-border' : 'bg-canvas text-muted border-hairline'}`}>
          3. Giám định & Phụ phí
        </div>
        <div className={`p-2.5 rounded-sm border ${step === 4 ? 'bg-success text-on-primary border-success' : 'bg-canvas text-muted border-hairline'}`}>
          4. Quyết toán & Đóng đơn
        </div>
      </div>

      {/* Step 1: Search & Quick Pick */}
      {step === 1 && (
        <div className="bg-canvas p-8 rounded-md border border-hairline shadow-subtle space-y-6">
          <div className="space-y-1">
            <h2 className="text-base font-medium text-ink">
              Bước 1: Tra cứu hợp đồng đang cho thuê
            </h2>
            <p className="text-xs text-muted">
              Nhập biển số xe (VD: 49-B1...), số điện thoại, mã đơn hoặc chọn nhanh đơn đang thuê / xử lý sự cố bên dưới
            </p>
          </div>

          <form onSubmit={handleSearch} className="flex gap-2">
            <div className="relative flex-1">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Nhập biển số xe hoặc SĐT khách trả..."
                className="w-full h-11 px-4 text-sm bg-surface-soft border border-hairline rounded-sm text-ink placeholder:text-subtle focus:bg-canvas focus:border-info-border"
              />
            </div>
            <button
              type="submit"
              disabled={searching || !searchQuery.trim()}
              className="h-11 px-6 bg-primary hover:bg-primary-active text-on-primary rounded-sm text-sm font-medium transition-colors disabled:opacity-50 flex items-center gap-2"
            >
              {searching ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              <span>Tìm kiếm</span>
            </button>
          </form>

          {errorMsg && (
            <div className="p-3 bg-danger-bg border border-danger-border text-danger text-xs rounded-sm flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Quick Pick Active CHECKED_OUT Rentals */}
          <div className="pt-4 border-t border-hairline space-y-3">
            <span className="text-xs font-medium text-muted block">
              Xe đang cho thuê cần thu hồi ({activeRentals.length})
            </span>
            {activeRentals.length === 0 ? (
              <div className="p-4 text-xs text-subtle bg-surface-soft rounded-sm border border-hairline">
                Hiện chưa có xe nào đang cho thuê cần thu hồi.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {activeRentals.map((ag) => (
                  <button
                    key={ag.agreement_id}
                    type="button"
                    onClick={() => selectAgreement(ag)}
                    className="p-3.5 text-left rounded-sm border border-hairline bg-surface-soft hover:bg-canvas hover:border-info-border transition-colors space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-medium text-link">
                        #{ag.agreement_id.slice(0, 8).toUpperCase()}
                      </span>
                      <span className="px-2 py-0.5 rounded-xs text-[11px] font-mono font-medium bg-info-bg text-info">
                        {ag.items?.[0]?.vehicle?.license_plate || 'Chưa gán biển'}
                      </span>
                    </div>
                    <div className="text-xs font-medium text-ink">
                      {ag.customer?.full_name || 'Khách thuê'} &middot; {ag.customer?.phone}
                    </div>
                    <div className="text-[11px] text-subtle">
                      {ag.items?.[0]?.model?.model_name} &middot; ODO giao: {(ag.items?.[0]?.checkout_odometer ?? 0).toLocaleString('vi-VN')} km
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Step 2: Odometer Check */}
      {step === 2 && agreement && (
        <div className="bg-canvas p-8 rounded-md border border-hairline shadow-subtle space-y-6">
          <div className="flex justify-between items-start pb-4 border-b border-hairline">
            <div>
              <span className="text-xs text-muted">Hợp đồng đối chiếu:</span>
              <h2 className="text-lg font-medium text-ink font-mono">
                #{agreement.agreement_id.slice(0, 8).toUpperCase()}
              </h2>
              <p className="text-xs text-subtle">
                Khách: <strong>{agreement.customer?.full_name || 'Khách thuê'}</strong> &middot; Biển số: <strong className="font-mono">{agreement.items?.[0]?.vehicle?.license_plate || 'Xe tại trạm'}</strong>
              </p>
            </div>
            <StatusBadge meta={AGREEMENT_STATUS_META[agreement.status]} fallback={agreement.status} />
          </div>

          <div className="space-y-3">
            {(agreement.items || []).map((item, idx) => {
              const outOdo = item.checkout_odometer ?? 0;
              const inOdo: number | undefined = itemCheckinOdos[item.item_id];
              const invalid = inOdo !== undefined && inOdo < outOdo;
              return (
                <div
                  key={item.item_id}
                  className="p-3.5 bg-surface-soft/50 border border-hairline rounded-sm space-y-2.5"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-ink">
                      Xe #{idx + 1}: {item.model?.model_name || 'Xe máy'}
                    </span>
                    <span className="font-mono font-semibold text-ink px-2 py-0.5 rounded-xs bg-canvas border border-border-strong">
                      {item.vehicle?.license_plate || 'Xe tại trạm'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="p-3 bg-canvas border border-hairline rounded-sm">
                      <span className="text-xs text-muted block">ODO lúc bàn giao (Check-out):</span>
                      <span className="text-base font-mono font-medium text-ink tabular-nums">
                        {outOdo.toLocaleString('vi-VN')} km
                      </span>
                    </div>
                    <div className="space-y-1">
                      <label className="block text-xs font-medium text-muted">
                        Số Odometer khi trả (km) <span className="text-danger">*</span>
                      </label>
                      <input
                        type="number"
                        min={outOdo}
                        value={inOdo ?? ''}
                        placeholder="Nhập số km trên đồng hồ xe"
                        onChange={(e) => {
                          const value = e.target.value;
                          setItemCheckinOdos((prev) => {
                            const next = { ...prev };
                            if (value === '') delete next[item.item_id];
                            else next[item.item_id] = Number(value);
                            return next;
                          });
                        }}
                        className={`w-full h-10 px-3 border rounded-sm text-ink bg-canvas font-mono tabular-nums text-sm focus:border-info-border ${
                          invalid ? 'border-danger' : 'border-hairline'
                        }`}
                      />
                    </div>
                  </div>
                  <p className="text-xs text-subtle">
                    Quãng đường di chuyển:{' '}
                    <strong className="font-mono text-ink">
                      {inOdo === undefined
                        ? '--'
                        : `${Math.max(0, inOdo - outOdo).toLocaleString('vi-VN')} km`}
                    </strong>
                  </p>
                  {(() => {
                    const outPhotos =
                      inspection?.items.find((i) => i.item_id === item.item_id)?.checkout
                        .photos || [];
                    const realPhotos = outPhotos.filter(
                      (src) => src.startsWith('data:image') || src.startsWith('http'),
                    );
                    if (realPhotos.length === 0) return null;
                    return (
                      <div className="space-y-1">
                        <span className="text-xs text-muted block">
                          Ảnh hiện trạng lúc giao xe (để đối chiếu):
                        </span>
                        <div className="grid grid-cols-4 gap-2">
                          {realPhotos.map((src, pIdx) => (
                            <a key={pIdx} href={src} target="_blank" rel="noreferrer">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={src}
                                alt={`Ảnh lúc giao ${pIdx + 1}`}
                                className="h-16 w-full object-cover rounded-xs border border-hairline"
                              />
                            </a>
                          ))}
                        </div>
                      </div>
                    );
                  })()}
                  <ValidationMessage
                    message={
                      invalid
                        ? `Số ODO trả xe (${inOdo.toLocaleString('vi-VN')} km) không được nhỏ hơn ODO lúc giao (${outOdo.toLocaleString('vi-VN')} km).`
                        : null
                    }
                  />
                </div>
              );
            })}
          </div>

          <div className="flex justify-between pt-4 border-t border-hairline">
            <button
              onClick={() => setStep(1)}
              className="h-10 px-4 rounded-md border border-hairline text-ink text-xs font-medium hover:bg-surface-soft"
            >
              &larr; Tìm đơn khác
            </button>
            <button
              disabled={hasInvalidCheckinOdo}
              onClick={() => {
                setHoursLate(getHoursLate(agreement.expected_return_at));
                setStep(3);
              }}
              className="h-10 px-5 rounded-md bg-primary hover:bg-primary-active text-on-primary text-xs font-medium disabled:opacity-50"
            >
              Tiếp tục: Giám định &amp; Phụ phí &rarr;
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Inspection & Surcharge Calculator */}
      {step === 3 && agreement && (
        <div className="bg-canvas p-8 rounded-md border border-hairline shadow-subtle space-y-6">
          <h2 className="text-base font-medium text-ink">
            Bước 3: Giám định ngoại quan, phụ kiện & Tính phụ thu tự động
          </h2>

          {isOtherBranchReturn && (
            <div className="p-3 bg-info-bg/50 border border-info-border rounded-sm text-xs text-ink">
              Hợp đồng nhận xe và trả xe ở hai chi nhánh khác nhau. Không tính phụ phí khác trạm; xe sẽ được ghi nhận về chi nhánh trả.
            </div>
          )}

          <div className="space-y-4">
            {photoItems.map((item) => {
              const photos = itemPhotos[item.item_id] || {};
              return (
                <div key={item.item_id} className="space-y-2">
                  <span className="text-xs font-medium text-muted block">
                    Ảnh hiện trạng khi nhận lại xe {item.vehicle?.license_plate || ''} (
                    {countVehiclePhotos(photos)}/{VEHICLE_PHOTO_ANGLES.length} góc)
                  </span>
                  <VehiclePhotoGrid
                    photos={photos}
                    onChange={(next) =>
                      setItemPhotos((prev) => ({ ...prev, [item.item_id]: next }))
                    }
                    onError={(msg) => toast.error('Lỗi ảnh', msg)}
                  />
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3 bg-surface-soft border border-hairline rounded-sm space-y-1">
              <span className="text-xs font-medium text-muted block">Thời gian trả trễ</span>
              <span
                className={`h-8 flex items-center text-sm font-medium ${
                  hoursLate > 2 ? 'text-danger' : 'text-ink'
                }`}
              >
                {formatLate(hoursLate)}
              </span>
              <span className="text-[11px] text-subtle block">
                Hạn trả:{' '}
                {new Date(agreement.expected_return_at).toLocaleString('vi-VN', {
                  dateStyle: 'short',
                  timeStyle: 'short',
                })}
                . Trễ tới 2 giờ được miễn phí.
              </span>
            </div>

            <div className="p-3 bg-surface-soft border border-hairline rounded-sm space-y-1">
              <label className="text-xs font-medium text-muted block">Mất mũ bảo hiểm</label>
              <input
                type="number"
                min={0}
                value={missingHelmets}
                onChange={(e) => setMissingHelmets(Number(e.target.value))}
                className="w-full h-8 px-2 border border-hairline rounded-xs text-xs font-mono text-ink bg-canvas"
              />
            </div>

            <div className="p-3 bg-surface-soft border border-hairline rounded-sm space-y-1">
              <label className="text-xs font-medium text-muted block">Mất áo mưa</label>
              <input
                type="number"
                min={0}
                value={missingRaincoats}
                onChange={(e) => setMissingRaincoats(Number(e.target.value))}
                className="w-full h-8 px-2 border border-hairline rounded-xs text-xs font-mono text-ink bg-canvas"
              />
            </div>

            <div className="p-3 bg-surface-soft border border-hairline rounded-sm space-y-1">
              <label className="text-xs font-medium text-muted block">Mất giá đỡ ĐT</label>
              <input
                type="number"
                min={0}
                value={missingPhoneHolders}
                onChange={(e) => setMissingPhoneHolders(Number(e.target.value))}
                className="w-full h-8 px-2 border border-hairline rounded-xs text-xs font-mono text-ink bg-canvas"
              />
            </div>
          </div>

          <div className="space-y-3">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isHeavyDirt}
                onChange={(e) => setIsHeavyDirt(e.target.checked)}
                className="w-4 h-4 rounded-xs"
              />
              <span className="text-xs font-medium text-ink">
                Xe bám bùn đất nặng cần vệ sinh chuyên sâu (theo biểu phí)
              </span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={hasDamage}
                onChange={(e) => setHasDamage(e.target.checked)}
                className="w-4 h-4 text-danger rounded-xs"
              />
              <span className="text-xs font-medium text-ink">
                Xe có phát sinh va quẹt, trầy xước hoặc hư hại thân vỏ mới
              </span>
            </label>

            {hasDamage && (
              <div className="p-4 bg-danger-bg/50 border border-danger-border rounded-sm space-y-3">
                {photoItems.length > 1 && (
                  <label className="block space-y-1">
                    <span className="block text-xs font-medium text-danger">Xe bị hư hại:</span>
                    <select
                      value={damagedItemId}
                      onChange={(e) => setDamagedItemId(e.target.value)}
                      className="w-full h-9 px-2 border border-hairline rounded-xs text-xs text-ink bg-canvas"
                    >
                      {photoItems.map((i) => (
                        <option key={i.item_id} value={i.item_id}>
                          {i.vehicle?.license_plate || i.model?.model_name || i.item_id.slice(0, 8)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-danger">
                    Số tiền đền bù theo báo giá Garage (VNĐ) <span className="text-danger">*</span>
                  </label>
                  <input
                    type="number"
                    value={damagePenalty}
                    onChange={(e) => setDamagePenalty(Number(e.target.value))}
                    className="w-full h-9 px-3 border border-hairline rounded-xs text-xs font-mono tabular-nums text-ink bg-canvas"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-danger">
                    Chi tiết hư hại & lý do:
                  </label>
                  <input
                    type="text"
                    value={penaltyReason}
                    onChange={(e) => setPenaltyReason(e.target.value)}
                    placeholder="VD: Trầy xước sâu ốp pô, vỡ gương chiếu hậu bên phải..."
                    className="w-full h-9 px-3 border border-hairline rounded-xs text-xs text-ink bg-canvas"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Live Financial Settlement Box */}
          <div className="p-4 bg-surface-soft border border-hairline rounded-sm space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-muted">Tiền thuê còn lại (70%):</span>
              <span className="font-mono text-ink">
                {Number(agreement.remaining_amount || 0).toLocaleString('vi-VN')} đ
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Phụ thu trễ hạn / vệ sinh / phụ kiện / hư hại:</span>
              <span className="font-mono text-danger font-medium">
                {Number(surchargePreview?.totalSurcharge ?? 0).toLocaleString('vi-VN')} đ
              </span>
            </div>
            <div className="pt-2 border-t border-hairline flex justify-between text-sm font-medium">
              <span className="text-ink">Tổng quyết toán thu thêm:</span>
              <span className="font-mono text-ink">
                {(
                  Number(agreement.remaining_amount || 0) +
                  Number(surchargePreview?.totalSurcharge ?? 0)
                ).toLocaleString('vi-VN')}{' '}
                đ
              </span>
            </div>
            {(Number(agreement.remaining_amount || 0) > 0 ||
              (surchargePreview?.totalSurcharge ?? 0) > 0) && (
              <div className="pt-2 border-t border-hairline flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-ink">Thu tại quầy bằng:</span>
                {(
                  [
                    { value: 'CASH', label: 'Tiền mặt' },
                    { value: 'BANK_TRANSFER', label: 'Chuyển khoản' },
                  ] as const
                ).map((opt) => (
                  <label
                    key={opt.value}
                    className={`px-3 h-8 rounded-sm border cursor-pointer inline-flex items-center gap-1.5 ${
                      counterMethod === opt.value
                        ? 'border-info-border bg-info-bg/50 text-ink'
                        : 'border-hairline bg-canvas text-muted'
                    }`}
                  >
                    <input
                      type="radio"
                      name="counterMethod"
                      checked={counterMethod === opt.value}
                      onChange={() => setCounterMethod(opt.value)}
                    />
                    {opt.label}
                  </label>
                ))}
              </div>
            )}
            {(surchargePreview?.totalSurcharge ?? 0) > 0 && (
              <div className="pt-2 border-t border-hairline text-[11px] text-subtle">
                Khoản phụ thu được ghi thành công nợ khi nhận xe. Ở bước sau, bạn xác nhận thu
                từng khoản khách trả tại quầy; khoản chưa thu sẽ ở trang Công nợ.
              </div>
            )}
          </div>

          {hasDamage && (damagePenalty <= 0 || !penaltyReason.trim()) && (
            <div className="p-3 bg-danger-bg border border-danger-border text-danger text-xs rounded-sm">
              Khi đánh dấu xe có hư hại mới, vui lòng nhập số tiền báo giá Garage (&gt; 0) và mô tả chi tiết hư hại.
            </div>
          )}

          <ValidationMessage
            message={
              !allPhotosReady
                ? `Bắt buộc chụp đủ ${VEHICLE_PHOTO_ANGLES.length} góc cho từng xe khi nhận lại.`
                : !staffSignature || !customerSignature
                  ? 'Cần đủ chữ ký của nhân viên và khách hàng trước khi quyết toán.'
                  : null
            }
          />

          {surchargeError && (
            <AlertBanner
              variant="danger"
              title="Chưa tính được phụ thu nên chưa thể quyết toán"
              action={
                <button
                  type="button"
                  onClick={() => setSurchargeRetry((n) => n + 1)}
                  className="h-8 px-3 rounded-sm border border-danger-border bg-canvas text-danger text-xs font-medium"
                >
                  Tính lại
                </button>
              }
            >
              {surchargeError}
            </AlertBanner>
          )}

          {/* Electronic Signatures on Return Report */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-hairline">
            <SignaturePad
              label="Chữ ký Nhân viên tiếp nhận (Phiếu nhận)"
              onChange={setStaffSignature}
            />
            <SignaturePad
              label="Chữ ký Khách hàng xác nhận quyết toán"
              onChange={setCustomerSignature}
            />
          </div>

          <div className="flex justify-between pt-4 border-t border-hairline">
            <button
              onClick={() => {
                resetSignatures();
                setStep(2);
              }}
              className="h-10 px-4 rounded-md border border-hairline text-ink text-xs font-medium hover:bg-surface-soft"
            >
              &larr; Quay lại
            </button>
            <button
              disabled={
                submitting ||
                !allPhotosReady ||
                !staffSignature ||
                !customerSignature ||
                !surchargePreview ||
                (hasDamage && (damagePenalty <= 0 || !penaltyReason.trim()))
              }
              onClick={() => {
                setHoursLate(getHoursLate(agreement.expected_return_at));
                setConfirmOpen(true);
              }}
              className="h-10 px-5 rounded-md bg-primary hover:bg-primary-active text-on-primary text-xs font-medium flex items-center gap-2 disabled:opacity-50"
            >
              {submitting ? 'Đang quyết toán...' : 'Xác nhận thu hồi xe & Quyết toán'}
            </button>
          </div>
        </div>
      )}

      {/* Step 4: Completed */}
      {step === 4 && (
        <div className="bg-canvas p-10 rounded-md border border-hairline shadow-subtle text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-success-bg text-success border border-success-border flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-medium text-ink">
            Tiếp nhận trả xe hoàn tất!
          </h2>
          <p className="text-xs text-muted max-w-md mx-auto">
            Hợp đồng đã chuyển sang trạng thái <strong>Hoàn tất</strong>. Xe đã về trạm trả.{' '}
            <strong>{returnedStatusText}</strong>
          </p>

          {rentalPaymentError && (
            <div className="max-w-xl mx-auto p-3 bg-danger-bg border border-danger-border text-danger text-xs rounded-sm text-left space-y-2">
              <div>
                Xe đã nhận nhưng chưa ghi được tiền thuê còn lại
                {agreement ? ` (${Number(agreement.remaining_amount || 0).toLocaleString('vi-VN')} đ)` : ''}:{' '}
                {rentalPaymentError}
              </div>
              <button
                type="button"
                disabled={retryingRentalPayment}
                onClick={retryRentalPayment}
                className="h-8 px-3 rounded-sm bg-danger text-on-primary text-xs font-medium disabled:opacity-50"
              >
                {retryingRentalPayment ? 'Đang ghi...' : 'Ghi lại khoản thu'}
              </button>
            </div>
          )}

          {(debtsLoading || surchargeDebts.length > 0) && (
            <div className="max-w-xl mx-auto p-4 bg-surface-soft border border-hairline rounded-sm text-left space-y-3 text-xs">
              <div className="font-medium text-ink">
                Phụ thu chờ thu ({surchargeDebts.length} khoản)
              </div>
              <p className="text-[11px] text-subtle">
                Xác nhận từng khoản khách đã trả tại quầy bằng{' '}
                {counterMethod === 'CASH' ? 'tiền mặt' : 'chuyển khoản'}. Khoản không xác nhận vẫn là
                công nợ của khách.
              </p>
              {debtsLoading ? (
                <div className="text-subtle">Đang tải các khoản phụ thu...</div>
              ) : (
                surchargeDebts.map((debt) => (
                  <div
                    key={debt.debt_id}
                    className="flex items-center justify-between gap-3 p-2.5 bg-canvas border border-hairline rounded-sm"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-ink">
                        {DEBT_TYPE_META[debt.debt_type]?.label || debt.debt_type}:{' '}
                        <span className="font-mono">
                          {Number(debt.amount).toLocaleString('vi-VN')} đ
                        </span>
                      </div>
                      {debt.description && (
                        <div className="text-[11px] text-subtle truncate">{debt.description}</div>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={settlingDebtId !== null}
                      onClick={() => confirmDebtCollected(debt)}
                      className="h-8 px-3 shrink-0 rounded-sm bg-primary text-on-primary text-xs font-medium disabled:opacity-50"
                    >
                      {settlingDebtId === debt.debt_id ? 'Đang ghi...' : 'Xác nhận đã thu'}
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          <div className="pt-4 flex flex-wrap justify-center gap-3">
            {surchargeDebts.length > 0 && (
              <Link
                href="/debts"
                className="h-10 px-4 rounded-md bg-danger-bg border border-danger-border text-danger text-xs font-medium inline-flex items-center"
              >
                Xem công nợ phát sinh
              </Link>
            )}
            <Link
              href="/fleet/vehicles"
              className="h-10 px-4 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-xs font-medium inline-flex items-center"
            >
              Kiểm tra trạng thái đội xe
            </Link>
            <button
              onClick={() => {
                setStep(1);
                setAgreement(null);
                setSearchQuery('');
              }}
              className="h-10 px-4 rounded-md bg-primary text-on-primary hover:bg-primary-active text-xs font-medium inline-flex items-center"
            >
              Tiếp tục nhận xe khác
            </button>
          </div>
        </div>
      )}
      <ConfirmModal
        open={confirmOpen}
        variant={hasDamage ? 'warning' : 'primary'}
        loading={submitting}
        title="Xác nhận thu hồi xe & Đóng hợp đồng?"
        description={`Thu hồi ${(agreement?.items || []).length} xe (${(agreement?.items || []).map((i) => i.vehicle?.license_plate).filter(Boolean).join(', ')}). Hệ thống nhận xe trước, sau đó mới ghi tiền thuê còn lại; phụ thu (${Number(surchargePreview?.totalSurcharge ?? 0).toLocaleString('vi-VN')} đ) được ghi thành công nợ để bạn xác nhận thu từng khoản.`}
        confirmLabel="Hoàn tất Check-in"
        onCancel={() => setConfirmOpen(false)}
        onConfirm={async () => {
          setConfirmOpen(false);
          await handleCheckinSubmit();
        }}
      />
    </div>
  );
}
