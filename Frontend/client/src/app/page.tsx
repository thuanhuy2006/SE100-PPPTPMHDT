'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clock,
  MapPin,
  PhoneCall,
  Repeat,
  ShieldCheck,
  Sparkles,
  Star,
  Wallet,
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import DateTimeField from '@/components/DateTimeField';
import { fetchBranches, fetchVehicleModels, Branch, VehicleModel } from '@/services/api';
import { BLOG_POSTS, localizePost } from '@/data/blogs';
import ModelImage from '@/components/ModelImage';
import { useLanguage } from '@/i18n/LanguageContext';
import { localized } from '@/lib/localized';
import { formatPublicSettingsLabels, usePublicSettings } from '@/lib/use-public-settings';

const GAS_ACCENTS = [
  { fill: '#F2AC00', footBg: 'rgba(242,172,0,0.08)', chipBg: 'rgba(242,172,0,0.09)' },
  { fill: '#DE9400', footBg: 'rgba(222,148,0,0.08)', chipBg: 'rgba(222,148,0,0.09)' },
  { fill: '#C57C00', footBg: 'rgba(197,124,0,0.08)', chipBg: 'rgba(197,124,0,0.09)' },
  { fill: '#FFC61A', footBg: 'rgba(255,198,26,0.10)', chipBg: 'rgba(255,198,26,0.10)' },
];

const WHY_ICONS = [Wallet, Clock, Repeat, ShieldCheck];

