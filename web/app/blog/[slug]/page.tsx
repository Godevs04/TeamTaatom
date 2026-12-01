import { Fragment } from "react";
import { notFound } from "next/navigation";
import { createMetadata } from "@/lib/seo";
import { getAllBlogSlugs, getBlogPost } from "@/lib/blog";
import { ArticleSection, PublicArticleShell } from "@/components/content/public-article-shell";
import { ArticleAd } from "@/components/ads/article-ad";

type PageProps = { params: { slug: string } };

export function generateStaticParams() {
  return getAllBlogSlugs().map((slug) => ({ slug }));
}

export function generateMetadata({ params }: PageProps) {
  const post = getBlogPost(params.slug);
  if (!post) return {};
  return createMetadata({
    title: post.title,
    description: post.description,
    path: `/blog/${post.slug}`,
    openGraphType: "article",
  });
}

export default function BlogPostPage({ params }: PageProps) {
  const post = getBlogPost(params.slug);
  if (!post) notFound();

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.description,
    datePublished: post.publishedAt,
    dateModified: post.updatedAt,
    author: { "@type": "Organization", name: "Taatom" },
    publisher: { "@type": "Organization", name: "Taatom", url: "https://taatom.com" },
    mainEntityOfPage: `https://taatom.com/blog/${post.slug}`,
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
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
      </PublicArticleShell>
    </>
  );
}
