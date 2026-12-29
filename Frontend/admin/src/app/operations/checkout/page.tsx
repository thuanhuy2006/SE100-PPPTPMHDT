'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Search,
  KeyRound,
  CheckCircle2,
  AlertCircle,
  Camera,
  RefreshCw,
} from 'lucide-react';
import Highlight from '@/components/Highlight';
import {
  fetchRentalAgreements,
  fetchRentalAgreementById,
  modifyBooking,
  recordAgreementPayment,
} from '@/services/rental.service';
import { getLockedBranchId } from '@/services/api-client';
import { checkoutRentalAgreement } from '@/services/operation.service';
import { fetchPaymentTransaction } from '@/services/finance.service';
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
import NumberInput from '@/components/NumberInput';
import { AGREEMENT_STATUS_META, StatusBadge } from '@/lib/labels';
import { isOdometerJump, MAX_ODOMETER, odometerError } from '@/lib/input-rules';
import type {
  ModifyBookingResponse,
  PaymentMethod,
  RentalAgreement,
  RentalAgreementItem,
  TransactionStatus,
} from '@shared/types';
import { useLiveRefresh } from '@/lib/realtime';

interface VnpayPayment {
  transactionId: string;
  paymentUrl: string | null;
  status: TransactionStatus;
}

/** POST /payments trả về giao dịch phẳng */
function extractTransaction(tx: any): { transaction_id: string; status: TransactionStatus } {
  return { transaction_id: tx?.transaction_id, status: tx?.status ?? 'PENDING' };
}

type Accessory = { name: string; quantity: number };

const STANDARD_ACCESSORIES: Accessory[] = [
  { name: 'Mũ bảo hiểm', quantity: 2 },
  { name: 'Áo mưa', quantity: 1 },
  { name: 'Giá đỡ điện thoại', quantity: 1 },
];

/** Phụ kiện khách đã đặt cho xe này; đơn không ghi thì lấy bộ chuẩn. */
function initialAccessories(item: RentalAgreementItem): Accessory[] {
  const booked = item.accessories ?? [];
  if (booked.length === 0) return STANDARD_ACCESSORIES;
  const missing = STANDARD_ACCESSORIES.filter((s) => !booked.some((b) => b.name === s.name));
  return [...booked, ...missing.map((m) => ({ ...m, quantity: 0 }))];
}

const money = (n: number) => `${Math.round(n).toLocaleString('vi-VN')} đ`;

/** Số tiền thay đổi khi bỏ một xe, do backend tính. */
function describeRemoval(quote: ModifyBookingResponse): string {
  const refund = quote.refund_amount ?? 0;
  const diff = quote.price_difference;
  return [
    diff > 0 ? `Tiền thuê tăng ${money(diff)} vì đơn không còn đủ điều kiện khuyến mãi.` : `Tiền thuê giảm ${money(-diff)}.`,
    `Khách còn phải trả ${money(quote.remaining_amount)}.`,
    ...(refund > 0 ? [`Khoản trả dư ${money(refund)} chuyển thành chờ hoàn cho khách.`] : []),
  ].join(' ');
}

