import { Fragment } from "react";
import { notFound } from "next/navigation";
import {
  breadcrumbJsonLd,
  createMetadata,
  DEFAULT_OG_IMAGE,
  getSeoBaseUrl,
  seoUrl,
  serializeJsonLd,
} from "@/lib/seo";
import { RelatedArticles } from "@/components/content/related-articles";
import { getAllBlogSlugs, getBlogPost } from "@/lib/blog";
import { ArticleSection, PublicArticleShell } from "@/components/content/public-article-shell";
import { ArticleAd } from "@/components/ads/article-ad";

type PageProps = { params: { slug: string } };

export const dynamicParams = false;

const SEO_TITLES: Record<string, string> = {
  "why-we-write-original-travel-guides-on-taatom": "Why we write original travel guides on Taatom",
  "a-week-of-mindful-geotags-experiment": "A week of mindful geotags: lessons from our trip posts"
};
const SEO_DESCRIPTIONS: Record<string, string> = {
  "packing-a-phone-first-travel-kit-for-storytelling": "Build a realistic, lightweight travel kit for documenting trips on your phone, with practical tips for power, audio, stability, storage, and daily habits.",
  "photographing-markets-without-being-a-nuisance": "Learn how to photograph markets respectfully while telling a compelling travel story. Use these practical tips to capture local life without disturbing people.",
  "solo-travel-check-ins-that-respect-privacy": "Learn how to stay in touch with family and friends while traveling alone, share your location safely, and protect your privacy when posting solo travel stories.",
  "why-we-write-original-travel-guides-on-taatom": "Discover how the Taatom team writes original travel guides using first-hand product knowledge and practical traveler advice, and why we reject copied content."
};

export function generateStaticParams() {
  return getAllBlogSlugs().map((slug) => ({ slug }));
}

export function generateMetadata({ params }: PageProps) {
  const post = getBlogPost(params.slug);
  if (!post) notFound();
  return createMetadata({
    title: SEO_TITLES[post.slug] ?? post.title,
    description: SEO_DESCRIPTIONS[post.slug] ?? post.description,
    path: `/blog/${post.slug}`,
    openGraphType: "article",
    publishedTime: post.publishedAt,
    modifiedTime: post.updatedAt,
    tags: post.tags,
  });
}

export default function BlogPostPage({ params }: PageProps) {
  const post = getBlogPost(params.slug);
  if (!post) notFound();

  const base = getSeoBaseUrl();
  const url = seoUrl(`/blog/${post.slug}`);
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.description,
    image: [`${base}${DEFAULT_OG_IMAGE}`],
    inLanguage: "en",
    keywords: post.tags.join(", "),
    datePublished: post.publishedAt,
    dateModified: post.updatedAt,
    author: { "@type": "Organization", name: "Taatom", url: base },
    publisher: {
      "@type": "Organization",
      "@id": `${base}/#organization`,
      name: "Taatom",
      url: base,
      logo: { "@type": "ImageObject", url: `${base}/icon.png` },
    },
    mainEntityOfPage: url,
    url,
  };
  const breadcrumbs = breadcrumbJsonLd([
    { name: "Blog", path: "/blog" },
    { name: post.title, path: `/blog/${post.slug}` },
  ]);

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbs) }}
      />
      <PublicArticleShell
        eyebrow="Blog"
        title={post.title}
        description={post.description}
        metaLine={`Published ${post.publishedAt} · Updated ${post.updatedAt} · ${post.readingMinutes} min read · By Taatom`}
        backHref="/blog"
        backLabel="All posts"
      >
        {post.sections.map((section, index) => (
          <Fragment key={section.heading}>
            {post.sections.length > 2 && index === Math.ceil(post.sections.length / 2) ? <ArticleAd /> : null}
            <ArticleSection heading={section.heading}>
              {section.paragraphs.map((p) => (
                <p key={p.slice(0, 48)}>{p}</p>
              ))}
              {section.bullets?.length ? (
                <ul className="list-disc space-y-1.5 pl-5">
                  {section.bullets.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              ) : null}
            </ArticleSection>
          </Fragment>
        ))}
        <RelatedArticles kind="blog" slug={post.slug} tags={post.tags} />
      </PublicArticleShell>
    </>
  );
}
