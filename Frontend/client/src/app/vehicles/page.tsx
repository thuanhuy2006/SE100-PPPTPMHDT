'use client';

import { useState, useEffect, useMemo, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowRight, CheckCircle2, MapPin, SlidersHorizontal } from 'lucide-react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import DateTimeField from '@/components/DateTimeField';
import { fetchBranches, fetchVehicleModels, Branch, VehicleModel } from '@/services/api';
import { MOCK_BRANCHES, MOCK_VEHICLE_MODELS } from '../../../../mock-data';

const FALLBACK_MODELS: VehicleModel[] = MOCK_VEHICLE_MODELS;

const TYPE_TABS = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'SCOOTER', label: 'Xe tay ga' },
  { key: 'SEMI_AUTOMATIC', label: 'Xe số' },
  { key: 'MANUAL_CLUTCH', label: 'Xe côn tay' },
  { key: 'ELECTRIC', label: 'Xe máy điện' },
];

const TYPE_LABELS: Record<string, string> = {
  SCOOTER: 'Xe tay ga',
  SEMI_AUTOMATIC: 'Xe số',
  MANUAL_CLUTCH: 'Xe côn tay',
  ELECTRIC: 'Xe điện',
};

type SortOrder = 'DEFAULT' | 'PRICE_ASC' | 'PRICE_DESC';

