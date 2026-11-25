/**
 * ============================================================================
 * ROUTE: /blog/[slug] (ARTICLE DETAIL WITH EMBEDDED BOOKING CTA)
 * ============================================================================
 * Objective: Read travel article with integrated high-converting booking call-to-action.
 *
 * [CLIENT-PAGE-BLOG-DETAIL]:
 * 1. [done] Find article matching `params.slug` from `@/data/blogs`.
 * 2. [done] If article recommends a model (`recommendedModelId`), render CTA banner.
 * 3. [done] Next.js `generateStaticParams` for pre-rendering.
 * ============================================================================
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import Navbar from '@/components/Navbar';
import { BLOG_POSTS, formatBlogDate } from '@/data/blogs';

export function generateStaticParams() {
  return BLOG_POSTS.map((post) => ({ slug: post.slug }));
}

export function generateMetadata({ params }: { params: { slug: string } }): Metadata {
  const post = BLOG_POSTS.find((p) => p.slug === params.slug);
  return { title: post ? post.title : 'Cẩm nang' };
}

export default function BlogDetailPage({ params }: { params: { slug: string } }) {
  const post = BLOG_POSTS.find((p) => p.slug === params.slug);
  if (!post) notFound();

  const related = BLOG_POSTS.filter((p) => p.slug !== post.slug);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Navbar />
      <main className="max-w-6xl mx-auto px-4 pt-10 pb-16 space-y-8">
        <Link href="/blog" className="inline-flex items-center min-h-[44px] text-sm font-semibold text-indigo-600 hover:text-indigo-700">
          &larr; Tất cả bài viết
        </Link>

        <div className="flex flex-col lg:flex-row gap-12 lg:items-start">
          <article className="flex-1 min-w-0 max-w-3xl space-y-6">
            <header className="space-y-3.5">
              <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-500">
                <span className="font-semibold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-full">
                  {post.category}
                </span>
                <span>{post.readTime}</span>
                <span>·</span>
                <span>{formatBlogDate(post.publishedAt)}</span>
              </div>
              <h1 className="text-3xl md:text-4xl font-extrabold leading-tight tracking-tight">{post.title}</h1>
              <p className="text-lg text-slate-600 leading-relaxed">{post.summary}</p>
            </header>

            <div className="aspect-video rounded-2xl bg-indigo-100 flex items-center justify-center text-indigo-700 text-sm">
              Ảnh bìa bài viết
            </div>

            <div className="space-y-4 text-[17px] leading-relaxed text-slate-800">
              {post.content.map((section) => (
                <section key={section.heading} className="space-y-4">
                  <h2 className="text-2xl font-bold leading-snug pt-2">{section.heading}</h2>
                  {section.paragraphs.map((para, i) => (
                    <p key={i}>{para}</p>
                  ))}
                </section>
              ))}
            </div>

            <section className="bg-slate-900 text-white rounded-3xl p-7 flex flex-col sm:flex-row sm:items-center gap-5">
              <div className="flex-1 space-y-1.5">
                {post.recommendedModelId ? (
                  <>
                    <span className="text-xs font-bold tracking-wider uppercase text-indigo-300">
                      Xe gợi ý cho cung đường này
                    </span>
                    <p className="text-xl font-extrabold">{post.recommendedModelName}</p>
                    <p className="text-sm text-slate-300">Cọc 30% giữ xe trong 15 phút.</p>
                  </>
                ) : (
                  <>
                    <span className="text-xs font-bold tracking-wider uppercase text-indigo-300">
                      Sẵn sàng cho chuyến đi?
                    </span>
                    <p className="text-xl font-extrabold">Chọn mẫu xe phù hợp với hành trình</p>
                  </>
                )}
              </div>
              <Link
                href={post.recommendedModelId ? `/vehicles/${post.recommendedModelId}` : '/vehicles'}
                className="inline-flex items-center justify-center h-12 px-6 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold transition"
              >
                {post.recommendedModelId ? 'Đặt xe ngay' : 'Xem dòng xe'}
              </Link>
            </section>
          </article>

          <aside className="lg:w-72 space-y-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3.5">
              <h2 className="text-[15px] font-bold">Bài viết liên quan</h2>
              {related.map((p) => (
                <Link
                  key={p.slug}
                  href={`/blog/${p.slug}`}
                  className="flex flex-col gap-1 pb-3.5 border-b border-slate-100 last:border-0 last:pb-0 hover:text-indigo-700"
                >
                  <span className="text-xs font-semibold text-indigo-700">{p.category}</span>
                  <span className="text-sm font-semibold leading-snug">{p.title}</span>
                </Link>
              ))}
            </div>
            <div className="bg-indigo-50 rounded-2xl p-5 space-y-2.5">
              <h2 className="text-[15px] font-bold text-indigo-950">Đã bao gồm khi thuê</h2>
              <p className="text-sm leading-relaxed text-indigo-900">
                2 mũ bảo hiểm đạt chuẩn CR, áo mưa và giá đỡ điện thoại.
              </p>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
