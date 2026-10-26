/**
 * ============================================================================
 * ROUTE: /operations/checkout (VEHICLE CHECK-OUT WIZARD STEPPER)
 * ============================================================================
 * Objective: 4-step handover procedure at rental branch.
 *
 * TODO [ADMIN-PAGE-CHECKOUT]:
 * 1. Step 1 - Tra cứu & Xác thực:
 *    - Search agreement by phone or agreement_id (GET /api/v1/rental-agreements).
 *    - Verify customer identity against CCCD/Passport and driver's license.
 * 2. Step 2 - Gán xe & Ghi nhận số ODO:
 *    - Display assigned vehicle plate or allow staff to assign available unit (POST /api/v1/rental-agreements/assign-vehicle).
 *    - Input `checkout_odometer` (must be >= vehicle current odometer).
 * 3. Step 3 - Chụp ảnh 4 góc xe & Kiểm kê phụ kiện:
 *    - Upload 4 photos (mặt trước, đuôi xe, cánh trái, cánh phải).
 *    - Checkboxes for handed-over accessories: 2 mũ bảo hiểm, 1 áo mưa, 1 giá đỡ điện thoại.
 * 4. Step 4 - Ký nhận & Chốt bàn giao:
 *    - Review summary.
 *    - Call POST /api/v1/operations/checkout -> transitions vehicle to RENTED and agreement to CHECKED_OUT.
 * ============================================================================
 */
export default function CheckoutWizardPage() {
  return (
    <div className="max-w-4xl mx-auto space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Quy trình bàn giao xe cho khách (Check-out)</h1>
        <p className="text-slate-500 text-sm">Thực hiện kiểm tra từng bước theo quy chuẩn để đảm bảo quyền lợi khách hàng</p>
      </div>

      {/* Stepper Header */}
      <div className="grid grid-cols-4 gap-2 text-center text-xs font-bold">
        <div className="p-3 bg-indigo-600 text-white rounded-lg">1. Xác nhận đơn</div>
        <div className="p-3 bg-slate-200 text-slate-600 rounded-lg">2. Gán xe & ODO</div>
        <div className="p-3 bg-slate-200 text-slate-600 rounded-lg">3. Ảnh & Phụ kiện</div>
        <div className="p-3 bg-slate-200 text-slate-600 rounded-lg">4. Hoàn tất</div>
      </div>

      <div className="bg-white p-8 rounded-2xl border border-slate-200 shadow-sm space-y-6">
        <h2 className="text-lg font-bold text-slate-800">Bước 1: Nhập mã hợp đồng hoặc SĐT khách hàng</h2>
        <div className="flex gap-3">
          <input
            type="text"
            placeholder="Nhập mã hợp đồng hoặc SĐT khách..."
            className="flex-1 px-4 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <button className="px-6 py-2.5 bg-slate-900 text-white text-sm font-semibold rounded-lg hover:bg-slate-800 transition">
            Tra cứu
          </button>
        </div>
      </div>
    </div>
  );
}
