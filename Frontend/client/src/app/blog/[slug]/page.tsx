/**
 * ============================================================================
 * ROUTE: /blog/[slug] (ARTICLE DETAIL WITH EMBEDDED BOOKING CTA)
 * ============================================================================
 * Objective: Read travel article with integrated high-converting booking call-to-action.
 *
 * TODO [CLIENT-PAGE-BLOG-DETAIL]:
 * 1. Find article matching `params.slug` from `@/data/blogs`.
 * 2. If article recommends a specific model (e.g. `recommendedModelName`),
 *    render a floating CTA box: "Đặt ngay mẫu xe này để trải nghiệm cung đường".
 * 3. Next.js `generateStaticParams` for pre-rendering.
 * ============================================================================
 */
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BLOG_POSTS } from '@/data/blogs';

export function generateStaticParams() {
  return BLOG_POSTS.map((post) => ({
    slug: post.slug,
  }));
}

export default function BlogDetailPage({ params }: { params: { slug: string } }) {
  const post = BLOG_POSTS.find((p) => p.slug === params.slug);
  if (!post) notFound();

  return (
    <article className="max-w-3xl mx-auto py-12 px-4 space-y-8">
      <Link href="/blog" className="text-sm font-semibold text-indigo-600 hover:underline">
        &larr; Quay lại danh sách cẩm nang
      </Link>

      <header className="space-y-4">
        <span className="text-xs font-bold text-indigo-600 bg-indigo-50 px-3 py-1 rounded-full">
          {post.category}
        </span>
        <h1 className="text-3xl md:text-4xl font-extrabold text-slate-900 leading-tight">
          {post.title}
        </h1>
        <div className="flex gap-4 text-xs text-slate-400">
          <span>Ngày đăng: {post.publishedAt}</span>
          <span>•</span>
          <span>{post.readTime}</span>
        </div>
      </header>

      <div className="prose prose-slate max-w-none text-slate-700 leading-relaxed space-y-4">
        <p className="text-lg font-medium text-slate-600">{post.summary}</p>
        <p>
          Khi thuê xe máy đi phượt hoặc di chuyển trong thành phố, việc lựa chọn một chiếc xe đời mới,
          được bảo dưỡng kỹ lưỡng là yếu tố then chốt giúp bạn có một hành trình an toàn, trọn vẹn...
        </p>
      </div>

      {/* High-Converting Booking CTA Box */}
      <div className="p-6 bg-gradient-to-r from-indigo-900 to-slate-900 text-white rounded-3xl shadow-xl flex flex-col md:flex-row items-center justify-between gap-6">
        <div>
          <span className="text-xs text-indigo-300 uppercase font-bold tracking-wider">
            Sẵn sàng cho chuyến đi?
          </span>
          <h3 className="text-xl font-bold">Thuê xe máy đời mới ngay hôm nay</h3>
          <p className="text-xs text-slate-300">Tặng kèm 2 mũ bảo hiểm, áo mưa & giá đỡ điện thoại</p>
        </div>
        <Link
          href="/vehicles"
          className="px-6 py-3 bg-indigo-500 hover:bg-indigo-600 text-white font-bold rounded-xl whitespace-nowrap transition"
        >
          Chọn xe & Đặt ngay &rarr;
        </Link>
      </div>
    </article>
  );
}
