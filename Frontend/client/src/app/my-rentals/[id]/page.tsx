/**
 * ============================================================================
 * ROUTE: /my-rentals/[id] (CUSTOMER AGREEMENT DETAIL)
 * ============================================================================
 * Objective: Shows full contract details, assigned vehicle license plate,
 * checkout condition photos, checkin inspection results, and invoice.
 *
 * TODO [CLIENT-PAGE-RENTAL-DETAIL]:
 * 1. Fetch single agreement: GET /api/v1/rental-agreements/{id}
 * 2. Assigned vehicle details (biển số xe, ảnh bàn giao 4 góc).
 * 3. Payment history: Transactions list (cọc, tiền thuê, bồi thường nếu có).
 * 4. Button to contact branch hotline / emergency 24/7 assistance.
 * ============================================================================
 */
import Link from 'next/link';

export default function RentalDetailPage({ params }: { params: { id: string } }) {
  return (
    <div className="max-w-4xl mx-auto py-12 px-4 space-y-8">
      <Link href="/my-rentals" className="text-sm font-semibold text-indigo-600 hover:underline">
        &larr; Quay lại danh sách đơn thuê
      </Link>

      <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm space-y-6">
        <div className="flex justify-between items-start">
          <div>
            <span className="text-xs font-mono text-slate-400">Chi tiết hợp đồng</span>
            <h1 className="text-2xl font-bold text-slate-900">Mã đơn: {params.id}</h1>
          </div>
          <span className="px-3 py-1 bg-blue-100 text-blue-700 text-xs font-bold rounded-full">
            ĐANG THUÊ XE
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 bg-slate-50 rounded-2xl text-sm">
          <div>
            <span className="text-xs text-slate-400 block">Xe được bàn giao:</span>
            <strong className="text-slate-800">Honda Vision • Biển số: 59-X3 888.88</strong>
          </div>
          <div>
            <span className="text-xs text-slate-400 block">Số ODO lúc nhận xe:</span>
            <strong className="text-slate-800">12.500 km</strong>
          </div>
        </div>
      </div>
    </div>
  );
}
