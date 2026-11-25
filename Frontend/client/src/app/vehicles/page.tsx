'use client';

import { useState, useEffect, Suspense } from 'react';
import Navbar from '@/components/Navbar';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { fetchVehicleModels, VehicleModel } from '@/services/api';
import { MOCK_VEHICLE_MODELS } from '../../../../mock-data';

const FALLBACK_MODELS: VehicleModel[] = MOCK_VEHICLE_MODELS;

function VehiclesContent() {
  const searchParams = useSearchParams();
  const pickupBranch = searchParams.get('pickupBranch') || 'b0000000-0000-0000-0000-000000000001';
  const returnBranch = searchParams.get('returnBranch') || pickupBranch;
  const pickupAt = searchParams.get('pickupAt') || '';
  const returnAt = searchParams.get('returnAt') || '';

  const [models, setModels] = useState<VehicleModel[]>(FALLBACK_MODELS);
  const [selectedType, setSelectedType] = useState<string>('ALL');
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    setLoading(true);
    fetchVehicleModels(selectedType === 'ALL' ? undefined : selectedType)
      .then((data) => {
        if (data && data.length > 0) {
          setModels(data);
        } else {
          const filtered = selectedType === 'ALL'
            ? FALLBACK_MODELS
            : FALLBACK_MODELS.filter((m) => m.vehicle_type === selectedType);
          setModels(filtered);
        }
      })
      .catch((err) => {
        console.warn('API fetch models fallback:', err);
        const filtered = selectedType === 'ALL'
          ? FALLBACK_MODELS
          : FALLBACK_MODELS.filter((m) => m.vehicle_type === selectedType);
        setModels(filtered);
      })
      .finally(() => setLoading(false));
  }, [selectedType]);

  const typeTabs = [
    { key: 'ALL', label: 'Tất cả' },
    { key: 'SCOOTER', label: 'Xe tay ga' },
    { key: 'SEMI_AUTOMATIC', label: 'Xe số phổ thông' },
    { key: 'MANUAL_CLUTCH', label: 'Xe côn tay phượt' },
    { key: 'ELECTRIC', label: 'Xe máy điện' },
  ];

  const typeLabels: Record<string, string> = {
    SCOOTER: 'Xe tay ga',
    SEMI_AUTOMATIC: 'Xe số',
    MANUAL_CLUTCH: 'Côn tay',
    ELECTRIC: 'Xe điện',
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      <Navbar />

      <main className="max-w-6xl mx-auto py-12 px-4 space-y-8">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-4">
          <div>
            <h1 className="text-3xl font-black text-slate-900 tracking-tight">Danh mục xe máy đời mới</h1>
            <p className="text-slate-500 text-sm mt-1">
              Cam kết xe bảo dưỡng định kỳ 3.000km, tặng kèm 2 mũ bảo hiểm đạt chuẩn CR, áo mưa & giá đỡ điện thoại.
            </p>
          </div>
          {pickupAt && returnAt && (
            <div className="bg-white border border-slate-200 px-4 py-2 rounded-xl text-xs text-slate-600 flex items-center gap-2 shadow-sm">
              <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
              <span>Lịch thuê: {new Date(pickupAt).toLocaleDateString('vi-VN')} &rarr; {new Date(returnAt).toLocaleDateString('vi-VN')}</span>
            </div>
          )}
        </div>

        {/* Filter Bar */}
        <div className="flex gap-2 pb-2 overflow-x-auto border-b border-slate-200">
          {typeTabs.map((tab) => (
            <button
              key={tab.key}
              onClick={() => setSelectedType(tab.key)}
              className={`px-4 py-2 text-sm font-semibold rounded-xl transition whitespace-nowrap ${
                selectedType === tab.key
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                  : 'text-slate-600 hover:bg-slate-200/60'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Vehicles Grid */}
        {loading ? (
          <div className="text-center py-16 text-slate-400">Đang tải danh mục xe...</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {models.map((m) => {
              const bookingParams = new URLSearchParams({
                modelId: m.model_id,
                pickupBranch,
                returnBranch,
                ...(pickupAt ? { pickupAt } : {}),
                ...(returnAt ? { returnAt } : {}),
              });

              return (
                <div
                  key={m.model_id}
                  className="border border-slate-200 rounded-3xl p-6 bg-white space-y-4 hover:shadow-xl transition-all duration-300 flex flex-col justify-between group"
                >
                  <div className="space-y-4">
                    <div className="relative h-48 bg-slate-100 rounded-2xl overflow-hidden">
                      {m.thumbnail_url ? (
                        <img
                          src={m.thumbnail_url}
                          alt={m.model_name}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-slate-400 text-xs">
                          Chưa có ảnh
                        </div>
                      )}
                      <span className="absolute top-3 left-3 bg-slate-900/80 backdrop-blur text-white text-[10px] font-bold px-2.5 py-1 rounded-full uppercase tracking-wider">
                        {typeLabels[m.vehicle_type] || m.vehicle_type}
                        {m.displacement ? ` • ${m.displacement}cc` : ''}
                      </span>
                    </div>

                    <div>
                      <span className="text-xs font-bold text-indigo-600 uppercase tracking-wider">{m.brand}</span>
                      <h3 className="text-lg font-black text-slate-900 group-hover:text-indigo-600 transition">
                        {m.model_name}
                      </h3>
                      <p className="text-xs text-slate-500 mt-1 line-clamp-2">{m.description}</p>
                    </div>

                    <div className="p-3 bg-slate-50 rounded-xl space-y-1">
                      <div className="text-[11px] font-semibold text-slate-600 flex items-center gap-1.5">
                        <span className="text-emerald-500">✓</span> Miễn phí 2 nón bảo hiểm + Áo mưa + Giá đỡ
                      </div>
                      <div className="text-[11px] font-semibold text-slate-600 flex items-center gap-1.5">
                        <span className="text-emerald-500">✓</span> Cứu hộ khẩn cấp 24/7 toàn quốc
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-between items-center pt-4 border-t border-slate-100">
                    <div>
                      <span className="text-2xl font-black text-slate-900">
                        {Number(m.daily_rent_price).toLocaleString('vi-VN')}đ
                      </span>
                      <span className="text-xs text-slate-400"> /ngày</span>
                    </div>
                    <Link
                      href={`/booking?${bookingParams.toString()}`}
                      className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-md shadow-indigo-600/20 transition"
                    >
                      Đặt xe này &rarr;
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}

export default function VehiclesPage() {
  return (
    <Suspense fallback={<div className="p-12 text-center text-slate-400">Đang tải...</div>}>
      <VehiclesContent />
    </Suspense>
  );
}
