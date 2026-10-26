/**
 * ============================================================================
 * ROUTE: /profile/kyc (CUSTOMER IDENTITY KYC UPLOAD)
 * ============================================================================
 * Objective: Upload photos of CCCD / Passport (front & back) and Driver's License.
 *
 * TODO [CLIENT-PAGE-KYC]:
 * 1. Form fields:
 *    - ID Type (CCCD / PASSPORT).
 *    - ID Number.
 *    - Upload ID Front image (id_front_image_url).
 *    - Upload ID Back image (id_back_image_url).
 *    - Driver's License Number (license_number).
 *    - Upload License image (license_image_url).
 * 2. Upload Handler: Upload image file to Supabase Storage Bucket -> retrieve public URL.
 * 3. Update customer record: PUT /api/v1/customers/{id}
 * ============================================================================
 */
import Link from 'next/link';

export default function KycUploadPage() {
  return (
    <div className="max-w-2xl mx-auto py-12 px-4 space-y-8">
      <div>
        <h1 className="text-3xl font-extrabold text-slate-900">Xác minh định danh (KYC)</h1>
        <p className="text-slate-500 text-sm">
          Tải ảnh CCCD / Hộ chiếu và Bằng lái xe để rút ngắn thời gian làm thủ tục nhận xe tại trạm
        </p>
      </div>

      <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm space-y-6">
        <div className="space-y-4">
          <label className="block text-sm font-bold text-slate-700">1. Ảnh mặt trước CCCD / Trang chính Passport</label>
          <div className="border-2 border-dashed border-slate-200 rounded-2xl p-6 text-center text-slate-400 text-sm hover:border-indigo-400 transition cursor-pointer">
            Kéo thả hoặc nhấn để tải ảnh mặt trước
          </div>

          <label className="block text-sm font-bold text-slate-700">2. Ảnh mặt sau CCCD</label>
          <div className="border-2 border-dashed border-slate-200 rounded-2xl p-6 text-center text-slate-400 text-sm hover:border-indigo-400 transition cursor-pointer">
            Kéo thả hoặc nhấn để tải ảnh mặt sau
          </div>

          <label className="block text-sm font-bold text-slate-700">3. Ảnh Giấy phép lái xe (A1 / A2)</label>
          <div className="border-2 border-dashed border-slate-200 rounded-2xl p-6 text-center text-slate-400 text-sm hover:border-indigo-400 transition cursor-pointer">
            Kéo thả hoặc nhấn để tải ảnh bằng lái xe
          </div>
        </div>

        <button className="w-full py-4 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 transition">
          Lưu và Gửi hồ sơ xác minh
        </button>
      </div>
    </div>
  );
}
