import Link from "next/link";
import { BLOG_POSTS } from "@/lib/blog";
import { GUIDES } from "@/lib/guides";

type RelatedArticlesProps = {
  kind: "blog" | "guides";
  slug: string;
  tags: string[];
};

export function RelatedArticles({ kind, slug, tags }: RelatedArticlesProps) {
  const currentTags = new Set(tags.map((tag) => tag.toLowerCase()));
  const articles = [
    ...GUIDES.map((item) => ({ ...item, kind: "guides" as const })),
    ...BLOG_POSTS.map((item) => ({ ...item, kind: "blog" as const })),
  ]
    .filter((item) => !(item.kind === kind && item.slug === slug))
    .map((item, index) => ({
      item,
      index,
      score: item.tags.filter((tag) => currentTags.has(tag.toLowerCase())).length,
    }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, 4);

  return (
    <nav
      aria-labelledby="related-articles-heading"
      className="rounded-3xl border border-slate-200/80 bg-white/95 p-6 shadow-soft dark:border-zinc-800/80 dark:bg-zinc-900/95 md:p-8"
    >
      <h2
        id="related-articles-heading"
        className="text-lg font-semibold text-slate-900 dark:text-zinc-50 md:text-xl"
      >
        Related travel articles
      </h2>
      <ul className="mt-4 grid gap-4 sm:grid-cols-2">
        {articles.map(({ item }) => (
          <li key={`${item.kind}/${item.slug}`}>
            <Link
              href={`/${item.kind}/${item.slug}`}
              className="block rounded-xl text-sm font-medium leading-relaxed text-sky-700 hover:underline dark:text-sky-300"
            >
              {item.title}
            </Link>
            <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
              {item.kind === "guides" ? "Travel guide" : "Blog"} · {item.readingMinutes} min read
            </p>
          </li>
        ))}
      </ul>
      <Link
        href="/locale"
        className="mt-5 inline-block text-sm font-medium text-sky-700 hover:underline dark:text-sky-300"
      >
        Explore travel destinations
      </Link>
    </nav>
  );
}