export default function HomePage() {
  const router = useRouter();
  const { t, lang } = useLanguage();
  const h = t.public.home;
  const pubSettings = formatPublicSettingsLabels(usePublicSettings());
  const [branches, setBranches] = useState<Branch[]>([]);
  const [models, setModels] = useState<VehicleModel[]>([])
  const [loadError, setLoadError] = useState<string>('');
  const [activeGasIndex, setActiveGasIndex] = useState<number>(0);

  const [pickupBranch, setPickupBranch] = useState<string>('');
  const [returnBranch, setReturnBranch] = useState<string>('');
  const [sameReturn, setSameReturn] = useState<boolean>(true);

  const toLocalInput = (d: Date) =>
    new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

  const [pickupAt, setPickupAt] = useState<string>('');
  const [returnAt, setReturnAt] = useState<string>('');
  const [dateError, setDateError] = useState<string>('');

  const minPickupDate = new Date(Date.now() + 60 * 60 * 1000);
  const minPickup = toLocalInput(minPickupDate);

  useEffect(() => {
    const onErr = (e: unknown) => setLoadError(e instanceof Error ? e.message : h.loadFailed);
    fetchBranches().then(setBranches).catch(onErr);
    fetchVehicleModels().then(setModels).catch(onErr);
  }, []);

  const handlePickupBranchChange = (branchId: string) => {
    setPickupBranch(branchId);
    if (sameReturn) setReturnBranch(branchId);
  };

  const handleToggleSameReturn = (checked: boolean) => {
    setSameReturn(checked);
    if (checked) setReturnBranch(pickupBranch);
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const effectiveReturn = sameReturn ? pickupBranch : returnBranch;
    if (!pickupBranch) {
      setDateError(h.errPickupBranch);
      return;
    }
    if (!effectiveReturn) {
      setDateError(h.errReturnBranch);
      return;
    }
    if (!pickupAt || !returnAt) {
      setDateError(h.errDates);
      return;
    }

    const pDate = new Date(pickupAt);
    const rDate = new Date(returnAt);
    const now = new Date();

    if (pDate.getTime() < now.getTime()) {
      setDateError(h.errPast);
      return;
    }
    if (pDate.getTime() < now.getTime() + 55 * 60 * 1000) {
      setDateError(h.errLeadTime);
      return;
    }
    if (rDate.getTime() <= pDate.getTime()) {
      setDateError(h.errReturnAfter);
      return;
    }
    setDateError('');

    const query = new URLSearchParams({
      pickupBranch,
      returnBranch: effectiveReturn,
      pickupAt,
      returnAt,
    });
    router.push(`/vehicles?${query.toString()}`);
  };

  const gasModels = models.filter((m) => m.vehicle_type !== 'ELECTRIC').slice(0, 4);
  const electricModels = models.filter((m) => m.vehicle_type === 'ELECTRIC');
  const featuredElectric =
    electricModels[0];

  const buildBookingHref = (modelId: string) => {
    const effectiveReturn = sameReturn ? pickupBranch : returnBranch;
    const qs = new URLSearchParams({
      modelId,
      ...(pickupBranch ? { pickupBranch } : {}),
      ...(effectiveReturn ? { returnBranch: effectiveReturn } : {}),
      ...(pickupAt ? { pickupAt } : {}),
      ...(returnAt ? { returnAt } : {}),
    });
    return `/booking?${qs.toString()}`;
  };

  return (
    <div className="min-h-screen bg-white text-[#141419] flex flex-col">
      <Navbar transparent />

      <main className="flex-1">
        {loadError && (
          <div role="alert" className="bg-rose-50 text-rose-800 text-sm font-semibold text-center px-4 py-2 pt-24">
            {loadError}
          </div>
        )}
        {/* 1. VIETNAM SCENIC HERO BANNER + FLOATING BOOKING CARD */}
        <section className="relative min-h-[84vh] md:min-h-[90vh] flex flex-col justify-end pt-28 pb-12 bg-[#141419] overflow-hidden">
          <div
            className="absolute inset-0 bg-cover bg-center scale-[1.01]"
            style={{
              backgroundImage: "url('/images/hero-vietnam.jpg')",
            }}
            aria-hidden="true"
          />
          <div
            className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/45 to-black/25"
            aria-hidden="true"
          />
          <div
            className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/35"
            aria-hidden="true"
          />

          <div className="relative z-10 max-w-[1200px] w-full mx-auto px-4 space-y-8 md:space-y-10">
            {/* Left-aligned Hero Typography */}
            <div className="max-w-2xl space-y-4">
              <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 backdrop-blur-md border border-white/20 text-[#ffc709] text-xs font-bold uppercase tracking-wider">
                <span className="w-2 h-2 rounded-full bg-[#ffc709]" />
                {h.heroBadge}
              </span>
              <h1 className="text-4xl sm:text-5xl md:text-[56px] font-bold text-white leading-[1.12] tracking-tight">
                {h.heroTitle1}
                <span className="block text-[#ffc709]">{h.heroTitle2}</span>
              </h1>
              <p className="text-white/90 text-sm sm:text-base md:text-lg leading-relaxed max-w-xl">
                {h.heroDesc}
              </p>

              {/* Decorative Hero Trust Stats */}
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1 text-xs sm:text-sm text-white/90 font-semibold">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-[#ffc709]" />
                  {h.trustNew}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-[#ffc709]" />
                  {h.trust24h}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Star className="w-4 h-4 text-[#ffc709] fill-[#ffc709]" />
                  {h.trustRating}
                </span>
              </div>
            </div>

            {/* Floating Booking Card */}
            <div className="w-full">
              <div className="inline-flex items-center">
                <span className="px-6 py-3 rounded-t-xl bg-[#ffc709] text-[#141419] text-sm font-bold tracking-wide">
                  {h.tabRent}
                </span>
                <Link
                  href="/vehicles"
                  className="px-6 py-3 rounded-tr-xl bg-black/75 backdrop-blur-sm hover:bg-black text-white text-sm font-semibold transition"
                >
                  {h.tabPrice}
                </Link>
              </div>

              <form
                onSubmit={handleSearch}
                className="bg-white rounded-b-2xl rounded-tr-2xl shadow-[0_24px_60px_rgba(0,0,0,0.32)] p-5 sm:p-6 space-y-4"
              >
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_13.5rem_minmax(0,1fr)_13.5rem_9rem] gap-3.5 items-end">
                  {/* Pickup Branch */}
                  <div className="space-y-1.5">
                    <label className="flex items-center gap-1.5 text-xs font-bold text-[#141419]">
                      <MapPin className="w-3.5 h-3.5 text-[#ff8800]" />
                      {h.pickupInfo}
                    </label>
                    <select
                      value={pickupBranch}
                      onChange={(e) => {
                        handlePickupBranchChange(e.target.value);
                        setDateError('');
                      }}
                      className="w-full h-11 px-3 rounded-lg border border-[#ced4da] bg-white text-sm font-semibold text-[#141419] focus:outline-none focus:border-[#ffc709] focus:ring-2 focus:ring-[#ffc709]/30"
                    >
                      <option value="">{h.selectPickup}</option>
                      {branches.map((b) => (
                        <option key={b.branch_id} value={b.branch_id}>
                          {localized(b, 'branch_name', lang)}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Pickup Date */}
                  <div className="space-y-1.5">
                    <label className="flex items-center gap-1.5 text-xs font-bold text-[#141419]">
                      <CalendarDays className="w-3.5 h-3.5 text-[#ff8800]" />
                      {h.pickupDate}
                    </label>
                    <DateTimeField
                      label={h.pickupDate}
                      value={pickupAt}
                      min={minPickup}
                      onChange={(v) => {
                        setPickupAt(v);
                        setDateError('');
                      }}
                      controlClassName="h-11 px-2.5 rounded-lg border border-[#ced4da] bg-white text-xs font-semibold text-[#141419] focus:outline-none focus:border-[#ffc709]"
                    />
                  </div>

                  {/* Return Branch */}
                  <div className="space-y-1.5">
                    <label className="flex items-center gap-1.5 text-xs font-bold text-[#141419]">
                      <MapPin className="w-3.5 h-3.5 text-[#ff8800]" />
                      {h.returnInfo}
                    </label>
                    <select
                      value={sameReturn ? pickupBranch : returnBranch}
                      disabled={sameReturn}
                      onChange={(e) => {
                        setReturnBranch(e.target.value);
                        setDateError('');
                      }}
                      className="w-full h-11 px-3 rounded-lg border border-[#ced4da] bg-white disabled:bg-[#f5f5f7] disabled:text-[#8a8a94] text-sm font-semibold text-[#141419] focus:outline-none focus:border-[#ffc709] focus:ring-2 focus:ring-[#ffc709]/30"
                    >
                      <option value="">{h.selectReturn}</option>
                      {branches.map((b) => (
                        <option key={b.branch_id} value={b.branch_id}>
                          {localized(b, 'branch_name', lang)}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Return Date */}
                  <div className="space-y-1.5">
                    <label className="flex items-center gap-1.5 text-xs font-bold text-[#141419]">
                      <CalendarDays className="w-3.5 h-3.5 text-[#ff8800]" />
                      {h.returnDate}
                    </label>
                    <DateTimeField
                      label={h.returnDate}
                      value={returnAt}
                      min={pickupAt || minPickup}
                      onChange={(v) => {
                        setReturnAt(v);
                        setDateError('');
                      }}
                      controlClassName="h-11 px-2.5 rounded-lg border border-[#ced4da] bg-white text-xs font-semibold text-[#141419] focus:outline-none focus:border-[#ffc709]"
                    />
                  </div>

                  {/* Submit CTA */}
                  <div className="md:col-span-2 xl:col-span-1">
                    <button
                      type="submit"
                      className="w-full h-11 bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419] font-bold text-sm rounded-lg shadow-sm transition"
                    >
                      {h.bookNow}
                    </button>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-[#141419] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={sameReturn}
                      onChange={(e) => handleToggleSameReturn(e.target.checked)}
                      className="w-4 h-4 rounded accent-[#ff8800]"
                    />
                    <span>{h.sameLocation}</span>
                  </label>
                  <span className="text-xs text-[#6a6a74]">
                    {h.holdNote(pubSettings.mins, pubSettings.rate)}
                  </span>
                </div>

                {dateError && (
                  <p className="text-xs font-semibold text-rose-600 bg-rose-50 border border-rose-200 px-3 py-2 rounded-lg">
                    {dateError}
                  </p>
                )}
              </form>
            </div>
          </div>
        </section>

        {/* 2. GAS MOTORBIKE INTERACTIVE ACCORDION SHOWCASE */}
        <section className="max-w-[1200px] mx-auto px-4 py-16 md:py-20 space-y-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 text-[11.5px] font-bold uppercase tracking-[0.24em] text-[#9a9aa4]">
                <span className="w-2 h-2 rounded-full bg-[#f2ac00]" />
                {h.gasKicker}
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold uppercase tracking-[0.005em] text-[#141419]">
                {h.gasTitle}
              </h2>
            </div>
            <p className="text-sm text-[#6a6a74] max-w-md leading-relaxed">
              {h.gasDesc}
            </p>
          </div>

          {/* Desktop Expanding Horizontal Accordion (single persistent flex DOM for silky smooth transition) */}
          <div className="hidden xl:flex gap-4 h-[540px]">
            {gasModels.map((m, idx) => {
              const isActive = idx === activeGasIndex;
              const palette = GAS_ACCENTS[idx % GAS_ACCENTS.length];
              const needsA = (m.displacement ?? 0) > 125;

              return (
                <div
                  key={m.model_id}
                  role={!isActive ? 'button' : undefined}
                  tabIndex={!isActive ? 0 : undefined}
                  aria-expanded={isActive}
                  onClick={() => !isActive && setActiveGasIndex(idx)}
                  onKeyDown={(e) => {
                    if (!isActive && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      setActiveGasIndex(idx);
                    }
                  }}
                  style={{ flexGrow: isActive ? 4.3 : 1 }}
                  className={`relative basis-0 min-w-0 rounded-[22px] bg-white overflow-hidden transition-[flex-grow,border-color,box-shadow] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isActive
                      ? 'border-2 border-[#ffc709] shadow-[0_20px_50px_rgba(242,172,0,0.14)] cursor-default'
                      : 'border border-[#ebebef] hover:border-[#ffc709] cursor-pointer group'
                  }`}
                >
                  {/* Expanded Layer (smoothly fades & slides in when active) */}
                  <div
                    aria-hidden={!isActive}
                    className={`absolute inset-0 p-8 grid grid-cols-12 gap-6 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      isActive
                        ? 'opacity-100 translate-y-0 pointer-events-auto delay-100'
                        : 'opacity-0 translate-y-2 pointer-events-none'
                    }`}
                  >
                    <div className="col-span-6 flex flex-col justify-between z-10 min-w-[280px]">
                      <div className="space-y-4">
                        <span
                          className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider px-3 py-1 rounded-full"
                          style={{ backgroundColor: palette.chipBg, color: '#7A5100' }}
                        >
                          {h.gasChip} · {h.typeLabels[m.vehicle_type] || m.vehicle_type}
                        </span>

                        <div>
                          <h3 className="text-[28px] leading-[1.15] font-bold uppercase text-[#141419]">
                            {m.model_name}
                          </h3>
                          <p className="text-sm text-[#6a6a74] mt-2 leading-relaxed line-clamp-2">
                            {localized(m, 'description', lang)}
                          </p>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5 pt-1">
                          {[
                            { label: h.specHelmet, val: h.specHelmetVal },
                            { label: h.specRain, val: h.specRainVal },
                            { label: h.specEngine, val: `${m.displacement || 110} cc` },
                            {
                              label: h.specLicense,
                              val: needsA ? h.licenseA : h.licenseA1,
                            },
                          ].map((spec) => (
                            <div
                              key={spec.label}
                              className="rounded-xl px-3.5 py-2.5 border"
                              style={{
                                backgroundColor: palette.chipBg,
                                borderColor: 'rgba(242,172,0,0.22)',
                              }}
                            >
                              <p className="text-[11px] font-semibold text-[#8a8a94]">{spec.label}</p>
                              <p className="text-xs font-bold text-[#141419] mt-0.5">{spec.val}</p>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-4 pt-4">
                        <div>
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-[32px] font-bold text-[#141419] leading-none">
                              {Number(m.daily_rent_price).toLocaleString('vi-VN')}đ
                            </span>
                            <span className="text-[13px] font-medium text-[#8a8a94]">{h.perDay}</span>
                          </div>
                          <p className="text-xs text-[#8a8a94] mt-1">
                            {h.dayNote}
                          </p>
                        </div>

                        <div className="flex items-center gap-3">
                          <Link
                            href={`/vehicles/${m.model_id}`}
                            className="h-[48px] px-5 rounded-xl border-2 border-[#ff8409] text-[#ff8409] hover:bg-[#ff8409] hover:text-white font-bold text-sm inline-flex items-center justify-center transition whitespace-nowrap"
                          >
                            {h.details}
                          </Link>
                          <Link
                            href={buildBookingHref(m.model_id)}
                            className="flex-1 h-[48px] rounded-xl bg-[#ffc709] hover:bg-[#f2ac00] text-[#1B1403] font-bold text-sm uppercase tracking-wide inline-flex items-center justify-center gap-2 transition shadow-sm whitespace-nowrap"
                          >
                            {h.bookNow}
                            <ArrowRight className="w-4 h-4" />
                          </Link>
                        </div>
                      </div>
                    </div>

                    <div className="col-span-6 relative flex items-center justify-center">
                      <span
                        aria-hidden="true"
                        className="pointer-events-none select-none absolute inset-x-0 top-6 text-center text-[64px] font-black uppercase tracking-tighter text-[#141419]/[0.04] leading-none"
                      >
                        {m.brand}
                      </span>
                      <ModelImage src={m.thumbnail_url} alt={m.model_name} className={`relative z-10 w-full max-h-[360px] object-contain drop-shadow-[0_22px_28px_rgba(0,0,0,0.14)] transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                          isActive ? 'scale-100' : 'scale-90'
                        }`} />
                    </div>
                  </div>

                  {/* Collapsed Layer (smoothly fades out when active) */}
                  <div
                    aria-hidden={isActive}
                    className={`absolute inset-0 flex flex-col justify-between transition-opacity duration-300 ${
                      isActive ? 'opacity-0 pointer-events-none' : 'opacity-100 delay-150'
                    }`}
                  >
                    <div className="flex-1 w-full p-4 flex items-center justify-center bg-white overflow-hidden">
                      <ModelImage src={m.thumbnail_url} alt={m.model_name} className="w-full h-44 object-contain group-hover:scale-105 transition-transform duration-300" />
                    </div>
                    <div className="w-full p-4 space-y-2" style={{ backgroundColor: palette.footBg }}>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#8a8a94] block">
                        {h.typeLabels[m.vehicle_type] || m.vehicle_type} · {m.brand}
                      </span>
                      <h3 className="text-sm font-bold text-[#141419] leading-snug line-clamp-2">
                        {m.model_name}
                      </h3>
                      <div
                        className="w-8 h-0.5 rounded-full"
                        style={{ backgroundColor: palette.fill }}
                      />
                      <p className="text-base font-bold text-[#141419]">
                        {Number(m.daily_rent_price).toLocaleString('vi-VN')}đ
                        <span className="text-[11px] font-normal text-[#8a8a94]"> {h.perDay}</span>
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Mobile / Tablet Responsive Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 xl:hidden">
            {gasModels.map((m, idx) => {
              const palette = GAS_ACCENTS[idx % GAS_ACCENTS.length];
              return (
                <div
                  key={m.model_id}
                  className="rounded-[20px] border border-[#ebebef] bg-white overflow-hidden flex flex-col justify-between shadow-sm"
                >
                  <Link
                    href={`/vehicles/${m.model_id}`}
                    className="p-6 bg-white flex items-center justify-center"
                  >
                    <ModelImage src={m.thumbnail_url} alt={m.model_name} className="h-44 w-full object-contain" />
                  </Link>
                  <div className="p-5 space-y-3" style={{ backgroundColor: palette.footBg }}>
                    <div>
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#8a8a94]">
                        {h.typeLabels[m.vehicle_type]} · {m.displacement}cc
                      </span>
                      <h3 className="text-lg font-bold text-[#141419]">{m.model_name}</h3>
                    </div>
                    <div className="flex items-center justify-between pt-2">
                      <p className="text-xl font-bold text-[#141419]">
                        {Number(m.daily_rent_price).toLocaleString('vi-VN')}đ
                        <span className="text-xs font-normal text-[#8a8a94]"> {h.perDay}</span>
                      </p>
                      <Link
                        href={buildBookingHref(m.model_id)}
                        className="px-4 py-2 rounded-lg bg-[#ffc709] text-[#141419] text-xs font-bold"
                      >
                        {h.bookShort}
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* 3. ELECTRIC MOTORBIKE SHOWCASE */}
        {featuredElectric && (
          <section className="bg-[#fafafa] border-y border-[#ebebef] py-16 md:py-20">
            <div className="max-w-[1200px] mx-auto px-4 space-y-8">
              <div className="flex flex-col-reverse md:flex-row md:items-end justify-between gap-4">
                <p className="text-sm text-[#6a6a74] max-w-md leading-relaxed">
                  {h.electricDesc}
                </p>
                <div className="space-y-2 md:text-right">
                  <div className="inline-flex items-center gap-2 text-[11.5px] font-bold uppercase tracking-[0.24em] text-[#9a9aa4]">
                    <span className="w-2 h-2 rounded-full bg-[#12a05c]" />
                    {h.electricKicker}
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-bold uppercase tracking-[0.005em] text-[#141419]">
                    {h.electricTitle}
                  </h2>
                </div>
              </div>

              <div className="rounded-[22px] border-2 border-[#12a05c] bg-white shadow-[0_20px_50px_rgba(18,160,92,0.10)] p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                <div className="lg:col-span-6 relative flex items-center justify-center">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none select-none absolute inset-x-0 top-2 text-center text-[56px] sm:text-[72px] font-black uppercase tracking-tighter text-[#12a05c]/[0.06] leading-none"
                  >
                    VINFAST
                  </span>
                  <ModelImage src={featuredElectric.thumbnail_url} alt={featuredElectric.model_name} className="relative z-10 w-full max-h-[340px] object-contain drop-shadow-[0_22px_28px_rgba(18,160,92,0.16)]" />
                </div>

                <div className="lg:col-span-6 space-y-5">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider px-3 py-1 rounded-full bg-[#12a05c]/10 text-[#0F884E]">
                    <Sparkles className="w-3.5 h-3.5" />
                    {h.electricChip}
                  </span>

                  <div>
                    <h3 className="text-2xl sm:text-[34px] font-bold uppercase text-[#141419] leading-tight">
                      {featuredElectric.model_name}
                    </h3>
                    <p className="text-sm text-[#6a6a74] mt-2 leading-relaxed">
                      {localized(featuredElectric, 'description', lang)}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    {[
                      { label: h.specRange, val: h.specRangeVal },
                      { label: h.specLicenseShort, val: h.specLicenseShortVal },
                      { label: h.specHelmet, val: h.specHelmetVal },
                      { label: h.specCharge, val: h.specChargeVal },
                    ].map((spec) => (
                      <div
                        key={spec.label}
                        className="rounded-xl px-4 py-3 bg-[#12a05c]/[0.07] border border-[#12a05c]/20"
                      >
                        <p className="text-[11px] font-semibold text-[#6a6a74]">{spec.label}</p>
                        <p className="text-xs sm:text-sm font-bold text-[#141419] mt-0.5">
                          {spec.val}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
                    <div>
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-3xl font-bold text-[#141419]">
                          {Number(featuredElectric.daily_rent_price).toLocaleString('vi-VN')}đ
                        </span>
                        <span className="text-sm text-[#8a8a94]">{h.perDay}</span>
                      </div>
                      <p className="text-xs text-[#8a8a94]">
                        {h.electricNote}
                      </p>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <Link
                        href={`/vehicles/${featuredElectric.model_id}`}
                        className="h-12 px-5 rounded-xl border-2 border-[#12a05c] text-[#12a05c] hover:bg-[#12a05c]/10 font-bold text-sm inline-flex items-center justify-center transition"
                      >
                        {h.details}
                      </Link>
                      <Link
                        href={buildBookingHref(featuredElectric.model_id)}
                        className="h-12 px-6 rounded-xl bg-[#12a05c] hover:bg-[#0F884E] text-white font-bold text-sm uppercase tracking-wide inline-flex items-center justify-center gap-2 transition"
                      >
                        {h.bookElectric}
                        <ArrowRight className="w-4 h-4" />
                      </Link>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* 4. WHY CHOOSE MOTORENTAL */}
        <section className="max-w-[1200px] mx-auto px-4 py-16 md:py-20 space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#9a9aa4]">
                {h.whyKicker}
              </span>
              <h2 className="text-xl sm:text-2xl font-bold uppercase text-[#141419]">
                {h.whyTitle}
              </h2>
            </div>
            <Link
              href="/vehicles"
              className="text-sm font-bold text-[#141419] border-b-2 border-[#ffc709] pb-0.5 hover:text-[#f2ac00] transition w-fit"
            >
              {h.whyLink}
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {h.whyItems(pubSettings.rate, pubSettings.rest, pubSettings.mins).map((item, i) => {
              const Icon = WHY_ICONS[i];
              return (
                <div
                  key={item.title}
                  className="bg-[#fafafa] rounded-[18px] p-7 border border-[#ebebef] hover:border-[#ffc709] hover:shadow-md transition space-y-4 text-center flex flex-col items-center"
                >
                  <span className="w-14 h-14 rounded-2xl bg-[#ffc709]/20 text-[#141419] flex items-center justify-center">
                    <Icon className="w-6 h-6 stroke-[2]" aria-hidden="true" />
                  </span>
                  <h3 className="text-base font-bold text-[#141419]">{item.title}</h3>
                  <p className="text-sm text-[#6a6a74] leading-relaxed">{item.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* 5. STORE LOCATIONS */}
        <section className="bg-[#fafafa] border-y border-[#ebebef] py-16 md:py-20">
          <div className="max-w-[1200px] mx-auto px-4 space-y-8">
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#9a9aa4]">
                {h.stationsKicker}
              </span>
              <h2 className="text-xl sm:text-2xl font-bold uppercase text-[#141419]">
                {h.stationsTitle}
              </h2>
              <p className="text-sm text-[#6a6a74]">
                {h.stationsDesc}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {branches.map((branch, idx) => (
                <div
                  key={branch.branch_id}
                  className={`bg-white rounded-[16px] p-6 border-2 flex flex-col justify-between gap-5 transition ${
                    idx === 0
                      ? 'border-[#ffc709] shadow-[0_12px_30px_rgba(255,199,9,0.12)]'
                      : 'border-[#ced4da] hover:border-[#ffc709]'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-md bg-[#ff8800]/10 text-[#ff8800]">
                        {h.branchN(idx + 1)}
                      </span>
                      <span className="text-xs font-semibold text-[#6a6a74]">06:30 – 21:30</span>
                    </div>

                    <h3 className="text-lg font-bold text-[#141419]">{localized(branch, 'branch_name', lang)}</h3>

                    <div className="space-y-2 text-sm text-[#6a6a74]">
                      <p className="flex items-start gap-2">
                        <MapPin className="w-4 h-4 text-[#ff8800] shrink-0 mt-0.5" />
                        <span>{localized(branch, 'address', lang)}</span>
                      </p>
                      {branch.phone && (
                        <p className="flex items-center gap-2">
                          <PhoneCall className="w-4 h-4 text-[#ff8800] shrink-0" />
                          <a
                            href={`tel:${branch.phone}`}
                            className="font-semibold text-[#141419] hover:text-[#ff8800]"
                          >
                            {branch.phone}
                          </a>
                        </p>
                      )}
                    </div>
                  </div>

                  <Link
                    href={`/vehicles?pickupBranch=${branch.branch_id}&returnBranch=${branch.branch_id}`}
                    className="inline-flex items-center justify-center gap-1.5 w-full py-2.5 rounded-lg bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419] text-xs font-bold uppercase tracking-wide transition"
                  >
                    {h.bookAtBranch}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 6. CUSTOMER TESTIMONIALS (Visual trust & polish) */}
        <section className="max-w-[1200px] mx-auto px-4 py-16 md:py-20 space-y-8">
          <div className="text-center max-w-xl mx-auto space-y-2">
            <span className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#9a9aa4]">
              {h.reviewsKicker}
            </span>
            <h2 className="text-xl sm:text-2xl font-bold uppercase text-[#141419]">
              {h.reviewsTitle}
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {h.testimonials.map((review) => (
              <div
                key={review.name}
                className="bg-[#fafafa] border border-[#ebebef] rounded-2xl p-6 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-center gap-1 text-[#ffc709]">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star key={i} className="w-4 h-4 fill-[#ffc709]" />
                    ))}
                  </div>
                  <p className="text-sm text-[#141419]/85 leading-relaxed">&ldquo;{review.quote}&rdquo;</p>
                </div>
                <div className="pt-3 border-t border-[#ebebef]">
                  <p className="text-sm font-bold text-[#141419]">{review.name}</p>
                  <p className="text-xs text-[#8a8a94]">{review.trip}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 7. TRAVEL GUIDE / BLOG */}
        <section className="bg-[#fafafa] border-t border-[#ebebef] py-16 md:py-20">
          <div className="max-w-[1200px] mx-auto px-4 space-y-8">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-xl sm:text-2xl font-bold uppercase text-[#141419]">
                {h.blogTitle}
              </h2>
              <Link
                href="/blog"
                className="text-sm font-bold text-[#141419] border-b-2 border-[#ffc709] pb-0.5 hover:text-[#f2ac00] transition"
              >
                {h.blogAll}
              </Link>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {BLOG_POSTS.slice(0, 3).map((p) => localizePost(p, lang)).map((post) => (
                <Link
                  key={post.slug}
                  href={`/blog/${post.slug}`}
                  className="bg-white rounded-xl border border-[#ebebef] shadow-[0_10px_24px_rgba(0,0,0,0.06)] hover:shadow-[0_14px_30px_rgba(0,0,0,0.11)] hover:border-[#ffc709] overflow-hidden flex flex-col transition group"
                >
                  <div className="aspect-[16/10] bg-[#fafafa] overflow-hidden">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={post.coverImage}
                      alt={post.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  </div>
                  <div className="p-5 flex-1 flex flex-col justify-between gap-3">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-[#ff8800]">{t.public.blog.categories[post.category] || post.category}</span>
                        <span className="text-[#8a8a94]">{post.readTime}</span>
                      </div>
                      <h3 className="text-base font-bold text-[#141419] leading-snug line-clamp-2 group-hover:text-[#f2ac00] transition">
                        {post.title}
                      </h3>
                      <p className="text-xs text-[#6a6a74] line-clamp-2 leading-relaxed">
                        {post.summary}
                      </p>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* 8. CALL-TO-ACTION BANNER (Custom Vietnam Scenic Banner) */}
        <section className="bg-[#fafafa] pb-16 pt-4">
          <div className="max-w-[1200px] mx-auto px-4">
            <div className="relative rounded-2xl overflow-hidden bg-[#141419] min-h-[210px] flex items-center shadow-xl">
              <div
                className="absolute inset-0 bg-cover bg-center opacity-50"
                style={{
                  backgroundImage: "url('/images/cta-vietnam.jpg')",
                }}
                aria-hidden="true"
              />
              <div
                className="absolute inset-0 bg-gradient-to-r from-[#141419]/90 via-[#141419]/65 to-[#ffc709]/35"
                aria-hidden="true"
              />
              <div className="relative z-10 w-full px-6 sm:px-12 py-10 flex flex-col md:flex-row items-center justify-between gap-6">
                <div className="text-center md:text-left space-y-2">
                  <span className="inline-block text-xs font-bold uppercase tracking-widest text-[#ffc709]">
                    {h.ctaKicker}
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-bold uppercase text-white">
                    {h.ctaTitle}
                  </h2>
                  <p className="text-sm sm:text-base text-white/80">
                    {h.ctaDesc}
                  </p>
                </div>
                <a
                  href="tel:02633821122"
                  className="inline-flex items-center gap-2.5 px-7 py-4 rounded-xl bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419] font-bold text-lg shadow-lg transition shrink-0"
                >
                  <PhoneCall className="w-5 h-5" />
                  0263 382 1122
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
