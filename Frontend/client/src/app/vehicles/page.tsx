'use client';

import { useState, useEffect, useMemo, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, CheckCircle2, MapPin, Search, SlidersHorizontal } from 'lucide-react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import DateTimeField from '@/components/DateTimeField';
import ModelImage from '@/components/ModelImage';
import AvailabilityResult, { SoldOutDialog } from '@/components/AvailabilityResult';
import { checkAvailability, checkAvailabilityAnyBranch, fetchBranches, fetchVehicleModels, Branch, VehicleModel } from '@/services/api';
import type { AvailabilityCheckResponse } from '@shared/types';
import { useLanguage } from '@/i18n/LanguageContext';
import { localized } from '@/lib/localized';

const TYPE_KEYS = ['ALL', 'SCOOTER', 'SEMI_AUTOMATIC', 'MANUAL_CLUTCH', 'ELECTRIC'];

type SortOrder = 'DEFAULT' | 'PRICE_ASC' | 'PRICE_DESC';

const pad = (n: number) => String(n).padStart(2, '0');
/** "YYYY-MM-DDTHH:mm" theo giờ địa phương (định dạng của DateTimeField). */
const toLocalInput = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const plusOneDay = (value: string) => {
  const d = new Date(value);
  return isNaN(d.getTime()) ? '' : toLocalInput(new Date(d.getTime() + 24 * 60 * 60 * 1000));
};

