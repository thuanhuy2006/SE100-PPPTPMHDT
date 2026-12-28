'use client';

import { useState, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, CheckCircle2, Lock, Mail } from 'lucide-react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import BrandLogo from '@/components/BrandLogo';
import { useAuth } from '@/context/auth-context';
import { useToast } from '@/components/ToastProvider';
import { useLanguage } from '@/i18n/LanguageContext';
import { safeRedirectPath } from '@/lib/safe-redirect';

function LoginForm() {
  const { t } = useLanguage();
  const l = t.public.login;
  const router = useRouter();
  const searchParams = useSearchParams();
  // `next` (from api-client 401) or `redirect`; only same-site paths are honoured.
  const target = searchParams.get('next') || searchParams.get('redirect') || '/';
  const redirectUrl = safeRedirectPath(target);

  const { login, isAuthenticated, user } = useAuth();
  const toast = useToast();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!identifier.trim() || !password) {
      setError(l.errRequired);
      return;
    }

    try {
      setIsSubmitting(true);
      await login(identifier, password);
      toast.success(l.successTitle, l.successDesc);
      router.push(redirectUrl);
    } catch (err: any) {
      const msg = err?.message || l.errFallback;
      setError(msg);
      toast.error(l.errTitle, msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#fafafa] text-[#141419] flex flex-col">
      <Navbar />

      <main className="flex-1 max-w-[960px] w-full mx-auto px-4 py-12 md:py-16 flex flex-col items-center justify-center">
        {isAuthenticated && user && (
          <div className="w-full mb-6 p-4 rounded-2xl bg-[#12a05c]/10 border border-[#12a05c]/30 text-[#0F884E] text-sm flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-bold">{l.signedInAs(user.fullName)}</p>
              <p className="text-xs opacity-80">{user.phone || user.email}</p>
            </div>
            <button
              type="button"
              onClick={() => router.push(redirectUrl)}
              className="inline-flex items-center gap-1.5 text-xs bg-[#12a05c] hover:bg-[#0F884E] text-white font-bold px-4 py-2 rounded-xl transition"
            >
              {l.continue}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="w-full grid grid-cols-1 md:grid-cols-12 bg-white rounded-3xl shadow-[0_20px_50px_rgba(0,0,0,0.08)] border border-[#ebebef] overflow-hidden">
          {/* Left: Clean Login Form */}
          <div className="md:col-span-7 p-8 sm:p-10 flex flex-col justify-between">
            <div>
              <div className="mb-7 space-y-1.5">
                <span className="inline-block text-xs font-bold uppercase tracking-wider text-[#ff8800]">
                  {l.kicker}
                </span>
                <h1 className="text-2xl sm:text-3xl font-bold text-[#141419] tracking-tight">
                  {l.title}
                </h1>
                <p className="text-sm text-[#6a6a74]">
                  {l.desc}
                </p>
              </div>

              {error && (
                <div className="mb-5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-[#141419] mb-1.5">
                    {l.identifier}
                  </label>
                  <div className="relative">
                    <Mail
                      className="w-4 h-4 text-[#8a8a94] absolute left-3.5 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder={l.identifierPlaceholder}
                      className="w-full text-sm pl-10 pr-4 py-3 rounded-xl border border-[#ced4da] bg-[#fafafa] focus:bg-white focus:outline-none focus:border-[#ffc709] focus:ring-2 focus:ring-[#ffc709]/30 transition"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#141419] mb-1.5">
                    {l.password}
                  </label>
                  <div className="relative">
                    <Lock
                      className="w-4 h-4 text-[#8a8a94] absolute left-3.5 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={l.passwordPlaceholder}
                      className="w-full text-sm pl-10 pr-4 py-3 rounded-xl border border-[#ced4da] bg-[#fafafa] focus:bg-white focus:outline-none focus:border-[#ffc709] focus:ring-2 focus:ring-[#ffc709]/30 transition"
                      required
                    />
                  </div>
                  <div className="mt-2 text-right">
                    <Link href="/forgot-password" className="text-xs font-semibold text-[#ff8800] hover:underline">
                      {l.forgotPassword}
                    </Link>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-3.5 bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419] font-bold text-sm rounded-xl shadow-sm transition disabled:opacity-50 inline-flex items-center justify-center gap-2"
                >
                  <span>{isSubmitting ? l.submitting : l.submit}</span>
                  {!isSubmitting && <ArrowRight className="w-4 h-4" />}
                </button>
              </form>
            </div>

            <div className="mt-8 pt-6 border-t border-[#ebebef] text-center text-sm text-[#6a6a74]">
              {l.noAccount}{' '}
              <Link
                href={`/register?redirect=${encodeURIComponent(redirectUrl)}`}
                className="text-[#141419] font-bold border-b-2 border-[#ffc709] pb-0.5 hover:text-[#f2ac00] transition"
              >
                {l.registerNow}
              </Link>
            </div>
          </div>

          {/* Right: Editorial Brand Benefits Panel */}
          <div className="md:col-span-5 relative bg-[#141419] text-white p-8 sm:p-10 flex flex-col justify-between overflow-hidden">
            <div
              className="absolute inset-0 bg-cover bg-center opacity-30"
              style={{ backgroundImage: "url('/images/hero-vietnam.jpg')" }}
              aria-hidden="true"
            />
            <div
              className="absolute inset-0 bg-gradient-to-b from-[#141419]/85 via-[#141419]/80 to-[#141419]/95"
              aria-hidden="true"
            />

            <div className="relative z-10 space-y-6">
              <BrandLogo variant="light" />
              <div className="space-y-2">
                <h2 className="text-xl font-bold leading-snug">
                  {l.panelTitle}
                </h2>
                <p className="text-xs text-white/75 leading-relaxed">
                  {l.panelDesc}
                </p>
              </div>

              <ul className="space-y-3.5 pt-2">
                {l.perks.map((perk) => (
                  <li key={perk} className="flex items-start gap-2.5 text-xs text-white/90 leading-relaxed">
                    <CheckCircle2 className="w-4 h-4 text-[#ffc709] shrink-0 mt-0.5" />
                    <span>{perk}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="relative z-10 mt-8 pt-5 border-t border-white/15 text-xs text-white/70">
              {l.needHelp}{' '}
              <a href="tel:02633821122" className="text-[#ffc709] font-bold hover:underline">
                0263 382 1122
              </a>
            </div>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}

export default function LoginPage() {
  const { t } = useLanguage();
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#fafafa] flex items-center justify-center text-[#6a6a74]">
          {t.public.login.loading}
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
