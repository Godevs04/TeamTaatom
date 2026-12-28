import type { Metadata } from "next";
import { getPublicLocale, uniqueLocaleParts } from "../../../../lib/server-locale";
import {
  breadcrumbJsonLd,
  createMetadata,
  getSeoBaseUrl,
  seoUrl,
  serializeJsonLd,
} from "../../../../lib/seo";

async function getLocaleForMeta(id: string) {
  return (await getPublicLocale(id)).locale;
}

export async function generateMetadata({ params }: { params: { id: string } }): Promise<Metadata> {
  const { locale, notFound } = await getPublicLocale(params.id);
  if (!locale?.name) {
    return createMetadata({
      title: notFound ? "Place not found" : "Place",
      description: notFound
        ? "This travel destination could not be found on Taatom."
        : undefined,
      path: `/locale/${params.id}`,
      noIndex: notFound,
    });
  }
  const titleWhere = uniqueLocaleParts(
    [locale.city, locale.stateProvince, locale.country || locale.countryCode],
    [locale.name]
  );
  const where = titleWhere.join(", ");
  const spots = locale.spotTypes?.filter(Boolean).join(", ");
  let description = locale.description?.trim() || "";
  if (description.length < 100) {
    const intro = `${locale.name}${where ? ` in ${where}` : ""}${spots ? ` — ${spots}` : ""}.`;
    description = `${description ? description + (/[.!?]$/.test(description) ? " " : ". ") : ""}${intro} Explore photos, travel information, and directions on Taatom, and plan your next trip.`;
  }

  let title = locale.name;
  for (const part of titleWhere) {
    const candidate = `${title}, ${part}`;
    if (candidate.length > 60) break;
    title = candidate;
  }
  return createMetadata({
    title,
    description,
    image: locale.imageUrls?.[0] || locale.imageUrl || null,
    path: `/locale/${params.id}`,
    openGraphType: "website",
    ogImageAlt: locale.name,
  });
}

export default async function LocaleDetailLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: { id: string };
}) {
  const locale = await getLocaleForMeta(params.id);
  if (!locale?.name) return children;

  const path = `/locale/${params.id}`;
  const images = (locale.imageUrls?.length ? locale.imageUrls : locale.imageUrl ? [locale.imageUrl] : [])
    .filter((image): image is string => typeof image === "string" && image.length > 0)
    .map((image) => {
      try {
        return new URL(image, getSeoBaseUrl()).href;
      } catch {
        return null;
      }
    })
    .filter((image): image is string => image !== null);
  const hasCoords =
    typeof locale.latitude === "number" &&
    typeof locale.longitude === "number" &&
    Number.isFinite(locale.latitude) &&
    Number.isFinite(locale.longitude) &&
    !(locale.latitude === 0 && locale.longitude === 0);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "TouristAttraction",
    name: locale.name,
    url: seoUrl(path),
    ...(locale.description ? { description: locale.description } : {}),
    ...(images.length ? { image: images } : {}),
    address: {
      "@type": "PostalAddress",
      ...(locale.city ? { addressLocality: locale.city } : {}),
      ...(locale.stateProvince ? { addressRegion: locale.stateProvince } : {}),
      ...(locale.country || locale.countryCode
        ? { addressCountry: locale.country || locale.countryCode }
        : {}),
    },
    ...(hasCoords
      ? {
          geo: {
            "@type": "GeoCoordinates",
            latitude: locale.latitude,
            longitude: locale.longitude,
          },
        }
      : {}),
  };
  const breadcrumbs = breadcrumbJsonLd([
    { name: "Travel destinations", path: "/locale" },
    { name: locale.name, path },
  ]);

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbs) }} />
      {children}
    </>
  );
}
