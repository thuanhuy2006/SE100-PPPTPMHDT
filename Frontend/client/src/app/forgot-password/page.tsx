'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { useToast } from '@/components/ToastProvider';
import { useLanguage } from '@/i18n/LanguageContext';
import { forgotPasswordApi, resetPasswordApi } from '@/services/api';

const inputClass =
  'w-full text-sm px-3.5 py-2.5 rounded-xl border border-[#ced4da] bg-[#fafafa] focus:bg-white focus:outline-none focus:border-[#ffc709] focus:ring-2 focus:ring-[#ffc709]/30 transition';

export default function ForgotPasswordPage() {
  const { t } = useLanguage();
  const f = t.public.forgotPassword;
  const router = useRouter();
  const toast = useToast();

  const [email, setEmail] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const run = async (action: () => Promise<void>) => {
    setError('');
    try {
      setIsSubmitting(true);
      await action();
    } catch (err: any) {
      const msg = err?.message || f.errFallback;
      setError(msg);
      toast.error(f.errTitle, msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const sendOtp = () =>
    run(async () => {
      await forgotPasswordApi(email.trim());
      setOtpSent(true);
      setCooldown(60);
    });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim().includes('@')) return setError(f.errEmail);
    if (!otpSent) return void sendOtp();
    if (!/^\d{6}$/.test(otpCode)) return setError(f.errOtp);
    if (newPassword.length < 6) return setError(f.errPassword);
    if (newPassword !== confirmPassword) return setError(f.errConfirm);

    void run(async () => {
      await resetPasswordApi({ email: email.trim(), otpCode, newPassword });
      toast.success(f.successTitle, f.successDesc);
      router.push('/login');
    });
  };

  return (
    <div className="min-h-screen bg-[#fafafa] text-[#141419] flex flex-col">
      <Navbar />

      <main className="flex-1 w-full max-w-[480px] mx-auto px-4 py-12 md:py-16 flex items-center">
        <div className="w-full bg-white rounded-3xl shadow-[0_20px_50px_rgba(0,0,0,0.08)] border border-[#ebebef] p-8 sm:p-10">
          <div className="mb-6 space-y-1.5">
            <span className="text-xs font-bold uppercase tracking-wider text-[#ff8800]">{f.kicker}</span>
            <h1 className="text-2xl sm:text-3xl font-bold">{f.title}</h1>
            <p className="text-sm text-[#6a6a74]">{otpSent ? f.otpSentDesc(email.trim()) : f.desc}</p>
          </div>

          {error && (
            <div className="mb-4 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="email" className="block text-xs font-bold mb-1.5">
                {f.email}
              </label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={f.emailPlaceholder}
                className={inputClass}
                disabled={otpSent}
                required
              />
            </div>

            {otpSent && (
              <>
                <div>
                  <label htmlFor="otpCode" className="block text-xs font-bold mb-1.5">
                    {f.otpLabel}
                  </label>
                  <input
                    id="otpCode"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder={f.otpPlaceholder}
                    className={`${inputClass} tracking-[0.5em] font-bold text-center`}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="newPassword" className="block text-xs font-bold mb-1.5">
                    {f.newPassword}
                  </label>
                  <input
                    id="newPassword"
                    type="password"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder={f.newPasswordPlaceholder}
                    className={inputClass}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="confirmPassword" className="block text-xs font-bold mb-1.5">
                    {f.confirmPassword}
                  </label>
                  <input
                    id="confirmPassword"
                    type="password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className={inputClass}
                    required
                  />
                </div>
                <div className="flex justify-between text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => {
                      setOtpSent(false);
                      setOtpCode('');
                    }}
                    className="text-[#6a6a74] hover:underline"
                  >
                    {f.changeEmail}
                  </button>
                  <button
                    type="button"
                    onClick={sendOtp}
                    disabled={cooldown > 0 || isSubmitting}
                    className="text-[#ff8800] hover:underline disabled:text-[#6a6a74] disabled:no-underline"
                  >
                    {cooldown > 0 ? f.resendIn(cooldown) : f.resend}
                  </button>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3.5 bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419] font-bold text-sm rounded-xl shadow-sm transition disabled:opacity-50 inline-flex items-center justify-center gap-2"
            >
              <span>
                {otpSent
                  ? isSubmitting ? f.submitting : f.submit
                  : isSubmitting ? f.sendingOtp : f.sendOtp}
              </span>
              {!isSubmitting && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>

          <div className="mt-6 text-center text-sm">
            <Link href="/login" className="font-bold border-b-2 border-[#ffc709] pb-0.5 hover:text-[#f2ac00]">
              {f.backToLogin}
            </Link>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
