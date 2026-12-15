'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Search,
  KeyRound,
  CheckCircle2,
  AlertCircle,
  Camera,
  RefreshCw,
} from 'lucide-react';
import {
  fetchRentalAgreements,
  fetchRentalAgreementById,
} from '@/services/rental.service';
import { checkoutRentalAgreement } from '@/services/operation.service';
import { recordAgreementPayment } from '@/services/rental.service';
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
import { AGREEMENT_STATUS_META, StatusBadge } from '@/lib/labels';
import type { PaymentMethod, RentalAgreement } from '@shared/types';

const PAYMENT_METHOD_OPTIONS: { value: PaymentMethod; label: string }[] = [
  { value: 'CASH', label: 'Tiền mặt' },
  { value: 'BANK_TRANSFER', label: 'Chuyển khoản' },
  { value: 'VNPAY', label: 'VNPAY (gửi link cho khách)' },
];

export default function CheckoutWizardPage() {
  const toast = useToast();
  const [step, setStep] = useState(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [readyAgreements, setReadyAgreements] = useState<RentalAgreement[]>([]);
  const [agreement, setAgreement] = useState<RentalAgreement | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Form step data (supports multi-vehicle agreements)
  const [itemOdos, setItemOdos] = useState<Record<string, number>>({});
  const [helmetCount, setHelmetCount] = useState<number>(2);
  const [raincoatCount, setRaincoatCount] = useState<number>(1);
  const [hasPhoneHolder, setHasPhoneHolder] = useState<boolean>(true);
  // [FE-ADMIN-03] Ảnh thật 4 góc cho từng xe trong hợp đồng: { item_id: { front: dataUrl, ... } }
  const [itemPhotos, setItemPhotos] = useState<Record<string, VehiclePhotoMap>>({});
  const [collectRemaining, setCollectRemaining] = useState<boolean>(true);
  const [remainingMethod, setRemainingMethod] = useState<PaymentMethod>('CASH');
  const [vnpayUrl, setVnpayUrl] = useState<string | null>(null);
  const [conditionNote, setConditionNote] = useState<string>('Ngoại quan sạch sẽ, không xước xát lớn.');
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const loadReadyAgreements = async () => {
    try {
      const list = await fetchRentalAgreements({ status: 'CONFIRMED' });
      setReadyAgreements(list || []);
      const preselectId =
        typeof window !== 'undefined'
          ? new URLSearchParams(window.location.search).get('id')
          : null;
      if (preselectId && list) {
        const found = list.find((a) => a.agreement_id === preselectId);
        if (found) selectAgreement(found);
      }
    } catch {
      setReadyAgreements([]);
    }
  };

  useEffect(() => {
    loadReadyAgreements();
  }, []);

  const selectAgreement = (ag: RentalAgreement) => {
    setAgreement(ag);
    const odoMap: Record<string, number> = {};
    for (const item of ag.items || []) {
      odoMap[item.item_id] = item.vehicle?.odometer ?? 1200;
    }
    setItemOdos(odoMap);
    setItemPhotos({});
    setCollectRemaining(true);
    setRemainingMethod('CASH');
    setVnpayUrl(null);
    setErrorMsg(null);
    setStep(2);
  };

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!searchQuery.trim()) return;

    setSearching(true);
    setErrorMsg(null);
    setAgreement(null);

    try {
      if (searchQuery.trim().length === 36 || searchQuery.trim().startsWith('ag_')) {
        const ag = await fetchRentalAgreementById(searchQuery.trim());
        if (ag) {
          selectAgreement(ag);
          return;
        }
      }

      const all = await fetchRentalAgreements();
      const match = all.find(
        (a) =>
          a.agreement_id.toLowerCase().includes(searchQuery.toLowerCase()) ||
          a.customer?.phone?.includes(searchQuery.trim()) ||
          a.customer?.full_name?.toLowerCase().includes(searchQuery.toLowerCase()),
      );

      if (!match) {
        setErrorMsg('Không tìm thấy hợp đồng phù hợp. Vui lòng kiểm tra lại mã đơn hoặc số điện thoại.');
      } else {
        selectAgreement(match);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Lỗi tra cứu hợp đồng.');
    } finally {
      setSearching(false);
    }
  };

  const handleCheckoutSubmit = async () => {
    if (!agreement) return;

    const agItems = agreement.items || [];
    if (agItems.length === 0) {
      toast.error('Hợp đồng không có chi tiết xe.');
      return;
    }
    if (!allPhotosReady) {
      toast.warning('Thiếu ảnh bàn giao', 'Bắt buộc chụp đủ 4 góc cho từng xe trước khi bàn giao.');
      return;
    }

    setSubmitting(true);
    try {
      // [FE-ADMIN-03] Thu phần tiền thuê còn lại trước khi giao chìa khóa (POST /payments RENTAL_PAYMENT)
      const remaining = Number(agreement.remaining_amount || 0);
      if (collectRemaining && remaining > 0) {
        const payment = await recordAgreementPayment({
          agreement_id: agreement.agreement_id,
          transaction_type: 'RENTAL_PAYMENT',
          payment_method: remainingMethod,
          amount: remaining,
        });
        if (remainingMethod === 'VNPAY') {
          setVnpayUrl(payment.paymentUrl || null);
        }
      }

      await checkoutRentalAgreement({
        agreement_id: agreement.agreement_id,
        items: agItems.map((item) => ({
          item_id: item.item_id,
          checkout_odometer: Number(itemOdos[item.item_id] ?? item.vehicle?.odometer ?? 0),
          checkout_condition: conditionNote,
          checkout_photos: vehiclePhotoList(itemPhotos[item.item_id] || {}),
          accessories: [
            { name: 'Mũ bảo hiểm', quantity: Number(helmetCount) },
            { name: 'Áo mưa', quantity: Number(raincoatCount) },
            { name: 'Giá đỡ điện thoại', quantity: hasPhoneHolder ? 1 : 0 },
          ],
        })),
      });

      await loadReadyAgreements();
      const plates = agItems
        .map((i) => i.vehicle?.license_plate)
        .filter(Boolean)
        .join(', ');
      toast.success('Bàn giao xe thành công', `Xe ${plates} đã chuyển sang Đang cho thuê.`);
      setStep(4);
    } catch (err: any) {
      toast.error('Không thể bàn giao xe', err.message || 'Vui lòng kiểm tra lại thông tin.');
    } finally {
      setSubmitting(false);
    }
  };

  const photoItems = agreement?.items || [];
  const allPhotosReady =
    photoItems.length > 0 &&
    photoItems.every(
      (i) => countVehiclePhotos(itemPhotos[i.item_id] || {}) === VEHICLE_PHOTO_ANGLES.length,
    );
  const missingPhotoCount = photoItems.reduce(
    (sum, i) =>
      sum + (VEHICLE_PHOTO_ANGLES.length - countVehiclePhotos(itemPhotos[i.item_id] || {})),
    0,
  );

  return (
    <div className="max-w-4xl mx-auto space-y-8 font-sans">
      <div>
        <h1 className="text-2xl font-medium text-ink tracking-tight">
          Quy trình bàn giao xe cho khách (Check-out)
        </h1>
        <p className="text-sm text-muted mt-0.5">
          Kiểm tra giấy tờ, xác nhận biển số xe vật lý, ghi nhận ODO, 4 góc ảnh và bàn giao phụ kiện
        </p>
      </div>

      {/* Stepper Header */}
      <div className="grid grid-cols-4 gap-2 text-center text-xs font-medium">
        <div className={`p-2.5 rounded-sm border ${step === 1 ? 'bg-primary text-on-primary border-primary' : step > 1 ? 'bg-success-bg text-success border-success-border' : 'bg-canvas text-muted border-hairline'}`}>
          1. Tìm hợp đồng
        </div>
        <div className={`p-2.5 rounded-sm border ${step === 2 ? 'bg-primary text-on-primary border-primary' : step > 2 ? 'bg-success-bg text-success border-success-border' : 'bg-canvas text-muted border-hairline'}`}>
          2. Gán xe & ODO
        </div>
        <div className={`p-2.5 rounded-sm border ${step === 3 ? 'bg-primary text-on-primary border-primary' : step > 3 ? 'bg-success-bg text-success border-success-border' : 'bg-canvas text-muted border-hairline'}`}>
          3. Ảnh & Phụ kiện
        </div>
        <div className={`p-2.5 rounded-sm border ${step === 4 ? 'bg-success text-on-primary border-success' : 'bg-canvas text-muted border-hairline'}`}>
          4. Hoàn tất bàn giao
        </div>
      </div>

      {/* Step 1: Search & Quick Pick */}
      {step === 1 && (
        <div className="bg-canvas p-8 rounded-md border border-hairline shadow-subtle space-y-6">
          <div className="space-y-1">
            <h2 className="text-base font-medium text-ink">
              Bước 1: Nhập mã hợp đồng hoặc Số điện thoại khách hàng
            </h2>
            <p className="text-xs text-muted">
              Tìm kiếm theo mã đơn, SĐT, tên khách hoặc chọn nhanh hợp đồng đã cọc bên dưới
            </p>
          </div>

          <form onSubmit={handleSearch} className="flex gap-2">
            <div className="relative flex-1">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Nhập mã hợp đồng (ag000001...), SĐT hoặc tên khách..."
                className="w-full h-11 px-4 text-sm bg-surface-soft border border-hairline rounded-sm text-ink placeholder:text-subtle focus:bg-canvas focus:border-info-border"
              />
            </div>
            <button
              type="submit"
              disabled={searching || !searchQuery.trim()}
              className="h-11 px-6 bg-primary hover:bg-primary-active text-on-primary rounded-sm text-sm font-medium transition-colors disabled:opacity-50 flex items-center gap-2"
            >
              {searching ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              <span>Tra cứu</span>
            </button>
          </form>

          {errorMsg && (
            <div className="p-3 bg-danger-bg border border-danger-border text-danger text-xs rounded-sm flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Quick Pick Ready CONFIRMED Agreements */}
          <div className="pt-4 border-t border-hairline space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted">
                Đơn đã cọc sẵn sàng bàn giao ({readyAgreements.length})
              </span>
              <Link href="/rentals" className="text-xs text-link hover:underline">
                Quản lý & gán biển số tại Hợp đồng &rarr;
              </Link>
            </div>
            {readyAgreements.length === 0 ? (
              <div className="p-4 text-xs text-subtle bg-surface-soft rounded-sm border border-hairline">
                Hiện không còn đơn đã cọc nào chờ bàn giao.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {readyAgreements.map((ag) => {
                  const plate = ag.items?.[0]?.vehicle?.license_plate;
                  return (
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
                        <span className={`px-2 py-0.5 rounded-xs text-[11px] font-medium ${plate ? 'bg-success-bg text-success' : 'bg-warning-bg text-warning'}`}>
                          {plate ? plate : 'Chưa gán biển số'}
                        </span>
                      </div>
                      <div className="text-xs font-medium text-ink">
                        {ag.customer?.full_name || 'Khách thuê'} &middot; {ag.customer?.phone}
                      </div>
                      <div className="text-[11px] text-subtle">
                        {ag.items?.[0]?.model?.model_name || 'Xe máy'} &middot; {ag.pickup_branch?.branch_name}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Step 2: Verification & ODO */}
      {step === 2 && agreement && (
        <div className="bg-canvas p-8 rounded-md border border-hairline shadow-subtle space-y-6">
          <div className="flex justify-between items-start pb-4 border-b border-hairline">
            <div>
              <span className="text-xs text-muted">Hợp đồng tìm thấy:</span>
              <h2 className="text-lg font-medium text-ink font-mono">
                #{agreement.agreement_id.slice(0, 8).toUpperCase()}
              </h2>
              <p className="text-xs text-subtle">
                Khách hàng: <strong>{agreement.customer?.full_name || 'Khách thuê'}</strong> &middot; SĐT: {agreement.customer?.phone || '--'}
              </p>
              <p className="text-xs text-subtle mt-0.5">
                CCCD: <span className="font-mono">{agreement.customer?.id_number || '--'}</span> &middot; GPLX: <span className="font-mono">{agreement.customer?.license_number || '--'}</span>
              </p>
            </div>
            <StatusBadge meta={AGREEMENT_STATUS_META[agreement.status]} fallback={agreement.status} />
          </div>

          {agreement.customer?.is_restricted && (
            <AlertBanner
              variant="danger"
              title="Chặn bàn giao — Khách hàng đang bị khóa"
              action={
                <Link href="/debts" className="font-semibold underline text-danger">
                  Kiểm tra công nợ
                </Link>
              }
            >
              Khách hàng còn công nợ chưa thanh toán nên không đủ điều kiện nhận xe.
            </AlertBanner>
          )}

          {agreement.customer?.kyc_status === 'PENDING' && !agreement.customer?.is_restricted && (
            <AlertBanner variant="warning" title="Lưu ý đối chiếu hồ sơ KYC">
              Hồ sơ CCCD/Hộ chiếu và GPLX của khách đang chờ duyệt. Nhân viên cần đối chiếu bản gốc và trả lại giấy tờ ngay sau khi kiểm tra.
            </AlertBanner>
          )}

          {!(agreement.items || []).every((i) => !!i.vehicle_id) && (
            <AlertBanner
              variant="warning"
              title="Chưa gán đủ biển số xe vật lý"
              action={
                <Link href="/rentals" className="font-semibold underline text-warning">
                  Đi gán xe ngay
                </Link>
              }
            >
              Vui lòng gán đủ biển số xe sẵn sàng cho tất cả xe trong hợp đồng tại trang Hợp đồng trước khi tiến hành Check-out.
            </AlertBanner>
          )}

          <div className="space-y-3">
            {(agreement.items || []).map((item, idx) => {
              const minOdo = item.vehicle?.odometer ?? 0;
              const currentVal = itemOdos[item.item_id] ?? minOdo;
              const isInvalid = currentVal < minOdo;
              return (
                <div
                  key={item.item_id}
                  className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-3.5 bg-surface-soft/50 border border-hairline rounded-sm"
                >
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-muted">
                      Xe #{idx + 1}: Số Odometer khi giao (km) <span className="text-danger">*</span>
                    </label>
                    <input
                      type="number"
                      min={minOdo}
                      value={currentVal}
                      onChange={(e) =>
                        setItemOdos((prev) => ({
                          ...prev,
                          [item.item_id]: Number(e.target.value),
                        }))
                      }
                      className={`w-full h-10 px-3 border rounded-sm text-ink bg-canvas font-mono tabular-nums text-sm focus:border-info-border ${
                        isInvalid ? 'border-danger' : 'border-hairline'
                      }`}
                    />
                    <ValidationMessage
                      message={
                        isInvalid
                          ? `ODO bàn giao không được nhỏ hơn ODO hiện tại của xe (${minOdo.toLocaleString('vi-VN')} km).`
                          : null
                      }
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-muted">
                      Xe được chỉ định bàn giao:
                    </label>
                    <div className="h-10 px-3 border border-hairline rounded-sm flex items-center justify-between font-mono text-xs text-ink bg-canvas">
                      <span>{item.vehicle?.license_plate || 'Chưa gán xe'}</span>
                      <span className="text-subtle">{item.model?.model_name}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="p-3.5 bg-surface-soft border border-hairline rounded-sm flex items-center justify-between text-xs">
            <span className="text-muted">Số tiền còn lại cần thu tại quầy (70%):</span>
            <span className="font-mono font-medium text-ink text-sm">
              {Number(agreement.remaining_amount || 0).toLocaleString('vi-VN')} đ
            </span>
          </div>

          <div className="flex justify-between pt-4 border-t border-hairline">
            <button
              onClick={() => setStep(1)}
              className="h-10 px-4 rounded-md border border-hairline text-ink text-xs font-medium hover:bg-surface-soft"
            >
              &larr; Tìm đơn khác
            </button>
            <button
              disabled={
                (agreement.items || []).length === 0 ||
                !(agreement.items || []).every((i) => !!i.vehicle_id) ||
                !!agreement.customer?.is_restricted ||
                (agreement.items || []).some(
                  (i) => (itemOdos[i.item_id] ?? 0) < (i.vehicle?.odometer ?? 0),
                )
              }
              onClick={() => setStep(3)}
              className="h-10 px-5 rounded-md bg-primary hover:bg-primary-active text-on-primary text-xs font-medium disabled:opacity-50"
            >
              Tiếp tục: Phụ kiện &amp; Ảnh &rarr;
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Photos & Accessories */}
      {step === 3 && agreement && (
        <div className="bg-canvas p-8 rounded-md border border-hairline shadow-subtle space-y-6">
          <h2 className="text-base font-medium text-ink">
            Bước 3: Chụp 4 góc xe & Kiểm kê phụ kiện bàn giao
          </h2>

          {/* [FE-ADMIN-03] Ảnh thật 4 góc cho từng xe */}
          <div className="space-y-4">
            {photoItems.map((item) => {
              const photos = itemPhotos[item.item_id] || {};
              return (
                <div key={item.item_id} className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-muted flex items-center gap-1.5">
                      <Camera className="w-3.5 h-3.5" />
                      Ảnh hiện trạng xe {item.vehicle?.license_plate || item.model?.model_name || ''} (
                      {countVehiclePhotos(photos)}/{VEHICLE_PHOTO_ANGLES.length} góc)
                    </span>
                  </div>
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

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-3 bg-surface-soft border border-hairline rounded-sm space-y-1">
              <span className="text-xs font-medium text-ink block">Mũ bảo hiểm nửa đầu</span>
              <input
                type="number"
                value={helmetCount}
                onChange={(e) => setHelmetCount(Number(e.target.value))}
                className="w-full h-8 px-2 border border-hairline rounded-xs text-xs font-mono text-ink bg-canvas"
              />
            </div>
            <div className="p-3 bg-surface-soft border border-hairline rounded-sm space-y-1">
              <span className="text-xs font-medium text-ink block">Áo mưa thương hiệu</span>
              <input
                type="number"
                value={raincoatCount}
                onChange={(e) => setRaincoatCount(Number(e.target.value))}
                className="w-full h-8 px-2 border border-hairline rounded-xs text-xs font-mono text-ink bg-canvas"
              />
            </div>
            <div className="p-3 bg-surface-soft border border-hairline rounded-sm space-y-1 flex items-center justify-between">
              <span className="text-xs font-medium text-ink">Giá đỡ điện thoại</span>
              <input
                type="checkbox"
                checked={hasPhoneHolder}
                onChange={(e) => setHasPhoneHolder(e.target.checked)}
                className="w-4 h-4 text-primary rounded-xs"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-muted">
              Ghi chú hiện trạng thân vỏ xe:
            </label>
            <textarea
              value={conditionNote}
              onChange={(e) => setConditionNote(e.target.value)}
              rows={2}
              className="w-full p-3 text-xs bg-canvas border border-hairline rounded-sm text-ink focus:border-info-border"
            />
          </div>

          {/* Electronic Signatures on Handover Report */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-hairline">
            <SignaturePad label="Chữ ký Nhân viên bàn giao (Phiếu giao)" />
            <SignaturePad label="Chữ ký Khách hàng xác nhận nhận xe" />
          </div>

          {Number(agreement.remaining_amount || 0) > 0 && (
            <div className="p-3.5 bg-surface-soft border border-hairline rounded-sm space-y-2.5 text-xs">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={collectRemaining}
                  onChange={(e) => setCollectRemaining(e.target.checked)}
                  className="w-4 h-4 rounded-xs"
                />
                <span className="font-medium text-ink">
                  Thu tiền thuê còn lại tại quầy:{' '}
                  <span className="font-mono">
                    {Number(agreement.remaining_amount || 0).toLocaleString('vi-VN')} đ
                  </span>
                </span>
              </label>
              {collectRemaining && (
                <div className="flex flex-wrap gap-2">
                  {PAYMENT_METHOD_OPTIONS.map((opt) => (
                    <label
                      key={opt.value}
                      className={`px-3 h-8 rounded-sm border cursor-pointer inline-flex items-center gap-1.5 ${
                        remainingMethod === opt.value
                          ? 'border-info-border bg-info-bg/50 text-ink'
                          : 'border-hairline bg-canvas text-muted'
                      }`}
                    >
                      <input
                        type="radio"
                        name="remainingMethod"
                        checked={remainingMethod === opt.value}
                        onChange={() => setRemainingMethod(opt.value)}
                      />
                      {opt.label}
                    </label>
                  ))}
                </div>
              )}
              {!collectRemaining && (
                <span className="block text-[11px] text-subtle">
                  Khoản còn lại sẽ được thu khi khách trả xe (Check-in).
                </span>
              )}
            </div>
          )}

          <ValidationMessage
            message={
              !allPhotosReady
                ? `Bắt buộc chụp đủ ${VEHICLE_PHOTO_ANGLES.length} góc cho từng xe trước khi bàn giao (còn thiếu ${missingPhotoCount} ảnh).`
                : null
            }
          />

          <div className="flex justify-between pt-4 border-t border-hairline">
            <button
              onClick={() => setStep(2)}
              className="h-10 px-4 rounded-md border border-hairline text-ink text-xs font-medium hover:bg-surface-soft"
            >
              &larr; Quay lại
            </button>
            <button
              disabled={submitting || !allPhotosReady}
              onClick={() => setConfirmOpen(true)}
              className="h-10 px-5 rounded-md bg-primary hover:bg-primary-active text-on-primary text-xs font-medium flex items-center gap-2 disabled:opacity-50"
            >
              <KeyRound className="w-4 h-4" />
              <span>{submitting ? 'Đang xử lý...' : 'Xác nhận bàn giao & Giao chìa khóa'}</span>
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
            Bàn giao xe thành công!
          </h2>
          <p className="text-xs text-muted max-w-md mx-auto">
            Hợp đồng đã chuyển sang trạng thái <strong>Đang thuê</strong>. Xe vật lý đã chuyển sang trạng thái <strong>Đang cho thuê</strong> và sẵn sàng theo dõi GPS / tiếp nhận Check-in khi khách trả xe.
          </p>
          {vnpayUrl && (
            <p className="text-xs text-muted max-w-md mx-auto">
              Link thanh toán VNPAY cho khoản còn lại:{' '}
              <a href={vnpayUrl} target="_blank" rel="noreferrer" className="text-info underline break-all">
                Mở trang thanh toán
              </a>
              . Khoản này chỉ được ghi nhận khi VNPAY báo thành công.
            </p>
          )}
          <div className="pt-4 flex flex-wrap justify-center gap-3">
            <Link
              href="/operations/checkin"
              className="h-10 px-4 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-xs font-medium inline-flex items-center"
            >
              Chuyển sang Check-in trả xe
            </Link>
            <Link
              href="/rentals"
              className="h-10 px-4 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-xs font-medium inline-flex items-center"
            >
              Danh sách hợp đồng
            </Link>
            <button
              onClick={() => {
                setStep(1);
                setAgreement(null);
                setSearchQuery('');
              }}
              className="h-10 px-4 rounded-md bg-primary text-on-primary hover:bg-primary-active text-xs font-medium inline-flex items-center"
            >
              Tiếp tục giao xe khác
            </button>
          </div>
        </div>
      )}
      <ConfirmModal
        open={confirmOpen}
        variant="primary"
        loading={submitting}
        title="Xác nhận bàn giao xe cho khách?"
        description={`Xác nhận bàn giao ${(agreement?.items || []).length} xe (${(agreement?.items || []).map((i) => i.vehicle?.license_plate).filter(Boolean).join(', ')}) cho khách hàng ${agreement?.customer?.full_name || ''}. Trạng thái xe sẽ chuyển sang Đang cho thuê.`}
        confirmLabel="Xác nhận bàn giao"
        onCancel={() => setConfirmOpen(false)}
        onConfirm={async () => {
          setConfirmOpen(false);
          await handleCheckoutSubmit();
        }}
      />
    </div>
  );
}
