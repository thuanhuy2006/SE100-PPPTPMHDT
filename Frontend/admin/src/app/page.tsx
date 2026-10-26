/**
 * ============================================================================
 * ROUTE: / (ADMIN DASHBOARD / EXECUTIVE KPI OVERVIEW)
 * ============================================================================
 * Style: Modern Enterprise (Dark Navy Sidebar + Clean Light Canvas)
 *
 * TODO [ADMIN-PAGE-DASHBOARD]:
 * 1. Fetch KPI metrics: GET /api/v1/reports/dashboard.
 *    - Total vehicles, Rented vehicles, Active agreements, Utilization rate.
 * 2. Fetch revenue breakdown: GET /api/v1/reports/revenue-by-branch.
 * 3. Quick Actions:
 *    - Nút "Bàn giao xe (Check-out)" -> `/operations/checkout`.
 *    - Nút "Tiếp nhận trả xe (Check-in)" -> `/operations/checkin`.
 *    - Nút "Tạo lệnh điều chuyển xe" -> `/transfers/create`.
 * 4. Critical Alerts:
 *    - Cảnh báo trạm bãi sắp đầy (> 85% target_capacity_rate).
 *    - Cảnh báo xe sắp hết hạn bảo hiểm TNDS (< 15 ngày).
 * ============================================================================
 */
import Link from 'next/link';

export default function AdminDashboardPage() {
  return (
    <div className="space-y-8">
      {/* Page Header */}
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Bảng điều khiển trung tâm</h1>
          <p className="text-slate-500 text-sm">Giám sát hoạt động toàn bộ chi nhánh và đội xe theo thời gian thực</p>
        </div>
        <div className="flex gap-3">
          <Link
            href="/operations/checkout"
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-lg shadow-sm transition"
          >
            + Giao xe (Check-out)
          </Link>
          <Link
            href="/operations/checkin"
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-lg shadow-sm transition"
          >
            + Nhận xe (Check-in)
          </Link>
        </div>
      </div>

      {/* KPI Cards Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-2">
          <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Tổng số xe</span>
          <div className="text-3xl font-black text-slate-900">120</div>
          <span className="text-xs text-emerald-600 font-medium">● 84 xe đang cho thuê</span>
        </div>
        <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-2">
          <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Tỷ lệ khai thác</span>
          <div className="text-3xl font-black text-indigo-600">70.0%</div>
          <span className="text-xs text-slate-500 font-medium">Mục tiêu: &ge; 65%</span>
        </div>
        <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-2">
          <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Hợp đồng hoạt động</span>
          <div className="text-3xl font-black text-slate-900">76</div>
          <span className="text-xs text-amber-600 font-medium">● 8 đơn chờ khách nhận</span>
        </div>
        <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-2">
          <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Doanh thu tháng này</span>
          <div className="text-3xl font-black text-slate-900">245.5M</div>
          <span className="text-xs text-emerald-600 font-medium">&uarr; 12% so với tháng trước</span>
        </div>
      </div>

      {/* Capacity & Transfers Alert */}
      <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-4">
        <h2 className="text-base font-bold text-slate-800">Cảnh báo sức chứa bãi xe các chi nhánh</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
          <div className="p-4 bg-slate-50 rounded-lg border border-slate-200">
            <span className="font-bold text-slate-700 block">Chi nhánh Quận 1</span>
            <div className="mt-2 text-xs text-slate-500">
              Đang chứa: <strong>42 / 50 xe</strong> (84%)
            </div>
            <div className="w-full bg-slate-200 h-2 rounded-full mt-2 overflow-hidden">
              <div className="bg-amber-500 h-2 rounded-full" style={{ width: '84%' }}></div>
            </div>
          </div>
          <div className="p-4 bg-slate-50 rounded-lg border border-slate-200">
            <span className="font-bold text-slate-700 block">Chi nhánh Thủ Đức</span>
            <div className="mt-2 text-xs text-slate-500">
              Đang chứa: <strong>25 / 50 xe</strong> (50%)
            </div>
            <div className="w-full bg-slate-200 h-2 rounded-full mt-2 overflow-hidden">
              <div className="bg-emerald-500 h-2 rounded-full" style={{ width: '50%' }}></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