const originalsLabel = (vehicleCount: number) =>
  vehicleCount > 1
    ? `Đã xem bản gốc giấy tờ của người đứng tên và bằng lái của đủ ${vehicleCount} người lái, tất cả hợp lệ`
    : 'Đã xem bản gốc CCCD/hộ chiếu và bằng lái, đúng người đứng tên';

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
  const [itemAccessories, setItemAccessories] = useState<Record<string, Accessory[]>>({});
  // [FE-ADMIN-03] Ảnh thật 4 góc cho từng xe trong hợp đồng: { item_id: { front: dataUrl, ... } }
  const [itemPhotos, setItemPhotos] = useState<Record<string, VehiclePhotoMap>>({});
  // [NV-02] Thu đủ tiền và đối chiếu bản gốc xong mới sang bước giao xe
  const [collecting, setCollecting] = useState(false);
  const [originalsVerified, setOriginalsVerified] = useState(false);
  const [removal, setRemoval] = useState<{
    item: RentalAgreementItem;
    quote: ModifyBookingResponse;
  } | null>(null);
  const [removalBusy, setRemovalBusy] = useState(false);
  const [remainingMethod, setRemainingMethod] = useState<PaymentMethod>('CASH');
  // [FE-ADMIN-03] Chỉ giao xe khi VNPAY đã báo thanh toán thành công
  const [vnpay, setVnpay] = useState<VnpayPayment | null>(null);
  const [creatingVnpay, setCreatingVnpay] = useState(false);
  const [checkingVnpay, setCheckingVnpay] = useState(false);
  const [staffSignature, setStaffSignature] = useState<string | null>(null);
  const [customerSignature, setCustomerSignature] = useState<string | null>(null);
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
      return preselectId;
    } catch {
      setReadyAgreements([]);
      return null;
    }
  };

  useEffect(() => {
    loadReadyAgreements().then((preselectId) => {
      if (preselectId) selectAgreement(preselectId);
    });
    // Chỉ chạy một lần lúc mở trang
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Chỉ làm mới danh sách chờ giao, không đụng hợp đồng đang làm dở
  useLiveRefresh(['rentals'], () =>
    fetchRentalAgreements({ status: 'CONFIRMED' })
      .then((list) => setReadyAgreements(list || []))
      .catch(() => undefined),
  );

  const resetSignatures = () => {
    setStaffSignature(null);
    setCustomerSignature(null);
  };

  /** Danh sách hợp đồng không kèm thông tin xe, nên luôn tải chi tiết. Xe đã bỏ khỏi đơn thì không giao. */
  const loadAgreement = async (agreementId: string): Promise<RentalAgreement> => {
    const ag = await fetchRentalAgreementById(agreementId);
    const items = (ag.items || []).filter((i) => i.status !== 'CANCELLED');
    const fresh = { ...ag, items };
    setAgreement(fresh);
    setItemOdos((prev) =>
      Object.fromEntries(items.map((i) => [i.item_id, prev[i.item_id] ?? i.vehicle?.odometer ?? 0])),
    );
    setItemAccessories((prev) =>
      Object.fromEntries(items.map((i) => [i.item_id, prev[i.item_id] ?? initialAccessories(i)])),
    );
    return fresh;
  };

  const selectAgreement = async (agreementId: string) => {
    setSearching(true);
    setErrorMsg(null);
    setItemOdos({});
    setItemAccessories({});
    setItemPhotos({});
    resetSignatures();
    setOriginalsVerified(false);
    setRemainingMethod('CASH');
    setVnpay(null);
    try {
      const ag = await loadAgreement(agreementId);
      const myBranch = getLockedBranchId();
      if (ag.status !== 'CONFIRMED') {
        setErrorMsg(
          `Hợp đồng đang ở trạng thái "${AGREEMENT_STATUS_META[ag.status]?.label ?? ag.status}", chỉ giao xe cho hợp đồng đã cọc.`,
        );
        setAgreement(null);
        setStep(1);
      } else if (myBranch && ag.pickup_branch_id !== myBranch) {
        setErrorMsg(`Đơn này nhận xe tại ${ag.pickup_branch?.branch_name ?? 'trạm khác'}, không giao ở trạm của bạn.`);
        setAgreement(null);
        setStep(1);
      } else {
        setStep(2);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Không tải được hợp đồng.');
    } finally {
      setSearching(false);
    }
  };

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!searchQuery.trim()) return;

    setSearching(true);
    setErrorMsg(null);
    setAgreement(null);

    try {
      const query = searchQuery.trim();
      if (query.length === 36 || query.startsWith('ag_')) {
        await selectAgreement(query);
        return;
      }

      const ready = await fetchRentalAgreements({ status: 'CONFIRMED' });
      const match = ready.find(
        (a) =>
          a.agreement_id.toLowerCase().includes(query.toLowerCase()) ||
          a.customer?.phone?.includes(query) ||
          a.customer?.full_name?.toLowerCase().includes(query.toLowerCase()),
      );

      if (!match) {
        setErrorMsg('Không có hợp đồng đã cọc nào khớp. Vui lòng kiểm tra lại mã đơn hoặc số điện thoại.');
      } else {
        await selectAgreement(match.agreement_id);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Lỗi tra cứu hợp đồng.');
    } finally {
      setSearching(false);
    }
  };

  const remainingAmount = Number(agreement?.remaining_amount || 0);
  const items = agreement?.items || [];
  const restricted = !!agreement?.customer?.is_restricted;
  // Đã có link VNPAY chưa hủy: khóa đổi phương thức để khách không trả hai lần
  const vnpayClosed = vnpay?.status === 'FAILED' || vnpay?.status === 'CANCELLED';
  const vnpayLocked = !!vnpay && !vnpayClosed;

  const handleCreateVnpayLink = async () => {
    if (!agreement || remainingAmount <= 0) return;
    setCreatingVnpay(true);
    try {
      const payment = await recordAgreementPayment({
        agreement_id: agreement.agreement_id,
        transaction_type: 'RENTAL_PAYMENT',
        payment_method: 'VNPAY',
        amount: remainingAmount,
      });
      const tx = extractTransaction(payment);
      setVnpay({
        transactionId: tx.transaction_id,
        paymentUrl: payment.paymentUrl || null,
        status: tx.status,
      });
    } catch (err: any) {
      toast.error('Không tạo được link VNPAY', err.message);
    } finally {
      setCreatingVnpay(false);
    }
  };

  const checkVnpayStatus = useCallback(async () => {
    if (!vnpay?.transactionId) return;
    setCheckingVnpay(true);
    try {
      const tx = await fetchPaymentTransaction(vnpay.transactionId);
      setVnpay((prev) => (prev ? { ...prev, status: tx.status } : prev));
    } catch {
      // Giữ trạng thái cũ, nhân viên có thể bấm kiểm tra lại
    } finally {
      setCheckingVnpay(false);
    }
  }, [vnpay?.transactionId]);

  // VNPAY báo đã trả: tải lại hợp đồng để số còn lại về 0
  useEffect(() => {
    if (vnpay?.status !== 'SUCCESS' || !agreement) return;
    loadAgreement(agreement.agreement_id).then(() => setVnpay(null)).catch(() =>
      toast.error('Đã nhận tiền VNPAY nhưng chưa tải lại được hợp đồng', 'Vui lòng chọn lại hợp đồng này.'),
    );
    // Chỉ chạy khi trạng thái giao dịch đổi, không chạy lại mỗi lần tải hợp đồng
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vnpay?.status]);

  // Tự kiểm tra mỗi 5 giây khi đang chờ khách thanh toán VNPAY
  useEffect(() => {
    if (!vnpay || vnpay.status !== 'PENDING') return;
    const timer = setInterval(checkVnpayStatus, 5000);
    return () => clearInterval(timer);
  }, [vnpay, checkVnpayStatus]);

  /**
   * Thu tại quầy. Luôn hỏi lại số còn lại trước khi ghi, nên bấm lại sau khi mất phản hồi
   * không thu khách lần hai.
   */
  const handleCollect = async () => {
    if (!agreement) return;
    setCollecting(true);
    try {
      const fresh = await loadAgreement(agreement.agreement_id);
      const due = Number(fresh.remaining_amount || 0);
      if (due <= 0) {
        toast.success('Hợp đồng đã được thu đủ tiền');
        return;
      }
      if (due !== remainingAmount) {
        toast.warning('Số tiền cần thu vừa thay đổi', `Số mới là ${money(due)}. Kiểm tra lại rồi bấm thu.`);
        return;
      }
      await recordAgreementPayment({
        agreement_id: agreement.agreement_id,
        transaction_type: 'RENTAL_PAYMENT',
        payment_method: remainingMethod,
        amount: due,
      });
      toast.success('Đã ghi nhận khoản thu', money(due));
      await loadAgreement(agreement.agreement_id);
    } catch (err: any) {
      toast.error('Chưa xác nhận được khoản thu', `${err.message || ''} Bấm thu lại, hệ thống sẽ kiểm tra trước khi ghi.`);
    } finally {
      setCollecting(false);
    }
  };

  const itemsWithout = (removed: RentalAgreementItem) => ({
    items: items
      .filter((i) => i.item_id !== removed.item_id)
      .map((i) => ({ item_id: i.item_id, model_id: i.model_id })),
  });

  const askRemoveVehicle = async (item: RentalAgreementItem) => {
    if (!agreement) return;
    setRemovalBusy(true);
    try {
      const quote = await modifyBooking(agreement.agreement_id, itemsWithout(item), { preview: true });
      setRemoval({ item, quote });
    } catch (err: any) {
      toast.error('Không bỏ được xe này', err.message);
    } finally {
      setRemovalBusy(false);
    }
  };

  const confirmRemoveVehicle = async () => {
    if (!agreement || !removal) return;
    setRemovalBusy(true);
    try {
      const saved = await modifyBooking(agreement.agreement_id, itemsWithout(removal.item));
      setRemoval(null);
      // Số người lái đã đổi, phải đối chiếu lại
      setOriginalsVerified(false);
      const refund = saved.refund_amount ?? 0;
      toast.success('Đã bỏ xe khỏi đơn', refund > 0 ? `${money(refund)} đang chờ hoàn cho khách.` : undefined);
    } catch (err: any) {
      setRemoval(null);
      toast.error('Không bỏ được xe này', err.message);
    }
    await loadAgreement(agreement.agreement_id).catch(() =>
      toast.error('Không tải lại được hợp đồng', 'Vui lòng chọn lại hợp đồng này.'),
    );
    setRemovalBusy(false);
  };

  const handleCheckoutSubmit = async () => {
    if (!agreement) return;

    if (items.length === 0) {
      toast.error('Hợp đồng không có chi tiết xe.');
      return;
    }
    if (!allPhotosReady) {
      toast.warning('Thiếu ảnh bàn giao', 'Bắt buộc chụp đủ 4 góc cho từng xe trước khi bàn giao.');
      return;
    }
    if (!staffSignature || !customerSignature) {
      toast.warning('Thiếu chữ ký', 'Nhân viên và khách hàng phải cùng ký phiếu giao xe.');
      return;
    }

    setSubmitting(true);
    try {
      // Tiền đã thu xong ở bước 2, nên giao lỗi thì chỉ cần bấm giao lại
      await checkoutRentalAgreement({
        agreement_id: agreement.agreement_id,
        originals_verified: originalsVerified,
        staff_signature: staffSignature,
        customer_signature: customerSignature,
        items: items.map((item) => ({
          item_id: item.item_id,
          checkout_odometer: Number(itemOdos[item.item_id] ?? item.vehicle?.odometer ?? 0),
          checkout_condition: conditionNote,
          checkout_photos: vehiclePhotoList(itemPhotos[item.item_id] || {}),
          accessories: (itemAccessories[item.item_id] || []).filter((a) => a.quantity > 0),
        })),
      });
    } catch (err: any) {
      toast.error('Không thể bàn giao xe', err.message || 'Vui lòng kiểm tra lại thông tin.');
      // Đơn có thể vừa bị sửa ở nơi khác: khác xe thì phải đối chiếu và ký lại
      const fresh = await loadAgreement(agreement.agreement_id).catch(() => null);
      const idsOf = (list?: RentalAgreementItem[]) => (list || []).map((i) => i.item_id).sort().join();
      if (fresh && idsOf(fresh.items) !== idsOf(items)) {
        setOriginalsVerified(false);
        resetSignatures();
        setStep(2);
      }
      setSubmitting(false);
      return;
    }

    await loadReadyAgreements();
    const plates = items
      .map((i) => i.vehicle?.license_plate)
      .filter(Boolean)
      .join(', ');
    toast.success('Bàn giao xe thành công', `Xe ${plates} đã chuyển sang Đang cho thuê.`);
    setStep(4);
    setSubmitting(false);
  };

  const allPhotosReady =
    items.length > 0 &&
    items.every(
      (i) => countVehiclePhotos(itemPhotos[i.item_id] || {}) === VEHICLE_PHOTO_ANGLES.length,
    );
  const missingPhotoCount = items.reduce(
    (sum, i) =>
      sum + (VEHICLE_PHOTO_ANGLES.length - countVehiclePhotos(itemPhotos[i.item_id] || {})),
    0,
  );

  const allAssigned = items.length > 0 && items.every((i) => !!i.vehicle_id);
  const odoInvalid = items.some((i) => odometerError(itemOdos[i.item_id] ?? 0, i.vehicle?.odometer ?? 0));
  const odoJumps = items.filter((i) =>
    isOdometerJump(itemOdos[i.item_id] ?? 0, i.vehicle?.odometer ?? 0),
  );
  const nextStepBlocker = restricted
    ? 'Khách đang bị khóa quyền thuê, chưa thể giao xe.'
    : !allAssigned
      ? 'Cần gán đủ biển số cho mọi xe trong đơn.'
      : remainingAmount > 0
        ? `Cần thu đủ ${money(remainingAmount)} trước khi giao xe.`
        : !originalsVerified
          ? 'Cần đối chiếu bản gốc giấy tờ và tick xác nhận.'
          : null;

  return (
    <div className="max-w-4xl mx-auto space-y-8 font-sans">
      <div>
        <h1 className="text-2xl font-medium text-ink tracking-tight">
          Quy trình bàn giao xe cho khách (Check-out)
        </h1>
        <p className="text-sm text-muted mt-0.5">
          Thu đủ tiền, đối chiếu giấy tờ gốc, ghi nhận ODO, ảnh, phụ kiện rồi ký bàn giao
        </p>
      </div>

      {/* Stepper Header */}
      <div className="grid grid-cols-4 gap-2 text-center text-xs font-medium">
        <div className={`p-2.5 rounded-sm border ${step === 1 ? 'bg-primary text-on-primary border-primary' : step > 1 ? 'bg-success-bg text-success border-success-border' : 'bg-canvas text-muted border-hairline'}`}>
          1. Tìm hợp đồng
        </div>
        <div className={`p-2.5 rounded-sm border ${step === 2 ? 'bg-primary text-on-primary border-primary' : step > 2 ? 'bg-success-bg text-success border-success-border' : 'bg-canvas text-muted border-hairline'}`}>
          2. Thu tiền & Giấy tờ
        </div>
        <div className={`p-2.5 rounded-sm border ${step === 3 ? 'bg-primary text-on-primary border-primary' : step > 3 ? 'bg-success-bg text-success border-success-border' : 'bg-canvas text-muted border-hairline'}`}>
          3. ODO, Ảnh & Ký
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
                  const active = (ag.items || []).filter((i) => i.status !== 'CANCELLED');
                  const assigned = active.filter((i) => i.vehicle_id).length;
                  const ready = active.length > 0 && assigned === active.length;
                  return (
                    <button
                      key={ag.agreement_id}
                      type="button"
                      disabled={searching}
                      onClick={() => selectAgreement(ag.agreement_id)}
                      className="p-3.5 text-left rounded-sm border border-hairline bg-surface-soft hover:bg-canvas hover:border-info-border transition-colors space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-medium text-link">
                          #{ag.agreement_id.slice(0, 8).toUpperCase()}
                        </span>
                        <span className={`px-2 py-0.5 rounded-xs text-[11px] font-medium ${ready ? 'bg-success-bg text-success' : 'bg-warning-bg text-warning'}`}>
                          Đã gán {assigned}/{active.length} xe
                        </span>
                      </div>
                      <div className="text-xs font-medium text-ink">
                        {ag.customer?.full_name || 'Khách thuê'} &middot; {ag.customer?.phone}
                      </div>
                      <div className="text-[11px] text-subtle">
                        <Highlight>Nhận {new Date(ag.expected_pickup_at).toLocaleString('vi-VN')}</Highlight> &middot;{' '}
                        {ag.pickup_branch?.branch_name}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Step 2: Collect money, then check original papers */}
      {step === 2 && agreement && (
        <div className="bg-canvas p-8 rounded-md border border-hairline shadow-subtle space-y-6">
          <div className="flex justify-between items-start pb-4 border-b border-hairline">
            <div>
              <span className="text-xs text-muted">Hợp đồng tìm thấy:</span>
              <h2 className="text-lg font-medium text-ink font-mono">
                #{agreement.agreement_id.slice(0, 8).toUpperCase()}
              </h2>
              <p className="text-xs text-subtle">
                Khách hàng: <strong>{agreement.customer?.full_name || 'Khách thuê'}</strong> &middot; SĐT: <strong>{agreement.customer?.phone || '--'}</strong>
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

          {!allAssigned && (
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

          <div className="space-y-2">
            <h3 className="text-xs font-medium text-muted">Xe trong đơn ({items.length})</h3>
            {items.map((item, idx) => (
              <div
                key={item.item_id}
                className="p-3 bg-surface-soft/50 border border-hairline rounded-sm flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <span className="text-ink">
                  Xe #{idx + 1}: <span className="font-mono">{item.vehicle?.license_plate || 'Chưa gán xe'}</span>
                  <span className="text-subtle"> &middot; {item.model?.model_name}</span>
                </span>
                {items.length > 1 && (
                  <button
                    type="button"
                    disabled={removalBusy || collecting || creatingVnpay || vnpayLocked}
                    onClick={() => askRemoveVehicle(item)}
                    className="h-7 px-2.5 rounded-sm border border-danger-border text-danger disabled:opacity-50"
                  >
                    Bỏ xe này khỏi đơn
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-medium text-muted">Thu tiền thuê còn lại</h3>
            {remainingAmount <= 0 ? (
              <AlertBanner variant="success">Khách đã trả đủ tiền thuê, không cần thu thêm.</AlertBanner>
            ) : (
              <div className="p-3.5 bg-surface-soft border border-hairline rounded-sm space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-muted">Còn phải thu trước khi giao xe:</span>
                  <span className="font-mono font-medium text-ink text-sm">{money(remainingAmount)}</span>
                </div>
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
                        disabled={vnpayLocked || collecting}
                        onChange={() => setRemainingMethod(opt.value)}
                      />
                      {opt.label}
                    </label>
                  ))}
                </div>
                {remainingMethod !== 'VNPAY' ? (
                  <button
                    type="button"
                    disabled={collecting || removalBusy || restricted}
                    onClick={handleCollect}
                    className="h-8 px-3 rounded-sm bg-primary text-on-primary text-xs font-medium disabled:opacity-50"
                  >
                    {collecting ? 'Đang ghi...' : `Đã nhận ${money(remainingAmount)}, ghi khoản thu`}
                  </button>
                ) : !vnpay || vnpayClosed ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={creatingVnpay || removalBusy || restricted}
                      onClick={handleCreateVnpayLink}
                      className="h-8 px-3 rounded-sm bg-primary text-on-primary text-xs font-medium disabled:opacity-50"
                    >
                      {creatingVnpay ? 'Đang tạo link...' : 'Tạo link VNPAY cho khách'}
                    </button>
                    {vnpayClosed && (
                      <span className="text-danger">
                        Giao dịch VNPAY trước không thành công. Tạo link mới để khách thanh toán lại.
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {vnpay.paymentUrl && (
                      <div>
                        Link thanh toán:{' '}
                        <a
                          href={vnpay.paymentUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-info underline break-all"
                        >
                          Mở trang thanh toán VNPAY
                        </a>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-warning">
                        {vnpay.status === 'SUCCESS'
                          ? 'VNPAY đã nhận tiền, đang cập nhật hợp đồng...'
                          : 'Đang chờ khách thanh toán. Màn hình tự cập nhật khi VNPAY báo thành công.'}
                      </span>
                      <button
                        type="button"
                        disabled={checkingVnpay}
                        onClick={checkVnpayStatus}
                        className="h-7 px-2.5 rounded-sm border border-hairline bg-canvas text-ink text-xs inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${checkingVnpay ? 'animate-spin' : ''}`} />
                        Kiểm tra
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-medium text-muted">Đối chiếu giấy tờ gốc</h3>
            <label
              className={`p-3.5 border rounded-sm flex items-start gap-2.5 text-xs text-ink ${
                originalsVerified ? 'border-success-border bg-success-bg/50' : 'border-hairline bg-surface-soft'
              } ${remainingAmount > 0 ? 'opacity-50' : 'cursor-pointer'}`}
            >
              <input
                type="checkbox"
                checked={originalsVerified}
                disabled={remainingAmount > 0}
                onChange={(e) => setOriginalsVerified(e.target.checked)}
                className="w-4 h-4 rounded-xs mt-0.5"
              />
              <span>{originalsLabel(items.length)}</span>
            </label>
            <p className="text-[11px] text-subtle">
              Trả lại giấy tờ cho khách ngay sau khi xem.
              {items.length > 1 && ' Người lái nào có giấy tờ không hợp lệ thì bỏ xe của người đó khỏi đơn.'}
            </p>
          </div>

          <ValidationMessage message={nextStepBlocker} />

          <div className="flex justify-between pt-4 border-t border-hairline">
            <button
              onClick={() => setStep(1)}
              disabled={collecting || removalBusy}
              className="h-10 px-4 rounded-md border border-hairline text-ink text-xs font-medium hover:bg-surface-soft disabled:opacity-50"
            >
              &larr; Tìm đơn khác
            </button>
            <button
              disabled={!!nextStepBlocker || collecting || removalBusy}
              onClick={() => setStep(3)}
              className="h-10 px-5 rounded-md bg-primary hover:bg-primary-active text-on-primary text-xs font-medium disabled:opacity-50"
            >
              Tiếp tục: ODO, ảnh &amp; phụ kiện &rarr;
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Odometer, photos, accessories, signatures */}
      {step === 3 && agreement && (
        <div className="bg-canvas p-8 rounded-md border border-hairline shadow-subtle space-y-6">
          <h2 className="text-base font-medium text-ink">
            Bước 3: ODO, 4 góc ảnh và phụ kiện của từng xe
          </h2>

          {/* [FE-ADMIN-03] Ảnh thật 4 góc, ODO và phụ kiện riêng cho từng xe */}
          <div className="space-y-4">
            {items.map((item, idx) => {
              const photos = itemPhotos[item.item_id] || {};
              const minOdo = item.vehicle?.odometer ?? 0;
              const odo = itemOdos[item.item_id] ?? minOdo;
              const odoError = odometerError(odo, minOdo);
              return (
                <div key={item.item_id} className="p-3.5 border border-hairline rounded-sm space-y-3">
                  <div className="text-xs font-medium text-ink">
                    Xe #{idx + 1}: <span className="font-mono">{item.vehicle?.license_plate}</span>
                    <span className="text-subtle"> &middot; {item.model?.model_name}</span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <label className="space-y-1 text-xs text-muted">
                      <span className="block">
                        Odometer khi giao (km) <span className="text-danger">*</span>
                      </span>
                      <NumberInput
                        min={minOdo}
                        max={MAX_ODOMETER}
                        value={odo}
                        onChange={(v) =>
                          setItemOdos((prev) => ({ ...prev, [item.item_id]: v ?? 0 }))
                        }
                        className={`w-full h-9 px-2 border rounded-xs font-mono tabular-nums text-ink bg-canvas ${
                          odoError ? 'border-danger' : 'border-hairline'
                        }`}
                      />
                    </label>
                    {(itemAccessories[item.item_id] || []).map((acc) => (
                      <label key={acc.name} className="space-y-1 text-xs text-muted">
                        <span className="block">{acc.name}</span>
                        <NumberInput
                          min={0}
                          value={acc.quantity}
                          onChange={(v) =>
                            setItemAccessories((prev) => ({
                              ...prev,
                              [item.item_id]: prev[item.item_id].map((a) =>
                                a.name === acc.name
                                  ? { ...a, quantity: v ?? 0 }
                                  : a,
                              ),
                            }))
                          }
                          className="w-full h-9 px-2 border border-hairline rounded-xs font-mono text-ink bg-canvas"
                        />
                      </label>
                    ))}
                  </div>
                  <ValidationMessage message={odoError} />

                  <span className="text-xs font-medium text-muted flex items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5" />
                    Ảnh hiện trạng ({countVehiclePhotos(photos)}/{VEHICLE_PHOTO_ANGLES.length} góc)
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
            <SignaturePad
              label="Chữ ký Nhân viên bàn giao (Phiếu giao)"
              onChange={setStaffSignature}
            />
            <SignaturePad
              label="Chữ ký Khách hàng xác nhận nhận xe"
              onChange={setCustomerSignature}
            />
          </div>

          <ValidationMessage
            message={
              nextStepBlocker
                ? nextStepBlocker
                : !allPhotosReady
                ? `Bắt buộc chụp đủ ${VEHICLE_PHOTO_ANGLES.length} góc cho từng xe trước khi bàn giao (còn thiếu ${missingPhotoCount} ảnh).`
                : !staffSignature || !customerSignature
                  ? 'Cần đủ chữ ký của nhân viên và khách hàng trước khi bàn giao.'
                  : null
            }
          />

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
                !!nextStepBlocker ||
                !allPhotosReady ||
                !staffSignature ||
                !customerSignature ||
                odoInvalid
              }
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
        variant={odoJumps.length > 0 ? 'warning' : 'primary'}
        loading={submitting}
        title={odoJumps.length > 0 ? 'ODO tăng nhiều bất thường, vẫn bàn giao?' : 'Xác nhận bàn giao xe cho khách?'}
        description={`Xác nhận bàn giao ${items.length} xe (${items
          .map((i) => `${i.vehicle?.license_plate}: ${(itemOdos[i.item_id] ?? 0).toLocaleString('vi-VN')} km`)
          .join(', ')}) cho khách hàng **${agreement?.customer?.full_name || 'thuê xe'}**. Trạng thái xe sẽ chuyển sang Đang cho thuê.${odoJumps
          .map(
            (i) =>
              ` Xe ${i.vehicle?.license_plate} đang ghi ${(i.vehicle?.odometer ?? 0).toLocaleString('vi-VN')} km, lưu số mới thì không giảm lại được.`,
          )
          .join('')}`}
        confirmLabel="Xác nhận bàn giao"
        onCancel={() => setConfirmOpen(false)}
        onConfirm={async () => {
          setConfirmOpen(false);
          await handleCheckoutSubmit();
        }}
      />
      <ConfirmModal
        open={!!removal}
        variant="warning"
        loading={removalBusy}
        title={`Bỏ xe ${removal?.item.vehicle?.license_plate ?? removal?.item.model?.model_name ?? ''} khỏi đơn?`}
        description={removal ? describeRemoval(removal.quote) : ''}
        confirmLabel="Bỏ xe này"
        cancelLabel="Giữ lại"
        onCancel={() => setRemoval(null)}
        onConfirm={confirmRemoveVehicle}
      />
    </div>
  );
}
