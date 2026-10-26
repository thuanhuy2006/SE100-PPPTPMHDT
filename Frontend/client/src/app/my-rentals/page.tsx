/**
 * ============================================================================
 * ROUTE: /my-rentals (CUSTOMER BOOKING HISTORY)
 * ============================================================================
 * Objective: Lists all agreements made by the authenticated customer.
 *
 * TODO [CLIENT-PAGE-MY-RENTALS]:
 * 1. Auth check: Customer must be logged in.
 * 2. Fetch agreements: GET /api/v1/rental-agreements?customerId={currentCustomerId}
 * 3. Status Filters: [Tất cả, Chờ cọc, Đã xác nhận, Đang thuê, Đã hoàn tất, Đã hủy].
 * 4. Item summary: Pickup branch, Return branch, Dates, Status Badge, Total Amount.
 * ============================================================================
 */
import Link from 'next/link';

export default function MyRentalsPage() {
  return (
    <div className="max-w-4xl mx-auto py-12 px-4 space-y-8">
      <div>
        <h1 className="text-3xl font-extrabold text-slate-900">Lịch sử thuê xe của tôi</h1>
        <p className="text-slate-500 text-sm">Quản lý và tra cứu tiến độ các hợp đồng thuê xe</p>
      </div>

      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex justify-between items-center">
          <div>
            <span className="text-xs font-mono text-slate-400">#AG-882194</span>
            <h3 className="font-bold text-slate-800">Honda Vision 2024 (1 xe)</h3>
            <p className="text-xs text-slate-500">Trạm Quận 1 &rarr; Trạm Quận 1 (01/11/2026 - 03/11/2026)</p>
          </div>
          <span className="px-3 py-1 bg-emerald-100 text-emerald-700 text-xs font-bold rounded-full">
            ĐÃ XÁC NHẬN CỌC
          </span>
        </div>
        <div className="flex justify-between items-center pt-4 border-t border-slate-100 text-sm">
          <span className="text-slate-500">Đã cọc: <strong>135.000đ</strong> • Còn lại: <strong>315.000đ</strong></span>
          <Link href="/my-rentals/AG-882194" className="text-indigo-600 font-bold hover:underline">
            Chi tiết hợp đồng &rarr;
          </Link>
        </div>
      </div>
    </div>
  );
}
