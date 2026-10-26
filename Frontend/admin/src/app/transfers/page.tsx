/**
 * ============================================================================
 * ROUTE: /transfers (TRANSFER ORDERS LIST)
 * ============================================================================
 * Objective: Track inter-branch fleet transfers across their lifecycle.
 *
 * TODO [ADMIN-PAGE-TRANSFERS]:
 * 1. Filter: From branch, To branch, Status [PENDING, APPROVED, IN_TRANSIT, COMPLETED, CANCELLED].
 * 2. Table list with status badges:
 *    - PENDING: Vàng (Chờ duyệt).
 *    - APPROVED: Tím (Đã duyệt, chờ xuất bến).
 *    - IN_TRANSIT: Xanh dương (Đang vận chuyển).
 *    - COMPLETED: Xanh lá (Đã nhận xong).
 * 3. Link to `/transfers/create` to initiate transfer.
 * ============================================================================
 */
import Link from 'next/link';

export default function TransfersListPage() {
  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Lệnh điều chuyển xe giữa các chi nhánh</h1>
          <p className="text-slate-500 text-sm">Theo dõi tiến độ luân chuyển xe để cân đối cung cầu các bãi xe</p>
        </div>
        <Link
          href="/transfers/create"
          className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-lg shadow-sm transition"
        >
          + Tạo lệnh điều chuyển mới
        </Link>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
        <table className="w-full text-left text-sm text-slate-600">
          <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b border-slate-200">
            <tr>
              <th className="px-6 py-4">Mã lệnh</th>
              <th className="px-6 py-4">Từ trạm</th>
              <th className="px-6 py-4">Đến trạm</th>
              <th className="px-6 py-4">Số lượng xe</th>
              <th className="px-6 py-4">Trạng thái</th>
              <th className="px-6 py-4">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <tr>
              <td className="px-6 py-4 font-mono font-bold text-slate-800">#TR-5501</td>
              <td className="px-6 py-4 font-medium text-slate-800">Chi nhánh Quận 1</td>
              <td className="px-6 py-4 font-medium text-slate-800">Chi nhánh Thủ Đức</td>
              <td className="px-6 py-4 font-bold text-slate-900">5 xe</td>
              <td className="px-6 py-4">
                <span className="px-2.5 py-1 bg-blue-100 text-blue-800 text-xs font-bold rounded-full">
                  IN_TRANSIT
                </span>
              </td>
              <td className="px-6 py-4">
                <Link href="/transfers/TR-5501" className="text-xs font-bold text-indigo-600 hover:underline">
                  Xử lý lệnh &rarr;
                </Link>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
