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
import { getAllGuideSlugs, getGuide } from "@/lib/guides";
import {
  ArticleSection,
  PublicArticleShell,
} from "@/components/content/public-article-shell";
import { ArticleAd } from "@/components/ads/article-ad";

type PageProps = { params: { slug: string } };

export const dynamicParams = false;

const SEO_TITLES: Record<string, string> = {
  "destination-journaling-best-practices": "Destination journaling best practices for travel stories",
  "rainy-day-travel-journaling-on-taatom": "Rainy-day travel journaling on Taatom"
};
const SEO_DESCRIPTIONS: Record<string, string> = {
  "hosting-a-connect-community-event": "Learn how to organize a Taatom Connect meetup, group walk, or trip-planning session, with practical advice on safety, privacy, communication, and follow-up."
};

export function generateStaticParams() {
  return getAllGuideSlugs().map((slug) => ({ slug }));
}

export function generateMetadata({ params }: PageProps) {
  const guide = getGuide(params.slug);
  if (!guide) notFound();
  return createMetadata({
    title: SEO_TITLES[guide.slug] ?? guide.title,
    description: SEO_DESCRIPTIONS[guide.slug] ?? guide.description,
    path: `/guides/${guide.slug}`,
    openGraphType: "article",
    publishedTime: guide.publishedAt,
    modifiedTime: guide.updatedAt,
    tags: guide.tags,
  });
}

export default function GuideArticlePage({ params }: PageProps) {
  const guide = getGuide(params.slug);
  if (!guide) notFound();

  const base = getSeoBaseUrl();
  const url = seoUrl(`/guides/${guide.slug}`);
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: guide.title,
    description: guide.description,
    image: [`${base}${DEFAULT_OG_IMAGE}`],
    inLanguage: "en",
    keywords: guide.tags.join(", "),
    datePublished: guide.publishedAt,
    dateModified: guide.updatedAt,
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
    { name: "Travel guides", path: "/guides" },
    { name: guide.title, path: `/guides/${guide.slug}` },
  ]);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbs) }}
      />
      <PublicArticleShell
        eyebrow="Guide"
        title={guide.title}
        description={guide.description}
        metaLine={`Published ${guide.publishedAt} · Updated ${guide.updatedAt} · ${guide.readingMinutes} min read · By Taatom`}
        backHref="/guides"
        backLabel="All guides"
      >
        {guide.sections.map((section, index) => (
          <Fragment key={section.heading}>
            {guide.sections.length > 2 && index === Math.ceil(guide.sections.length / 2) ? <ArticleAd /> : null}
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
        <RelatedArticles kind="guides" slug={guide.slug} tags={guide.tags} />
      </PublicArticleShell>
    </>
  );
}
