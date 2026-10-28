'use client';
import Navbar from '@/components/Navbar';

import Link from 'next/link';

export default function MyRentalsPage() {
  const sampleRentals = [
    {
      id: 'agr-thuan-demo-01',
      model: 'Honda Vision 2024 Smartkey',
      plate: '59-B1 111.11',
      route: 'Chi nhánh Quận 1 (TP.HCM) ➔ Chi nhánh Quận 1',
      dates: '28/10/2026 - 31/10/2026 (3 ngày)',
      status: 'CONFIRMED',
      statusText: 'ĐÃ XÁC NHẬN CỌC',
      deposit: '121.500đ',
      remaining: '283.500đ',
    },
    {
      id: 'agr-trang-demo-02',
      model: 'Yamaha Exciter 155 VVA',
      plate: '29-P1 678.90',
      route: 'Chi nhánh Cầu Giấy (Hà Nội) ➔ Chi nhánh Cầu Giấy',
      dates: '15/10/2026 - 17/10/2026 (2 ngày)',
      status: 'COMPLETED',
      statusText: 'ĐÃ HOÀN TẤT TRẢ XE',
      deposit: '120.000đ',
      remaining: '0đ',
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      <Navbar />

      <main className="max-w-4xl mx-auto py-12 px-4 space-y-8">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-indigo-600 bg-indigo-50 px-3 py-1 rounded-full">
            Quản lý hành trình
          </span>
          <h1 className="text-3xl font-black text-slate-900 mt-2">Đơn thuê xe của tôi</h1>
          <p className="text-slate-500 text-sm">Tra cứu chi tiết hợp đồng, thông tin cọc và lịch trình nhận xe.</p>
        </div>

        <div className="space-y-4">
          {sampleRentals.map((r) => (
            <div key={r.id} className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4 hover:shadow-md transition">
              <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-2">
                <div>
                  <span className="text-[11px] font-mono font-bold text-slate-400">MÃ: {r.id}</span>
                  <h3 className="text-lg font-black text-slate-900">{r.model}</h3>
                  <p className="text-xs text-slate-500 mt-0.5">{r.route} • {r.dates}</p>
                </div>
                <span className={`px-3 py-1 text-xs font-black rounded-full border ${
                  r.status === 'CONFIRMED'
                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                    : 'bg-slate-100 text-slate-700 border-slate-200'
                }`}>
                  ✓ {r.statusText}
                </span>
              </div>

              <div className="flex justify-between items-center pt-4 border-t border-slate-100 text-xs">
                <span className="text-slate-600">
                  Đã cọc online (30%): <strong className="text-indigo-600">{r.deposit}</strong> • Còn lại tại quầy (70%): <strong className="text-slate-800">{r.remaining}</strong>
                </span>
                <Link href={`/my-rentals/${r.id}`} className="text-indigo-600 hover:text-indigo-800 font-bold">
                  Xem chi tiết &rarr;
                </Link>
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
