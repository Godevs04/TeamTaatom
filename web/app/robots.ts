import type { MetadataRoute } from "next";
import { getSeoBaseUrl } from "../lib/seo";

export default function robots(): MetadataRoute.Robots {
  // Same host rules as sitemap — never advertise local hosts to Googlebot.
  const base = getSeoBaseUrl();
  const privatePaths = [
    "/api/",
    "/auth/",
    "/onboarding/",
    "/feed",
    "/shorts",
    "/watch",
    "/search",
    "/chat",
    "/create",
    "/notifications",
    "/saved",
    "/settings",
    "/activity",
    "/discover",
    "/navigate",
    "/collections",
    "/creator-monetization",
    "/upload-long-video",
    "/journeys",
    "/connect/dashboard",
    "/locale/*/navigate",
    "/profile/*/followers",
  ];

  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: privatePaths,
      },
    ],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
