/**
 * ============================================================================
 * ROUTE: / (HOME PAGE - MOTOGO BENCHMARK STYLE)
 * ============================================================================
 * Objective: High-converting landing page with floating booking widget,
 * service commitments, model catalog preview, and travel guides.
 *
 * TODO [CLIENT-PAGE-HOME]:
 * 1. [Hero Section]: Modern heading + Subtitle highlighting quality fleet & fixed transparent pricing.
 * 2. [Floating Booking Bar]:
 *    - Select Pickup Branch (GET /api/v1/branches).
 *    - Select Return Branch.
 *    - Select Pickup Date-Time & Return Date-Time.
 *    - "Tìm xe ngay" button -> redirects to `/vehicles?pickupBranch=...&pickupAt=...`
 * 3. [Service USPs / Trust Block]:
 *    - 100% xe mới dưới 3 năm, bảo dưỡng định kỳ 3.000 km.
 *    - Tặng trọn bộ 2 mũ bảo hiểm đạt chuẩn, áo mưa, giá đỡ điện thoại.
 *    - Cứu hộ khẩn cấp 24/7 & hỗ trợ đổi xe nếu gặp sự cố kỹ thuật.
 *    - Đặt cọc trực tuyến bảo mật VNPAY, hủy đơn miễn phí trước 24h.
 * 4. [Vehicle Showcase]: Display top vehicle categories (Scooter, Semi-auto, Manual, Electric).
 * 5. [How it Works - 3 Steps]: 1. Đặt online -> 2. Nhận xe tại trạm -> 3. Trả xe linh hoạt.
 * 6. [Travel Guides / Blog Teaser]: Show 3 latest articles from `@/data/blogs`.
 * 7. [FAQ Accordion]: Answers on CCCD deposit, driver's license, insurance.
 * ============================================================================
 */
import Link from 'next/link';
import { BLOG_POSTS } from '@/data/blogs';

export default function HomePage() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      {/* Hero Section */}
      <section className="relative bg-slate-900 text-white py-20 px-4 text-center">
        <div className="max-w-4xl mx-auto space-y-4">
          <span className="inline-block px-3 py-1 bg-indigo-500/20 text-indigo-300 text-xs font-semibold rounded-full border border-indigo-400/30">
            Dịch vụ thuê xe máy chuẩn công nghệ mới
          </span>
          <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight">
            Khám phá hành trình cùng dàn xe đời mới, giá niêm yết minh bạch
          </h1>
          <p className="text-slate-400 max-w-2xl mx-auto text-base md:text-lg">
            Không lo phụ phí ẩn. Tặng kèm 2 mũ bảo hiểm đạt chuẩn, áo mưa & giá đỡ điện thoại.
            Giao nhận xe linh hoạt tại hệ thống chi nhánh.
          </p>

          {/* Floating Booking Bar Placeholder */}
          <div className="mt-8 bg-white text-slate-800 p-6 rounded-2xl shadow-xl max-w-3xl mx-auto border border-slate-100 text-left">
            <h3 className="text-sm font-bold text-slate-500 uppercase tracking-wider mb-4">
              Đặt xe trực tuyến nhanh chóng
            </h3>
            {/* TODO [UI-WIDGET-01]: Implement Floating Booking Form Inputs */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="border border-slate-200 rounded-lg p-3">
                <label className="block text-xs font-semibold text-slate-500">Trạm nhận xe</label>
                <div className="text-sm font-medium text-slate-700">Chọn chi nhánh...</div>
              </div>
              <div className="border border-slate-200 rounded-lg p-3">
                <label className="block text-xs font-semibold text-slate-500">Trạm trả xe</label>
                <div className="text-sm font-medium text-slate-700">Cùng trạm nhận...</div>
              </div>
              <div className="border border-slate-200 rounded-lg p-3">
                <label className="block text-xs font-semibold text-slate-500">Thời gian thuê</label>
                <div className="text-sm font-medium text-slate-700">Chọn ngày & giờ...</div>
              </div>
              <Link
                href="/vehicles"
                className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg flex items-center justify-center py-3 text-center transition"
              >
                Tìm xe ngay
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Featured Blog Preview Section */}
      <section className="max-w-6xl mx-auto py-16 px-4">
        <div className="flex justify-between items-end mb-8">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Cẩm nang & Kinh nghiệm phượt</h2>
            <p className="text-slate-500 text-sm">Chia sẻ cung đường đẹp và cẩm nang thuê xe an toàn</p>
          </div>
          <Link href="/blog" className="text-indigo-600 hover:text-indigo-800 text-sm font-semibold">
            Xem tất cả bài viết &rarr;
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {BLOG_POSTS.map((post) => (
            <Link
              key={post.slug}
              href={`/blog/${post.slug}`}
              className="bg-white p-6 rounded-xl border border-slate-200 hover:shadow-md transition space-y-3 block"
            >
              <span className="text-xs font-semibold text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-full">
                {post.category}
              </span>
              <h3 className="font-bold text-slate-800 text-base leading-snug line-clamp-2">
                {post.title}
              </h3>
              <p className="text-slate-500 text-xs line-clamp-2">{post.summary}</p>
              <div className="text-xs text-slate-400 pt-2 border-t border-slate-100 flex justify-between">
                <span>{post.publishedAt}</span>
                <span>{post.readTime}</span>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
