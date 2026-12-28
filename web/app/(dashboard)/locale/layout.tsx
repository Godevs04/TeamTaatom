import type { Metadata } from "next";
import { createMetadata } from "../../../lib/seo";

export const metadata: Metadata = createMetadata({
  title: "Travel Destinations and Places to Visit",
  description: "Discover travel destinations and places to visit on Taatom. Explore historical, cultural, natural, and adventure spots with photos, travel info, and directions.",
  path: "/locale",
});

export default function LocaleLayout({ children }: { children: React.ReactNode }) {
  return children;
}