function VehiclesContent() {
  const { t, lang } = useLanguage();
  const v = t.public.vehicles;
  const searchParams = useSearchParams();
  const router = useRouter();

  const [branches, setBranches] = useState<Branch[]>([]);
  // '' = "Tất cả" trạm
  const [pickupBranch, setPickupBranch] = useState<string>(searchParams.get('pickupBranch') || '');
  const [returnBranch, setReturnBranch] = useState<string>(
    searchParams.get('returnBranch') || searchParams.get('pickupBranch') || '',
  );
  const initialPickup = searchParams.get('pickupAt') || toLocalInput(new Date());
  const [pickupAt, setPickupAt] = useState<string>(initialPickup);
  const [returnAt, setReturnAt] = useState<string>(searchParams.get('returnAt') || plusOneDay(initialPickup));

  const [models, setModels] = useState<VehicleModel[]>([]);
  const [error, setError] = useState<string>('');
  const [availability, setAvailability] = useState<Record<string, AvailabilityCheckResponse>>({});
  const [searching, setSearching] = useState<boolean>(false);
  const [soldOut, setSoldOut] = useState<{ modelId: string; result: AvailabilityCheckResponse } | null>(null);
  const [selectedType, setSelectedType] = useState<string>('ALL');
  const [sortOrder, setSortOrder] = useState<SortOrder>('DEFAULT');
  const [loading, setLoading] = useState<boolean>(true);

  const minPickup = toLocalInput(new Date());

  useEffect(() => {
    fetchBranches()
      .then(setBranches)
      .catch((e: Error) => setError(e.message));
    // Tải toàn bộ dòng xe một lần; lọc theo loại ở client.
    fetchVehicleModels()
      .then(setModels)
      .catch((e: Error) => {
        setModels([]);
        setError(e.message);
      })
      .finally(() => setLoading(false));
  }, []);

  // [FE-CLIENT-01] Chỉ tra suất trống khi người dùng bấm "Tra cứu" (không tự gửi request khi đổi bộ lọc).
  const runSearch = async (branchId: string = pickupBranch) => {
    setError('');
    if (!pickupAt || !returnAt || new Date(returnAt) <= new Date(pickupAt)) {
      setError(v.errInvalidTime);
      return;
    }
    const branchIds = branches.map((b) => b.branch_id);
    if ((!branchId && branchIds.length === 0) || models.length === 0) return;
    setSearching(true);
    const pickupISO = new Date(pickupAt).toISOString();
    const returnISO = new Date(returnAt).toISOString();
    try {
      const results = await Promise.allSettled(
        models.map((m) =>
          branchId
            ? checkAvailability(branchId, m.model_id, pickupISO, returnISO)
            : checkAvailabilityAnyBranch(branchIds, m.model_id, pickupISO, returnISO),
        ),
      );
      const found: Record<string, AvailabilityCheckResponse> = {};
      const failed: string[] = [];
      let reason = '';
      results.forEach((r, i) => {
        if (r.status === 'fulfilled') {
          found[models[i].model_id] = r.value;
        } else {
          failed.push(models[i].model_name);
          reason = r.reason instanceof Error ? r.reason.message : String(r.reason);
        }
      });
      setAvailability(found);
      if (failed.length > 0) {
        setError(
          failed.length === models.length ? v.errSearchAll(reason) : v.errSearchSome(failed.join(', '), reason),
        );
      }
    } finally {
      setSearching(false);
    }
  };

  // Đổi tiêu chí -> kết quả cũ không còn đúng, xóa đi (người dùng bấm Tra cứu lại).
  const changePickupBranch = (id: string) => {
    setPickupBranch(id);
    setAvailability({});
  };
  const changePickupAt = (value: string) => {
    setPickupAt(value);
    setReturnAt(plusOneDay(value));
    setAvailability({});
  };
  const changeReturnAt = (value: string) => {
    setReturnAt(value);
    setAvailability({});
  };

  const bookingHref = (modelId: string, branchId = pickupBranch) => {
    const ret = !returnBranch || returnBranch === pickupBranch ? branchId : returnBranch;
    const qs = new URLSearchParams({
      modelId,
      ...(branchId ? { pickupBranch: branchId } : {}),
      ...(ret ? { returnBranch: ret } : {}),
      ...(pickupAt ? { pickupAt } : {}),
      ...(returnAt ? { returnAt } : {}),
    });
    return `/booking?${qs.toString()}`;
  };

  const pickModel = (modelId: string) => {
    const qs = new URLSearchParams({
      pickupBranch,
      ...(returnBranch ? { returnBranch } : {}),
      pickupAt,
      returnAt,
    });
    router.push(`/vehicles/${modelId}?${qs.toString()}`);
  };

  // Còn xe trước, hết xe cuối; trong mỗi nhóm theo giá (nếu chọn) rồi theo tên A-Z.
  const sortedModels = useMemo(() => {
    const isSoldOut = (m: VehicleModel) => (availability[m.model_id]?.available === false ? 1 : 0);
    const price = (m: VehicleModel) => Number(m.daily_rent_price);
    return models
      .filter((m) => selectedType === 'ALL' || m.vehicle_type === selectedType)
      .sort(
        (a, b) =>
          isSoldOut(a) - isSoldOut(b) ||
          (sortOrder === 'PRICE_ASC' ? price(a) - price(b) : sortOrder === 'PRICE_DESC' ? price(b) - price(a) : 0) ||
          a.model_name.localeCompare(b.model_name, 'vi'),
      );
  }, [models, availability, selectedType, sortOrder]);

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
          <div className="bg-white text-zinc-900 p-4 rounded-2xl shadow-lg grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="border border-zinc-200 rounded-xl px-3 py-2 bg-zinc-50">
              <label className="flex items-center gap-1 text-[11px] font-bold uppercase text-zinc-500 mb-1">
                <MapPin className="w-3 h-3 text-amber-600" /> {v.pickupStation}
              </label>
              <select
                value={pickupBranch}
                onChange={(e) => changePickupBranch(e.target.value)}
                className="w-full text-xs font-bold bg-transparent focus:outline-none text-zinc-900"
              >
                <option value="">{v.all}</option>
                {branches.map((b) => (
                  <option key={b.branch_id} value={b.branch_id}>
                    {localized(b, 'branch_name', lang)}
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
                <option value="">{v.all}</option>
                {branches.map((b) => (
                  <option key={b.branch_id} value={b.branch_id}>
                    {localized(b, 'branch_name', lang)}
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
                onChange={changePickupAt}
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
                onChange={changeReturnAt}
                controlClassName="text-xs font-bold bg-transparent focus:outline-none text-zinc-900"
              />
            </div>

            <button
              type="button"
              onClick={() => runSearch()}
              disabled={searching || loading}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#ffc709] hover:bg-[#f2ac00] disabled:bg-zinc-200 disabled:text-zinc-500 text-[#141419] text-sm font-bold px-4 py-3 transition"
            >
              <Search className="w-4 h-4" aria-hidden="true" />
              {searching ? v.searching : v.searchBtn}
            </button>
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
                        {localized(m, 'description', lang)}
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
                        allBranches={!pickupBranch}
                        onPickModel={pickModel}
                        onPickBranch={(id) => {
                          setPickupBranch(id);
                          if (!returnBranch || returnBranch === pickupBranch) setReturnBranch(id);
                          runSearch(id);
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
                      {availability[m.model_id]?.available === false ? (
                        <button
                          type="button"
                          onClick={() => setSoldOut({ modelId: m.model_id, result: availability[m.model_id] })}
                          className="flex items-center justify-center gap-1 py-2.5 px-3 text-xs font-bold rounded-xl bg-zinc-200 text-zinc-600 hover:bg-zinc-300 transition"
                        >
                          {v.bookNow}
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <Link
                          href={bookingHref(m.model_id)}
                          className={`flex items-center justify-center gap-1 py-2.5 px-3 text-xs font-bold rounded-xl shadow-sm transition ${
                            isElectric
                              ? 'bg-[#12a05c] hover:bg-[#0F884E] text-white'
                              : 'bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419]'
                          }`}
                        >
                          {v.bookNow}
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {soldOut && (
        <SoldOutDialog
          result={soldOut.result}
          allBranches={!pickupBranch}
          onClose={() => setSoldOut(null)}
          onPickModel={(id) => router.push(bookingHref(id))}
          onPickBranch={(id) => router.push(bookingHref(soldOut.modelId, id))}
        />
      )}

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
