"use client";

import { usePathname } from "next/navigation";

const PAGES: Record<string, { name: string; type?: string }> = {
  "/about": { name: "About Taatom" },
  "/features": { name: "Travel journal app features" },
  "/help": { name: "Help Center" },
  "/locale": { name: "Travel destinations", type: "CollectionPage" },
  "/contact": { name: "Contact Taatom", type: "ContactPage" },
  "/download": { name: "Download Taatom" },
  "/editorial-standards": { name: "Editorial standards" },
  "/community-guidelines": { name: "Community guidelines" },
  "/privacy": { name: "Privacy policy" },
  "/terms": { name: "Terms of service" },
  "/copyrights": { name: "Copyright and takedown policy" },
  "/child-safety": { name: "Child safety" },
};

export function PublicPageSchema({ base }: { base: string }) {
  const pathname = usePathname();
  const page = pathname ? PAGES[pathname] : undefined;
  if (!page || !pathname) return null;

  const url = `${base}${pathname}`;
  const graph: Record<string, unknown>[] = [
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: base },
        { "@type": "ListItem", position: 2, name: page.name, item: url },
      ],
    },
  ];
  if (!["/about", "/help", "/editorial-standards"].includes(pathname)) {
    graph.push({
      "@type": page.type ?? "WebPage",
      name: page.name,
      url,
      isPartOf: { "@id": `${base}/#website` },
      inLanguage: "en",
    });
  }
  const data = { "@context": "https://schema.org", "@graph": graph };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(data).replace(/</g, "\\u003c"),
      }}
    />
  );
}
