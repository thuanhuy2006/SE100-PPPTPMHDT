/**
 * ============================================================================
 * ROUTE: /blog (TRAVEL GUIDE & RENTAL TIPS - MOTOGO STYLE)
 * ============================================================================
 * Objective: Articles list for SEO, tourism tips, road safety, and brand trust.
 *
 * [CLIENT-PAGE-BLOG-LIST]:
 * 1. [done] Filter articles by category via `?category=` search param.
 * 2. [done] Static data from `@/data/blogs` (server component).
 * 3. [done] CTA band linking to /vehicles.
 * ============================================================================
 */
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import { BLOG_CATEGORIES, BLOG_POSTS, BlogPost, formatBlogDate } from '@/data/blogs';

export default function BlogListPage({
  searchParams,
}: {
  searchParams: { category?: string };
}) {
  const current = BLOG_CATEGORIES.find((c) => c === searchParams.category);
  const posts: BlogPost[] = current ? BLOG_POSTS.filter((p) => p.category === current) : BLOG_POSTS;
  const [featured, ...rest] = posts;

  const chip = (active: boolean) =>
    `inline-flex items-center h-11 px-5 rounded-full text-sm font-semibold border transition ${
      active
        ? 'bg-slate-900 text-white border-slate-900'
        : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
    }`;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Navbar />
      <main className="max-w-6xl mx-auto px-4 pt-12 pb-16 space-y-8">
        <div className="max-w-2xl space-y-3">
          <span className="inline-block text-xs font-bold tracking-wider uppercase text-indigo-700 bg-indigo-50 px-3 py-1 rounded-full">
            Cẩm nang
          </span>
          <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight leading-tight">
            Kinh nghiệm phượt &amp; thuê xe máy an toàn
          </h1>
          <p className="text-slate-600 leading-relaxed">
            Lộ trình gợi ý, mẹo kiểm tra xe và quy định giấy tờ cần biết trước khi lên đường.
          </p>
        </div>

        <nav aria-label="Chủ đề" className="flex flex-wrap gap-2">
          <Link href="/blog" className={chip(!current)} aria-current={!current ? 'page' : undefined}>
            Tất cả
          </Link>
          {BLOG_CATEGORIES.map((c) => (
            <Link
              key={c}
              href={`/blog?category=${encodeURIComponent(c)}`}
              className={chip(current === c)}
              aria-current={current === c ? 'page' : undefined}
            >
              {c}
            </Link>
          ))}
        </nav>

        {featured && (
          <Link
            href={`/blog/${featured.slug}`}
            className="flex flex-col md:flex-row bg-white border border-slate-200 rounded-3xl overflow-hidden hover:shadow-lg transition"
          >
            <div className="md:flex-1 min-h-[220px] md:min-h-[280px] bg-indigo-100 flex items-center justify-center text-indigo-700 text-sm">
              Ảnh bìa bài viết
            </div>
            <div className="md:flex-1 p-6 md:p-8 flex flex-col justify-center gap-3.5">
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                <span className="font-semibold text-indigo-700">{featured.category}</span>
                <span>·</span>
                <span>{featured.readTime}</span>
                <span>·</span>
                <span>{formatBlogDate(featured.publishedAt)}</span>
              </div>
              <h2 className="text-2xl font-extrabold leading-snug tracking-tight">{featured.title}</h2>
              <p className="text-slate-600 leading-relaxed">{featured.summary}</p>
              <span className="text-sm font-bold text-indigo-600">Đọc bài viết &rarr;</span>
            </div>
          </Link>
        )}

        {rest.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {rest.map((p) => (
              <Link
                key={p.slug}
                href={`/blog/${p.slug}`}
                className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col hover:shadow-lg transition"
              >
                <div className="aspect-video bg-indigo-100" />
                <div className="p-5 space-y-2.5">
                  <div className="flex flex-wrap gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-indigo-700">{p.category}</span>
                    <span>·</span>
                    <span>{p.readTime}</span>
                  </div>
                  <h3 className="text-lg font-bold leading-snug">{p.title}</h3>
                  <p className="text-sm text-slate-600 leading-relaxed">{p.summary}</p>
                </div>
              </Link>
            ))}
          </div>
        )}

        {posts.length === 0 && (
          <p className="p-8 text-center text-slate-500 bg-white border border-dashed border-slate-300 rounded-2xl">
            Chưa có bài viết trong chủ đề này.
          </p>
        )}

        <section className="bg-slate-900 text-white rounded-3xl p-8 flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <h2 className="text-xl font-extrabold">Sẵn sàng lên đường?</h2>
            <p className="text-sm text-slate-300">Đặt xe online, cọc 30% và giữ chỗ 15 phút.</p>
          </div>
          <Link
            href="/vehicles"
            className="inline-flex items-center justify-center h-12 px-6 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold transition"
          >
            Xem dòng xe
          </Link>
        </section>
      </main>
    </div>
  );
}
