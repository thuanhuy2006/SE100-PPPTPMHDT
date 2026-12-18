'use client';

import { useState, useEffect, useMemo, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, CheckCircle2, MapPin, SlidersHorizontal } from 'lucide-react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import DateTimeField from '@/components/DateTimeField';
import ModelImage from '@/components/ModelImage';
import AvailabilityResult from '@/components/AvailabilityResult';
import { checkAvailability, fetchBranches, fetchVehicleModels, Branch, VehicleModel } from '@/services/api';
import type { AvailabilityCheckResponse } from '@shared/types';
import { useLanguage } from '@/i18n/LanguageContext';

const TYPE_KEYS = ['ALL', 'SCOOTER', 'SEMI_AUTOMATIC', 'MANUAL_CLUTCH', 'ELECTRIC'];

type SortOrder = 'DEFAULT' | 'PRICE_ASC' | 'PRICE_DESC';

function VehiclesContent() {
  const { t } = useLanguage();
  const v = t.public.vehicles;
  const searchParams = useSearchParams();
  const router = useRouter();

  const [branches, setBranches] = useState<Branch[]>([]);
  const [pickupBranch, setPickupBranch] = useState<string>(searchParams.get('pickupBranch') || '');
  const [returnBranch, setReturnBranch] = useState<string>(
    searchParams.get('returnBranch') || searchParams.get('pickupBranch') || '',
  );
  const [pickupAt, setPickupAt] = useState<string>(searchParams.get('pickupAt') || '');
  const [returnAt, setReturnAt] = useState<string>(searchParams.get('returnAt') || '');

  const [models, setModels] = useState<VehicleModel[]>([])
  const [error, setError] = useState<string>('')
  const [availability, setAvailability] = useState<Record<string, AvailabilityCheckResponse>>({});
  const [selectedType, setSelectedType] = useState<string>('ALL');
  const [sortOrder, setSortOrder] = useState<SortOrder>('DEFAULT');
  const [loading, setLoading] = useState<boolean>(true);

  const minPickupDate = new Date(Date.now() + 60 * 60 * 1000);
  const minPickup = new Date(minPickupDate.getTime() - minPickupDate.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);

  useEffect(() => {
    fetchBranches()
      .then(setBranches)
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    setLoading(true);
    setError('');
    fetchVehicleModels(selectedType === 'ALL' ? undefined : selectedType)
      .then(setModels)
      .catch((e: Error) => {
        setModels([]);
        setError(e.message);
      })
      .finally(() => setLoading(false));
  }, [selectedType]);

  // [FE-CLIENT-01] Real availability per model once branch + valid dates are chosen.
  useEffect(() => {
    setAvailability({});
    if (!pickupBranch || !pickupAt || !returnAt || new Date(returnAt) <= new Date(pickupAt)) return;
    let cancelled = false;
    const pickupISO = new Date(pickupAt).toISOString();
    const returnISO = new Date(returnAt).toISOString();
    models.forEach((m) => {
      checkAvailability(pickupBranch, m.model_id, pickupISO, returnISO)
        .then((r) => !cancelled && setAvailability((prev) => ({ ...prev, [m.model_id]: r })))
        .catch(() => {});
    });
    return () => {
      cancelled = true;
    };
  }, [pickupBranch, pickupAt, returnAt, models]);

  const pickModel = (modelId: string) => {
    const qs = new URLSearchParams({
      pickupBranch,
      ...(returnBranch ? { returnBranch } : {}),
      pickupAt,
      returnAt,
    });
    router.push(`/vehicles/${modelId}?${qs.toString()}`);
  };

  const sortedModels = useMemo(() => {
    const list = [...models];
    if (sortOrder === 'PRICE_ASC') {
      list.sort((a, b) => Number(a.daily_rent_price) - Number(b.daily_rent_price));
    } else if (sortOrder === 'PRICE_DESC') {
      list.sort((a, b) => Number(b.daily_rent_price) - Number(a.daily_rent_price));
    }
    return list;
  }, [models, sortOrder]);

  const rentalDays = useMemo(() => {
    if (!pickupAt || !returnAt) return 0;
    const diffMs = new Date(returnAt).getTime() - new Date(pickupAt).getTime();
    if (isNaN(diffMs) || diffMs <= 0) return 0;
    return Math.max(1, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
  }, [pickupAt, returnAt]);

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900 flex flex-col">
      <Navbar />

      {/* Top Hero Strip + Quick Itinerary Bar */}
      <section className="bg-[#141419] text-white border-b border-white/10">
        <div className="max-w-6xl mx-auto px-4 py-10 space-y-6">
          <div className="max-w-2xl space-y-2">
            <span className="inline-block text-xs font-bold uppercase tracking-wider text-[#ffc709]">
              {v.kicker}
            </span>
            <h1 className="text-3xl md:text-4xl font-bold tracking-tight">
              {v.title}
            </h1>
            <p className="text-white/75 text-sm">
              {v.desc}
            </p>
          </div>

          {/* Inline Itinerary Selector */}
          <div className="bg-white text-zinc-900 p-4 rounded-2xl shadow-lg grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="border border-zinc-200 rounded-xl px-3 py-2 bg-zinc-50">
              <label className="flex items-center gap-1 text-[11px] font-bold uppercase text-zinc-500 mb-1">
                <MapPin className="w-3 h-3 text-amber-600" /> {v.pickupStation}
              </label>
              <select
                value={pickupBranch}
                onChange={(e) => setPickupBranch(e.target.value)}
                className="w-full text-xs font-bold bg-transparent focus:outline-none text-zinc-900"
              >
                <option value="">{v.selectPickup}</option>
                {branches.map((b) => (
                  <option key={b.branch_id} value={b.branch_id}>
                    {b.branch_name}
                  </option>
                ))}
              </select>
            </div>

            <div className="border border-zinc-200 rounded-xl px-3 py-2 bg-zinc-50">
              <label className="flex items-center gap-1 text-[11px] font-bold uppercase text-zinc-500 mb-1">
                <MapPin className="w-3 h-3 text-amber-600" /> {v.returnStation}
              </label>
              <select
                value={returnBranch}
                onChange={(e) => setReturnBranch(e.target.value)}
                className="w-full text-xs font-bold bg-transparent focus:outline-none text-zinc-900"
              >
                <option value="">{v.selectReturn}</option>
                {branches.map((b) => (
                  <option key={b.branch_id} value={b.branch_id}>
                    {b.branch_name}
                  </option>
                ))}
              </select>
            </div>

            <div className="border border-zinc-200 rounded-xl px-3 py-2 bg-zinc-50">
              <label className="block text-[11px] font-bold uppercase text-zinc-500 mb-1">
                {v.pickupTime}
              </label>
              <DateTimeField
                label={v.pickupTime}
                value={pickupAt}
                min={minPickup}
                onChange={setPickupAt}
                controlClassName="text-xs font-bold bg-transparent focus:outline-none text-zinc-900"
              />
            </div>

            <div className="border border-zinc-200 rounded-xl px-3 py-2 bg-zinc-50">
              <label className="block text-[11px] font-bold uppercase text-zinc-500 mb-1">
                {v.returnTime} {rentalDays > 0 ? v.daysSuffix(rentalDays) : ''}
              </label>
              <DateTimeField
                label={v.returnTime}
                value={returnAt}
                min={pickupAt || minPickup}
                onChange={setReturnAt}
                controlClassName="text-xs font-bold bg-transparent focus:outline-none text-zinc-900"
              />
            </div>
          </div>
        </div>
      </section>

      <main className="flex-1 max-w-6xl w-full mx-auto py-10 px-4 space-y-7">
        {/* Filter & Sort Bar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-zinc-200">
          <div className="flex gap-2 overflow-x-auto pb-1">
            {TYPE_KEYS.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setSelectedType(key)}
                className={`px-4 py-2 text-sm font-bold rounded-xl transition whitespace-nowrap ${
                  selectedType === key
                    ? 'bg-[#141419] text-[#ffc709] shadow-sm'
                    : 'bg-white border border-[#ebebef] text-[#6a6a74] hover:border-[#ffc709] hover:text-[#141419]'
                }`}
              >
                {key === 'ALL' ? v.all : t.public.typeLabels[key]}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <SlidersHorizontal className="w-4 h-4 text-zinc-500" aria-hidden="true" />
            <label htmlFor="sort-vehicles" className="text-xs font-semibold text-zinc-500">
              {v.sortLabel}
            </label>
            <select
              id="sort-vehicles"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as SortOrder)}
              className="text-xs font-bold bg-white border border-zinc-200 rounded-xl px-3 py-2 text-zinc-800 focus:outline-none focus:border-amber-500"
            >
              <option value="DEFAULT">{v.sortDefault}</option>
              <option value="PRICE_ASC">{v.sortAsc}</option>
              <option value="PRICE_DESC">{v.sortDesc}</option>
            </select>
          </div>
        </div>

        {error && (
          <div role="alert" className="bg-rose-50 border border-rose-200 text-rose-800 text-sm font-semibold rounded-xl px-4 py-3">
            {error}
          </div>
        )}

        {/* Vehicles Grid */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 animate-pulse" aria-busy="true">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="bg-white border border-zinc-200 rounded-3xl p-5 space-y-4">
                <div className="aspect-[16/10] bg-zinc-200 rounded-2xl" />
                <div className="space-y-2">
                  <div className="h-3 w-20 bg-zinc-200 rounded" />
                  <div className="h-5 w-3/4 bg-zinc-200 rounded" />
                  <div className="h-3 w-full bg-zinc-100 rounded" />
                </div>
                <div className="h-10 bg-zinc-200 rounded-xl" />
              </div>
            ))}
          </div>
        ) : sortedModels.length === 0 ? (
          <div className="bg-white border border-dashed border-zinc-300 rounded-3xl p-12 text-center space-y-3">
            <p className="text-base font-bold text-zinc-800">{v.emptyTitle}</p>
            <button
              type="button"
              onClick={() => setSelectedType('ALL')}
              className="inline-flex items-center px-5 py-2.5 rounded-xl bg-zinc-950 text-amber-400 text-sm font-bold"
            >
              {v.emptyCta}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {sortedModels.map((m) => {
              const isElectric = m.vehicle_type === 'ELECTRIC';
              const needsA = !isElectric && (m.displacement ?? 0) > 125;
              const itineraryParams = new URLSearchParams({
                ...(pickupBranch ? { pickupBranch } : {}),
                ...(returnBranch ? { returnBranch } : {}),
                ...(pickupAt ? { pickupAt } : {}),
                ...(returnAt ? { returnAt } : {}),
              });
              const detailHref = `/vehicles/${m.model_id}${
                itineraryParams.toString() ? `?${itineraryParams.toString()}` : ''
              }`;
              const bookingParams = new URLSearchParams({
                modelId: m.model_id,
                ...(pickupBranch ? { pickupBranch } : {}),
                ...(returnBranch ? { returnBranch } : {}),
                ...(pickupAt ? { pickupAt } : {}),
                ...(returnAt ? { returnAt } : {}),
              });

              return (
                <div
                  key={m.model_id}
                  className={`border rounded-[22px] p-5 bg-white space-y-4 hover:shadow-xl transition-all duration-300 flex flex-col justify-between group ${
                    isElectric
                      ? 'border-[#12a05c]/30 hover:border-[#12a05c]'
                      : 'border-[#ebebef] hover:border-[#ffc709]'
                  }`}
                >
                  <div className="space-y-4">
                    <Link
                      href={detailHref}
                      className="block relative aspect-[16/11] bg-gradient-to-b from-[#fafafa] to-white rounded-2xl overflow-hidden p-4 border border-[#ebebef]/80"
                    >
                      <ModelImage
                        src={m.thumbnail_url}
                        alt={m.model_name}
                        className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300 drop-shadow-[0_12px_16px_rgba(0,0,0,0.10)]"
                      />
                      <span
                        className={`absolute top-3 left-3 text-[10px] font-bold px-2.5 py-1 rounded-full uppercase tracking-wider ${
                          isElectric
                            ? 'bg-[#12a05c] text-white'
                            : 'bg-[#141419] text-[#ffc709]'
                        }`}
                      >
                        {t.public.typeLabelsShort[m.vehicle_type] || m.vehicle_type}
                        {m.displacement ? ` • ${m.displacement}cc` : ''}
                      </span>
                      <span className="absolute top-3 right-3 bg-white border border-[#ebebef] text-[#141419] text-[10px] font-bold px-2.5 py-1 rounded-full shadow-sm">
                        {v.licenseBadge(needsA ? 'A' : 'A1')}
                      </span>
                    </Link>

                    <div>
                      <span
                        className={`text-xs font-bold uppercase tracking-wider ${
                          isElectric ? 'text-[#12a05c]' : 'text-[#ff8800]'
                        }`}
                      >
                        {m.brand}
                      </span>
                      <Link href={detailHref} className="block">
                        <h2 className="text-lg font-bold text-[#141419] group-hover:text-[#f2ac00] transition">
                          {m.model_name}
                        </h2>
                      </Link>
                      <p className="text-xs text-[#6a6a74] mt-1 line-clamp-2 leading-relaxed">
                        {m.description}
                      </p>
                    </div>

                    <div className="p-3 bg-[#fafafa] rounded-xl space-y-1.5 border border-[#ebebef]">
                      <div className="text-xs font-medium text-[#6a6a74] flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#12a05c] shrink-0" />
                        <span>{v.freebies}</span>
                      </div>
                      <div className="text-xs font-medium text-[#6a6a74] flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#12a05c] shrink-0" />
                        <span>{v.dayRescue}</span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-[#ebebef] space-y-3">
                    {availability[m.model_id] && (
                      <AvailabilityResult
                        result={availability[m.model_id]}
                        onPickModel={pickModel}
                        onPickBranch={(id) => {
                          setPickupBranch(id);
                          if (returnBranch === pickupBranch) setReturnBranch(id);
                        }}
                      />
                    )}
                    <div className="flex items-baseline justify-between">
                      <div>
                        <span className="text-2xl font-bold text-[#141419]">
                          {Number(m.daily_rent_price).toLocaleString('vi-VN')}đ
                        </span>
                        <span className="text-xs text-[#8a8a94]"> {v.perDay}</span>
                      </div>
                      {rentalDays > 0 && (
                        <span className="text-xs font-bold text-[#7A5100] bg-[#ffc709]/20 px-2.5 py-1 rounded-lg">
                          {v.estimate((Number(m.daily_rent_price) * rentalDays).toLocaleString('vi-VN'), rentalDays)}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <Link
                        href={detailHref}
                        className="flex items-center justify-center py-2.5 px-3 border border-[#ced4da] hover:border-[#141419] text-[#141419] text-xs font-bold rounded-xl transition"
                      >
                        {v.viewDetail}
                      </Link>
                      <Link
                        href={`/booking?${bookingParams.toString()}`}
                        className={`flex items-center justify-center gap-1 py-2.5 px-3 text-xs font-bold rounded-xl shadow-sm transition ${
                          isElectric
                            ? 'bg-[#12a05c] hover:bg-[#0F884E] text-white'
                            : 'bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419]'
                        }`}
                      >
                        {v.bookNow}
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
}

export default function VehiclesPage() {
  const { t } = useLanguage();
  return (
    <Suspense fallback={<div className="p-12 text-center text-zinc-400">{t.public.vehicles.loading}</div>}>
      <VehiclesContent />
    </Suspense>
  );
}
