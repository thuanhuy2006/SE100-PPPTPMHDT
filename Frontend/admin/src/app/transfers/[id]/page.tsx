/**
 * ============================================================================
 * ROUTE: /transfers/[id] (TRANSFER ORDER EXECUTION & AUDITING)
 * ============================================================================
 * Objective: Manage the 4 lifecycle stages of an active transfer order.
 *
 * TODO [ADMIN-PAGE-TRANSFER-DETAIL]:
 * 1. Fetch transfer order: GET /api/v1/transfer-orders/{id}
 * 2. Action based on status:
 *    - If PENDING: Nút "Phê duyệt lệnh" (PUT /api/v1/transfer-orders/{id}/approve)
 *      (Hệ thống kiểm tra lại max_capacity trạm đích).
 *    - If APPROVED: Form nhập `odometer_at_dispatch` cho từng xe -> Nút "Xác nhận xuất bến" (PUT /api/v1/transfer-orders/{id}/dispatch).
 *    - If IN_TRANSIT: Form nhập `odometer_at_receipt` (phải >= ODO xuất bến) -> Nút "Hoàn tất nhận xe" (PUT /api/v1/transfer-orders/{id}/receive).
 *    - If COMPLETED: Hiển thị bảng tổng kết ODO và thời gian nhận.
 * ============================================================================
 */
import Link from 'next/link';

export default function TransferDetailPage({ params }: { params: { id: string } }) {
  return (
    <div className="max-w-4xl mx-auto space-y-8">
      <Link href="/transfers" className="text-sm font-semibold text-indigo-600 hover:underline">
        &larr; Quay lại danh sách điều chuyển
      </Link>

      <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm space-y-6">
        <div className="flex justify-between items-start">
          <div>
            <span className="text-xs font-mono text-slate-400">Chi tiết lệnh điều chuyển</span>
            <h1 className="text-2xl font-bold text-slate-900">Mã lệnh: {params.id}</h1>
          </div>
          <span className="px-3 py-1 bg-blue-100 text-blue-700 text-xs font-bold rounded-full">
            ĐANG VẬN CHUYỂN (IN_TRANSIT)
          </span>
        </div>

        <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 text-sm space-y-2">
          <div className="flex justify-between">
            <span className="text-slate-500">Chi nhánh xuất phát:</span>
            <strong className="text-slate-800">Chi nhánh Quận 1</strong>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Chi nhánh tiếp nhận:</span>
            <strong className="text-slate-800">Chi nhánh Thủ Đức</strong>
          </div>
        </div>

        <div className="space-y-4 pt-4 border-t border-slate-100">
          <h3 className="font-bold text-slate-800 text-sm">Danh sách xe trong đoàn điều chuyển</h3>
          <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-600">
            [Bảng danh sách xe kèm ô nhập số ODO lúc trạm đích nhận bàn giao]
          </div>
        </div>
      </div>
    </div>
  );
}
