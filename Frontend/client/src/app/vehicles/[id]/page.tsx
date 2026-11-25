'use client';

/**
 * ============================================================================
 * ROUTE: /vehicles/[id] (VEHICLE MODEL DETAILS)
 * ============================================================================
 * Objective: Detailed vehicle specifications, rental policy, and direct booking trigger.
 *
 * [CLIENT-PAGE-VEHICLE-DETAIL]:
 * 1. [done] Fetch model detail via GET /api/v1/vehicle-models/{id}
 * 2. [done] Specifications Table:
 *    - Brand, Displacement (cc), Transmission Type, Fuel type.
 * 3. [done] Deposit & Policy notice:
 *    - Cọc trước 30% giữ xe online qua VNPAY / Chuyển khoản.
 *    - Đền bù trầy xước theo bảng giá niêm yết của hãng.
 * 4. [done] Free included accessories:
 *    - 2 Mũ bảo hiểm 1/2 đạt chuẩn CR.
 *    - 1 Áo mưa cánh dơi & 1 Giá đỡ điện thoại gắn chân gương.
 * 5. [done] Direct CTA button: "Đặt thuê mẫu xe này" -> `/booking?modelId={id}&pickupAt=..&returnAt=..`
 * ============================================================================
 */
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { fetchVehicleModelById, fetchVehicleModels } from '@/services/api';
import type { VehicleModel } from '@shared/types';

const TYPE_LABEL: Record<VehicleModel['vehicle_type'], string> = {
  SCOOTER: 'Xe tay ga',
  SEMI_AUTOMATIC: 'Xe số',
  MANUAL_CLUTCH: 'Xe côn tay',
  ELECTRIC: 'Xe máy điện',
};

const TRANSMISSION: Record<VehicleModel['vehicle_type'], string> = {
  SCOOTER: 'Tự động (CVT)',
  SEMI_AUTOMATIC: 'Số không côn',
  MANUAL_CLUTCH: 'Côn tay',
  ELECTRIC: 'Động cơ điện',
};

const fmt = (n: number) => n.toLocaleString('vi-VN') + 'đ';

function bookingHref(modelId: string): string {
  return `/booking?modelId=${encodeURIComponent(modelId)}`;
}

function ModelImage({ model, className }: { model: VehicleModel; className: string }) {
  return model.thumbnail_url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={model.thumbnail_url}
      alt={model.model_name}
      className={`${className} object-contain p-4 bg-gradient-to-b from-[#fafafa] to-white`}
    />
  ) : (
    <div className={`${className} bg-slate-100 flex items-center justify-center text-slate-400`}>
      <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="5.5" cy="17" r="3" />
        <circle cx="18.5" cy="17" r="3" />
        <path d="M8.5 17h7l-3-7h-3" />
        <path d="M15 6h2l1.5 4" />
      </svg>
    </div>
  );
}

function Check() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#D97706" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-none">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

