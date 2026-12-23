'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, XCircle } from 'lucide-react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { verifyVnPayReturn } from '@/services/api';
import { useLanguage } from '@/i18n/LanguageContext';

// Set by the payment page right before redirecting to VNPAY
const VNPAY_AGREEMENT_KEY = 'vnpay_agreement_id';

export default function VnPayReturnPage() {
  const { t } = useLanguage();
  const tv = t.account.vnpayReturn;
  const [result, setResult] = useState<{ success: boolean; message: string } | null>(null);
  const [agreementId, setAgreementId] = useState<string | null>(null);
  const called = useRef(false);

  useEffect(() => {
    if (called.current) return; // StrictMode double-run guard: verify once
    called.current = true;
    setAgreementId(sessionStorage.getItem(VNPAY_AGREEMENT_KEY));
    verifyVnPayReturn(window.location.search)
      .then(setResult)
      .catch((err: Error) =>
        setResult({ success: false, message: err.message || tv.verifyFailed }),
      );
  }, []);

  const target = agreementId ? `/my-rentals/${agreementId}` : '/my-rentals';

  useEffect(() => {
    if (!result?.success) return;
    sessionStorage.removeItem(VNPAY_AGREEMENT_KEY);
    const t = setTimeout(() => {
      window.location.href = target;
    }, 3000);
    return () => clearTimeout(t);
  }, [result, target]);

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
              <p className="text-sm text-[#6a6a74]">{result.message}</p>
              <Link
                href={target}
                className="inline-flex items-center justify-center h-11 px-6 rounded-xl bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419] font-bold text-sm transition"
              >
                {result.success ? tv.viewRental : agreementId ? tv.backToRental : tv.myRentals}
              </Link>
              {!result.success && agreementId && (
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
