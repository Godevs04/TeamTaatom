import Link from "next/link";
import { createMetadata } from "@/lib/seo";
import {
  ArticleSection,
  PublicArticleShell,
} from "@/components/content/public-article-shell";

export const metadata = createMetadata({
  title: "Editorial Standards",
  description: "Learn how the Taatom team researches, writes, reviews, and updates original travel guides and essays, and how to contact our editors about published content.",
  path: "/editorial-standards",
});

export default function EditorialStandardsPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: "Taatom editorial standards",
    url: "https://taatom.com/editorial-standards",
    dateModified: "2026-12-18",
    publisher: {
      "@type": "Organization",
      name: "Taatom",
      url: "https://taatom.com",
      email: "contact@taatom.com",
    },
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <PublicArticleShell
        eyebrow="Publishing"
        title="Editorial standards for Taatom’s public writing"
        description="We publish original guides and essays for travelers and creators. This page explains how we keep that library accurate, useful, and free of thin or scraped content."
        metaLine="Last updated 2026-12-18 · Taatom editorial team · contact@taatom.com"
      >
        <ArticleSection heading="Our purpose">
          <p>
            Taatom.com is the public home of a travel storytelling product. Besides the app
            experience, we maintain a library of long-form articles that teach journaling craft,
            privacy habits, community hosting, and how Taatom features work. Those articles exist to
            help people — not to fill space around ads.
          </p>
          <p>
            We measure quality by whether a first-time reader can finish a task or make a better
            decision after reading. If a draft fails that test, it stays unpublished.
          </p>
        </ArticleSection>

        <ArticleSection heading="What we publish">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              <strong>Guides</strong> — practical how-tos tied to real product behavior (Journeys,
              TripScore, Connect, Navigate, Shorts, creator tools).
            </li>
            <li>
              <strong>Blog essays</strong> — longer reflections on memory, captions, geotagging,
              and travel habits, written from first-hand practice.
            </li>
            <li>
              <strong>Product explainers</strong> — Features, About, Help, and policy pages that
              stay readable without signing in.
            </li>
          </ul>
          <p>
            Browse the live libraries at{" "}
            <Link href="/guides" className="font-medium text-sky-700 underline dark:text-sky-300">
              /guides
            </Link>{" "}
            and{" "}
            <Link href="/blog" className="font-medium text-sky-700 underline dark:text-sky-300">
              /blog
            </Link>
            .
          </p>
        </ArticleSection>

        <ArticleSection heading="What we refuse">
          <p>
            We do not publish scraped destination pages, spun rewrites of other sites, auto-generated
            filler, or near-duplicate articles that only swap place names. We do not create pages
            whose primary purpose is to host advertising. We do not claim first-hand city expertise
            we do not have.
          </p>
          <p>
            User-generated posts on Taatom are separate from this editorial library. Community
            Guidelines explain what user content we remove. Editorial pages are written and reviewed
            by the Taatom team.
          </p>
        </ArticleSection>

        <ArticleSection heading="Research and review">
          <p>
            Product guides are checked against the current app and web behavior before publishing.
            Privacy and safety topics are reviewed against our Privacy Policy, Community Guidelines,
            and Child Safety pages. When advice depends on local law or venue rules, we tell readers
            to verify on the ground rather than inventing false certainty.
          </p>
          <p>
            Each article shows published and updated dates. We revise when features change, when
            readers report confusion, or when we learn a better practice. Corrections can be sent to{" "}
            <a
              href="mailto:contact@taatom.com"
              className="font-medium text-sky-700 underline dark:text-sky-300"
            >
              contact@taatom.com
            </a>
            .
          </p>
        </ArticleSection>

        <ArticleSection heading="Advertising and inventory value">
          <p>
            When Google AdSense is enabled, we limit ads to screens that already contain substantial
            publisher content — primarily editorial articles. We avoid ads on login, settings, and
            empty utility screens. See{" "}
            <Link
              href="/guides/how-taatom-handles-ads-and-publisher-quality"
              className="font-medium text-sky-700 underline dark:text-sky-300"
            >
              How Taatom handles ads and publisher quality
            </Link>{" "}
            and our{" "}
            <Link href="/privacy" className="font-medium text-sky-700 underline dark:text-sky-300">
              Privacy Policy
            </Link>{" "}
            for cookie disclosures.
          </p>
        </ArticleSection>

        <ArticleSection heading="Contact the editors">
          <p>
            For editorial questions, corrections, or partnership inquiries that involve our public
            writing, email{" "}
            <a
              href="mailto:contact@taatom.com"
              className="font-medium text-sky-700 underline dark:text-sky-300"
            >
              contact@taatom.com
            </a>{" "}
            or use the{" "}
            <Link href="/contact" className="font-medium text-sky-700 underline dark:text-sky-300">
              contact form
            </Link>
            . We read every message.
          </p>
        </ArticleSection>
      </PublicArticleShell>
    </>
  );
}
