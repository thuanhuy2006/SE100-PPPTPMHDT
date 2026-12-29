'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AlertTriangle, LogOut, Menu, User as UserIcon, X } from 'lucide-react';
import BrandLogo from '@/components/BrandLogo';
import { useAuth } from '@/context/auth-context';
import { useUnpaidDebts } from '@/context/debts-context';
import { useLanguage } from '@/i18n/LanguageContext';
import { formatMoney } from '@/lib/rental-format';

const NAV_LINKS = [
  { href: '/', key: 'home' },
  { href: '/vehicles', key: 'rent' },
  { href: '/blog', key: 'blog' },
  { href: '/my-rentals', key: 'myRentals' },
] as const;

function LangToggle({ dark, className = '' }: { dark: boolean; className?: string }) {
  const { lang, setLang, t } = useLanguage();
  return (
    <div
      role="group"
      aria-label={t.public.navbar.language}
      className={`items-center rounded-lg border overflow-hidden text-xs font-bold ${
        dark ? 'border-white/25' : 'border-[#ced4da]'
      } ${className}`}
    >
      {(['vi', 'en'] as const).map((l) => (
        <button
          key={l}
          type="button"
          onClick={() => setLang(l)}
          aria-pressed={lang === l}
          className={`px-2.5 py-1.5 transition ${
            lang === l
              ? 'bg-[#ffc709] text-[#141419]'
              : dark
                ? 'text-white/80 hover:text-[#ffc709]'
                : 'text-[#6a6a74] hover:text-[#141419]'
          }`}
        >
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

export default function Navbar({ transparent = false }: { transparent?: boolean }) {
  const { user, isAuthenticated, logout } = useAuth();
  const { t } = useLanguage();
  const n = t.public.navbar;
  const unpaidDebts = useUnpaidDebts();
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 36);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const handleLogout = () => {
    logout();
    setMobileOpen(false);
    router.push('/');
  };

  const isActive = (href: string) => {
    if (href === '/') return pathname === '/';
    return pathname?.startsWith(href);
  };

  // Match motogo.vn: homepage starts transparent over hero and turns solid #000 on scroll;
  // inner pages stay crisp white with #ced4da bottom border.
  const isDarkSurface = transparent;
  const headerClass = transparent
    ? scrolled
      ? 'fixed top-0 left-0 right-0 z-50 bg-black/95 backdrop-blur-md text-white shadow-lg transition-colors duration-200'
      : 'fixed top-0 left-0 right-0 z-50 bg-transparent text-white transition-colors duration-200'
    : 'sticky top-0 z-50 bg-white/95 backdrop-blur-md text-[#141419] border-b border-[#ced4da]';

  return (
    <header className={headerClass}>
      <div className="max-w-[1200px] mx-auto px-4 h-[72px] flex items-center justify-between gap-6">
        {/* Custom MotoRental Logo */}
        <Link href="/" className="flex items-center shrink-0 hover:opacity-90 transition">
          <BrandLogo variant={isDarkSurface ? 'light' : 'dark'} />
        </Link>

        {/* Desktop Nav */}
        <nav aria-label={n.mainNav} className="hidden md:flex items-center gap-7">
          {NAV_LINKS.map((item) => {
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`text-[15px] font-semibold transition relative py-1 ${
                  active
                    ? isDarkSurface
                      ? 'text-[#ffc709]'
                      : 'text-[#141419] after:absolute after:left-0 after:right-0 after:-bottom-0.5 after:h-[2.5px] after:bg-[#ffc709] after:rounded-full'
                    : isDarkSurface
                      ? 'text-white/90 hover:text-[#ffc709]'
                      : 'text-[#141419]/80 hover:text-[#ffc709]'
                }`}
              >
                {n[item.key]}
              </Link>
            );
          })}
        </nav>

        {/* Right Actions */}
        <div className="flex items-center gap-3">
          <LangToggle dark={isDarkSurface} className="hidden md:flex" />
          {isAuthenticated && user ? (
            <div className="hidden sm:flex items-center gap-2">
              <Link
                href="/profile/kyc"
                className={`flex items-center gap-2.5 px-3 py-1.5 rounded-lg border transition ${
                  isDarkSurface
                    ? 'bg-white/10 border-white/20 hover:bg-white/15 text-white'
                    : 'bg-[#fafafa] border-[#ebebef] hover:border-[#ffc709] text-[#141419]'
                }`}
                title={n.profileTitle}
              >
                <div className="w-7 h-7 rounded-full bg-[#ffc709] text-[#141419] flex items-center justify-center text-xs font-extrabold">
                  {user.fullName ? user.fullName.charAt(0).toUpperCase() : 'U'}
                </div>
                <div className="flex flex-col text-left leading-tight">
                  <span className="text-xs font-bold max-w-[115px] truncate">{user.fullName}</span>
                  <span
                    className={`text-[10px] font-medium ${
                      isDarkSurface ? 'text-white/70' : 'text-[#6a6a74]'
                    }`}
                  >
                    {user.role === 'CUSTOMER'
                      ? user.licenseClass
                        ? n.licenseClass(user.licenseClass)
                        : n.licenseMissing
                      : user.role}
                  </span>
                </div>
              </Link>

              <button
                type="button"
                onClick={handleLogout}
                aria-label={n.logout}
                title={n.logout}
                className={`p-2 rounded-lg border transition ${
                  isDarkSurface
                    ? 'border-white/20 text-white/80 hover:text-[#ffc709] hover:border-[#ffc709]'
                    : 'border-[#ebebef] text-[#6a6a74] hover:text-rose-600 hover:bg-rose-50'
                }`}
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="hidden sm:flex items-center gap-2.5">
              <Link
                href="/login"
                className={`text-sm font-semibold px-3.5 py-2 rounded-lg transition ${
                  isDarkSurface
                    ? 'text-white hover:text-[#ffc709]'
                    : 'text-[#141419] hover:bg-[#fafafa]'
                }`}
              >
                {n.login}
              </Link>
              <Link
                href="/register"
                className="text-sm font-bold bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419] px-4 py-2 rounded-lg transition"
              >
                {n.register}
              </Link>
            </div>
          )}

          {/* Mobile Hamburger */}
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? n.closeMenu : n.openMenu}
            aria-expanded={mobileOpen}
            className={`md:hidden p-2 rounded-lg border transition ${
              isDarkSurface
                ? 'border-white/25 text-white hover:bg-white/10'
                : 'border-[#ced4da] text-[#141419] hover:bg-[#fafafa]'
            }`}
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {unpaidDebts.length > 0 && (
        <div role="status" className="bg-rose-600 text-white">
          <div className="max-w-[1200px] mx-auto px-4 py-2 flex items-center justify-between gap-3 text-sm font-semibold">
            <span className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {n.debtNotice(
                unpaidDebts.length,
                formatMoney(unpaidDebts.reduce((sum, d) => sum + Number(d.amount || 0), 0)),
              )}
            </span>
            <Link
              href="/profile/kyc#debts"
              className="shrink-0 px-3 py-1 rounded-lg bg-white text-rose-700 text-xs font-bold hover:bg-rose-50 transition"
            >
              {n.payDebts}
            </Link>
          </div>
        </div>
      )}

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="md:hidden bg-white text-[#141419] border-t border-[#ebebef] px-4 pt-3 pb-5 space-y-3 shadow-xl">
          <nav className="flex flex-col gap-1">
            {NAV_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`px-3.5 py-2.5 rounded-lg text-sm font-semibold transition ${
                  isActive(item.href)
                    ? 'bg-[#ffc709] text-[#141419]'
                    : 'text-[#141419] hover:bg-[#fafafa]'
                }`}
              >
                {n[item.key]}
              </Link>
            ))}
          </nav>

          <div className="pt-3 border-t border-[#ebebef] space-y-3">
            <LangToggle dark={false} className="flex w-fit" />
            {isAuthenticated && user ? (
              <div className="grid grid-cols-2 gap-2">
                <Link
                  href="/profile/kyc"
                  onClick={() => setMobileOpen(false)}
                  className="flex items-center justify-center gap-1.5 py-2.5 rounded-lg border border-[#ced4da] text-sm font-semibold"
                >
                  <UserIcon className="w-4 h-4" />
                  {n.kycProfile}
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex items-center justify-center gap-1.5 py-2.5 rounded-lg border border-rose-200 text-rose-600 text-sm font-semibold"
                >
                  <LogOut className="w-4 h-4" />
                  {n.logout}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Link
                  href="/login"
                  onClick={() => setMobileOpen(false)}
                  className="flex items-center justify-center py-2.5 rounded-lg border border-[#ced4da] text-sm font-semibold"
                >
                  {n.login}
                </Link>
                <Link
                  href="/register"
                  onClick={() => setMobileOpen(false)}
                  className="flex items-center justify-center py-2.5 rounded-lg bg-[#ffc709] text-[#141419] text-sm font-bold"
                >
                  {n.register}
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
