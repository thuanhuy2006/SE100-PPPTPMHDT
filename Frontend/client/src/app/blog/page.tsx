/**
 * ============================================================================
 * ROUTE: /blog (TRAVEL GUIDE & RENTAL TIPS - MOTOGO STYLE)
 * ============================================================================
 * Objective: Articles list for SEO, tourism tips, road safety, and brand trust.
 *
 * TODO [CLIENT-PAGE-BLOG-LIST]:
 * 1. Filter articles by category (Kinh nghiệm phượt, Mẹo thuê xe, Luật giao thông).
 * 2. Static Site Generation (SSG) reading from `@/data/blogs`.
 * 3. Sticky Booking CTA card in sidebar.
 * ============================================================================
 */
import Link from 'next/link';
import { BLOG_POSTS } from '@/data/blogs';

export default function BlogListPage() {
  return (
    <div className="max-w-6xl mx-auto py-12 px-4 space-y-8">
      <div className="text-center max-w-2xl mx-auto space-y-2">
        <h1 className="text-3xl font-extrabold text-slate-900">Cẩm nang du lịch & Thuê xe an toàn</h1>
        <p className="text-slate-500 text-sm">
          Tổng hợp kinh nghiệm phượt, hướng dẫn chọn dòng xe phù hợp và các quy định an toàn giao thông
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {BLOG_POSTS.map((post) => (
          <article
            key={post.slug}
            className="bg-white rounded-2xl border border-slate-200 overflow-hidden hover:shadow-lg transition flex flex-col justify-between"
          >
            <div className="p-6 space-y-3">
              <span className="text-xs font-bold text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-full">
                {post.category}
              </span>
              <h2 className="text-lg font-bold text-slate-900 leading-snug">
                <Link href={`/blog/${post.slug}`} className="hover:text-indigo-600 transition">
                  {post.title}
                </Link>
              </h2>
              <p className="text-slate-500 text-xs leading-relaxed">{post.summary}</p>
            </div>
            <div className="p-6 pt-0 border-t border-slate-100 flex justify-between items-center text-xs text-slate-400">
              <span>{post.publishedAt}</span>
              <Link href={`/blog/${post.slug}`} className="text-indigo-600 font-bold hover:underline">
                Đọc bài viết &rarr;
              </Link>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
