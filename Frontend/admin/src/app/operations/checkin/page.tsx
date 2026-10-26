/**
 * ============================================================================
 * ROUTE: /operations/checkin (VEHICLE CHECK-IN INSPECTION WIZARD)
 * ============================================================================
 * Objective: 4-step vehicle return, odometer audit, delay calculation, and damage penalty assessment.
 *
 * TODO [ADMIN-PAGE-CHECKIN]:
 * 1. Step 1 - Tra cứu hợp đồng đang thuê:
 *    - Search agreement matching status = 'CHECKED_OUT'.
 * 2. Step 2 - Kiểm tra Odometer & Trễ hạn:
 *    - Input `checkin_odometer` (must be >= checkout_odometer).
 *    - System automatically calculates late return hours if actual_return_at > expected_return_at.
 * 3. Step 3 - Giám định ngoại quan & Phụ kiện:
 *    - Upload return inspection photos.
 *    - Input `damage_penalty` (VNĐ) and `penalty_reason` if there are scratches or broken parts.
 *    - Check for missing helmets, raincoats, phone holder.
 * 4. Step 4 - Quyết toán & Đổi trạng thái:
 *    - Call POST /api/v1/operations/checkin.
 *    - If penalties exist: System generates `receivable_debts` record.
 *    - Vehicle automatically moves to CLEANING status at the return branch.
 * ============================================================================
 */
export default function CheckinWizardPage() {
  return (
    <div className="max-w-4xl mx-auto space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Tiếp nhận trả xe & Giám định (Check-in)</h1>
        <p className="text-slate-500 text-sm">Kiểm tra ODO, phụ kiện và tình trạng hư hại trước khi quyết toán hợp đồng</p>
      </div>

      {/* Stepper Header */}
      <div className="grid grid-cols-4 gap-2 text-center text-xs font-bold">
        <div className="p-3 bg-emerald-600 text-white rounded-lg">1. Tìm hợp đồng</div>
        <div className="p-3 bg-slate-200 text-slate-600 rounded-lg">2. Số km ODO</div>
        <div className="p-3 bg-slate-200 text-slate-600 rounded-lg">3. Giám định hư hại</div>
        <div className="p-3 bg-slate-200 text-slate-600 rounded-lg">4. Quyết toán</div>
      </div>

      <div className="bg-white p-8 rounded-2xl border border-slate-200 shadow-sm space-y-6">
        <h2 className="text-lg font-bold text-slate-800">Bước 1: Tra cứu đơn xe đang thuê</h2>
        <div className="flex gap-3">
          <input
            type="text"
            placeholder="Nhập biển số xe hoặc SĐT khách trả..."
            className="flex-1 px-4 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
          <button className="px-6 py-2.5 bg-slate-900 text-white text-sm font-semibold rounded-lg hover:bg-slate-800 transition">
            Tra cứu
          </button>
        </div>
      </div>
    </div>
  );
}
