import { createMetadata } from "@/lib/seo";

export const metadata = createMetadata({
  title: "Navigate to destination",
  noIndex: true,
});

export default function LocaleNavigateLayout({ children }: { children: React.ReactNode }) {
  return children;
}
