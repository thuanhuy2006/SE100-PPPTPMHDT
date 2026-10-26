/**
 * ============================================================================
 * ROUTE: /fleet/branches (BRANCH DEPOTS & CAPACITY MONITORING)
 * ============================================================================
 * Objective: Track depot capacity rates and prevent overflow.
 *
 * TODO [ADMIN-PAGE-FLEET-BRANCHES]:
 * 1. Query branches: GET /api/v1/branches.
 * 2. Visual Capacity Bars:
 *    - Current vehicles / max_capacity.
 *    - Target capacity rate marker (85%).
 * 3. Actions: Add new branch or edit max_capacity (Admin only).
 * ============================================================================
 */
export default function FleetBranchesPage() {
  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Chi nhánh & Sức chứa bãi đỗ xe</h1>
          <p className="text-slate-500 text-sm">Giám sát sức chứa tối đa và tỷ lệ lấp đầy mục tiêu của từng trạm</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex justify-between items-start">
            <div>
              <h3 className="font-bold text-slate-800 text-base">Chi nhánh Quận 1</h3>
              <p className="text-xs text-slate-400">123 Nguyễn Thị Minh Khai, P. Bến Thành, Q.1</p>
            </div>
            <span className="px-2.5 py-1 bg-emerald-100 text-emerald-800 text-xs font-bold rounded-full">
              ACTIVE
            </span>
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="flex justify-between text-xs text-slate-600 font-semibold">
              <span>Sức chứa bãi: 42 / 50 xe</span>
              <span className="text-amber-600 font-bold">84% (Gần ngưỡng mục tiêu)</span>
            </div>
            <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
              <div className="bg-amber-500 h-full rounded-full" style={{ width: '84%' }}></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
