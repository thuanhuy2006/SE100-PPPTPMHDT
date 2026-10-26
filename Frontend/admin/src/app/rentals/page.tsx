/**
 * ============================================================================
 * ROUTE: /rentals (RENTAL AGREEMENTS MANAGEMENT)
 * ============================================================================
 * Objective: List agreements with status filter and vehicle assignment action.
 *
 * TODO [ADMIN-PAGE-RENTALS]:
 * 1. Filter bar:
 *    - Status tabs: [Tất cả, PENDING_DEPOSIT, CONFIRMED, CHECKED_OUT, COMPLETED, CANCELLED].
 *    - Branch selector (lọc theo trạm nhận/trả).
 * 2. Table columns:
 *    - Mã hợp đồng, Khách hàng (Tên, SĐT), Chi nhánh nhận/trả, Khung giờ, Tổng tiền, Trạng thái.
 * 3. Modal Gán xe vật lý (Assign Vehicle):
 *    - For CONFIRMED agreements without assigned `vehicle_id`:
 *    - Nút "Gán biển số xe" -> Mở modal danh sách xe AVAILABLE tại trạm -> POST /api/v1/rental-agreements/assign-vehicle.
 * ============================================================================
 */
export default function RentalsAdminPage() {
  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Quản lý hợp đồng thuê xe</h1>
          <p className="text-slate-500 text-sm">Theo dõi tiến độ đơn, gán xe vật lý và kiểm tra thanh toán</p>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
        <table className="w-full text-left text-sm text-slate-600">
          <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b border-slate-200">
            <tr>
              <th className="px-6 py-4">Mã đơn</th>
              <th className="px-6 py-4">Khách hàng</th>
              <th className="px-6 py-4">Chi nhánh</th>
              <th className="px-6 py-4">Thời gian thuê</th>
              <th className="px-6 py-4">Xe gán</th>
              <th className="px-6 py-4">Trạng thái</th>
              <th className="px-6 py-4">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <tr>
              <td className="px-6 py-4 font-mono font-bold text-slate-800">#AG-882194</td>
              <td className="px-6 py-4">
                <div className="font-bold text-slate-800">Nguyễn Văn A</div>
                <div className="text-xs text-slate-400">0912345678</div>
              </td>
              <td className="px-6 py-4">Trạm Q.1 &rarr; Trạm Q.1</td>
              <td className="px-6 py-4 text-xs">01/11 - 03/11/2026</td>
              <td className="px-6 py-4">
                <span className="text-xs text-amber-600 font-semibold bg-amber-50 px-2 py-1 rounded">Chưa gán xe</span>
              </td>
              <td className="px-6 py-4">
                <span className="px-2.5 py-1 bg-emerald-100 text-emerald-800 text-xs font-bold rounded-full">
                  CONFIRMED
                </span>
              </td>
              <td className="px-6 py-4">
                <button className="text-xs font-bold text-indigo-600 hover:text-indigo-800">
                  Gán xe &rarr;
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
