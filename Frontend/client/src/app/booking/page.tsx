'use client';

import { useState, useEffect, useMemo, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Lock,
  Minus,
  Plus,
  ShieldCheck,
  Tag,
  Trash2,
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import DateTimeField from '@/components/DateTimeField';
import { formatFullDateTime } from '@/lib/rental-format';
import { useAuth } from '@/context/auth-context';
import { useToast } from '@/components/ToastProvider';
import {
  fetchBranches,
  fetchVehicleModels,
  fetchCustomerProfile,
  createBooking,
  updateCustomerKyc,
  Branch,
  VehicleModel,
} from '@/services/api';
import type { LicenseClass } from '@shared/types';
import { MOCK_BRANCHES, MOCK_PROMOTIONS, MOCK_VEHICLE_MODELS } from '../../../../mock-data';

const FALLBACK_BRANCHES: Branch[] = MOCK_BRANCHES;

const TYPE_LABELS: Record<string, string> = {
  SCOOTER: 'Xe tay ga',
  SEMI_AUTOMATIC: 'Xe số',
  MANUAL_CLUTCH: 'Xe côn tay',
  ELECTRIC: 'Xe điện',
};

interface SelectedBikeLine {
  modelId: string;
  quantity: number;
}

function parseOptionalInput(val: string | null): string {
  if (!val) return '';
  if (val.includes('T') && val.length === 16 && !val.includes('Z')) return val;
  const d = new Date(val);
  if (isNaN(d.getTime())) return '';
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

function BookingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isAuthenticated, isLoading, updateUser } = useAuth();
  const toast = useToast();

  const paramModelId = searchParams.get('modelId') || '';
  const initialPickupBranch = searchParams.get('pickupBranch') || '';
  const initialReturnBranch = searchParams.get('returnBranch') || initialPickupBranch;
  const initialPickupAt = parseOptionalInput(searchParams.get('pickupAt'));
  const initialReturnAt = parseOptionalInput(searchParams.get('returnAt'));

  const [branches, setBranches] = useState<Branch[]>(FALLBACK_BRANCHES);
  const [allModels, setAllModels] = useState<VehicleModel[]>(MOCK_VEHICLE_MODELS);
  const [selectedLines, setSelectedLines] = useState<SelectedBikeLine[]>(
    paramModelId ? [{ modelId: paramModelId, quantity: 1 }] : [],
  );
  const [addModelId, setAddModelId] = useState<string>('');

  const [pickupBranchId, setPickupBranchId] = useState<string>(initialPickupBranch);
  const [returnBranchId, setReturnBranchId] = useState<string>(initialReturnBranch);
  const [pickupAt, setPickupAt] = useState<string>(initialPickupAt);
  const [returnAt, setReturnAt] = useState<string>(initialReturnAt);

  const minPickupDate = new Date(Date.now() + 60 * 60 * 1000);
  const minPickup = new Date(minPickupDate.getTime() - minPickupDate.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);

  // Customer Info
  const [fullName, setFullName] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [idNumber, setIdNumber] = useState<string>('');
  const [driverLicense, setDriverLicense] = useState<string>('');

  useEffect(() => {
    if (user) {
      if (user.fullName) setFullName(user.fullName);
      if (user.phone) setPhone(user.phone);
      if (user.idNumber) setIdNumber(user.idNumber);
      setDriverLicense(user.licenseClass || '');
    }
  }, [user]);

  // Free Accessories (scaled per bike)
  const [includeHelmets, setIncludeHelmets] = useState<boolean>(true);
  const [raincoat, setRaincoat] = useState<boolean>(true);
  const [phoneHolder, setPhoneHolder] = useState<boolean>(true);

  // Voucher
  const [voucherCode, setVoucherCode] = useState<string>('');
  const [discountAmount, setDiscountAmount] = useState<number>(0);
  const [voucherStatus, setVoucherStatus] = useState<string>('');

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [isRestrictedAccount, setIsRestrictedAccount] = useState<boolean>(false);

  useEffect(() => {
    if (user?.type === 'CUSTOMER' && user.id) {
      fetchCustomerProfile(user.id)
        .then((profile) => setIsRestrictedAccount(!!profile?.is_restricted))
        .catch(() => setIsRestrictedAccount(false));
    } else {
      setIsRestrictedAccount(false);
    }
  }, [user]);

  useEffect(() => {
    fetchBranches()
      .then((data) => {
        if (data && data.length > 0) setBranches(data);
      })
      .catch(() => setBranches(FALLBACK_BRANCHES));

    fetchVehicleModels()
      .then((models) => {
        if (models && models.length > 0) setAllModels(models);
      })
      .catch(() => setAllModels(MOCK_VEHICLE_MODELS));
  }, []);

  const resolvedLines = useMemo(
    () =>
      selectedLines
        .map((line) => ({
          ...line,
          model: allModels.find((m) => m.model_id === line.modelId),
        }))
        .filter((l): l is SelectedBikeLine & { model: VehicleModel } => !!l.model),
    [selectedLines, allModels],
  );

  const totalBikes = useMemo(
    () => resolvedLines.reduce((sum, l) => sum + l.quantity, 0),
    [resolvedLines],
  );

  const hasOver125cc = useMemo(
    () =>
      resolvedLines.some(
        (l) => l.model.vehicle_type !== 'ELECTRIC' && (l.model.displacement ?? 0) > 125,
      ),
    [resolvedLines],
  );

  const handleAddModel = () => {
    if (!addModelId) return;
    setSelectedLines((prev) => {
      const existing = prev.find((l) => l.modelId === addModelId);
      if (existing) {
        return prev.map((l) =>
          l.modelId === addModelId ? { ...l, quantity: Math.min(10, l.quantity + 1) } : l,
        );
      }
      return [...prev, { modelId: addModelId, quantity: 1 }];
    });
    setAddModelId('');
    setErrorMsg('');
  };

  const handleUpdateQty = (modelId: string, delta: number) => {
    setSelectedLines((prev) =>
      prev.map((l) =>
        l.modelId === modelId
          ? { ...l, quantity: Math.max(1, Math.min(10, l.quantity + delta)) }
          : l,
      ),
    );
  };

  const handleRemoveLine = (modelId: string) => {
    setSelectedLines((prev) => prev.filter((l) => l.modelId !== modelId));
  };

  // Schedule & Pricing Calculation (only when user has chosen both valid dates)
  const { hasValidSchedule, diffHours, rentalDays } = useMemo(() => {
    if (!pickupAt || !returnAt) return { hasValidSchedule: false, diffHours: 0, rentalDays: 0 };
    const p = new Date(pickupAt).getTime();
    const r = new Date(returnAt).getTime();
    if (isNaN(p) || isNaN(r) || r <= p) {
      return { hasValidSchedule: false, diffHours: 0, rentalDays: 0 };
    }
    const hours = (r - p) / (1000 * 60 * 60);
    return {
      hasValidSchedule: true,
      diffHours: hours,
      rentalDays: Math.max(1, Math.ceil(hours / 24)),
    };
  }, [pickupAt, returnAt]);

  const dailySubtotal = useMemo(
    () =>
      resolvedLines.reduce(
        (sum, l) => sum + Number(l.model.daily_rent_price) * l.quantity,
        0,
      ),
    [resolvedLines],
  );

  const totalRentalAmount = hasValidSchedule ? dailySubtotal * rentalDays : 0;

  useEffect(() => {
    const code = voucherCode.trim().toUpperCase();
    if (!code) {
      setDiscountAmount(0);
      setVoucherStatus('');
      return;
    }
    if (!hasValidSchedule || totalRentalAmount <= 0) {
      setDiscountAmount(0);
      setVoucherStatus('Chọn dòng xe và thời gian thuê để áp dụng mã ưu đãi.');
      return;
    }

    const promo = MOCK_PROMOTIONS.find((p) => p.code.toUpperCase() === code && p.status === 'ACTIVE');
    if (!promo) {
      setDiscountAmount(0);
      setVoucherStatus('Mã ưu đãi không hợp lệ hoặc đã hết hạn.');
      return;
    }

    if (promo.min_rental_days && rentalDays < promo.min_rental_days) {
      setDiscountAmount(0);
      setVoucherStatus(`Mã ${promo.code} áp dụng cho đơn thuê từ ${promo.min_rental_days} ngày trở lên.`);
      return;
    }

    if (promo.min_rental_amount && totalRentalAmount < promo.min_rental_amount) {
      setDiscountAmount(0);
      setVoucherStatus(
        `Mã ${promo.code} áp dụng cho đơn tối thiểu ${promo.min_rental_amount.toLocaleString('vi-VN')}đ.`,
      );
      return;
    }

    const rawDiscount =
      promo.discount_type === 'PERCENTAGE'
        ? Math.round((totalRentalAmount * promo.discount_value) / 100)
        : promo.discount_value;
    const capped = promo.max_discount_amount
      ? Math.min(promo.max_discount_amount, rawDiscount)
      : rawDiscount;

    setDiscountAmount(capped);
    setVoucherStatus(
      promo.discount_type === 'PERCENTAGE'
        ? `Đã áp dụng ${promo.code}: Giảm ${promo.discount_value}% (tối đa ${(promo.max_discount_amount || capped).toLocaleString('vi-VN')}đ)`
        : `Đã áp dụng ${promo.code}: Giảm trực tiếp ${capped.toLocaleString('vi-VN')}đ`,
    );
  }, [voucherCode, totalRentalAmount, rentalDays, hasValidSchedule]);

  const netAmount = Math.max(0, totalRentalAmount - discountAmount);
  const depositAmount = Math.round(netAmount * 0.3);
  const remainingAmount = netAmount - depositAmount;

  const handleSubmitBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated || !user) {
      setErrorMsg('Vui lòng đăng nhập tài khoản khách hàng trước khi đặt xe.');
      return;
    }
    setErrorMsg('');

    if (resolvedLines.length === 0) {
      setErrorMsg('Vui lòng chọn ít nhất 1 dòng xe để đặt.');
      return;
    }
    if (!pickupBranchId || !returnBranchId) {
      setErrorMsg('Vui lòng chọn đầy đủ trạm nhận xe và trạm trả xe.');
      return;
    }
    if (!pickupAt || !returnAt) {
      setErrorMsg('Vui lòng chọn đầy đủ thời gian nhận xe và thời gian trả xe.');
      return;
    }

    const pickupDate = new Date(pickupAt);
    const returnDate = new Date(returnAt);
    const now = new Date();

    if (pickupDate.getTime() < now.getTime()) {
      setErrorMsg('Thời gian nhận xe không thể ở trong quá khứ.');
      return;
    }
    if (pickupDate.getTime() < now.getTime() + 55 * 60 * 1000) {
      setErrorMsg('Vui lòng đặt trước tối thiểu 1 tiếng để trạm chuẩn bị và kiểm tra xe.');
      return;
    }
    if (returnDate.getTime() <= pickupDate.getTime()) {
      setErrorMsg('Thời gian trả xe dự kiến phải sau thời gian nhận xe.');
      return;
    }
    if (!fullName.trim() || !phone.trim()) {
      setErrorMsg('Vui lòng nhập đầy đủ họ tên và số điện thoại liên hệ.');
      return;
    }
    if (!idNumber.trim()) {
      setErrorMsg('Vui lòng nhập số CCCD / Hộ chiếu để tiếp tục đặt xe.');
      return;
    }
    if (isRestrictedAccount) {
      const msg =
        'Tài khoản của bạn đang bị tạm khóa quyền đặt xe do còn công nợ chưa thanh toán. Vui lòng xem mục Đơn thuê của tôi hoặc liên hệ trạm để tất toán.';
      setErrorMsg(msg);
      toast.error('Không thể đặt xe', msg);
      return;
    }
    if (!driverLicense) {
      const msg = 'Vui lòng chọn hạng giấy phép lái xe để tiếp tục đặt xe.';
      setErrorMsg(msg);
      toast.warning('Thiếu thông tin bằng lái', msg);
      return;
    }
    if (hasOver125cc && driverLicense === 'A1') {
      const msg =
        'Xe phân khối trên 125cc yêu cầu giấy phép lái xe hạng A, A2 hoặc Bằng quốc tế (IDP). Bằng A1 không đủ điều kiện thuê mẫu xe này.';
      setErrorMsg(msg);
      toast.warning('Chưa đủ điều kiện bằng lái', msg);
      return;
    }

    setIsSubmitting(true);

    // Sync missing CCCD / GPLX back to account so future bookings auto-fill
    if (!user.idNumber || !user.licenseClass) {
      updateUser({
        fullName: fullName.trim(),
        phone: phone.trim(),
        idNumber: idNumber.trim(),
        licenseClass: driverLicense,
      });
      if (user.type === 'CUSTOMER') {
        updateCustomerKyc(user.id, {
          full_name: fullName.trim(),
          phone: phone.trim(),
          id_number: idNumber.trim(),
          license_class: driverLicense as LicenseClass,
        }).catch(() => {});
      }
    }

    // Expand multi-model & multi-quantity lines into individual vehicle items
    const items = resolvedLines.flatMap((line) =>
      Array.from({ length: line.quantity }, () => ({
        model_id: line.modelId,
        accessories: [
          ...(includeHelmets ? [{ name: 'Mũ bảo hiểm nửa đầu', quantity: 2 }] : []),
          ...(raincoat ? [{ name: 'Áo mưa', quantity: 1 }] : []),
          ...(phoneHolder ? [{ name: 'Giá đỡ điện thoại', quantity: 1 }] : []),
        ],
      })),
    );

    const payload = {
      customer_id: user.id,
      pickup_branch_id: pickupBranchId,
      return_branch_id: returnBranchId,
      expected_pickup_at: new Date(pickupAt).toISOString(),
      expected_return_at: new Date(returnAt).toISOString(),
      promotion_code: voucherCode.trim() ? voucherCode.trim().toUpperCase() : undefined,
      items,
      note: `Khách hàng: ${fullName} - SĐT: ${phone} - CCCD: ${idNumber} - GPLX: ${driverLicense} (${totalBikes} xe)`,
    };

    const summaryNames = resolvedLines
      .map((l) => (l.quantity > 1 ? `${l.model.model_name} ×${l.quantity}` : l.model.model_name))
      .join(', ');

    const paymentQueryParams = new URLSearchParams({
      deposit: String(depositAmount),
      total: String(totalRentalAmount),
      discount: String(discountAmount),
      pickupBranchId,
      returnBranchId,
      pickupAt,
      returnAt,
      modelName: summaryNames,
    });

    try {
      const response = await createBooking(payload);
      const agId =
        response && response.agreement_id
          ? response.agreement_id
          : `agr-${Date.now().toString(36)}`;
      toast.success('Đã tạo đơn giữ chỗ 15 phút', 'Vui lòng hoàn tất cọc 30% để xác nhận xe.');
      router.push(`/booking/${agId}/payment?${paymentQueryParams.toString()}`);
    } catch (err: any) {
      const msg = err?.message || 'Không thể tạo đơn đặt xe. Vui lòng kiểm tra lại thông tin.';
      setErrorMsg(msg);
      toast.error('Đặt xe không thành công', msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const currentBookingUrl = `/booking${searchParams.toString() ? `?${searchParams.toString()}` : ''}`;

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#fafafa] text-[#141419] flex flex-col">
        <Navbar />
        <main className="flex-1 max-w-[1100px] w-full mx-auto py-12 px-4 animate-pulse space-y-6">
          <div className="h-16 bg-zinc-200 rounded-2xl" />
          <div className="h-72 bg-zinc-200 rounded-3xl" />
        </main>
        <Footer />
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    const previewModel = resolvedLines[0]?.model;
    return (
      <div className="min-h-screen bg-[#fafafa] text-[#141419] flex flex-col">
        <Navbar />
        <main className="flex-1 max-w-[680px] w-full mx-auto py-14 px-4 flex flex-col justify-center">
          <div className="bg-white border border-[#ebebef] rounded-3xl p-8 sm:p-10 shadow-[0_20px_50px_rgba(0,0,0,0.06)] space-y-6 text-center">
            <div className="w-14 h-14 rounded-2xl bg-[#ffc709]/20 text-[#141419] flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>

            <div className="space-y-2">
              <h1 className="text-2xl sm:text-3xl font-bold text-[#141419]">
                Đăng nhập để tiếp tục đặt xe
              </h1>
              <p className="text-sm text-[#6a6a74] max-w-md mx-auto leading-relaxed">
                Để bảo vệ quyền lợi hợp đồng và lưu giữ lịch trình thuê xe của bạn, vui lòng đăng nhập hoặc tạo tài khoản MotoRental.
              </p>
            </div>

            {previewModel && (
              <div className="p-4 rounded-2xl bg-[#fafafa] border border-[#ebebef] flex items-center gap-4 text-left">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewModel.thumbnail_url}
                  alt={previewModel.model_name}
                  className="w-24 h-18 object-contain p-1.5 rounded-xl bg-white border border-[#ebebef] shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#ff8800]">
                    Xe bạn đang chọn
                  </p>
                  <p className="text-base font-bold text-[#141419] truncate">
                    {previewModel.model_name}
                  </p>
                  <p className="text-xs text-[#6a6a74]">
                    {Number(previewModel.daily_rent_price).toLocaleString('vi-VN')}đ/ngày
                    {hasValidSchedule
                      ? ` · ${rentalDays} ngày (${formatFullDateTime(pickupAt)} → ${formatFullDateTime(returnAt)})`
                      : ''}
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <Link
                href={`/login?redirect=${encodeURIComponent(currentBookingUrl)}`}
                className="h-12 rounded-xl bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419] font-bold text-sm inline-flex items-center justify-center gap-2 transition shadow-sm"
              >
                Đăng nhập ngay
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                href={`/register?redirect=${encodeURIComponent(currentBookingUrl)}`}
                className="h-12 rounded-xl border border-[#ced4da] hover:border-[#141419] text-[#141419] font-bold text-sm inline-flex items-center justify-center transition"
              >
                Tạo tài khoản mới
              </Link>
            </div>

            <Link
              href="/vehicles"
              className="inline-block text-xs font-semibold text-[#6a6a74] hover:text-[#141419] transition"
            >
              &larr; Quay lại danh mục xe
            </Link>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#fafafa] text-[#141419] flex flex-col">
      <Navbar />

      <main className="flex-1 max-w-6xl w-full mx-auto py-10 px-4 space-y-8">
        {/* 3-Step Progress Stepper */}
        <div className="bg-white border border-[#ebebef] rounded-2xl p-4 sm:p-5">
          <ol className="grid grid-cols-3 gap-2 sm:gap-4 text-xs sm:text-sm">
            <li className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-full bg-[#12a05c] text-white flex items-center justify-center shrink-0">
                <Check className="w-4 h-4 stroke-[2.5]" />
              </span>
              <div className="min-w-0">
                <p className="font-bold text-[#141419] truncate">Chọn dòng xe</p>
                <p className="hidden sm:block text-[11px] text-[#6a6a74]">
                  {totalBikes > 0 ? `${totalBikes} xe đã chọn` : 'Chưa chọn xe'}
                </p>
              </div>
            </li>

            <li className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-full bg-[#ffc709] text-[#141419] font-extrabold flex items-center justify-center shrink-0">
                2
              </span>
              <div className="min-w-0">
                <p className="font-bold text-[#141419] truncate">Thông tin đặt xe</p>
                <p className="hidden sm:block text-[11px] text-[#ff8800] font-semibold">
                  Đang thực hiện
                </p>
              </div>
            </li>

            <li className="flex items-center gap-2.5 opacity-60">
              <span className="w-7 h-7 rounded-full bg-[#ebebef] text-[#6a6a74] font-bold flex items-center justify-center shrink-0">
                3
              </span>
              <div className="min-w-0">
                <p className="font-bold text-[#6a6a74] truncate">Đặt cọc 30%</p>
                <p className="hidden sm:block text-[11px] text-[#8a8a94]">Giữ chỗ 15 phút</p>
              </div>
            </li>
          </ol>
        </div>

        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold text-[#141419] tracking-tight">
            Xác nhận thông tin đặt xe
          </h1>
          <p className="text-[#6a6a74] text-sm">
            Hỗ trợ đặt nhiều xe, nhiều dòng xe khác nhau trong cùng một đơn cho cá nhân hoặc hội nhóm đi chung.
          </p>
        </div>

        {isRestrictedAccount && (
          <div className="p-4 bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl text-sm flex flex-wrap items-center justify-between gap-3">
            <span className="font-semibold">
              Tài khoản của bạn đang bị tạm khóa đặt xe do còn công nợ chưa tất toán.
            </span>
            <Link
              href="/my-rentals"
              className="text-xs font-bold underline text-rose-700 hover:text-rose-900"
            >
              Xem công nợ tại Đơn thuê của tôi &rarr;
            </Link>
          </div>
        )}

        {errorMsg && (
          <div className="p-4 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl text-sm font-semibold">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmitBooking} className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
          {/* Left Form Columns */}
          <div className="lg:col-span-2 space-y-6">
            {/* 1. Multi-Model & Quantity Selector */}
            <div className="bg-white p-6 rounded-3xl border border-[#ebebef] shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#141419] flex items-center gap-2.5">
                  <span className="w-6 h-6 rounded-lg bg-[#141419] text-[#ffc709] text-xs font-extrabold flex items-center justify-center">
                    1
                  </span>
                  Danh sách xe thuê ({totalBikes} xe)
                </h2>
                <span className="text-xs text-[#6a6a74]">
                  Có thể chọn nhiều dòng xe &amp; số lượng cho nhóm
                </span>
              </div>

              {resolvedLines.length === 0 ? (
                <div className="p-6 rounded-2xl border border-dashed border-[#ced4da] bg-[#fafafa] text-center text-sm text-[#6a6a74]">
                  Chưa có mẫu xe nào được chọn. Hãy chọn dòng xe bên dưới để thêm vào đơn.
                </div>
              ) : (
                <div className="space-y-3">
                  {resolvedLines.map(({ model, quantity }) => {
                    const needsA =
                      model.vehicle_type !== 'ELECTRIC' && (model.displacement ?? 0) > 125;
                    return (
                      <div
                        key={model.model_id}
                        className="p-4 rounded-2xl border border-[#ebebef] bg-[#fafafa]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="flex items-center gap-4 min-w-0">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={model.thumbnail_url}
                            alt={model.model_name}
                            className="w-24 h-18 object-contain p-1.5 rounded-xl bg-white border border-[#ebebef] shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-bold text-[#ff8800] uppercase">
                                {model.brand} • {TYPE_LABELS[model.vehicle_type] || model.vehicle_type}
                              </span>
                              {needsA && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-[#7A5100]">
                                  Yêu cầu bằng A
                                </span>
                              )}
                            </div>
                            <h3 className="text-sm sm:text-base font-bold text-[#141419] truncate">
                              {model.model_name}
                            </h3>
                            <p className="text-xs font-semibold text-[#6a6a74]">
                              {Number(model.daily_rent_price).toLocaleString('vi-VN')}đ / ngày / xe
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                          <div className="inline-flex items-center rounded-xl border border-[#ced4da] bg-white overflow-hidden">
                            <button
                              type="button"
                              aria-label={`Giảm số lượng ${model.model_name}`}
                              onClick={() => handleUpdateQty(model.model_id, -1)}
                              className="w-9 h-9 flex items-center justify-center hover:bg-[#fafafa] text-[#141419] transition"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-9 text-center text-sm font-bold text-[#141419]">
                              {quantity}
                            </span>
                            <button
                              type="button"
                              aria-label={`Tăng số lượng ${model.model_name}`}
                              onClick={() => handleUpdateQty(model.model_id, 1)}
                              className="w-9 h-9 flex items-center justify-center hover:bg-[#fafafa] text-[#141419] transition"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <button
                            type="button"
                            aria-label={`Xóa ${model.model_name}`}
                            onClick={() => handleRemoveLine(model.model_id)}
                            className="p-2 rounded-xl border border-[#ebebef] text-[#8a8a94] hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 transition"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Add another bike model */}
              <div className="pt-2 flex flex-col sm:flex-row gap-2.5">
                <select
                  value={addModelId}
                  onChange={(e) => setAddModelId(e.target.value)}
                  className="flex-1 h-11 px-3.5 rounded-xl border border-[#ced4da] bg-[#fafafa] focus:bg-white text-sm font-medium text-[#141419] focus:outline-none focus:border-[#ffc709]"
                >
                  <option value="">-- Chọn thêm dòng xe vào đơn --</option>
                  {allModels.map((m) => (
                    <option key={m.model_id} value={m.model_id}>
                      {m.model_name} — {Number(m.daily_rent_price).toLocaleString('vi-VN')}đ/ngày
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleAddModel}
                  disabled={!addModelId}
                  className="h-11 px-5 rounded-xl bg-[#141419] hover:bg-black disabled:opacity-40 text-[#ffc709] font-bold text-xs uppercase tracking-wide inline-flex items-center justify-center gap-1.5 transition shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  Thêm xe
                </button>
              </div>
            </div>

            {/* 2. Itinerary */}
            <div className="bg-white p-6 rounded-3xl border border-[#ebebef] shadow-sm space-y-4">
              <h2 className="text-base font-bold text-[#141419] flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-lg bg-[#141419] text-[#ffc709] text-xs font-extrabold flex items-center justify-center">
                  2
                </span>
                Trạm nhận, trạm trả &amp; thời gian thuê
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#6a6a74] mb-1.5">
                    Trạm nhận xe <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    value={pickupBranchId}
                    onChange={(e) => {
                      setPickupBranchId(e.target.value);
                      setErrorMsg('');
                    }}
                    className="w-full p-3 rounded-xl border border-[#ced4da] text-sm font-semibold bg-[#fafafa] focus:bg-white focus:outline-none focus:border-[#ffc709] focus:ring-2 focus:ring-[#ffc709]/30"
                  >
                    <option value="">-- Chọn trạm nhận xe --</option>
                    {branches.map((b) => (
                      <option key={b.branch_id} value={b.branch_id}>
                        {b.branch_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#6a6a74] mb-1.5">
                    Trạm trả xe <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    value={returnBranchId}
                    onChange={(e) => {
                      setReturnBranchId(e.target.value);
                      setErrorMsg('');
                    }}
                    className="w-full p-3 rounded-xl border border-[#ced4da] text-sm font-semibold bg-[#fafafa] focus:bg-white focus:outline-none focus:border-[#ffc709] focus:ring-2 focus:ring-[#ffc709]/30"
                  >
                    <option value="">-- Chọn trạm trả xe --</option>
                    {branches.map((b) => (
                      <option key={b.branch_id} value={b.branch_id}>
                        {b.branch_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#6a6a74] mb-1.5">
                    Thời gian nhận xe <span className="text-rose-500">*</span>
                  </label>
                  <DateTimeField
                    label="Thời gian nhận xe"
                    min={minPickup}
                    value={pickupAt}
                    onChange={(v) => {
                      setPickupAt(v);
                      setErrorMsg('');
                    }}
                    controlClassName="p-3 rounded-xl border border-[#ced4da] text-sm font-semibold bg-[#fafafa] focus:bg-white focus:outline-none focus:border-[#ffc709]"
                  />
                  <span className="text-[11px] text-[#8a8a94] mt-1 block">
                    Đặt trước tối thiểu 1 tiếng • 1 ngày thuê = 24 giờ
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#6a6a74] mb-1.5">
                    Thời gian trả xe dự kiến <span className="text-rose-500">*</span>
                  </label>
                  <DateTimeField
                    label="Thời gian trả xe dự kiến"
                    min={pickupAt || minPickup}
                    value={returnAt}
                    onChange={(v) => {
                      setReturnAt(v);
                      setErrorMsg('');
                    }}
                    controlClassName="p-3 rounded-xl border border-[#ced4da] text-sm font-semibold bg-[#fafafa] focus:bg-white focus:outline-none focus:border-[#ffc709]"
                  />
                </div>
              </div>
            </div>

            {/* 3. Customer Info */}
            <div className="bg-white p-6 rounded-3xl border border-[#ebebef] shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#141419] flex items-center gap-2.5">
                  <span className="w-6 h-6 rounded-lg bg-[#141419] text-[#ffc709] text-xs font-extrabold flex items-center justify-center">
                    3
                  </span>
                  Thông tin người đặt xe
                </h2>
                {user.idNumber && user.licenseClass ? (
                  <span className="inline-flex items-center gap-1 text-xs bg-[#12a05c]/10 text-[#0F884E] font-bold px-3 py-1 rounded-full">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Đã điền từ tài khoản
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs bg-[#ffc709]/25 text-[#7A5100] font-bold px-3 py-1 rounded-full">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Cần bổ sung thông tin giấy tờ
                  </span>
                )}
              </div>

              {(!user.idNumber || !user.licenseClass) && (
                <div className="p-3.5 rounded-2xl bg-[#fafafa] border border-[#ebebef] text-xs text-[#6a6a74] leading-relaxed">
                  Tài khoản của bạn chưa cập nhật đầy đủ số CCCD/Hộ chiếu hoặc hạng GPLX. Vui lòng điền bên dưới để tiếp tục đặt xe (thông tin sẽ tự động lưu vào{' '}
                  <Link href="/profile/kyc" className="font-bold text-[#141419] underline hover:text-[#ff8800]">
                    Hồ sơ tài khoản
                  </Link>
                  ).
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#6a6a74] mb-1.5">
                    Họ và tên người đại diện <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Nhập họ và tên"
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      setErrorMsg('');
                    }}
                    className="w-full p-3 rounded-xl border border-[#ced4da] text-sm font-medium bg-[#fafafa] focus:bg-white focus:outline-none focus:border-[#ffc709]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#6a6a74] mb-1.5">
                    Số điện thoại liên hệ <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="tel"
                    required
                    placeholder="VD: 0912 345 678"
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      setErrorMsg('');
                    }}
                    className="w-full p-3 rounded-xl border border-[#ced4da] text-sm font-medium bg-[#fafafa] focus:bg-white focus:outline-none focus:border-[#ffc709]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#6a6a74] mb-1.5">
                    Số CCCD / Hộ chiếu <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Nhập số CCCD 12 số hoặc Hộ chiếu"
                    value={idNumber}
                    onChange={(e) => {
                      setIdNumber(e.target.value);
                      setErrorMsg('');
                    }}
                    className="w-full p-3 rounded-xl border border-[#ced4da] text-sm font-medium bg-[#fafafa] focus:bg-white focus:outline-none focus:border-[#ffc709]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#6a6a74] mb-1.5">
                    Hạng giấy phép lái xe <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    value={driverLicense}
                    onChange={(e) => {
                      setDriverLicense(e.target.value);
                      setErrorMsg('');
                    }}
                    className="w-full p-3 rounded-xl border border-[#ced4da] text-sm font-semibold bg-[#fafafa] focus:bg-white focus:outline-none focus:border-[#ffc709]"
                  >
                    <option value="">-- Chọn hạng giấy phép lái xe --</option>
                    <option value="A1">Hạng A1 (Xe đến 125cc / Xe điện)</option>
                    <option value="A">Hạng A (Tất cả phân khối)</option>
                    <option value="A2">Hạng A2 (Mô tô phân khối lớn)</option>
                    <option value="INTERNATIONAL">Bằng lái quốc tế (IDP 1968)</option>
                  </select>
                </div>
              </div>

              {/* Soft Warning when A1 selects >125cc */}
              {hasOver125cc && driverLicense === 'A1' && (
                <div className="p-4 rounded-2xl bg-[#ffc709]/15 border border-[#ffc709] flex items-start gap-3 text-xs sm:text-sm text-[#141419]">
                  <AlertTriangle className="w-5 h-5 text-[#ff8800] shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-bold">Lưu ý về hạng giấy phép lái xe</p>
                    <p className="text-xs text-[#6a6a74] leading-relaxed">
                      Đơn thuê có dòng xe dung tích trên 125cc yêu cầu <strong>GPLX hạng A / A2</strong>. Nếu bạn đặt cho nhóm đi chung, vui lòng đảm bảo người điều khiển xe này xuất trình bằng A / A2 hợp lệ khi nhận xe tại trạm.
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* 4. Free Accessories */}
            <div className="bg-white p-6 rounded-3xl border border-[#ebebef] shadow-sm space-y-4">
              <h2 className="text-base font-bold text-[#141419] flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-lg bg-[#141419] text-[#ffc709] text-xs font-extrabold flex items-center justify-center">
                  4
                </span>
                Phụ kiện đi kèm miễn phí
              </h2>

              <div className="space-y-3 text-sm">
                <label className="flex items-center gap-3 p-3.5 rounded-2xl border border-[#ebebef] hover:border-[#ffc709] cursor-pointer transition">
                  <input
                    type="checkbox"
                    checked={includeHelmets}
                    onChange={(e) => setIncludeHelmets(e.target.checked)}
                    className="w-5 h-5 rounded accent-[#ff8800]"
                  />
                  <div className="flex-1">
                    <span className="font-bold text-[#141419]">
                      Mũ bảo hiểm đạt chuẩn ({Math.max(1, totalBikes) * 2} chiếc — 2 mũ/xe)
                    </span>
                    <p className="text-xs text-[#6a6a74]">
                      Mũ nửa đầu có kính chắn gió, vệ sinh khử khuẩn trước khi giao
                    </p>
                  </div>
                  <span className="text-xs font-bold text-[#0F884E] bg-[#12a05c]/10 px-2.5 py-1 rounded-full">
                    Miễn phí
                  </span>
                </label>

                <label className="flex items-center gap-3 p-3.5 rounded-2xl border border-[#ebebef] hover:border-[#ffc709] cursor-pointer transition">
                  <input
                    type="checkbox"
                    checked={raincoat}
                    onChange={(e) => setRaincoat(e.target.checked)}
                    className="w-5 h-5 rounded accent-[#ff8800]"
                  />
                  <div className="flex-1">
                    <span className="font-bold text-[#141419]">
                      Áo mưa cánh dơi ({Math.max(1, totalBikes)} bộ)
                    </span>
                    <p className="text-xs text-[#6a6a74]">
                      Chất liệu dày dặn, chống thấm tốt cho thời tiết cao nguyên
                    </p>
                  </div>
                  <span className="text-xs font-bold text-[#0F884E] bg-[#12a05c]/10 px-2.5 py-1 rounded-full">
                    Miễn phí
                  </span>
                </label>

                <label className="flex items-center gap-3 p-3.5 rounded-2xl border border-[#ebebef] hover:border-[#ffc709] cursor-pointer transition">
                  <input
                    type="checkbox"
                    checked={phoneHolder}
                    onChange={(e) => setPhoneHolder(e.target.checked)}
                    className="w-5 h-5 rounded accent-[#ff8800]"
                  />
                  <div className="flex-1">
                    <span className="font-bold text-[#141419]">
                      Giá đỡ điện thoại chống rung ({Math.max(1, totalBikes)} chiếc)
                    </span>
                    <p className="text-xs text-[#6a6a74]">
                      Gắn chân gương chắc chắn, tiện xem bản đồ khi di chuyển
                    </p>
                  </div>
                  <span className="text-xs font-bold text-[#0F884E] bg-[#12a05c]/10 px-2.5 py-1 rounded-full">
                    Miễn phí
                  </span>
                </label>
              </div>
            </div>
          </div>

          {/* Right Sticky Pricing Sidebar */}
          <aside className="lg:sticky lg:top-24 space-y-4">
            <div className="bg-white p-6 rounded-3xl border border-[#ebebef] shadow-lg shadow-black/[0.04] space-y-5">
              <h3 className="text-lg font-bold text-[#141419] border-b border-[#ebebef] pb-4">
                Tóm tắt thanh toán
              </h3>

              {/* Itinerary Summary */}
              <div className="p-3.5 bg-[#fafafa] rounded-2xl border border-[#ebebef] space-y-2 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-[#8a8a94] shrink-0">Nhận xe:</span>
                  <span className="font-bold text-[#141419] text-right">
                    {branches.find((b) => b.branch_id === pickupBranchId)?.branch_name || 'Chưa chọn'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#8a8a94] shrink-0">Trả xe:</span>
                  <span className="font-bold text-[#141419] text-right">
                    {branches.find((b) => b.branch_id === returnBranchId)?.branch_name || 'Chưa chọn'}
                  </span>
                </div>
                <div className="flex justify-between gap-2 pt-2 border-t border-[#ebebef]">
                  <span className="text-[#8a8a94] shrink-0">Lịch trình:</span>
                  <span className="font-semibold text-[#141419] text-right">
                    {hasValidSchedule
                      ? `${formatFullDateTime(pickupAt)} → ${formatFullDateTime(returnAt)}`
                      : 'Chưa chọn ngày giờ'}
                  </span>
                </div>
              </div>

              {/* Price Breakdown */}
              {hasValidSchedule && totalBikes > 0 ? (
                <div className="space-y-3 text-sm">
                  <div className="flex justify-between text-[#6a6a74]">
                    <span>Thời gian thuê:</span>
                    <span className="font-bold text-[#141419]">
                      {rentalDays} ngày ({diffHours.toFixed(0)}h)
                    </span>
                  </div>

                  {resolvedLines.map(({ model, quantity }) => (
                    <div key={model.model_id} className="flex justify-between gap-2 text-xs text-[#6a6a74]">
                      <span className="truncate">
                        {model.model_name} × {quantity}
                      </span>
                      <span className="font-semibold text-[#141419] shrink-0">
                        {(Number(model.daily_rent_price) * quantity * rentalDays).toLocaleString('vi-VN')}đ
                      </span>
                    </div>
                  ))}

                  {/* Promo Code + Quick Chips */}
                  <div className="pt-3 border-t border-[#ebebef] space-y-2">
                    <label className="flex items-center gap-1.5 text-xs font-bold text-[#6a6a74]">
                      <Tag className="w-3.5 h-3.5 text-[#ff8800]" />
                      Mã ưu đãi
                    </label>
                    <input
                      type="text"
                      value={voucherCode}
                      onChange={(e) => setVoucherCode(e.target.value)}
                      placeholder="Nhập mã giảm giá (nếu có)"
                      className="w-full p-2.5 rounded-xl border border-[#ced4da] text-xs font-bold uppercase bg-[#fafafa] focus:bg-white focus:outline-none focus:border-[#ffc709]"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {MOCK_PROMOTIONS.map((promo) => (
                        <button
                          key={promo.promotion_id}
                          type="button"
                          onClick={() => setVoucherCode(promo.code)}
                          className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border transition ${
                            voucherCode.trim().toUpperCase() === promo.code
                              ? 'bg-[#141419] text-[#ffc709] border-[#141419]'
                              : 'bg-[#ffc709]/15 text-[#7A5100] border-[#ffc709]/40 hover:bg-[#ffc709]/30'
                          }`}
                        >
                          {promo.code}
                        </button>
                      ))}
                    </div>
                    {voucherStatus && (
                      <p
                        className={`text-[11px] font-semibold ${
                          discountAmount > 0 ? 'text-[#0F884E]' : 'text-[#ff8800]'
                        }`}
                      >
                        {voucherStatus}
                      </p>
                    )}
                  </div>

                  {discountAmount > 0 && (
                    <div className="flex justify-between text-[#0F884E] font-bold">
                      <span>Giảm giá ưu đãi:</span>
                      <span>-{discountAmount.toLocaleString('vi-VN')}đ</span>
                    </div>
                  )}

                  <div className="pt-3 border-t border-[#ebebef] flex justify-between font-bold text-base text-[#141419]">
                    <span>Tổng tiền thuê:</span>
                    <span>{netAmount.toLocaleString('vi-VN')}đ</span>
                  </div>

                  {/* Deposit Callout */}
                  <div className="p-4 bg-[#ffc709]/15 border border-[#ffc709] rounded-2xl space-y-1.5">
                    <div className="flex justify-between text-[#141419] font-bold">
                      <span>Cọc giữ xe (30%):</span>
                      <span className="text-[#141419] font-extrabold">
                        {depositAmount.toLocaleString('vi-VN')}đ
                      </span>
                    </div>
                    <p className="text-[11px] text-[#6a6a74] leading-relaxed flex items-start gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-[#ff8800] shrink-0 mt-0.5" />
                      <span>
                        Hoàn tất cọc trong 15 phút để giữ xe. Thanh toán{' '}
                        <strong className="text-[#141419]">
                          {remainingAmount.toLocaleString('vi-VN')}đ
                        </strong>{' '}
                        còn lại khi nhận xe.
                      </span>
                    </p>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-[#fafafa] border border-dashed border-[#ced4da] text-xs text-[#6a6a74] text-center leading-relaxed">
                  Vui lòng chọn ít nhất 1 dòng xe cùng thời gian nhận &amp; trả xe để xem chi tiết tạm tính và mức cọc 30%.
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting || !hasValidSchedule || totalBikes === 0 || !pickupBranchId || !returnBranchId}
                className="w-full py-4 bg-[#ffc709] hover:bg-[#f2ac00] disabled:bg-zinc-200 disabled:text-zinc-500 text-[#141419] font-bold text-sm uppercase tracking-wide rounded-2xl shadow-sm transition inline-flex items-center justify-center gap-2"
              >
                <span>{isSubmitting ? 'Đang tạo đơn đặt xe...' : 'Tiến hành đặt cọc 30%'}</span>
                {!isSubmitting && <ArrowRight className="w-4 h-4" />}
              </button>

              <p className="text-[11px] text-[#8a8a94] flex items-center justify-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#12a05c]" />
                Hỗ trợ hủy đơn linh hoạt trước giờ nhận xe
              </p>
            </div>
          </aside>
        </form>
      </main>

      <Footer />
    </div>
  );
}

export default function BookingPage() {
  return (
    <Suspense fallback={<div className="p-12 text-center text-[#8a8a94]">Đang tải biểu mẫu đặt xe...</div>}>
      <BookingContent />
    </Suspense>
  );
}
