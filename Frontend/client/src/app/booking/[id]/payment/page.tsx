'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Lock,
  QrCode,
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { useAuth } from '@/context/auth-context';
import { useToast } from '@/components/ToastProvider';
import { useLanguage } from '@/i18n/LanguageContext';
import { formatFullDateTime, formatMmSs, shortCode, useCountdown } from '@/lib/rental-format';
import { getAgreementDetails, startVnPayPayment } from '@/services/api';
import type { RentalAgreement } from '@shared/types';

type PaymentMethod = 'BANK_QR' | 'VNPAY';
const VNPAY_AGREEMENT_KEY = 'vnpay_agreement_id';

export default function BookingPaymentPage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const { isAuthenticated, isLoading } = useAuth();
  const toast = useToast();
  const { t } = useLanguage();
  const tp = t.account.payment;

  const [agreement, setAgreement] = useState<RentalAgreement | null>(null);
  const [loadError, setLoadError] = useState<string>('');
  const [method, setMethod] = useState<PaymentMethod>('VNPAY');
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [isPaid, setIsPaid] = useState<boolean>(false);
  const [paymentError, setPaymentError] = useState<string>('');

  useEffect(() => {
    getAgreementDetails(params.id)
      .then(setAgreement)
      .catch((err: Error) => setLoadError(err.message || tp.loadFailed));
  }, [params.id]);

  const timeLeft = useCountdown(agreement?.booking_expires_at) ?? 0;
  const formattedTime = formatMmSs(timeLeft);
  const isPending = agreement?.status === 'PENDING_DEPOSIT';
  const isExpired = timeLeft <= 0;
  const canPay = !!agreement && isPending && !isExpired;

  const handleVnPay = async () => {
    if (!agreement) return;
    setIsProcessing(true);
    setPaymentError('');
    try {
      const res = await startVnPayPayment({
        transaction_type: 'DEPOSIT',
        agreement_id: params.id,
        amount: Number(agreement.deposit_amount),
      });
      if (res.paymentUrl) {
        // vnpay-return page reads this back (VNPAY query does not carry the agreement id)
        sessionStorage.setItem(VNPAY_AGREEMENT_KEY, params.id);
        window.location.href = res.paymentUrl;
        return;
      }
      setIsPaid(true); // demo mode: confirmed instantly
      toast.success(tp.depositSuccessTitle, tp.depositSuccessDesc(orderCode));
      setTimeout(() => router.push(`/my-rentals/${params.id}`), 1400);
    } catch (err) {
      const msg = (err instanceof Error && err.message) || tp.initFailed;
      setPaymentError(msg);
      toast.error(tp.depositFailedToast, msg);
    } finally {
      setIsProcessing(false);
    }
  };

  const totalValue = Number(agreement?.total_rental_amount ?? 0);
  const discountValue = Number(agreement?.discount_amount ?? 0);
  const depositValue = Number(agreement?.deposit_amount ?? 0);
  const remainingValue = Number(agreement?.remaining_amount ?? 0);
  const orderCode = shortCode(params.id);
  const modelName = (() => {
    const grouped = new Map<string, number>();
    (agreement?.items ?? []).forEach((it) => {
      const name = it.model?.model_name || tp.defaultModel;
      grouped.set(name, (grouped.get(name) || 0) + 1);
    });
    return (
      Array.from(grouped.entries())
        .map(([name, qty]) => (qty > 1 ? `${name} ×${qty}` : name))
        .join(', ') || tp.defaultModelFull
    );
  })();
  const pickupDisplay = formatFullDateTime(agreement?.expected_pickup_at);
  const returnDisplay = formatFullDateTime(agreement?.expected_return_at);

  if (!isLoading && !isAuthenticated) {
    return (
      <div className="min-h-screen bg-[#fafafa] text-[#141419] flex flex-col">
        <Navbar />
        <main className="flex-1 max-w-[540px] w-full mx-auto py-16 px-4 flex items-center">
          <div className="w-full bg-white border border-[#ebebef] rounded-3xl p-8 text-center space-y-4 shadow-sm">
            <div className="w-12 h-12 rounded-2xl bg-[#ffc709]/20 text-[#141419] flex items-center justify-center mx-auto">
              <Lock className="w-5 h-5" />
            </div>
            <h1 className="text-xl font-bold">{tp.loginTitle}</h1>
            <p className="text-sm text-[#6a6a74]">
              {tp.loginDesc}
            </p>
            <Link
              href={`/login?redirect=${encodeURIComponent(`/booking/${params.id}/payment`)}`}
              className="inline-flex items-center justify-center gap-2 h-11 px-6 rounded-xl bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419] font-bold text-sm transition"
            >
              {tp.loginNow}
              <ArrowRight className="w-4 h-4" />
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

      <main className="flex-1 max-w-[1040px] w-full mx-auto py-10 px-4 space-y-7">
        {/* 3-Step Progress Stepper */}
        <div className="bg-white border border-[#ebebef] rounded-2xl p-4 sm:p-5">
          <ol className="grid grid-cols-3 gap-2 sm:gap-4 text-xs sm:text-sm">
            <li className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-full bg-[#12a05c] text-white flex items-center justify-center shrink-0">
                <Check className="w-4 h-4 stroke-[2.5]" />
              </span>
              <span className="font-bold text-[#141419] truncate">{tp.stepSelect}</span>
            </li>
            <li className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-full bg-[#12a05c] text-white flex items-center justify-center shrink-0">
                <Check className="w-4 h-4 stroke-[2.5]" />
              </span>
              <span className="font-bold text-[#141419] truncate">{tp.stepInfo}</span>
            </li>
            <li className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-full bg-[#ffc709] text-[#141419] font-extrabold flex items-center justify-center shrink-0">
                3
              </span>
              <span className="font-bold text-[#141419] truncate">{tp.stepDeposit}</span>
            </li>
          </ol>
        </div>

        {/* Countdown Strip */}
        {isPending && (
        <div
          className={`rounded-2xl border px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            timeLeft > 300
              ? 'bg-[#ffc709]/15 border-[#ffc709]'
              : timeLeft > 0
                ? 'bg-rose-50 border-rose-300'
                : 'bg-zinc-100 border-[#ced4da]'
          }`}
        >
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-[#141419] text-[#ffc709] flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5" />
            </span>
            <div>
              <p className="text-sm font-bold text-[#141419]">
                {timeLeft > 0 ? tp.holding : tp.holdExpired}
              </p>
              <p className="text-xs text-[#6a6a74]">
                {timeLeft > 0
                  ? tp.holdingDesc
                  : tp.holdExpiredDesc}
              </p>
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold font-mono tracking-tight text-[#141419] shrink-0">
            {formattedTime}
          </div>
        </div>
        )}

        {/* Main 2-Column Payment Area */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
          {/* Left: Payment Methods */}
          <div className="lg:col-span-7 bg-white border border-[#ebebef] rounded-3xl p-6 sm:p-8 shadow-sm space-y-6">
            <div className="space-y-1">
              <span className="text-xs font-bold uppercase tracking-wider text-[#ff8800]">
                {tp.onlineDeposit}
              </span>
              <h1 className="text-2xl font-bold text-[#141419]">{tp.chooseMethod}</h1>
            </div>

            {loadError ? (
              <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-semibold">
                {loadError}
              </div>
            ) : agreement && !isPending && !isPaid ? (
              <div className="p-6 rounded-2xl bg-[#fafafa] border border-[#ebebef] space-y-3 text-sm">
                <p className="font-bold text-[#141419]">
                  {tp.notPending(t.common.agreementStatus[agreement.status] ?? agreement.status)}
                </p>
                <Link
                  href={`/my-rentals/${params.id}`}
                  className="inline-flex items-center gap-2 font-bold text-[#141419] underline hover:text-[#ff8800]"
                >
                  {tp.viewDetail}
                </Link>
              </div>
            ) : isPaid ? (
              <div className="p-8 bg-[#12a05c]/10 border border-[#12a05c]/30 rounded-2xl text-center space-y-3">
                <span className="w-12 h-12 rounded-full bg-[#12a05c] text-white flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6" />
                </span>
                <h2 className="text-lg font-bold text-[#0F884E]">{tp.paidTitle}</h2>
                <p className="text-sm text-[#141419]/80">
                  {tp.paidPre}<strong>{orderCode}</strong>{tp.paidPost}
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setMethod('BANK_QR')}
                    className={`p-4 rounded-2xl border-2 text-left transition flex items-start gap-3 ${
                      method === 'BANK_QR'
                        ? 'border-[#ffc709] bg-[#ffc709]/10'
                        : 'border-[#ebebef] hover:border-[#ced4da]'
                    }`}
                  >
                    <QrCode className="w-5 h-5 text-[#141419] shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-bold text-[#141419]">{tp.bankQr}</p>
                      <p className="text-xs text-[#6a6a74] mt-0.5">{tp.staffConfirms}</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMethod('VNPAY')}
                    className={`p-4 rounded-2xl border-2 text-left transition flex items-start gap-3 ${
                      method === 'VNPAY'
                        ? 'border-[#ffc709] bg-[#ffc709]/10'
                        : 'border-[#ebebef] hover:border-[#ced4da]'
                    }`}
                  >
                    <CreditCard className="w-5 h-5 text-[#141419] shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-bold text-[#141419]">{tp.vnpayGate}</p>
                      <p className="text-xs text-[#6a6a74] mt-0.5">{tp.cards}</p>
                    </div>
                  </button>
                </div>

                {method === 'BANK_QR' ? (
                  <div className="p-5 rounded-2xl bg-[#fafafa] border border-[#ebebef] space-y-3 text-sm">
                    <div className="flex items-center gap-2 font-bold text-[#141419]">
                      <Building2 className="w-4 h-4 text-[#ff8800]" />
                      {tp.quickTransfer}
                    </div>
                    <dl className="space-y-2 text-xs sm:text-sm">
                      <div className="flex justify-between gap-2">
                        <dt className="text-[#6a6a74]">{tp.bank}</dt>
                        <dd className="font-bold text-[#141419]">Vietcombank</dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-[#6a6a74]">{tp.accountNo}</dt>
                        <dd className="font-mono font-bold text-[#141419]">1028 6688 9999</dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-[#6a6a74]">{tp.accountName}</dt>
                        <dd className="font-bold text-[#141419]">CONG TY MOTORENTAL VN</dd>
                      </div>
                      <div className="flex justify-between gap-2 pt-2 border-t border-[#ebebef]">
                        <dt className="text-[#6a6a74]">{tp.transferContent}</dt>
                        <dd className="font-mono font-bold text-[#ff8800]">
                          MOTORENTAL {orderCode.replace('#', '')}
                        </dd>
                      </div>
                    </dl>
                    <p className="text-xs text-[#6a6a74] leading-relaxed">
                      {tp.transferNote}
                    </p>
                  </div>
                ) : (
                  <div className="p-5 rounded-2xl bg-[#fafafa] border border-[#ebebef] text-sm text-[#6a6a74] leading-relaxed">
                    {tp.vnpayNote}
                  </div>
                )}

                {paymentError && (
                  <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                    {paymentError}
                  </div>
                )}

                {isExpired && isPending && (
                  <div className="p-3.5 rounded-xl bg-zinc-100 border border-[#ced4da] text-xs font-semibold text-[#141419]">
                    {tp.expiredNotice}
                  </div>
                )}

                {method === 'VNPAY' ? (
                  <button
                    type="button"
                    onClick={handleVnPay}
                    disabled={isProcessing || !canPay}
                    className="w-full h-13 py-3.5 rounded-xl bg-[#ffc709] hover:bg-[#f2ac00] disabled:bg-zinc-200 disabled:text-zinc-500 text-[#141419] font-bold text-sm uppercase tracking-wide shadow-sm transition inline-flex items-center justify-center gap-2"
                  >
                    <span>{isProcessing ? tp.initiating : tp.payNow}</span>
                    {!isProcessing && <ArrowRight className="w-4 h-4" />}
                  </button>
                ) : (
                  <Link
                    href="/my-rentals"
                    className="w-full py-3.5 rounded-xl bg-[#141419] text-[#ffc709] font-bold text-sm uppercase tracking-wide shadow-sm transition inline-flex items-center justify-center gap-2"
                  >
                    {tp.transferred}
                  </Link>
                )}
              </>
            )}
          </div>

          {/* Right: Order Summary */}
          <aside className="lg:col-span-5 bg-white border border-[#ebebef] rounded-3xl p-6 shadow-sm space-y-5">
            <div className="flex items-center justify-between pb-4 border-b border-[#ebebef]">
              <h2 className="text-base font-bold text-[#141419]">{tp.summary}</h2>
              <span className="text-xs font-mono font-bold bg-[#fafafa] border border-[#ebebef] px-2.5 py-1 rounded-lg text-[#141419]">
                {orderCode}
              </span>
            </div>

            <dl className="space-y-3 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-[#6a6a74]">{tp.model}</dt>
                <dd className="font-bold text-[#141419] text-right">{modelName}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-[#6a6a74]">{tp.pickup}</dt>
                <dd className="font-semibold text-[#141419] text-right">{pickupDisplay}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-[#6a6a74]">{tp.return}</dt>
                <dd className="font-semibold text-[#141419] text-right">{returnDisplay}</dd>
              </div>
            </dl>

            <div className="pt-4 border-t border-[#ebebef] space-y-2.5 text-sm">
              <div className="flex justify-between text-[#6a6a74]">
                <span>{tp.listed}</span>
                <span className="font-semibold text-[#141419]">
                  {totalValue.toLocaleString('vi-VN')}đ
                </span>
              </div>
              {discountValue > 0 && (
                <div className="flex justify-between text-[#0F884E] font-bold">
                  <span>{tp.discount}</span>
                  <span>-{discountValue.toLocaleString('vi-VN')}đ</span>
                </div>
              )}
              <div className="flex justify-between text-[#6a6a74]">
                <span>{tp.payAtPickup}</span>
                <span className="font-semibold text-[#141419]">
                  {remainingValue.toLocaleString('vi-VN')}đ
                </span>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#141419] text-white flex items-center justify-between gap-3">
              <div>
                <p className="text-xs text-white/70">{tp.depositNow}</p>
                <p className="text-[11px] text-[#ffc709] font-semibold">{tp.holdAtStation}</p>
              </div>
              <span className="text-2xl font-bold text-[#ffc709]">
                {depositValue.toLocaleString('vi-VN')}đ
              </span>
            </div>

            <div className="text-center pt-1">
              <Link
                href="/my-rentals"
                className="text-xs font-bold text-[#6a6a74] hover:text-[#141419] transition"
              >
                {tp.backToRentals}
              </Link>
            </div>
          </aside>
        </div>
      </main>

      <Footer />
    </div>
  );
}