function VehiclesContent() {
  const searchParams = useSearchParams();

  const [branches, setBranches] = useState<Branch[]>(MOCK_BRANCHES);
  const [pickupBranch, setPickupBranch] = useState<string>(searchParams.get('pickupBranch') || '');
  const [returnBranch, setReturnBranch] = useState<string>(
    searchParams.get('returnBranch') || searchParams.get('pickupBranch') || '',
  );
  const [pickupAt, setPickupAt] = useState<string>(searchParams.get('pickupAt') || '');
  const [returnAt, setReturnAt] = useState<string>(searchParams.get('returnAt') || '');

  const [models, setModels] = useState<VehicleModel[]>(FALLBACK_MODELS);
  const [selectedType, setSelectedType] = useState<string>('ALL');
  const [sortOrder, setSortOrder] = useState<SortOrder>('DEFAULT');
  const [loading, setLoading] = useState<boolean>(true);

  const minPickupDate = new Date(Date.now() + 60 * 60 * 1000);
  const minPickup = new Date(minPickupDate.getTime() - minPickupDate.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);

  useEffect(() => {
    fetchBranches()
      .then((data) => {
        if (data && data.length > 0) setBranches(data);
      })
      .catch(() => setBranches(MOCK_BRANCHES));
  }, []);

  useEffect(() => {
    setLoading(true);
    fetchVehicleModels(selectedType === 'ALL' ? undefined : selectedType)
      .then((data) => {
        if (data && data.length > 0) {
          setModels(data);
        } else {
          const filtered =
            selectedType === 'ALL'
              ? FALLBACK_MODELS
              : FALLBACK_MODELS.filter((m) => m.vehicle_type === selectedType);
          setModels(filtered);
        }
      })
      .catch(() => {
        const filtered =
          selectedType === 'ALL'
            ? FALLBACK_MODELS
            : FALLBACK_MODELS.filter((m) => m.vehicle_type === selectedType);
        setModels(filtered);
      })
      .finally(() => setLoading(false));
  }, [selectedType]);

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
              Bảng giá minh bạch
            </span>
            <h1 className="text-3xl md:text-4xl font-bold tracking-tight">
              Danh mục xe máy đời mới
            </h1>
            <p className="text-white/75 text-sm">
              100% xe bảo dưỡng định kỳ, tặng kèm 2 mũ bảo hiểm đạt chuẩn CR, áo mưa và giá đỡ điện thoại.
            </p>
          </div>

          {/* Inline Itinerary Selector */}
          <div className="bg-white text-zinc-900 p-4 rounded-2xl shadow-lg grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="border border-zinc-200 rounded-xl px-3 py-2 bg-zinc-50">
              <label className="flex items-center gap-1 text-[11px] font-bold uppercase text-zinc-500 mb-1">
                <MapPin className="w-3 h-3 text-amber-600" /> Trạm nhận
              </label>
              <select
                value={pickupBranch}
                onChange={(e) => setPickupBranch(e.target.value)}
                className="w-full text-xs font-bold bg-transparent focus:outline-none text-zinc-900"
              >
                <option value="">-- Chọn trạm nhận --</option>
                {branches.map((b) => (
                  <option key={b.branch_id} value={b.branch_id}>
                    {b.branch_name}
                  </option>
                ))}
              </select>
            </div>

            <div className="border border-zinc-200 rounded-xl px-3 py-2 bg-zinc-50">
              <label className="flex items-center gap-1 text-[11px] font-bold uppercase text-zinc-500 mb-1">
                <MapPin className="w-3 h-3 text-amber-600" /> Trạm trả
              </label>
              <select
                value={returnBranch}
                onChange={(e) => setReturnBranch(e.target.value)}
                className="w-full text-xs font-bold bg-transparent focus:outline-none text-zinc-900"
              >
                <option value="">-- Chọn trạm trả --</option>
                {branches.map((b) => (
                  <option key={b.branch_id} value={b.branch_id}>
                    {b.branch_name}
                  </option>
                ))}
              </select>
            </div>

            <div className="border border-zinc-200 rounded-xl px-3 py-2 bg-zinc-50">
              <label className="block text-[11px] font-bold uppercase text-zinc-500 mb-1">
                Thời gian nhận
              </label>
              <DateTimeField
                label="Thời gian nhận"
                value={pickupAt}
                min={minPickup}
                onChange={setPickupAt}
                controlClassName="text-xs font-bold bg-transparent focus:outline-none text-zinc-900"
              />
            </div>

            <div className="border border-zinc-200 rounded-xl px-3 py-2 bg-zinc-50">
              <label className="block text-[11px] font-bold uppercase text-zinc-500 mb-1">
                Thời gian trả {rentalDays > 0 ? `(${rentalDays} ngày)` : ''}
              </label>
              <DateTimeField
                label="Thời gian trả"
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
            {TYPE_TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setSelectedType(tab.key)}
                className={`px-4 py-2 text-sm font-bold rounded-xl transition whitespace-nowrap ${
                  selectedType === tab.key
                    ? 'bg-[#141419] text-[#ffc709] shadow-sm'
                    : 'bg-white border border-[#ebebef] text-[#6a6a74] hover:border-[#ffc709] hover:text-[#141419]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <SlidersHorizontal className="w-4 h-4 text-zinc-500" aria-hidden="true" />
            <label htmlFor="sort-vehicles" className="text-xs font-semibold text-zinc-500">
              Sắp xếp:
            </label>
            <select
              id="sort-vehicles"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as SortOrder)}
              className="text-xs font-bold bg-white border border-zinc-200 rounded-xl px-3 py-2 text-zinc-800 focus:outline-none focus:border-amber-500"
            >
              <option value="DEFAULT">Nổi bật</option>
              <option value="PRICE_ASC">Giá thấp đến cao</option>
              <option value="PRICE_DESC">Giá cao đến thấp</option>
            </select>
          </div>
        </div>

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
            <p className="text-base font-bold text-zinc-800">Không tìm thấy dòng xe phù hợp.</p>
            <button
              type="button"
              onClick={() => setSelectedType('ALL')}
              className="inline-flex items-center px-5 py-2.5 rounded-xl bg-zinc-950 text-amber-400 text-sm font-bold"
            >
              Xem tất cả dòng xe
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
                      {m.thumbnail_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={m.thumbnail_url}
                          alt={m.model_name}
                          className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300 drop-shadow-[0_12px_16px_rgba(0,0,0,0.10)]"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-zinc-400 text-xs">
                          Chưa có ảnh
                        </div>
                      )}
                      <span
                        className={`absolute top-3 left-3 text-[10px] font-bold px-2.5 py-1 rounded-full uppercase tracking-wider ${
                          isElectric
                            ? 'bg-[#12a05c] text-white'
                            : 'bg-[#141419] text-[#ffc709]'
                        }`}
                      >
                        {TYPE_LABELS[m.vehicle_type] || m.vehicle_type}
                        {m.displacement ? ` • ${m.displacement}cc` : ''}
                      </span>
                      <span className="absolute top-3 right-3 bg-white border border-[#ebebef] text-[#141419] text-[10px] font-bold px-2.5 py-1 rounded-full shadow-sm">
                        Bằng {needsA ? 'A' : 'A1'}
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
                        <span>Miễn phí 2 mũ bảo hiểm + Áo mưa + Giá đỡ</span>
                      </div>
                      <div className="text-xs font-medium text-[#6a6a74] flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#12a05c] shrink-0" />
                        <span>1 ngày thuê = 24h • Cứu hộ 24/7</span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-[#ebebef] space-y-3">
                    <div className="flex items-baseline justify-between">
                      <div>
                        <span className="text-2xl font-bold text-[#141419]">
                          {Number(m.daily_rent_price).toLocaleString('vi-VN')}đ
                        </span>
                        <span className="text-xs text-[#8a8a94]"> /ngày</span>
                      </div>
                      {rentalDays > 0 && (
                        <span className="text-xs font-bold text-[#7A5100] bg-[#ffc709]/20 px-2.5 py-1 rounded-lg">
                          ~{(Number(m.daily_rent_price) * rentalDays).toLocaleString('vi-VN')}đ / {rentalDays} ngày
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <Link
                        href={detailHref}
                        className="flex items-center justify-center py-2.5 px-3 border border-[#ced4da] hover:border-[#141419] text-[#141419] text-xs font-bold rounded-xl transition"
                      >
                        Xem chi tiết
                      </Link>
                      <Link
                        href={`/booking?${bookingParams.toString()}`}
                        className={`flex items-center justify-center gap-1 py-2.5 px-3 text-xs font-bold rounded-xl shadow-sm transition ${
                          isElectric
                            ? 'bg-[#12a05c] hover:bg-[#0F884E] text-white'
                            : 'bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419]'
                        }`}
                      >
                        Đặt ngay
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
  return (
    <Suspense fallback={<div className="p-12 text-center text-zinc-400">Đang tải danh mục xe...</div>}>
      <VehiclesContent />
    </Suspense>
  );
}
