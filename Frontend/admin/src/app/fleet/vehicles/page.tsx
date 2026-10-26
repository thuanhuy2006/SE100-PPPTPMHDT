/**
 * ============================================================================
 * ROUTE: /fleet/vehicles (PHYSICAL FLEET MANAGEMENT)
 * ============================================================================
 * Objective: Track physical motorcycles, license plates, ODO, and insurance.
 *
 * TODO [ADMIN-PAGE-FLEET-VEHICLES]:
 * 1. Filter: Branch, Model, Status [AVAILABLE, RESERVED, RENTED, MAINTENANCE, IN_TRANSIT, CLEANING].
 * 2. Table: License plate, Model name, Branch location, Current ODO, Insurance expiry date, Status.
 * 3. Modal Add Vehicle: Form to register new physical vehicle unit.
 * 4. Actions: Quick update status (e.g. from CLEANING -> AVAILABLE, or AVAILABLE -> MAINTENANCE).
 * ============================================================================
 */
export default function FleetVehiclesPage() {
  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Quản lý đội xe vật lý</h1>
          <p className="text-slate-500 text-sm">Theo dõi biển số xe, số km ODO và hạn bảo hiểm bắt buộc TNDS</p>
        </div>
        <button className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-lg shadow-sm transition">
          + Thêm xe mới vào đội
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
        <table className="w-full text-left text-sm text-slate-600">
          <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b border-slate-200">
            <tr>
              <th className="px-6 py-4">Biển số</th>
              <th className="px-6 py-4">Dòng xe</th>
              <th className="px-6 py-4">Chi nhánh hiện tại</th>
              <th className="px-6 py-4">Số ODO</th>
              <th className="px-6 py-4">Hạn bảo hiểm</th>
              <th className="px-6 py-4">Trạng thái</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <tr>
              <td className="px-6 py-4 font-mono font-bold text-slate-900">59-X3 888.88</td>
              <td className="px-6 py-4 font-medium text-slate-800">Honda Vision 2024</td>
              <td className="px-6 py-4 text-slate-600">Chi nhánh Quận 1</td>
              <td className="px-6 py-4 font-mono">12.500 km</td>
              <td className="px-6 py-4 text-xs">31/12/2026</td>
              <td className="px-6 py-4">
                <span className="px-2.5 py-1 bg-emerald-100 text-emerald-800 text-xs font-bold rounded-full">
                  AVAILABLE
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
