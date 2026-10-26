/**
 * ============================================================================
 * ROUTE: /transfers/create (CREATE TRANSFER ORDER WITH CAPACITY CHECK)
 * ============================================================================
 * Objective: Select source/target branches, pick AVAILABLE vehicles, and verify
 * that destination capacity will not overflow max_capacity.
 *
 * TODO [ADMIN-PAGE-TRANSFER-CREATE]:
 * 1. Select source branch (from_branch_id) & target branch (to_branch_id).
 * 2. Real-time Capacity Preview:
 *    - Call GET /api/v1/branches/{to_branch_id}/capacity.
 *    - Display warning / block if target remainingSlots < selected vehicles count.
 * 3. Vehicle selection table:
 *    - Query GET /api/v1/vehicles?branchId={from_branch_id}&status=AVAILABLE.
 *    - Checkboxes to pick vehicles.
 * 4. Submit: Call POST /api/v1/transfer-orders.
 * ============================================================================
 */
import Link from 'next/link';

export default function CreateTransferPage() {
  return (
    <div className="max-w-4xl mx-auto space-y-8">
      <Link href="/transfers" className="text-sm font-semibold text-indigo-600 hover:underline">
        &larr; Quay lại danh sách điều chuyển
      </Link>

      <div>
        <h1 className="text-2xl font-bold text-slate-900">Khởi tạo lệnh điều chuyển xe</h1>
        <p className="text-slate-500 text-sm">Chọn chi nhánh nguồn, chi nhánh đích và danh sách xe cần chuyển</p>
      </div>

      <div className="bg-white p-8 rounded-2xl border border-slate-200 shadow-sm space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <label className="block text-xs font-bold text-slate-500 uppercase mb-2">Trạm xuất phát (Nguồn)</label>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-700">
              Chi nhánh Quận 1 (Trạm A)
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-500 uppercase mb-2">Trạm tiếp nhận (Đích)</label>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-700">
              Chi nhánh Thủ Đức (Còn 25/50 chỗ trống)
            </div>
          </div>
        </div>

        <div className="p-4 bg-emerald-50 text-emerald-800 text-xs rounded-xl border border-emerald-200">
          ✓ Trạm đích đủ sức chứa để tiếp nhận thêm xe.
        </div>

        <button className="w-full py-3.5 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 transition">
          Gửi yêu cầu điều chuyển (Chờ Quản lý duyệt)
        </button>
      </div>
    </div>
  );
}
