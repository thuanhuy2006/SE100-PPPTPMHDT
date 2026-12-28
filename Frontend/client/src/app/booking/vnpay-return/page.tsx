'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, XCircle } from 'lucide-react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import type { TransactionType, VnPayCallbackResult } from '@shared/types';
import { verifyVnPayReturn } from '@/services/api';
import { useLanguage } from '@/i18n/LanguageContext';

// Set by the payment page right before redirecting to VNPAY
const VNPAY_AGREEMENT_KEY = 'vnpay_agreement_id';
const DEBTS_URL = '/profile/kyc#debts';

/** Backend ghi loại giao dịch vào vnp_OrderInfo (`Payment_<loại>_<mã>`) và VNPAY trả lại nguyên văn. */
const paymentTypeOf = (search: string) =>
  new URLSearchParams(search).get('vnp_OrderInfo')?.match(/^Payment_([A-Z_]+)_/)?.[1] as TransactionType | undefined;

export default function VnPayReturnPage() {
  const { t } = useLanguage();
  const tv = t.account.vnpayReturn;
  const [result, setResult] = useState<VnPayCallbackResult | null>(null);
  const [paymentType, setPaymentType] = useState<TransactionType>();
  const [agreementId, setAgreementId] = useState<string | null>(null);
  const called = useRef(false);

  useEffect(() => {
    if (called.current) return; // StrictMode double-run guard: verify once
    called.current = true;
    const type = paymentTypeOf(window.location.search);
    setPaymentType(type);
    // Trả nợ thì bỏ qua mã đơn còn lưu từ lần trả tiền đơn trước đó.
    if (type !== 'DEBT_PAYMENT') setAgreementId(sessionStorage.getItem(VNPAY_AGREEMENT_KEY));
    verifyVnPayReturn(window.location.search)
      .then(setResult)
      .catch((err: Error) =>
        setResult({ success: false, message: err.message || tv.verifyFailed }),
      );
  }, []);

  const isDebt = paymentType === 'DEBT_PAYMENT';
  const target = isDebt ? DEBTS_URL : agreementId ? `/my-rentals/${agreementId}` : '/my-rentals';

  useEffect(() => {
    if (!result?.success) return;
    if (!isDebt) sessionStorage.removeItem(VNPAY_AGREEMENT_KEY);
    const t = setTimeout(() => {
      window.location.href = target;
    }, 3000);
    return () => clearTimeout(t);
  }, [result, target, isDebt]);

  return (
    <div className="min-h-screen bg-[#fafafa] text-[#141419] flex flex-col">
      <Navbar />
      <main className="flex-1 max-w-[540px] w-full mx-auto py-16 px-4 flex items-center">
        <div className="w-full bg-white border border-[#ebebef] rounded-3xl p-8 text-center space-y-4 shadow-sm">
          {!result ? (
            <p className="text-sm text-[#6a6a74]">{tv.verifying}</p>
          ) : (
            <>
              <span
                className={`w-12 h-12 rounded-full text-white flex items-center justify-center mx-auto ${
                  result.success ? 'bg-[#12a05c]' : 'bg-rose-600'
                }`}
              >
                {result.success ? <CheckCircle2 className="w-6 h-6" /> : <XCircle className="w-6 h-6" />}
              </span>
              <h1 className="text-xl font-bold">
                {result.success ? tv.success : tv.failure}
              </h1>
              <p className="text-sm text-[#6a6a74]">
                {result.success && !result.refund_required
                  ? isDebt
                    ? tv.successDebt
                    : tv.successRental
                  : result.message}
              </p>
              <Link
                href={target}
                className="inline-flex items-center justify-center h-11 px-6 rounded-xl bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419] font-bold text-sm transition"
              >
                {isDebt
                  ? result.success
                    ? tv.viewDebts
                    : tv.backToDebts
                  : result.success
                    ? tv.viewRental
                    : agreementId
                      ? tv.backToRental
                      : tv.myRentals}
              </Link>
              {!result.success && agreementId && paymentType !== 'RENTAL_PAYMENT' && (
                <div>
                  <Link
                    href={`/booking/${agreementId}/payment`}
                    className="text-xs font-bold text-[#6a6a74] hover:text-[#141419]"
                  >
                    {tv.retry}
                  </Link>
                </div>
              )}
            </>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}
