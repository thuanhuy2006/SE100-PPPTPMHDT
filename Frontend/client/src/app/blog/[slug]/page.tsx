import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ArrowRight, BookOpen, CalendarDays, List } from 'lucide-react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { BLOG_POSTS, formatBlogDate } from '@/data/blogs';

export function generateStaticParams() {
  return BLOG_POSTS.map((post) => ({ slug: post.slug }));
}

export function generateMetadata({ params }: { params: { slug: string } }): Metadata {
  const post = BLOG_POSTS.find((p) => p.slug === params.slug);
  return { title: post ? `${post.title} | MotoRental` : 'Cẩm nang du lịch | MotoRental' };
}

export default function BlogDetailPage({ params }: { params: { slug: string } }) {
  const post = BLOG_POSTS.find((p) => p.slug === params.slug);
  if (!post) notFound();

  const related = BLOG_POSTS.filter((p) => p.slug !== post.slug);

  return (
    <div className="min-h-screen bg-[#fafafa] text-[#141419] flex flex-col">
      <Navbar />

      <main className="flex-1 max-w-[1160px] w-full mx-auto px-4 pt-8 pb-16 space-y-6">
        <Link
          href="/blog"
          className="inline-flex items-center gap-1.5 text-sm font-bold text-[#141419] hover:text-[#f2ac00] transition"
        >
          <ArrowLeft className="w-4 h-4" />
          Quay lại Cẩm nang du lịch
        </Link>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Main Editorial Article */}
          <article className="lg:col-span-8 bg-white border border-[#ebebef] rounded-3xl p-6 sm:p-10 shadow-sm space-y-7">
            <header className="space-y-4">
              <div className="flex flex-wrap items-center gap-3 text-xs text-[#6a6a74]">
                <span className="font-bold text-[#ff8800] bg-[#ff8800]/10 px-3 py-1 rounded-full">
                  {post.category}
                </span>
                <span className="inline-flex items-center gap-1">
                  <BookOpen className="w-3.5 h-3.5 text-[#8a8a94]" />
                  {post.readTime}
                </span>
                <span className="inline-flex items-center gap-1">
                  <CalendarDays className="w-3.5 h-3.5 text-[#8a8a94]" />
                  {formatBlogDate(post.publishedAt)}
                </span>
              </div>

              <h1 className="text-2xl sm:text-4xl font-bold leading-tight tracking-tight text-[#141419]">
                {post.title}
              </h1>

              <p className="text-base sm:text-lg text-[#6a6a74] leading-relaxed">
                {post.summary}
              </p>
            </header>

            <div className="aspect-[16/9] rounded-2xl overflow-hidden bg-[#fafafa] border border-[#ebebef]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={post.coverImage}
                alt={post.title}
                className="w-full h-full object-cover"
              />
            </div>

            <div className="space-y-7 text-[16px] leading-[1.8] text-[#141419]/90">
              {post.content.map((section, idx) => (
                <section key={section.heading} id={`muc-${idx}`} className="scroll-mt-28 space-y-3">
                  <h2 className="text-xl sm:text-2xl font-bold text-[#141419] leading-snug scroll-mt-28">
                    {section.heading}
                  </h2>
                  {section.paragraphs.map((para, i) => (
                    <p key={i} className="text-[#3a3a44]">
                      {para}
                    </p>
                  ))}
                </section>
              ))}
            </div>

            {post.recommendedModelId && (
              <section className="mt-8 bg-[#141419] text-white rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <span className="text-[11px] font-bold tracking-wider uppercase text-[#ffc709]">
                    Gợi ý cho cung đường này
                  </span>
                  <p className="text-lg font-bold">{post.recommendedModelName}</p>
                </div>
                <Link
                  href={`/vehicles/${post.recommendedModelId}`}
                  className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419] font-bold text-sm transition shrink-0"
                >
                  Xem mẫu xe
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </section>
            )}
          </article>

          {/* Clean Editorial Sidebar (Table of Contents + Related Articles only) */}
          <aside className="lg:col-span-4 lg:sticky lg:top-24 space-y-5">
            {/* Table of Contents */}
            <div className="bg-white border border-[#ebebef] rounded-2xl p-5 shadow-sm space-y-3">
              <h2 className="text-sm font-bold uppercase tracking-wider text-[#141419] flex items-center gap-2">
                <List className="w-4 h-4 text-[#ff8800]" />
                Nội dung chính
              </h2>
              <ul className="space-y-2 text-sm">
                {post.content.map((section, idx) => (
                  <li key={section.heading}>
                    <a
                      href={`#muc-${idx}`}
                      className="block text-[#6a6a74] hover:text-[#141419] hover:translate-x-0.5 transition leading-snug"
                    >
                      {section.heading}
                    </a>
                  </li>
                ))}
              </ul>
            </div>

            {/* Related Articles with Real Thumbnails */}
            <div className="bg-white border border-[#ebebef] rounded-2xl p-5 shadow-sm space-y-4">
              <h2 className="text-sm font-bold uppercase tracking-wider text-[#141419]">
                Bài viết liên quan
              </h2>
              <div className="space-y-4">
                {related.map((p) => (
                  <Link
                    key={p.slug}
                    href={`/blog/${p.slug}`}
                    className="flex items-start gap-3 pb-4 border-b border-[#ebebef] last:border-0 last:pb-0 group"
                  >
                    <div className="w-20 h-16 rounded-xl overflow-hidden bg-[#fafafa] shrink-0">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={p.coverImage}
                        alt={p.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <span className="block text-[11px] font-bold text-[#ff8800]">
                        {p.category}
                      </span>
                      <span className="block text-sm font-bold text-[#141419] leading-snug line-clamp-2 group-hover:text-[#f2ac00] transition">
                        {p.title}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </aside>
        </div>
      </main>

      <Footer />
    </div>
  );
}
