/**
 * ============================================================================
 * ROUTE: /booking (CREATE BOOKING / CHECKOUT STEP 1)
 * ============================================================================
 * Objective: Online booking form with pickup/return branches, date-time, accessories,
 * voucher validation, and calculation of the 30% deposit.
 *
 * TODO [CLIENT-PAGE-BOOKING]:
 * 1. Form Inputs:
 *    - Pickup branch & Return branch (select from GET /api/v1/branches).
 *    - Pickup Date-Time & Return Date-Time.
 *    - Model selection (GET /api/v1/vehicle-models).
 *    - Quantity & Included Accessories selector.
 *    - Voucher code input: Call POST /api/v1/promotions/validate to compute discount.
 * 2. Order Summary Calculation:
 *    - Rental Days = ceil((return - pickup) / 24h).
 *    - Total Rental Amount = Daily Price * Days.
 *    - Discount Amount from voucher.
 *    - Deposit Amount = 30% * (Total - Discount).
 *    - Remaining Balance (due at pickup).
 * 3. Submission:
 *    - Call POST /api/v1/rental-agreements/booking.
 *    - On success: redirect to `/booking/{agreement_id}/payment`.
 * ============================================================================
 */
import Link from 'next/link';

export default function BookingPage() {
  return (
    <div className="max-w-4xl mx-auto py-12 px-4 space-y-8">
      <div>
        <h1 className="text-3xl font-extrabold text-slate-900">Xác nhận đơn đặt thuê xe</h1>
        <p className="text-slate-500 text-sm">Điền thông tin nhận xe và đặt cọc 30% để giữ chỗ</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
        <div className="md:col-span-2 bg-white p-6 rounded-2xl border border-slate-200 space-y-6">
          <h2 className="text-lg font-bold text-slate-800">1. Thông tin hành trình</h2>
          <div className="space-y-4 text-sm text-slate-500">
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
              [Form chọn chi nhánh nhận, chi nhánh trả và thời gian thuê]
            </div>
          </div>

          <h2 className="text-lg font-bold text-slate-800">2. Phụ kiện bàn giao đi kèm</h2>
          <div className="space-y-2 text-sm text-slate-600">
            <label className="flex items-center gap-3">
              <input type="checkbox" defaultChecked className="rounded text-indigo-600" />
              <span>Mũ bảo hiểm nửa đầu đạt chuẩn CR (Số lượng: 2 cái - Miễn phí)</span>
            </label>
            <label className="flex items-center gap-3">
              <input type="checkbox" defaultChecked className="rounded text-indigo-600" />
              <span>Áo mưa cánh dơi chuyên dụng (Số lượng: 1 cái - Miễn phí)</span>
            </label>
            <label className="flex items-center gap-3">
              <input type="checkbox" defaultChecked className="rounded text-indigo-600" />
              <span>Giá đỡ điện thoại gắn chân gương (Số lượng: 1 cái - Miễn phí)</span>
            </label>
          </div>
        </div>

        {/* Price Breakdown Sidebar */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200 h-fit space-y-6">
          <h2 className="text-lg font-bold text-slate-800">Chi tiết thanh toán</h2>
          <div className="space-y-3 text-sm text-slate-600">
            <div className="flex justify-between">
              <span>Tiền thuê dự kiến:</span>
              <span>450.000đ</span>
            </div>
            <div className="flex justify-between text-emerald-600">
              <span>Giảm giá (Voucher):</span>
              <span>-0đ</span>
            </div>
            <div className="pt-3 border-t border-slate-200 flex justify-between font-bold text-base text-slate-900">
              <span>Tổng tiền thuê:</span>
              <span>450.000đ</span>
            </div>
            <div className="p-3 bg-indigo-50 text-indigo-900 rounded-xl space-y-1">
              <div className="flex justify-between font-bold">
                <span>Tiền cọc giữ xe (30%):</span>
                <span>135.000đ</span>
              </div>
              <p className="text-xs text-indigo-700">Thanh toán cọc online trong 15 phút</p>
            </div>
          </div>

          <Link
            href="/booking/demo-id/payment"
            className="block text-center w-full py-3 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 transition"
          >
            Tiến hành đặt cọc &rarr;
          </Link>
        </div>
      </div>
    </div>
  );
}
