/**
 * ============================================================================
 * ROUTE: /vehicles (VEHICLE CATALOG & FILTERING)
 * ============================================================================
 * Objective: Display all motorcycle models with filters and real-time availability.
 *
 * TODO [CLIENT-PAGE-VEHICLES]:
 * 1. Filter bar:
 *    - Type tabs: [Tất cả, Xe ga (SCOOTER), Xe số (SEMI_AUTOMATIC), Côn tay (MANUAL_CLUTCH), Xe điện (ELECTRIC)].
 *    - Price range slider (min - max daily_rent_price).
 *    - Branch selector (lọc xe theo trạm lấy).
 * 2. API integration:
 *    - GET /api/v1/vehicle-models?type=...&branchId=...
 *    - If pickupAt & returnAt are provided in query params, call:
 *      GET /api/v1/rental-agreements/check-availability?modelId=...&branchId=...
 * 3. Card Item:
 *    - Thumbnail image, Model name, Brand, Displacement (cc).
 *    - Daily price (VNĐ/ngày).
 *    - Free accessories tag: "Tặng 2 mũ bảo hiểm + Áo mưa + Giá đỡ".
 *    - Button: "Đặt xe này" -> navigates to `/booking?modelId=...`
 * ============================================================================
 */
import Link from 'next/link';

export default function VehiclesPage() {
  return (
    <div className="max-w-6xl mx-auto py-12 px-4 space-y-8">
      <div>
        <h1 className="text-3xl font-extrabold text-slate-900">Danh mục xe máy cho thuê</h1>
        <p className="text-slate-500 text-sm">Toàn bộ xe được kiểm định định kỳ, cam kết đời mới 100%</p>
      </div>

      {/* TODO [UI-FILTER-01]: Vehicle category filters */}
      <div className="flex gap-2 pb-2 overflow-x-auto border-b border-slate-200">
        <button className="px-4 py-2 text-sm font-semibold rounded-lg bg-indigo-600 text-white">Tất cả</button>
        <button className="px-4 py-2 text-sm font-medium rounded-lg text-slate-600 hover:bg-slate-100">Xe tay ga</button>
        <button className="px-4 py-2 text-sm font-medium rounded-lg text-slate-600 hover:bg-slate-100">Xe số phổ thông</button>
        <button className="px-4 py-2 text-sm font-medium rounded-lg text-slate-600 hover:bg-slate-100">Xe côn tay phượt</button>
        <button className="px-4 py-2 text-sm font-medium rounded-lg text-slate-600 hover:bg-slate-100">Xe máy điện</button>
      </div>

      {/* Placeholder Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="border border-slate-200 rounded-2xl p-6 bg-white space-y-4 hover:shadow-lg transition">
          <div className="h-40 bg-slate-100 rounded-xl flex items-center justify-center text-slate-400 text-sm">
            [Ảnh xe đại diện]
          </div>
          <div>
            <span className="text-xs font-bold text-indigo-600 uppercase">Xe ga • 110cc</span>
            <h3 className="text-lg font-bold text-slate-800">Honda Vision 2024</h3>
          </div>
          <div className="flex justify-between items-baseline pt-4 border-t border-slate-100">
            <div>
              <span className="text-2xl font-extrabold text-slate-900">150.000đ</span>
              <span className="text-xs text-slate-400"> /ngày</span>
            </div>
            <Link
              href="/vehicles/vision-2024"
              className="px-4 py-2 bg-slate-900 text-white text-sm font-semibold rounded-lg hover:bg-indigo-600 transition"
            >
              Xem chi tiết
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
