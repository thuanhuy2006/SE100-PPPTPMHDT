/**
 * ============================================================================
 * ROUTE: /debts (RECEIVABLE DEBTS & PENALTY COLLECTION)
 * ============================================================================
 * Objective: Track unpaid damage compensations, fines, and auto-release customer restrictions.
 *
 * TODO [ADMIN-PAGE-DEBTS]:
 * 1. Query debts: GET /api/v1/debts?status=UNPAID.
 * 2. Table: Customer name/phone, Agreement ID, Debt type (DAMAGE_COMPENSATION, LOST_ACCESSORY, TRAFFIC_FINE), Amount, Status.
 * 3. Settle Debt action:
 *    - Click "Thu nợ tại quầy" -> PUT /api/v1/debts/{id} (status: PAID).
 *    - Automatically unlocks customer if all debts are cleared.
 * ============================================================================
 */
export default function DebtsAdminPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Quản lý công nợ bồi thường & Phạt vi phạm</h1>
        <p className="text-slate-500 text-sm">Theo dõi các khoản bồi thường trầy xước, mất phụ kiện và quyết toán tại quầy</p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
        <table className="w-full text-left text-sm text-slate-600">
          <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b border-slate-200">
            <tr>
              <th className="px-6 py-4">Khách hàng</th>
              <th className="px-6 py-4">Hợp đồng</th>
              <th className="px-6 py-4">Khoản mục phạt</th>
              <th className="px-6 py-4">Số tiền</th>
              <th className="px-6 py-4">Trạng thái</th>
              <th className="px-6 py-4">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <tr>
              <td className="px-6 py-4">
                <div className="font-bold text-slate-800">Trần Văn C</div>
                <div className="text-xs text-slate-400">0933221100</div>
              </td>
              <td className="px-6 py-4 font-mono text-xs">#AG-77123</td>
              <td className="px-6 py-4 text-xs">Bể gương chiếu hậu & mất 1 mũ bảo hiểm</td>
              <td className="px-6 py-4 font-bold text-rose-600">350.000 VNĐ</td>
              <td className="px-6 py-4">
                <span className="px-2.5 py-1 bg-rose-100 text-rose-800 text-xs font-bold rounded-full">
                  UNPAID
                </span>
              </td>
              <td className="px-6 py-4">
                <button className="px-3 py-1.5 bg-emerald-600 text-white text-xs font-semibold rounded-lg hover:bg-emerald-700 transition">
                  Xác nhận đã thu
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
