/**
 * ============================================================================
 * ROUTE: /booking/[id]/payment (DEPOSIT PAYMENT & 15-MIN COUNTDOWN)
 * ============================================================================
 * Objective: Displays deposit amount, 15-minute countdown timer (booking_expires_at),
 * QR code for bank transfer, and button to launch VNPAY gateway.
 *
 * TODO [CLIENT-PAGE-PAYMENT]:
 * 1. Fetch agreement details: GET /api/v1/rental-agreements/{id}.
 * 2. 15-Minute Countdown Timer:
 *    - Compute remaining seconds from `booking_expires_at - now()`.
 *    - If countdown reaches 0: Show "Đơn hàng đã hết hạn giữ chỗ" and redirect.
 * 3. Payment Methods:
 *    - Cổng VNPAY: Call POST /api/v1/payments (method: VNPAY) -> redirect to `paymentUrl`.
 *    - Chuyển khoản VietQR: Render dynamic VietQR image with amount and order code.
 * 4. Polling / WebSocket:
 *    - Check agreement status periodically (or listen to Supabase realtime).
 *    - When `status === 'CONFIRMED'`: Show success modal & link to `/my-rentals/{id}`.
 * ============================================================================
 */
import Link from 'next/link';

export default function BookingPaymentPage({ params }: { params: { id: string } }) {
  return (
    <div className="max-w-xl mx-auto py-16 px-4 text-center space-y-6">
      <div className="p-4 bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl">
        <span className="text-xs font-bold uppercase tracking-wider block">Thời gian thanh toán còn lại</span>
        <span className="text-3xl font-extrabold text-amber-700">14:59</span>
        <p className="text-xs text-amber-600 mt-1">Đơn đặt xe sẽ tự động bị hủy nếu chưa nhận cọc sau 15 phút</p>
      </div>

      <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm space-y-6 text-left">
        <div>
          <span className="text-xs font-bold text-slate-400 uppercase">Mã hợp đồng: {params.id}</span>
          <h1 className="text-2xl font-bold text-slate-900">Thanh toán cọc giữ xe</h1>
        </div>

        <div className="flex justify-between items-center py-4 border-y border-slate-100">
          <span className="text-slate-600 text-sm">Số tiền cọc cần chuyển (30%):</span>
          <span className="text-2xl font-black text-indigo-600">135.000 VNĐ</span>
        </div>

        <div className="space-y-3">
          <button className="w-full py-4 bg-blue-600 text-white font-bold rounded-xl hover:bg-blue-700 transition flex items-center justify-center gap-2">
            Thanh toán qua cổng VNPAY (Thẻ ATM / QR / Visa)
          </button>
          <button className="w-full py-4 bg-slate-100 text-slate-800 font-bold rounded-xl hover:bg-slate-200 transition">
            Chuyển khoản ngân hàng 24/7 (VietQR)
          </button>
        </div>
      </div>

      <Link href="/my-rentals" className="inline-block text-sm text-slate-500 hover:text-indigo-600">
        Xem danh sách đơn thuê của tôi &rarr;
      </Link>
    </div>
  );
}
