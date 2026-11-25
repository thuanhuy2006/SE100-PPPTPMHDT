'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Search,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { fetchRentalAgreements } from '@/services/rental.service';
import {
  checkinRentalAgreement,
  calculateCheckinSurcharge,
} from '@/services/operation.service';
import SignaturePad from '@/components/SignaturePad';
import ConfirmModal from '@/components/ConfirmModal';
import { ValidationMessage } from '@/components/AlertBanner';
import { useToast } from '@/components/ToastProvider';
import { AGREEMENT_STATUS_META, StatusBadge } from '@/lib/labels';
import type { RentalAgreement, SurchargeCalculationResult } from '@shared/types';

export default function CheckinWizardPage() {
  const toast = useToast();
  const [step, setStep] = useState(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [activeRentals, setActiveRentals] = useState<RentalAgreement[]>([]);
  const [agreement, setAgreement] = useState<RentalAgreement | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Return inspection & surcharge data
  const [checkinOdo, setCheckinOdo] = useState<number>(1450);
  const [hoursLate, setHoursLate] = useState<number>(0);
  const [hasDamage, setHasDamage] = useState<boolean>(false);
  const [damagePenalty, setDamagePenalty] = useState<number>(250000);
  const [penaltyReason, setPenaltyReason] = useState<string>('');
  const [missingHelmets, setMissingHelmets] = useState<number>(0);
  const [missingRaincoats, setMissingRaincoats] = useState<number>(0);
  const [missingPhoneHolders, setMissingPhoneHolders] = useState<number>(0);
  const [isHeavyDirt, setIsHeavyDirt] = useState<boolean>(false);
  const [surchargePaidNow, setSurchargePaidNow] = useState<boolean>(true);
  const [surchargePreview, setSurchargePreview] = useState<SurchargeCalculationResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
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

  const selectAgreement = (ag: RentalAgreement) => {
    setAgreement(ag);
    const baseOdo =
      ag.items?.[0]?.checkout_odometer ?? ag.items?.[0]?.vehicle?.odometer ?? 1200;
    setCheckinOdo(baseOdo + 120);
    setHoursLate(0);
    setHasDamage(false);
    setMissingHelmets(0);
    setMissingRaincoats(0);
    setMissingPhoneHolders(0);
    setIsHeavyDirt(false);
    setPenaltyReason('');
    setErrorMsg(null);
    setStep(2);
  };

  // Recompute surcharge preview whenever inspection inputs change
  useEffect(() => {
    if (!agreement) return;
    const dailyPrice = agreement.items?.[0]?.daily_price || 150000;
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
      .then(setSurchargePreview)
      .catch(() => setSurchargePreview(null));
  }, [
    agreement,
    hoursLate,
    hasDamage,
    damagePenalty,
    missingHelmets,
    missingRaincoats,
    missingPhoneHolders,
    isHeavyDirt,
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

    const firstItem = agreement.items?.[0];
    if (!firstItem) {
      toast.error('Không tìm thấy chi tiết xe thuê.');
      return;
    }

    const totalPenalty = surchargePreview?.totalSurcharge ?? 0;
    const reasons: string[] = [];
    if (hoursLate > 2) reasons.push(`Trễ ${hoursLate}h`);
    if (hasDamage && penaltyReason) reasons.push(penaltyReason);
    if (missingHelmets > 0) reasons.push(`Thiếu ${missingHelmets} mũ BH`);
    if (missingRaincoats > 0) reasons.push(`Thiếu ${missingRaincoats} áo mưa`);
    if (missingPhoneHolders > 0) reasons.push(`Thiếu ${missingPhoneHolders} giá đỡ ĐT`);
    if (isHeavyDirt) reasons.push('Vệ sinh bùn đất nặng');

    setSubmitting(true);
    try {
      await checkinRentalAgreement({
        agreement_id: agreement.agreement_id,
        has_new_damage: hasDamage,
        surcharge_paid_now: surchargePaidNow,
        items: [
          {
            item_id: firstItem.item_id,
            checkin_odometer: Number(checkinOdo),
            checkin_condition:
              reasons.length > 0 ? `Phát sinh: ${reasons.join(', ')}` : 'Ngoại quan bình thường',
            damage_penalty: totalPenalty,
            penalty_reason: reasons.join(' | ') || undefined,
          },
        ],
      });

      await loadActiveRentals();
      toast.success(
        'Tiếp nhận trả xe hoàn tất',
        `Xe đã chuyển sang ${hasDamage ? 'Bảo dưỡng' : 'Chờ vệ sinh'} và đóng hợp đồng thành công.`,
      );
      setStep(4);
    } catch (err: any) {
      toast.error('Lỗi quyết toán trả xe', err.message || 'Vui lòng kiểm tra lại thông tin.');
    } finally {
      setSubmitting(false);
    }
  };

  const checkoutOdo = agreement?.items?.[0]?.checkout_odometer ?? 0;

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
              Bước 1: Tra cứu hợp đồng đang cho thuê (CHECKED_OUT)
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
                Hiện chưa có xe nào đang ở trạng thái CHECKED_OUT. Hãy thử Check-out một đơn trước!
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-3.5 bg-surface-soft border border-hairline rounded-sm">
              <span className="text-xs text-muted block">ODO lúc bàn giao (Check-out):</span>
              <span className="text-lg font-mono font-medium text-ink tabular-nums">
                {checkoutOdo.toLocaleString('vi-VN')} km
              </span>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-muted">
                Số Odometer khi trả (km) <span className="text-danger">*</span>
              </label>
              <input
                type="number"
                min={checkoutOdo}
                value={checkinOdo}
                onChange={(e) => setCheckinOdo(Number(e.target.value))}
                className="w-full h-10 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono tabular-nums text-sm focus:border-info-border"
              />
            </div>
          </div>

          <p className="text-xs text-subtle">
            Quãng đường khách đã di chuyển: <strong className="font-mono text-ink">{Math.max(0, checkinOdo - checkoutOdo).toLocaleString('vi-VN')} km</strong>
          </p>

          <ValidationMessage
            message={
              checkinOdo < checkoutOdo
                ? `Số ODO trả xe (${checkinOdo.toLocaleString('vi-VN')} km) không được nhỏ hơn ODO lúc giao (${checkoutOdo.toLocaleString('vi-VN')} km).`
                : null
            }
          />

          <div className="flex justify-between pt-4 border-t border-hairline">
            <button
              onClick={() => setStep(1)}
              className="h-10 px-4 rounded-md border border-hairline text-ink text-xs font-medium hover:bg-surface-soft"
            >
              &larr; Tìm đơn khác
            </button>
            <button
              disabled={checkinOdo < checkoutOdo}
              onClick={() => setStep(3)}
              className="h-10 px-5 rounded-md bg-primary hover:bg-primary-active text-on-primary text-xs font-medium disabled:opacity-50"
            >
              Tiếp tục: Giám định & Phụ phí &rarr;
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

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3 bg-surface-soft border border-hairline rounded-sm space-y-1">
              <label className="text-xs font-medium text-muted block">Số giờ trả trễ (giờ)</label>
              <input
                type="number"
                min={0}
                value={hoursLate}
                onChange={(e) => setHoursLate(Number(e.target.value))}
                className="w-full h-8 px-2 border border-hairline rounded-xs text-xs font-mono text-ink bg-canvas"
              />
              <span className="text-[11px] text-subtle block">&le; 2h miễn phí</span>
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
            {(surchargePreview?.totalSurcharge ?? 0) > 0 && (
              <div className="pt-2 border-t border-hairline space-y-2">
                <span className="text-xs font-medium text-ink block">
                  Phương thức xử lý khoản phụ thu ({Number(surchargePreview?.totalSurcharge ?? 0).toLocaleString('vi-VN')} đ):
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className={`p-2.5 rounded-sm border cursor-pointer flex items-start gap-2 ${surchargePaidNow ? 'border-info-border bg-info-bg/50' : 'border-hairline bg-canvas'}`}>
                    <input
                      type="radio"
                      name="surchargeMode"
                      checked={surchargePaidNow}
                      onChange={() => setSurchargePaidNow(true)}
                      className="mt-0.5"
                    />
                    <span>
                      <strong className="block text-ink">Thu phụ thu ngay tại quầy</strong>
                      <span className="text-[11px] text-subtle">Ghi nhận giao dịch SURCHARGE, không khóa khách</span>
                    </span>
                  </label>
                  <label className={`p-2.5 rounded-sm border cursor-pointer flex items-start gap-2 ${!surchargePaidNow ? 'border-danger-border bg-danger-bg/50' : 'border-hairline bg-canvas'}`}>
                    <input
                      type="radio"
                      name="surchargeMode"
                      checked={!surchargePaidNow}
                      onChange={() => setSurchargePaidNow(false)}
                      className="mt-0.5"
                    />
                    <span>
                      <strong className="block text-danger">Ghi nợ phải thu (UNPAID)</strong>
                      <span className="text-[11px] text-subtle">Tạo công nợ & tạm khóa khách đến khi tất toán</span>
                    </span>
                  </label>
                </div>
              </div>
            )}
          </div>

          {hasDamage && (damagePenalty <= 0 || !penaltyReason.trim()) && (
            <div className="p-3 bg-danger-bg border border-danger-border text-danger text-xs rounded-sm">
              Khi đánh dấu xe có hư hại mới, vui lòng nhập số tiền báo giá Garage (&gt; 0) và mô tả chi tiết hư hại.
            </div>
          )}

          {/* Electronic Signatures on Return Report */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-hairline">
            <SignaturePad label="Chữ ký Nhân viên tiếp nhận (Phiếu nhận)" />
            <SignaturePad label="Chữ ký Khách hàng xác nhận quyết toán" />
          </div>

          <div className="flex justify-between pt-4 border-t border-hairline">
            <button
              onClick={() => setStep(2)}
              className="h-10 px-4 rounded-md border border-hairline text-ink text-xs font-medium hover:bg-surface-soft"
            >
              &larr; Quay lại
            </button>
            <button
              disabled={submitting || (hasDamage && (damagePenalty <= 0 || !penaltyReason.trim()))}
              onClick={() => setConfirmOpen(true)}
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
            Hợp đồng đã chuyển sang trạng thái <strong>Hoàn tất</strong>. Xe vật lý đã chuyển về trạm trả với trạng thái{' '}
            <strong>{hasDamage ? 'Bảo dưỡng' : 'Chờ vệ sinh'}</strong>.
            {(surchargePreview?.totalSurcharge ?? 0) > 0 && (
              <>
                {' '}Khoản phụ thu đã được{' '}
                <strong>{surchargePaidNow ? 'thu trực tiếp tại quầy' : 'chuyển sang Công nợ bồi thường (Chưa thu)'}</strong>.
              </>
            )}
          </p>
          <div className="pt-4 flex flex-wrap justify-center gap-3">
            {(surchargePreview?.totalSurcharge ?? 0) > 0 && !surchargePaidNow && (
              <Link
                href="/debts"
                className="h-10 px-4 rounded-md bg-danger-bg border border-danger-border text-danger text-xs font-medium inline-flex items-center"
              >
                Xem & Gạch nợ phát sinh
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
        description={`Thu hồi xe ${agreement?.items?.[0]?.vehicle?.license_plate || ''} với ODO ${checkinOdo.toLocaleString('vi-VN')} km. Xe sẽ chuyển sang trạng thái ${hasDamage ? 'Bảo dưỡng' : 'Chờ vệ sinh'} và tổng quyết toán là ${(Number(agreement?.remaining_amount || 0) + Number(surchargePreview?.totalSurcharge ?? 0)).toLocaleString('vi-VN')} đ.`}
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
