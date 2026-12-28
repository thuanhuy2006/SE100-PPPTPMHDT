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
import Highlight from '@/components/Highlight';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import DateTimeField from '@/components/DateTimeField';
import { formatFullDateTime } from '@/lib/rental-format';
import { useAuth } from '@/context/auth-context';
import { useLanguage } from '@/i18n/LanguageContext';
import { useToast } from '@/components/ToastProvider';
import {
  fetchBranches,
  fetchVehicleModels,
  fetchCustomerProfile,
  createBooking,
  fetchActivePromotions,
  validatePromotion,
  Branch,
  VehicleModel,
} from '@/services/api';
import type { AvailabilityCheckResponse, CreateBookingDto, Customer, Promotion } from '@shared/types';
import { isA1IssuedBefore2025, isKycReady, licenseAllowsModel, missingKycFields } from '@/lib/kyc';
import { pickBestPromotion } from '@/lib/promotion';
import { ApiError } from '@/services/api-client';
import { SoldOutDialog } from '@/components/AvailabilityResult';
import { localized } from '@/lib/localized';
import { isPersonName, isPhone, MAX_BIKES_PER_MODEL, normalizePhone, phoneChars } from '@/lib/input-rules';
import { formatPublicSettingsLabels, usePublicSettings } from '@/lib/use-public-settings';

