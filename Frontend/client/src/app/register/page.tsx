'use client';

import { useEffect, useState, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import Highlight from '@/components/Highlight';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import BrandLogo from '@/components/BrandLogo';
import { useAuth } from '@/context/auth-context';
import { useToast } from '@/components/ToastProvider';
import { useLanguage } from '@/i18n/LanguageContext';
import { formatPublicSettingsLabels, usePublicSettings } from '@/lib/use-public-settings';
import { sendRegisterOtpApi } from '@/services/api';
import { isEmail, isIdNumber, isPersonName, isPhone, normalizePhone, phoneChars } from '@/lib/input-rules';
import { safeRedirectPath } from '@/lib/safe-redirect';

function RegisterForm() {
  const { t } = useLanguage();
  const r = t.public.register;
  const pubLabels = formatPublicSettingsLabels(usePublicSettings());
  const registerPerks = r.perks(pubLabels.mins, pubLabels.rate);
  const router = useRouter();
  const searchParams = useSearchParams();
  // `next` (from api-client 401) or `redirect`; only same-site paths are honoured.
  const target = searchParams.get('next') || searchParams.get('redirect') || '/';
  const redirectUrl = safeRedirectPath(target);

  const { register } = useAuth();
  const toast = useToast();

  const [formData, setFormData] = useState({
    fullName: '',
    phone: '',
    email: '',
    password: '',
    confirmPassword: '',
    idNumber: '',
    address: '',
  });

  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const sendOtp = async () => {
    setError('');
    try {
      setIsSubmitting(true);
      await sendRegisterOtpApi(formData.email.trim());
      setOtpSent(true);
      setCooldown(60);
      toast.success(r.otpSentTitle, r.otpSentDesc(formData.email.trim()));
    } catch (err: any) {
      const msg = err?.message || r.errFallback;
      setError(msg);
      toast.error(r.errTitle, msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name } = e.target;
    let { value } = e.target;
    if (name === 'phone') value = phoneChars(value);
    if (name === 'idNumber') value = value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!formData.fullName.trim()) {
      setError(r.errName);
      return;
    }
    if (!isPersonName(formData.fullName)) {
      setError(r.errNameFormat);
      return;
    }
    if (!isPhone(formData.phone)) {
      setError(r.errPhone);
      return;
    }
    if (!isEmail(formData.email)) {
      setError(r.errEmail);
      return;
    }
    if (formData.idNumber && !isIdNumber(formData.idNumber)) {
      setError(r.errIdNumber);
      return;
    }
    if (!formData.password || formData.password.length < 6) {
      setError(r.errPassword);
      return;
    }
    if (formData.password !== formData.confirmPassword) {
      setError(r.errConfirm);
      return;
    }
    if (!otpSent) {
      await sendOtp();
      return;
    }
    if (!/^\d{6}$/.test(otpCode)) {
      setError(r.errOtp);
      return;
    }

    try {
      setIsSubmitting(true);
      await register({
        fullName: formData.fullName,
        phone: normalizePhone(formData.phone),
        email: formData.email,
        password: formData.password,
        otpCode,
        idNumber: formData.idNumber || undefined,
        address: formData.address || undefined,
      });

      setSuccess(r.success);
      toast.success(r.successTitle, r.successDesc);
      setTimeout(() => {
        router.push(redirectUrl);
      }, 1000);
    } catch (err: any) {
      const msg = err?.message || r.errFallback;
      setError(msg);
      toast.error(r.errTitle, msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const inputClass =
    'w-full text-sm px-3.5 py-2.5 rounded-xl border border-[#ced4da] bg-[#fafafa] focus:bg-white focus:outline-none focus:border-[#ffc709] focus:ring-2 focus:ring-[#ffc709]/30 transition';

  return (
    <div className="min-h-screen bg-[#fafafa] text-[#141419] flex flex-col">
      <Navbar />

      <main className="flex-1 max-w-[1000px] w-full mx-auto px-4 py-12 md:py-14 flex items-center justify-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 bg-white rounded-3xl shadow-[0_20px_50px_rgba(0,0,0,0.08)] border border-[#ebebef] overflow-hidden">
          {/* Left Brand Panel */}
          <div className="lg:col-span-4 relative bg-[#141419] text-white p-8 flex flex-col justify-between overflow-hidden">
            <div
              className="absolute inset-0 bg-cover bg-center opacity-30"
              style={{ backgroundImage: "url('/images/cta-vietnam.jpg')" }}
              aria-hidden="true"
            />
            <div
              className="absolute inset-0 bg-gradient-to-b from-[#141419]/85 via-[#141419]/80 to-[#141419]/95"
              aria-hidden="true"
            />

            <div className="relative z-10 space-y-5">
              <BrandLogo variant="light" />
              <h2 className="text-xl font-bold leading-snug">
                {r.panelTitle}
              </h2>
              <p className="text-xs text-white/75 leading-relaxed">
                {r.panelDesc}
              </p>
              <ul className="space-y-3 pt-2 text-xs text-white/90">
                {registerPerks.map((perk) => (
                  <li key={perk} className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#ffc709] shrink-0 mt-0.5" />
                    <span>{perk}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="relative z-10 mt-8 pt-5 border-t border-white/15 text-xs text-white/70">
              {r.haveAccount}{' '}
              <Link
                href={`/login?redirect=${encodeURIComponent(redirectUrl)}`}
                className="text-[#ffc709] font-bold hover:underline"
              >
                {r.loginNow}
              </Link>
            </div>
          </div>

          {/* Right Form */}
          <div className="lg:col-span-8 p-7 sm:p-10">
            <div className="mb-6 space-y-1">
              <span className="text-xs font-bold uppercase tracking-wider text-[#ff8800]">
                {r.kicker}
              </span>
              <h1 className="text-2xl sm:text-3xl font-bold text-[#141419]">
                {r.title}
              </h1>
              <p className="text-sm text-[#6a6a74]">
                {r.desc}
              </p>
            </div>

            {error && (
              <div className="mb-4 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {error}
              </div>
            )}

            {success && (
              <div className="mb-4 p-3.5 rounded-xl bg-[#12a05c]/10 border border-[#12a05c]/30 text-[#0F884E] text-xs font-bold">
                {success}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <fieldset disabled={otpSent} className="space-y-4 disabled:opacity-60">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#141419] mb-1.5">
                    {r.fullName} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    name="fullName"
                    maxLength={150}
                    value={formData.fullName}
                    onChange={handleChange}
                    placeholder={r.fullNamePlaceholder}
                    className={inputClass}
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#141419] mb-1.5">
                    {r.phone} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="tel"
                    name="phone"
                    value={formData.phone}
                    onChange={handleChange}
                    placeholder={r.phonePlaceholder}
                    className={inputClass}
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#141419] mb-1.5">
                    {r.email} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="email"
                    name="email"
                    maxLength={150}
                    value={formData.email}
                    onChange={handleChange}
                    placeholder={r.emailPlaceholder}
                    className={inputClass}
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#141419] mb-1.5">
                    {r.idNumber}
                  </label>
                  <input
                    type="text"
                    name="idNumber"
                    maxLength={12}
                    value={formData.idNumber}
                    onChange={handleChange}
                    placeholder={r.idNumberPlaceholder}
                    className={inputClass}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#141419] mb-1.5">
                  {r.password} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="password"
                  name="password"
                  value={formData.password}
                  onChange={handleChange}
                  placeholder={r.passwordPlaceholder}
                  className={inputClass}
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#141419] mb-1.5">
                  {r.confirmPassword} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="password"
                  name="confirmPassword"
                  value={formData.confirmPassword}
                  onChange={handleChange}
                  placeholder={r.confirmPasswordPlaceholder}
                  className={inputClass}
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#141419] mb-1.5">
                  {r.address}
                </label>
                <input
                  type="text"
                  name="address"
                  value={formData.address}
                  onChange={handleChange}
                  placeholder={r.addressPlaceholder}
                  className={inputClass}
                />
              </div>
              </fieldset>

              {otpSent && (
                <div className="p-4 rounded-xl bg-[#ffc709]/10 border border-[#ffc709]/40 space-y-3">
                  <p className="text-xs text-[#141419]">
                    <Highlight>{r.otpSentDesc(formData.email.trim())}</Highlight>
                  </p>
                  <label htmlFor="otpCode" className="block text-xs font-bold text-[#141419]">
                    {r.otpLabel} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="otpCode"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder={r.otpPlaceholder}
                    className={`${inputClass} tracking-[0.5em] font-bold text-center`}
                    required
                  />
                  <div className="flex justify-between text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => {
                        setOtpSent(false);
                        setOtpCode('');
                      }}
                      className="text-[#6a6a74] hover:underline"
                    >
                      {r.editInfo}
                    </button>
                    <button
                      type="button"
                      onClick={sendOtp}
                      disabled={cooldown > 0 || isSubmitting}
                      className="text-[#ff8800] hover:underline disabled:text-[#6a6a74] disabled:no-underline"
                    >
                      {cooldown > 0 ? r.resendIn(cooldown) : r.resend}
                    </button>
                  </div>
                </div>
              )}

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-3.5 bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419] font-bold text-sm rounded-xl shadow-sm transition disabled:opacity-50 inline-flex items-center justify-center gap-2"
                >
                  <span>
                    {otpSent
                      ? isSubmitting ? r.submitting : r.submit
                      : isSubmitting ? r.sendingOtp : r.sendOtp}
                  </span>
                  {!isSubmitting && <ArrowRight className="w-4 h-4" />}
                </button>
              </div>
            </form>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}

export default function RegisterPage() {
  const { t } = useLanguage();
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#fafafa] flex items-center justify-center text-[#6a6a74]">
          {t.public.register.loading}
        </div>
      }
    >
      <RegisterForm />
    </Suspense>
  );
}