function VehicleDetailContent({ modelId }: { modelId: string }) {
  const searchParams = useSearchParams();
  const pickupBranch = searchParams.get('pickupBranch') || '';
  const returnBranch = searchParams.get('returnBranch') || '';
  const pickupAt = searchParams.get('pickupAt') || '';
  const returnAt = searchParams.get('returnAt') || '';

  const initialDays = (() => {
    if (pickupAt && returnAt) {
      const diff = new Date(returnAt).getTime() - new Date(pickupAt).getTime();
      if (!isNaN(diff) && diff > 0) return Math.max(1, Math.min(30, Math.ceil(diff / (1000 * 60 * 60 * 24))));
    }
    return 3;
  })();

  const [model, setModel] = useState<VehicleModel | null>(null);
  const [similar, setSimilar] = useState<VehicleModel[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'notfound'>('loading');
  const [days, setDays] = useState(initialDays);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    fetchVehicleModelById(modelId)
      .then((m) => {
        if (cancelled) return;
        setModel(m);
        setStatus('ready');
        fetchVehicleModels()
          .then((all) => {
            if (cancelled) return;
            const others = all.filter((x) => x.model_id !== m.model_id && x.status === 'ACTIVE');
            const same = others.filter((x) => x.vehicle_type === m.vehicle_type);
            const rest = others.filter((x) => x.vehicle_type !== m.vehicle_type);
            setSimilar([...same, ...rest].slice(0, 3));
          })
          .catch(() => {});
      })
      .catch(() => {
        if (!cancelled) setStatus('notfound');
      });
    return () => {
      cancelled = true;
    };
  }, [modelId]);

  if (status === 'loading') {
    return (
      <div className="min-h-screen bg-slate-50">
        <Navbar />
        <main className="max-w-6xl mx-auto px-4 py-8 flex flex-col lg:flex-row gap-8 animate-pulse" aria-busy="true">
          <div className="flex-1 space-y-6">
            <div className="h-4 w-64 bg-slate-200 rounded" />
            <div className="aspect-[16/10] bg-slate-200 rounded-3xl" />
            <div className="h-9 w-2/3 bg-slate-200 rounded" />
            <div className="h-48 bg-slate-200 rounded-2xl" />
          </div>
          <div className="lg:w-[360px] h-96 bg-slate-200 rounded-3xl" />
        </main>
      </div>
    );
  }

  if (status === 'notfound' || !model) {
    return (
      <div className="min-h-screen bg-slate-50">
        <Navbar />
        <main className="max-w-6xl mx-auto px-4 py-16 text-center space-y-4">
          <h1 className="text-2xl font-extrabold text-slate-900">Không tìm thấy mẫu xe</h1>
          <p className="text-slate-600">Mẫu xe này không tồn tại hoặc đã ngừng cho thuê.</p>
          <Link href="/vehicles" className="inline-flex items-center h-12 px-6 rounded-2xl bg-amber-400 hover:bg-amber-500 text-zinc-950 font-black">
            Quay lại dòng xe
          </Link>
        </main>
      </div>
    );
  }

  const isElectric = model.vehicle_type === 'ELECTRIC';
  const hasCc = !isElectric && !!model.displacement;
  const specs: [string, string][] = [
    ['Hãng sản xuất', model.brand],
    ['Loại xe', TYPE_LABEL[model.vehicle_type]],
    ['Dung tích', hasCc ? `${model.displacement} cc` : '—'],
    ['Hộp số', TRANSMISSION[model.vehicle_type]],
    ['Bằng lái yêu cầu', isElectric || (model.displacement ?? 0) <= 125 ? 'A1 trở lên' : 'A'],
    ['Nhiên liệu', isElectric ? 'Điện' : 'Xăng'],
  ];

  const total = model.daily_rent_price * days;
  const deposit = Math.round(total * 0.3);

  const bookingQuery = new URLSearchParams({
    modelId: model.model_id,
    ...(pickupBranch ? { pickupBranch } : {}),
    ...(returnBranch ? { returnBranch } : {}),
    ...(pickupAt ? { pickupAt } : {}),
    ...(returnAt ? { returnAt } : {}),
  });

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Navbar />
      <main className="max-w-6xl mx-auto px-4 pt-8 pb-16 space-y-8">
        <nav aria-label="Breadcrumb" className="text-[13px] text-zinc-500 flex flex-wrap gap-2">
          <Link href="/vehicles" className="text-amber-700 font-semibold hover:text-amber-800">Dòng xe</Link>
          <span>/</span>
          <span>{TYPE_LABEL[model.vehicle_type]}</span>
          <span>/</span>
          <span className="text-zinc-900 font-semibold">{model.model_name}</span>
        </nav>

        <div className="flex flex-col lg:flex-row gap-8 lg:items-start">
          <section className="flex-1 min-w-0 space-y-6">
            <div className="bg-white border border-zinc-200 rounded-3xl p-4">
              <ModelImage model={model} className="w-full aspect-[16/10] rounded-2xl" />
            </div>

            <div className="space-y-2">
              <span className="inline-block text-xs font-bold text-amber-800 bg-amber-100 px-3 py-1 rounded-full">
                {TYPE_LABEL[model.vehicle_type]}
              </span>
              <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight">{model.model_name}</h1>
              {model.description && <p className="text-slate-600 leading-relaxed">{model.description}</p>}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <h2 className="text-lg font-bold">Thông số kỹ thuật</h2>
              <dl className="grid grid-cols-1 sm:grid-cols-2 sm:gap-x-6 text-sm">
                {specs.map(([k, v]) => (
                  <div key={k} className="flex justify-between py-3 border-b border-slate-100">
                    <dt className="text-slate-500">{k}</dt>
                    <dd className="font-semibold">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3.5">
                <h2 className="text-base font-bold">Tặng kèm miễn phí</h2>
                <ul className="space-y-2.5 text-sm text-slate-700">
                  {[
                    '2 mũ bảo hiểm 1/2 đạt chuẩn CR',
                    '1 áo mưa cánh dơi',
                    '1 giá đỡ điện thoại gắn chân gương',
                  ].map((t) => (
                    <li key={t} className="flex gap-2.5 items-center">
                      <Check />
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3.5">
                <h2 className="text-base font-bold">Chính sách cọc &amp; đền bù</h2>
                <ul className="list-disc pl-[18px] space-y-2.5 text-sm leading-normal text-slate-700">
                  <li>Cọc trước 30% giữ xe online qua VNPAY hoặc chuyển khoản.</li>
                  <li>Đơn được giữ 15 phút; quá hạn chưa cọc sẽ tự động hủy.</li>
                  <li>Trầy xước, hư hỏng đền bù theo bảng giá niêm yết của hãng.</li>
                  <li>Mang CCCD và bằng lái bản gốc khi nhận xe.</li>
                </ul>
              </div>
            </div>
          </section>

          <aside className="lg:w-[360px] lg:flex-none lg:sticky lg:top-24 bg-white border border-slate-200 rounded-3xl p-6 shadow-lg shadow-slate-900/5 space-y-5">
            <div className="flex items-baseline gap-1.5">
              <span className="text-3xl font-extrabold tracking-tight">{fmt(model.daily_rent_price)}</span>
              <span className="text-sm text-slate-500">/ ngày</span>
            </div>

            <div className="flex items-center justify-between gap-3 px-4 py-3 border border-slate-200 rounded-2xl">
              <span className="text-sm font-semibold">Số ngày thuê</span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  aria-label="Giảm số ngày"
                  onClick={() => setDays((d) => Math.max(1, d - 1))}
                  className="w-11 h-11 rounded-xl border border-slate-200 bg-white text-xl hover:bg-slate-50"
                >
                  −
                </button>
                <span className="min-w-[24px] text-center font-bold" aria-live="polite">{days}</span>
                <button
                  type="button"
                  aria-label="Tăng số ngày"
                  onClick={() => setDays((d) => Math.min(30, d + 1))}
                  className="w-11 h-11 rounded-xl border border-slate-200 bg-white text-xl hover:bg-slate-50"
                >
                  +
                </button>
              </div>
            </div>

            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-500">Tạm tính</dt>
                <dd className="font-semibold">{fmt(total)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Cọc giữ xe (30%)</dt>
                <dd className="font-bold text-amber-700">{fmt(deposit)}</dd>
              </div>
              <div className="flex justify-between pt-2.5 border-t border-dashed border-slate-200">
                <dt className="text-slate-500">Thanh toán khi nhận xe</dt>
                <dd className="font-semibold">{fmt(total - deposit)}</dd>
              </div>
            </dl>

            <Link
              href={`/booking?${bookingQuery.toString()}`}
              className="flex items-center justify-center h-[52px] rounded-2xl bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419] font-bold shadow-sm transition"
            >
              Đặt thuê mẫu xe này
            </Link>

            <p className="text-xs leading-normal text-slate-500 flex gap-2">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-none mt-px">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v5l3 2" />
              </svg>
              Sau khi đặt, xe được giữ 15 phút để bạn hoàn tất cọc.
            </p>
          </aside>
        </div>

        {similar.length > 0 && (
          <section className="space-y-4">
            <div className="flex items-baseline justify-between">
              <h2 className="text-xl font-bold">Mẫu xe tương tự</h2>
              <Link href="/vehicles" className="text-sm font-bold text-amber-700 hover:text-amber-800">
                Xem tất cả
              </Link>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {similar.map((m) => (
                <Link
                  key={m.model_id}
                  href={`/vehicles/${m.model_id}`}
                  className="bg-white border border-zinc-200 rounded-2xl p-4 flex flex-col gap-3 hover:border-amber-400 hover:shadow-lg transition"
                >
                  <ModelImage model={m} className="w-full aspect-[16/10] rounded-xl" />
                  <div className="space-y-1">
                    <span className="block font-bold text-[15px]">{m.model_name}</span>
                    <span className="block text-[13px] text-slate-500">
                      {TYPE_LABEL[m.vehicle_type]}
                      {m.vehicle_type !== 'ELECTRIC' && m.displacement ? ` · ${m.displacement} cc` : ''}
                    </span>
                  </div>
                  <span className="font-black text-zinc-950">{fmt(m.daily_rent_price)} / ngày</span>
                </Link>
              ))}
            </div>
          </section>
        )}
      </main>
      <Footer />
    </div>
  );
}

export default function VehicleDetailPage({ params }: { params: { id: string } }) {
  return (
    <Suspense fallback={<div className="p-12 text-center text-[#8a8a94]">Đang tải chi tiết xe...</div>}>
      <VehicleDetailContent modelId={params.id} />
    </Suspense>
  );
}