// Backend rejection messages about KYC / license class / age / debt / restriction -> CTA to /profile/kyc
const PROFILE_ISSUE_RE =
  /restricted|debt|nợ|tạm khóa|18 years|tuổi|licen[sc]e|bằng|GPLX|A1|CCCD|passport|document|giấy tờ|KYC|profile|hồ sơ/i;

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
  const { user, isAuthenticated, isLoading } = useAuth();
  const toast = useToast();
  const { t, lang } = useLanguage();
  const tb = t.account.booking;

  const paramModelId = searchParams.get('modelId') || '';
  const initialPickupBranch = searchParams.get('pickupBranch') || '';
  const initialReturnBranch = searchParams.get('returnBranch') || initialPickupBranch;
  const initialPickupAt = parseOptionalInput(searchParams.get('pickupAt'));
  const initialReturnAt = parseOptionalInput(searchParams.get('returnAt'));

  const [branches, setBranches] = useState<Branch[]>([]);
  const [allModels, setAllModels] = useState<VehicleModel[]>([]);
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

  useEffect(() => {
    if (user) {
      if (user.fullName) setFullName(user.fullName);
      if (user.phone) setPhone(user.phone);
    }
  }, [user]);

  // Free Accessories (scaled per bike)
  const [includeHelmets, setIncludeHelmets] = useState<boolean>(true);
  const [raincoat, setRaincoat] = useState<boolean>(true);
  const [phoneHolder, setPhoneHolder] = useState<boolean>(true);

  // Voucher
  // null = khách chưa tự nhập / chọn mã, web tự chọn mã giảm nhiều nhất.
  const [typedCode, setTypedCode] = useState<string | null>(null);
  const [rejectedCodes, setRejectedCodes] = useState<string[]>([]);
  const [discountAmount, setDiscountAmount] = useState<number>(0);
  const [voucherStatus, setVoucherStatus] = useState<string>('');
  const [promotions, setPromotions] = useState<Promotion[]>([]);

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [profileIssue, setProfileIssue] = useState<boolean>(false);
  // 409 hết xe khi đặt: popup gợi ý đổi trạm / dòng xe (kèm message để biết dòng xe nào).
  const [soldOut, setSoldOut] = useState<{ message: string; result: AvailabilityCheckResponse } | null>(null);
  // CCCD / GPLX chỉ lấy từ hồ sơ KYC (không cho khai tại trang đặt xe).
  const [profile, setProfile] = useState<Customer | null>(null);
  const [profileLoaded, setProfileLoaded] = useState<boolean>(false);

  useEffect(() => {
    if (user?.type === 'CUSTOMER' && user.id) {
      fetchCustomerProfile(user.id)
        .then((p) => setProfile(p ?? null))
        .catch(() => setProfile(null))
        .finally(() => setProfileLoaded(true));
    } else {
      setProfile(null);
      setProfileLoaded(true);
    }
  }, [user]);
  const isRestrictedAccount = !!profile?.is_restricted;
  const kycReady = isKycReady(profile);
  const idNumber = profile?.id_number ?? '';
  const driverLicense = profile?.license_class ?? '';
  const missingFields = profile ? missingKycFields(profile) : [];
  const kycMsg =
    missingFields.length > 0 && profile?.kyc_status !== 'PENDING'
      ? tb.kycMissing(missingFields.map((f) => tb.kycFields[f]).join(', '))
      : tb.kycRequired;

  useEffect(() => {
    fetchBranches()
      .then(setBranches)
      .catch((err: Error) => setErrorMsg(err.message));
    fetchVehicleModels()
      .then(setAllModels)
      .catch((err: Error) => setErrorMsg(err.message));
    fetchActivePromotions()
      .then(setPromotions)
      .catch(() => setPromotions([]));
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

  // Backend xét bằng lái của người đặt cho mọi dòng xe trong đơn, nên báo ngay khi chọn xe.
  const blockedModels = profile ? resolvedLines.filter((l) => !licenseAllowsModel(profile, l.model)) : [];
  const licenseMsg =
    profile && blockedModels.length > 0
      ? tb.a1Msg(isA1IssuedBefore2025(profile), blockedModels.map((l) => l.model.model_name).join(', '))
      : '';

  const handleAddModel = () => {
    if (!addModelId) return;
    setSelectedLines((prev) => {
      const existing = prev.find((l) => l.modelId === addModelId);
      if (existing) {
        return prev.map((l) =>
          l.modelId === addModelId ? { ...l, quantity: Math.min(MAX_BIKES_PER_MODEL, l.quantity + 1) } : l,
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
          ? { ...l, quantity: Math.max(1, Math.min(MAX_BIKES_PER_MODEL, l.quantity + delta)) }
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

  const modelIdsKey = resolvedLines.map((l) => l.modelId).join(',');
  const promoOrder = useMemo(
    () => ({
      total_rental_amount: totalRentalAmount,
      rental_days: rentalDays,
      branch_id: pickupBranchId || undefined,
      model_ids: modelIdsKey ? modelIdsKey.split(',') : undefined,
    }),
    [totalRentalAmount, rentalDays, pickupBranchId, modelIdsKey],
  );
  const canUsePromo = hasValidSchedule && totalRentalAmount > 0;
  const autoCode = useMemo(
    () =>
      (canUsePromo &&
        pickBestPromotion(promotions.filter((p) => !rejectedCodes.includes(p.code)), promoOrder)?.code) ||
      '',
    [canUsePromo, promotions, rejectedCodes, promoOrder],
  );
  const voucherCode = typedCode ?? autoCode;

  useEffect(() => {
    const code = voucherCode.trim().toUpperCase();
    if (!code) {
      setDiscountAmount(0);
      setVoucherStatus('');
      return;
    }
    if (!canUsePromo) {
      setDiscountAmount(0);
      setVoucherStatus(tb.voucherNeedSchedule);
      return;
    }
    let cancelled = false;
    // Chờ khách ngừng gõ / đổi số lượng rồi mới hỏi backend, và chỉ hỏi mã đang dùng.
    const timer = setTimeout(() => {
      validatePromotion({ code, ...promoOrder })
        .then((res) => {
          if (cancelled) return;
          setDiscountAmount(res.discount_amount);
          setVoucherStatus(tb.voucherApplied(res.code, res.discount_amount.toLocaleString('vi-VN')));
        })
        .catch((err: Error) => {
          if (cancelled) return;
          setDiscountAmount(0);
          // Mã web tự chọn bị backend từ chối (vd. vừa hết lượt) thì chuyển sang mã tốt kế tiếp.
          if (typedCode === null && err instanceof ApiError && err.status >= 400 && err.status < 500) {
            setRejectedCodes((prev) => [...prev, autoCode]);
            return;
          }
          setVoucherStatus(err.message || tb.voucherInvalid);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [voucherCode, typedCode, autoCode, canUsePromo, promoOrder, tb]);

  const publicSettings = usePublicSettings();
  const pubLabels = formatPublicSettingsLabels(publicSettings);
  const netAmount = Math.max(0, totalRentalAmount - discountAmount);
  const depositAmount = publicSettings ? Math.round((netAmount * publicSettings.deposit_rate_percent) / 100) : null;
  const remainingAmount = depositAmount === null ? null : netAmount - depositAmount;

  const handleSubmitBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated || !user) {
      setErrorMsg(tb.errLogin);
      return;
    }
    setErrorMsg('');
    setProfileIssue(false);

    if (resolvedLines.length === 0) {
      setErrorMsg(tb.errNoModel);
      return;
    }
    if (!pickupBranchId || !returnBranchId) {
      setErrorMsg(tb.errNoBranch);
      return;
    }
    if (!pickupAt || !returnAt) {
      setErrorMsg(tb.errNoTime);
      return;
    }

    const pickupDate = new Date(pickupAt);
    const returnDate = new Date(returnAt);
    const now = new Date();

    if (pickupDate.getTime() < now.getTime()) {
      setErrorMsg(tb.errPast);
      return;
    }
    if (pickupDate.getTime() < now.getTime() + 55 * 60 * 1000) {
      setErrorMsg(tb.errLead);
      return;
    }
    if (returnDate.getTime() <= pickupDate.getTime()) {
      setErrorMsg(tb.errReturnAfter);
      return;
    }
    if (!fullName.trim() || !phone.trim()) {
      setErrorMsg(tb.errNamePhone);
      return;
    }
    if (!isPersonName(fullName)) {
      setErrorMsg(tb.errNameFormat);
      return;
    }
    if (!isPhone(phone)) {
      setErrorMsg(tb.errPhone);
      return;
    }
    if (isRestrictedAccount) {
      const msg = tb.restrictedMsg;
      setErrorMsg(msg);
      setProfileIssue(true);
      toast.error(tb.restrictedToast, msg);
      return;
    }
    if (!kycReady) {
      setErrorMsg(kycMsg);
      setProfileIssue(true);
      toast.warning(tb.kycRequiredToast, kycMsg);
      return;
    }
    if (licenseMsg) {
      setErrorMsg(licenseMsg);
      setProfileIssue(true);
      toast.warning(tb.a1Toast, licenseMsg);
      return;
    }

    setIsSubmitting(true);

    // Expand multi-model & multi-quantity lines into individual vehicle items
    const items = resolvedLines.flatMap((line) =>
      Array.from({ length: line.quantity }, () => ({
        model_id: line.modelId,
        accessories: [
          ...(includeHelmets ? [{ name: 'Mũ bảo hiểm', quantity: 2 }] : []),
          ...(raincoat ? [{ name: 'Áo mưa', quantity: 1 }] : []),
          ...(phoneHolder ? [{ name: 'Giá đỡ điện thoại', quantity: 1 }] : []),
        ],
      })),
    );

    const payload: CreateBookingDto = {
      customer_id: user.id,
      pickup_branch_id: pickupBranchId,
      return_branch_id: returnBranchId,
      expected_pickup_at: new Date(pickupAt).toISOString(),
      expected_return_at: new Date(returnAt).toISOString(),
      promotion_code: voucherCode.trim() ? voucherCode.trim().toUpperCase() : undefined,
      items,
      note: `Khách hàng: ${fullName} - SĐT: ${normalizePhone(phone)} (${totalBikes} xe)`,
    };

    try {
      const response = await createBooking(payload);
      toast.success(tb.holdCreatedTitle(pubLabels.mins), tb.holdCreatedDesc(pubLabels.rate));
      router.push(`/booking/${response.agreement_id}/payment`);
    } catch (err) {
      const msg = (err instanceof Error && err.message) || tb.createFailedFallback;
      const body = err instanceof ApiError && err.status === 409 ? (err.body as Partial<AvailabilityCheckResponse> | null) : null;
      if (body && typeof body.remainingSlots === 'number') {
        setSoldOut({
          message: msg,
          result: { available: false, remainingSlots: body.remainingSlots, alternatives: body.alternatives },
        });
        return;
      }
      setErrorMsg(msg);
      setProfileIssue(PROFILE_ISSUE_RE.test(msg));
      toast.error(tb.createFailedToast, msg);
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
                {tb.loginTitle}
              </h1>
              <p className="text-sm text-[#6a6a74] max-w-md mx-auto leading-relaxed">
                {tb.loginDesc}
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
                    {tb.selectedBike}
                  </p>
                  <p className="text-base font-bold text-[#141419] truncate">
                    {previewModel.model_name}
                  </p>
                  <p className="text-xs text-[#6a6a74]">
                    {Number(previewModel.daily_rent_price).toLocaleString('vi-VN')}{tb.perDay}
                    {hasValidSchedule
                      ? tb.daysRange(rentalDays, formatFullDateTime(pickupAt), formatFullDateTime(returnAt))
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
                {tb.loginNow}
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                href={`/register?redirect=${encodeURIComponent(currentBookingUrl)}`}
                className="h-12 rounded-xl border border-[#ced4da] hover:border-[#141419] text-[#141419] font-bold text-sm inline-flex items-center justify-center transition"
              >
                {tb.createAccount}
              </Link>
            </div>

            <Link
              href="/vehicles"
              className="inline-block text-xs font-semibold text-[#6a6a74] hover:text-[#141419] transition"
            >
              {tb.backToCatalog}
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
                <p className="font-bold text-[#141419] truncate">{tb.stepSelect}</p>
                <p className="hidden sm:block text-[11px] text-[#6a6a74]">
                  {totalBikes > 0 ? tb.bikesSelected(totalBikes) : tb.noBikeSelected}
                </p>
              </div>
            </li>

            <li className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-full bg-[#ffc709] text-[#141419] font-extrabold flex items-center justify-center shrink-0">
                2
              </span>
              <div className="min-w-0">
                <p className="font-bold text-[#141419] truncate">{tb.stepInfo}</p>
                <p className="hidden sm:block text-[11px] text-[#ff8800] font-semibold">
                  {tb.inProgress}
                </p>
              </div>
            </li>

            <li className="flex items-center gap-2.5 opacity-60">
              <span className="w-7 h-7 rounded-full bg-[#ebebef] text-[#6a6a74] font-bold flex items-center justify-center shrink-0">
                3
              </span>
              <div className="min-w-0">
                <p className="font-bold text-[#6a6a74] truncate">{tb.stepDeposit(pubLabels.rate)}</p>
                <p className="hidden sm:block text-[11px] text-[#8a8a94]">{tb.holdMinutes(pubLabels.mins)}</p>
              </div>
            </li>
          </ol>
        </div>

        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold text-[#141419] tracking-tight">
            {tb.title}
          </h1>
          <p className="text-[#6a6a74] text-sm">
            {tb.subtitle}
          </p>
        </div>

        {isRestrictedAccount && (
          <div className="p-4 bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl text-sm flex flex-wrap items-center justify-between gap-3">
            <span className="font-semibold">
              {tb.restrictedBanner}
            </span>
            <Link
              href="/profile/kyc"
              className="text-xs font-bold underline text-rose-700 hover:text-rose-900"
            >
              {tb.viewDebtsProfile}
            </Link>
          </div>
        )}

        {errorMsg && (
          <div className="p-4 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl text-sm font-semibold flex flex-wrap items-center justify-between gap-3">
            <span>
              <Highlight>{errorMsg}</Highlight>
            </span>
            {profileIssue && (
              <Link
                href="/profile/kyc"
                className="text-xs font-bold underline text-rose-700 hover:text-rose-900"
              >
                {tb.updateProfileLink}
              </Link>
            )}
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
                  {tb.bikeList(totalBikes)}
                </h2>
                <span className="text-xs text-[#6a6a74]">
                  {tb.multiHint}
                </span>
              </div>

              {resolvedLines.length === 0 ? (
                <div className="p-6 rounded-2xl border border-dashed border-[#ced4da] bg-[#fafafa] text-center text-sm text-[#6a6a74]">
                  {tb.emptyList}
                </div>
              ) : (
                <div className="space-y-3">
                  {resolvedLines.map(({ model, quantity }) => {
                    const needsA =
                      model.vehicle_type !== 'ELECTRIC' &&
                      (model.displacement ?? 0) > 125 &&
                      !(profile && driverLicense === 'A1' && licenseAllowsModel(profile, model));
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
                                {model.brand} • {tb.types[model.vehicle_type] || model.vehicle_type}
                              </span>
                              {needsA && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-[#7A5100]">
                                  {tb.needsA}
                                </span>
                              )}
                            </div>
                            <h3 className="text-sm sm:text-base font-bold text-[#141419] truncate">
                              {model.model_name}
                            </h3>
                            <p className="text-xs font-semibold text-[#6a6a74]">
                              {Number(model.daily_rent_price).toLocaleString('vi-VN')}{tb.perDayPerBike}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                          <div className="inline-flex items-center rounded-xl border border-[#ced4da] bg-white overflow-hidden">
                            <button
                              type="button"
                              aria-label={tb.decQty(model.model_name)}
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
                              aria-label={tb.incQty(model.model_name)}
                              onClick={() => handleUpdateQty(model.model_id, 1)}
                              className="w-9 h-9 flex items-center justify-center hover:bg-[#fafafa] text-[#141419] transition"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <button
                            type="button"
                            aria-label={tb.remove(model.model_name)}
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
                  <option value="">{tb.addPlaceholder}</option>
                  {allModels.map((m) => (
                    <option key={m.model_id} value={m.model_id}>
                      {m.model_name} — {Number(m.daily_rent_price).toLocaleString('vi-VN')}{tb.perDay}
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
                  {tb.addBike}
                </button>
              </div>
            </div>

            {/* 2. Itinerary */}
            <div className="bg-white p-6 rounded-3xl border border-[#ebebef] shadow-sm space-y-4">
              <h2 className="text-base font-bold text-[#141419] flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-lg bg-[#141419] text-[#ffc709] text-xs font-extrabold flex items-center justify-center">
                  2
                </span>
                {tb.itinerary}
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#6a6a74] mb-1.5">
                    {tb.pickupBranch} <span className="text-rose-500">*</span>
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
                    <option value="">{tb.pickupBranchPlaceholder}</option>
                    {branches.map((b) => (
                      <option key={b.branch_id} value={b.branch_id}>
                        {localized(b, 'branch_name', lang)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#6a6a74] mb-1.5">
                    {tb.returnBranch} <span className="text-rose-500">*</span>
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
                    <option value="">{tb.returnBranchPlaceholder}</option>
                    {branches.map((b) => (
                      <option key={b.branch_id} value={b.branch_id}>
                        {localized(b, 'branch_name', lang)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#6a6a74] mb-1.5">
                    {tb.pickupTime} <span className="text-rose-500">*</span>
                  </label>
                  <DateTimeField
                    label={tb.pickupTime}
                    min={minPickup}
                    value={pickupAt}
                    onChange={(v) => {
                      setPickupAt(v);
                      setErrorMsg('');
                    }}
                    controlClassName="p-3 rounded-xl border border-[#ced4da] text-sm font-semibold bg-[#fafafa] focus:bg-white focus:outline-none focus:border-[#ffc709]"
                  />
                  <span className="text-[11px] text-[#8a8a94] mt-1 block">
                    {tb.leadHint}
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#6a6a74] mb-1.5">
                    {tb.returnTime} <span className="text-rose-500">*</span>
                  </label>
                  <DateTimeField
                    label={tb.returnTime}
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
                  {tb.customerInfo}
                </h2>
                {kycReady ? (
                  <span className="inline-flex items-center gap-1 text-xs bg-[#12a05c]/10 text-[#0F884E] font-bold px-3 py-1 rounded-full">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {tb.prefilled}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs bg-[#ffc709]/25 text-[#7A5100] font-bold px-3 py-1 rounded-full">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {tb.needDocs}
                  </span>
                )}
              </div>

              {profileLoaded && !kycReady && (
                <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-sm text-rose-800 flex flex-wrap items-center justify-between gap-3">
                  <span className="font-semibold">
                    <Highlight className="font-bold text-rose-700">{kycMsg}</Highlight>
                  </span>
                  <Link href="/profile/kyc" className="text-xs font-bold underline hover:text-rose-950">
                    {tb.updateProfileLink}
                  </Link>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#6a6a74] mb-1.5">
                    {tb.fullName} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder={tb.fullNamePlaceholder}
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
                    {tb.phone} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="tel"
                    required
                    placeholder={tb.phonePlaceholder}
                    value={phone}
                    onChange={(e) => {
                      setPhone(phoneChars(e.target.value));
                      setErrorMsg('');
                    }}
                    className="w-full p-3 rounded-xl border border-[#ced4da] text-sm font-medium bg-[#fafafa] focus:bg-white focus:outline-none focus:border-[#ffc709]"
                  />
                </div>

                <div>
                  <p className="block text-xs font-bold text-[#6a6a74] mb-1.5">{tb.idNumber}</p>
                  <p className="w-full p-3 rounded-xl border border-[#ebebef] text-sm font-semibold bg-[#f4f4f6] text-[#141419]">
                    {idNumber || '—'}
                  </p>
                </div>

                <div>
                  <p className="block text-xs font-bold text-[#6a6a74] mb-1.5">{tb.licenseClass}</p>
                  <p className="w-full p-3 rounded-xl border border-[#ebebef] text-sm font-semibold bg-[#f4f4f6] text-[#141419]">
                    {driverLicense || '—'}
                  </p>
                </div>
              </div>

              {licenseMsg && (
                <div className="p-4 rounded-2xl bg-[#ffc709]/15 border border-[#ffc709] flex items-start gap-3 text-xs sm:text-sm text-[#141419]">
                  <AlertTriangle className="w-5 h-5 text-[#ff8800] shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-bold">{tb.a1Toast}</p>
                    <p className="text-xs text-[#6a6a74] leading-relaxed">{licenseMsg}</p>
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
                {tb.accessories}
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
                      {tb.helmets(Math.max(1, totalBikes) * 2)}
                    </span>
                    <p className="text-xs text-[#6a6a74]">
                      {tb.helmetsDesc}
                    </p>
                  </div>
                  <span className="text-xs font-bold text-[#0F884E] bg-[#12a05c]/10 px-2.5 py-1 rounded-full">
                    {tb.free}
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
                      {tb.raincoat(Math.max(1, totalBikes))}
                    </span>
                    <p className="text-xs text-[#6a6a74]">
                      {tb.raincoatDesc}
                    </p>
                  </div>
                  <span className="text-xs font-bold text-[#0F884E] bg-[#12a05c]/10 px-2.5 py-1 rounded-full">
                    {tb.free}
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
                      {tb.phoneHolder(Math.max(1, totalBikes))}
                    </span>
                    <p className="text-xs text-[#6a6a74]">
                      {tb.phoneHolderDesc}
                    </p>
                  </div>
                  <span className="text-xs font-bold text-[#0F884E] bg-[#12a05c]/10 px-2.5 py-1 rounded-full">
                    {tb.free}
                  </span>
                </label>
              </div>
            </div>
          </div>

          {/* Right Sticky Pricing Sidebar */}
          <aside className="lg:sticky lg:top-24 space-y-4">
            <div className="bg-white p-6 rounded-3xl border border-[#ebebef] shadow-lg shadow-black/[0.04] space-y-5">
              <h3 className="text-lg font-bold text-[#141419] border-b border-[#ebebef] pb-4">
                {tb.summary}
              </h3>

              {/* Itinerary Summary */}
              <div className="p-3.5 bg-[#fafafa] rounded-2xl border border-[#ebebef] space-y-2 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-[#8a8a94] shrink-0">{tb.pickupLabel}</span>
                  <span className="font-bold text-[#141419] text-right">
                    {localized(branches.find((b) => b.branch_id === pickupBranchId), 'branch_name', lang) || tb.notChosen}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#8a8a94] shrink-0">{tb.returnLabel}</span>
                  <span className="font-bold text-[#141419] text-right">
                    {localized(branches.find((b) => b.branch_id === returnBranchId), 'branch_name', lang) || tb.notChosen}
                  </span>
                </div>
                <div className="flex justify-between gap-2 pt-2 border-t border-[#ebebef]">
                  <span className="text-[#8a8a94] shrink-0">{tb.schedule}</span>
                  <span className="font-semibold text-[#141419] text-right">
                    {hasValidSchedule
                      ? `${formatFullDateTime(pickupAt)} → ${formatFullDateTime(returnAt)}`
                      : tb.noSchedule}
                  </span>
                </div>
              </div>

              {/* Price Breakdown */}
              {hasValidSchedule && totalBikes > 0 ? (
                <div className="space-y-3 text-sm">
                  <div className="flex justify-between text-[#6a6a74]">
                    <span>{tb.duration}</span>
                    <span className="font-bold text-[#141419]">
                      {tb.durationValue(rentalDays, diffHours.toFixed(0))}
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
                      {tb.promo}
                    </label>
                    <input
                      type="text"
                      value={voucherCode}
                      onChange={(e) => {
                        setTypedCode(e.target.value);
                      }}
                      placeholder={tb.promoPlaceholder}
                      className="w-full p-2.5 rounded-xl border border-[#ced4da] text-xs font-bold uppercase bg-[#fafafa] focus:bg-white focus:outline-none focus:border-[#ffc709]"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {promotions.map((promo) => (
                        <button
                          key={promo.promotion_id}
                          type="button"
                          onClick={() => setTypedCode(promo.code)}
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
                        <Highlight>{voucherStatus}</Highlight>
                      </p>
                    )}
                  </div>

                  {discountAmount > 0 && (
                    <div className="flex justify-between text-[#0F884E] font-bold">
                      <span>{tb.discount}</span>
                      <span>-{discountAmount.toLocaleString('vi-VN')}đ</span>
                    </div>
                  )}

                  <div className="pt-3 border-t border-[#ebebef] flex justify-between font-bold text-base text-[#141419]">
                    <span>{tb.total}</span>
                    <span>{netAmount.toLocaleString('vi-VN')}đ</span>
                  </div>

                  {/* Deposit Callout */}
                  <div className="p-4 bg-[#ffc709]/15 border border-[#ffc709] rounded-2xl space-y-1.5">
                    <div className="flex justify-between text-[#141419] font-bold">
                      <span>{tb.depositLabel(pubLabels.rate)}</span>
                      <span className="text-[#141419] font-extrabold">
                        {depositAmount === null ? '…' : `${depositAmount.toLocaleString('vi-VN')}đ`}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#6a6a74] leading-relaxed flex items-start gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-[#ff8800] shrink-0 mt-0.5" />
                      <span>
                        <Highlight>{tb.depositNotePre(pubLabels.mins)}</Highlight>
                        <strong className="text-[#141419]">
                          {remainingAmount === null ? '…' : `${remainingAmount.toLocaleString('vi-VN')}đ`}
                        </strong>
                        {tb.depositNotePost}
                      </span>
                    </p>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-[#fafafa] border border-dashed border-[#ced4da] text-xs text-[#6a6a74] text-center leading-relaxed">
                  <Highlight>{tb.summaryEmpty(pubLabels.rate)}</Highlight>
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting || !hasValidSchedule || totalBikes === 0 || !pickupBranchId || !returnBranchId || (profileLoaded && !kycReady)}
                className="w-full py-4 bg-[#ffc709] hover:bg-[#f2ac00] disabled:bg-zinc-200 disabled:text-zinc-500 text-[#141419] font-bold text-sm uppercase tracking-wide rounded-2xl shadow-sm transition inline-flex items-center justify-center gap-2"
              >
                <span>{isSubmitting ? tb.submitting : tb.submit(pubLabels.rate)}</span>
                {!isSubmitting && <ArrowRight className="w-4 h-4" />}
              </button>

              <p className="text-[11px] text-[#8a8a94] flex items-center justify-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#12a05c]" />
                {tb.flexCancel}
              </p>
            </div>
          </aside>
        </form>
      </main>

      {soldOut && (
        <SoldOutDialog
          result={soldOut.result}
          onClose={() => setSoldOut(null)}
          onPickBranch={(id) => {
            if (returnBranchId === pickupBranchId) setReturnBranchId(id);
            setPickupBranchId(id);
            setSoldOut(null);
          }}
          onPickModel={(id) => {
            // shortcut: backend 409 không trả model_id; tìm dòng hết xe theo tên trong message, mặc định dòng đầu.
            const target =
              resolvedLines.find((l) => soldOut.message.includes(l.model.model_name)) ?? resolvedLines[0];
            if (target) {
              setSelectedLines((prev) =>
                prev.some((l) => l.modelId === id)
                  ? prev.filter((l) => l.modelId !== target.modelId)
                  : prev.map((l) => (l.modelId === target.modelId ? { ...l, modelId: id } : l)),
              );
            }
            setSoldOut(null);
          }}
        />
      )}

      <Footer />
    </div>
  );
}

export default function BookingPage() {
  const { t } = useLanguage();
  return (
    <Suspense fallback={<div className="p-12 text-center text-[#8a8a94]">{t.account.booking.loadingForm}</div>}>
      <BookingContent />
    </Suspense>
  );
}
