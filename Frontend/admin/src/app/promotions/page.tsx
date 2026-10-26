/**
 * ============================================================================
 * ROUTE: /promotions (DISCOUNT VOUCHERS MANAGEMENT)
 * ============================================================================
 * Objective: Manage discount voucher codes and track campaign redemptions.
 *
 * TODO [ADMIN-PAGE-PROMOTIONS]:
 * 1. Query vouchers: GET /api/v1/promotions.
 * 2. Table: Code, Discount Type (% or Fixed VNĐ), Value, Min rental amount, Usage limit, Used count, Status.
 * 3. Modal Create Voucher: Form calling POST /api/v1/promotions.
 * ============================================================================
 */
export default function PromotionsAdminPage() {
  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Quản lý mã khuyến mãi & Voucher</h1>
          <p className="text-slate-500 text-sm">Thiết lập các chiến dịch giảm giá kích cầu thuê xe</p>
        </div>
        <button className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-lg shadow-sm transition">
          + Tạo mã khuyến mãi mới
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
        <table className="w-full text-left text-sm text-slate-600">
          <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b border-slate-200">
            <tr>
              <th className="px-6 py-4">Mã Code</th>
              <th className="px-6 py-4">Mức giảm</th>
              <th className="px-6 py-4">Đơn tối thiểu</th>
              <th className="px-6 py-4">Lượt dùng</th>
              <th className="px-6 py-4">Thời hạn</th>
              <th className="px-6 py-4">Trạng thái</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <tr>
              <td className="px-6 py-4 font-mono font-bold text-indigo-600">HELLOSUMMER2026</td>
              <td className="px-6 py-4 font-bold text-slate-800">10% (Tối đa 100k)</td>
              <td className="px-6 py-4 text-xs">300.000 VNĐ</td>
              <td className="px-6 py-4 font-mono text-xs">12 / 500</td>
              <td className="px-6 py-4 text-xs">01/06 - 31/08/2026</td>
              <td className="px-6 py-4">
                <span className="px-2.5 py-1 bg-emerald-100 text-emerald-800 text-xs font-bold rounded-full">
                  ACTIVE
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
