/**
 * ============================================================================
 * ROUTE: /vehicles/[id] (VEHICLE MODEL DETAILS)
 * ============================================================================
 * Objective: Detailed vehicle specifications, rental policy, and direct booking trigger.
 *
 * TODO [CLIENT-PAGE-VEHICLE-DETAIL]:
 * 1. Fetch model detail via GET /api/v1/vehicle-models/{id}
 * 2. Specifications Table:
 *    - Brand, Displacement (cc), Transmission Type, Fuel consumption.
 * 3. Deposit & Policy notice:
 *    - Cọc trước 30% giữ xe online qua VNPAY / Chuyển khoản.
 *    - Đền bù trầy xước theo bảng giá niêm yết của hãng.
 * 4. Free included accessories:
 *    - 2 Mũ bảo hiểm 1/2 đạt chuẩn CR.
 *    - 1 Áo mưa cánh dơi & 1 Giá đỡ điện thoại gắn chân gương.
 * 5. Direct CTA button: "Đặt thuê mẫu xe này" -> opens `/booking?modelId={id}`
 * ============================================================================
 */
import Link from 'next/link';

export default function VehicleDetailPage({ params }: { params: { id: string } }) {
  return (
    <div className="max-w-5xl mx-auto py-12 px-4 space-y-8">
      <Link href="/vehicles" className="text-sm font-semibold text-indigo-600 hover:underline">
        &larr; Quay lại danh sách xe
      </Link>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 bg-white p-8 rounded-3xl border border-slate-200">
        <div className="h-64 bg-slate-100 rounded-2xl flex items-center justify-center text-slate-400">
          [Ảnh chi tiết mẫu xe ID: {params.id}]
        </div>

        <div className="space-y-6">
          <div>
            <span className="text-xs font-bold text-indigo-600 uppercase">Dòng xe chính hãng</span>
            <h1 className="text-3xl font-extrabold text-slate-900">Chi tiết xe {params.id}</h1>
          </div>

          <div className="p-4 bg-slate-50 rounded-xl space-y-2 text-sm text-slate-600">
            <div className="flex justify-between">
              <span>Đơn giá niêm yết:</span>
              <strong className="text-indigo-600 text-lg">150.000 VNĐ /ngày</strong>
            </div>
            <div className="flex justify-between">
              <span>Tiền cọc giữ xe:</span>
              <strong>30% giá trị hợp đồng</strong>
            </div>
            <div className="flex justify-between">
              <span>Phụ kiện miễn phí:</span>
              <strong>2 Nón BH + Áo mưa + Giá đỡ ĐT</strong>
            </div>
          </div>

          <Link
            href={`/booking?modelId=${params.id}`}
            className="block text-center w-full py-4 bg-indigo-600 text-white font-bold rounded-xl shadow-md hover:bg-indigo-700 transition"
          >
            Tiến hành đặt xe ngay
          </Link>
        </div>
      </div>
    </div>
  );
}
