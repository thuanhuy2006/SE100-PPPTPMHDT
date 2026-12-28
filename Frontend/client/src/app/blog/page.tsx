/**
 * ============================================================================
 * ROUTE: /blog (TRAVEL GUIDE & RENTAL TIPS - MOTOGO STYLE)
 * ============================================================================
 * Objective: Articles list for SEO, tourism tips, road safety, and brand trust.
 *
 * [CLIENT-PAGE-BLOG-LIST]:
 * 1. [done] Filter articles by category via `?category=` search param.
 * 2. [done] Static data from `@/data/blogs` (client component for i18n; searchParams still passed by Next).
 * 3. [done] CTA band linking to /vehicles.
 * ============================================================================
 */
'use client';

import Link from 'next/link';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { BLOG_CATEGORIES, BLOG_POSTS, BlogPost, formatBlogDate, localizePost } from '@/data/blogs';
import { useLanguage } from '@/i18n/LanguageContext';
import { formatPublicSettingsLabels, usePublicSettings } from '@/lib/use-public-settings';

export default function BlogListPage({
  searchParams,
}: {
  searchParams: { category?: string };
}) {
  const { t, lang } = useLanguage();
  const b = t.public.blog;
  const pubLabels = formatPublicSettingsLabels(usePublicSettings());
  const catLabel = (c: string) => b.categories[c] || c;
  const current = BLOG_CATEGORIES.find((c) => c === searchParams.category);
  const posts: BlogPost[] = (current ? BLOG_POSTS.filter((p) => p.category === current) : BLOG_POSTS).map((p) => localizePost(p, lang));
  const [featured, ...rest] = posts;

  const chip = (active: boolean) =>
    `inline-flex items-center h-11 px-5 rounded-full text-sm font-bold border transition ${
      active
        ? 'bg-[#ffc709] text-[#141419] border-[#ffc709]'
        : 'bg-white text-[#141419] border-[#ced4da] hover:border-[#ffc709]'
    }`;

  return (
    <div className="min-h-screen bg-[#fafafa] text-[#141419] flex flex-col">
      <Navbar />
      <main className="flex-1 max-w-[1200px] w-full mx-auto px-4 pt-12 pb-16 space-y-8">
        <div className="max-w-2xl space-y-3">
          <span className="inline-block text-xs font-bold tracking-wider uppercase text-[#7A5100] bg-[#ffc709]/25 px-3 py-1 rounded-full">
            {b.kicker}
          </span>
          <h1 className="text-3xl md:text-4xl font-bold tracking-tight leading-tight">
            {b.title}
          </h1>
          <p className="text-[#6a6a74] leading-relaxed">
            {b.desc}
          </p>
        </div>

        <nav aria-label={b.topics} className="flex flex-wrap gap-2">
          <Link href="/blog" className={chip(!current)} aria-current={!current ? 'page' : undefined}>
            {b.all}
          </Link>
          {BLOG_CATEGORIES.map((c) => (
            <Link
              key={c}
              href={`/blog?category=${encodeURIComponent(c)}`}
              className={chip(current === c)}
              aria-current={current === c ? 'page' : undefined}
            >
              {catLabel(c)}
            </Link>
          ))}
        </nav>

        {featured && (
          <Link
            href={`/blog/${featured.slug}`}
            className="flex flex-col md:flex-row bg-white border border-[#ebebef] rounded-2xl overflow-hidden shadow-sm hover:shadow-lg hover:border-[#ffc709] transition group"
          >
            <div className="md:flex-1 min-h-[240px] md:min-h-[320px] bg-[#fafafa] overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={featured.coverImage}
                alt={featured.title}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              />
            </div>
            <div className="md:flex-1 p-6 md:p-8 flex flex-col justify-center gap-3.5">
              <div className="flex flex-wrap items-center gap-3 text-xs text-[#8a8a94]">
                <span className="font-bold text-[#ff8800]">{catLabel(featured.category)}</span>
                <span>·</span>
                <span>{featured.readTime}</span>
                <span>·</span>
                <span>{formatBlogDate(featured.publishedAt)}</span>
              </div>
              <h2 className="text-2xl font-bold leading-snug tracking-tight group-hover:text-[#f2ac00] transition">
                {featured.title}
              </h2>
              <p className="text-[#6a6a74] leading-relaxed">{featured.summary}</p>
              <span className="text-sm font-bold text-[#141419] border-b-2 border-[#ffc709] pb-0.5 w-fit">
                {b.readArticle} &rarr;
              </span>
            </div>
          </Link>
        )}

        {rest.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {rest.map((p) => (
              <Link
                key={p.slug}
                href={`/blog/${p.slug}`}
                className="bg-white border border-[#ebebef] rounded-2xl overflow-hidden flex flex-col hover:shadow-lg hover:border-[#ffc709] transition group"
              >
                <div className="aspect-video bg-[#fafafa] overflow-hidden">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={p.coverImage}
                    alt={p.title}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                </div>
                <div className="p-5 space-y-2.5">
                  <div className="flex flex-wrap gap-2 text-xs text-[#8a8a94]">
                    <span className="font-bold text-[#ff8800]">{catLabel(p.category)}</span>
                    <span>·</span>
                    <span>{p.readTime}</span>
                  </div>
                  <h3 className="text-lg font-bold leading-snug group-hover:text-[#f2ac00] transition">
                    {p.title}
                  </h3>
                  <p className="text-sm text-[#6a6a74] leading-relaxed">{p.summary}</p>
                </div>
              </Link>
            ))}
          </div>
        )}

        {posts.length === 0 && (
          <p className="p-8 text-center text-[#6a6a74] bg-white border border-dashed border-[#ced4da] rounded-2xl">
            {b.empty}
          </p>
        )}

        <section className="bg-[#141419] text-white rounded-2xl p-8 flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <h2 className="text-xl font-bold uppercase">{b.ctaTitle}</h2>
            <p className="text-sm text-white/75">{b.ctaDesc(pubLabels.rate, pubLabels.mins)}</p>
          </div>
          <Link
            href="/vehicles"
            className="inline-flex items-center justify-center h-12 px-6 rounded-xl bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419] font-bold transition"
          >
            {b.ctaButton}
          </Link>
        </section>
      </main>
      <Footer />
    </div>
  );
}
