import { LandingPage } from "@/components/landing/landing-page";
import { createMetadata, DEFAULT_OG_IMAGE, getSeoBaseUrl, serializeJsonLd } from "@/lib/seo";
import { getSocialLinks } from "@/lib/social";

export const metadata = createMetadata({
  title: null,
  description:
    "Keep a travel journal with photos, Shorts, places, and music on Taatom. Explore destinations, read travel guides, and share your stories with privacy controls.",
  path: "/",
});

export default function HomePage() {
  const base = getSeoBaseUrl();
  const sameAs = getSocialLinks()
    .map((link) => link.href)
    .filter((href) => {
      try {
        const url = new URL(href);
        return url.pathname.replace(/\/+$/, "") !== "";
      } catch {
        return false;
      }
    });

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${base}/#organization`,
        name: "Taatom",
        url: base,
        email: "contact@taatom.com",
        logo: `${base}/icon.png`,
        image: `${base}${DEFAULT_OG_IMAGE}`,
        ...(sameAs.length ? { sameAs } : {}),
        description:
          "Travel storytelling platform for journaling trips with place context, communities, and privacy controls.",
      },
      {
        "@type": "WebSite",
        "@id": `${base}/#website`,
        url: base,
        name: "Taatom",
        inLanguage: "en",
        publisher: { "@id": `${base}/#organization` },
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      <LandingPage />
    </>
  );
}
