import Link from "next/link";
import { createMetadata } from "@/lib/seo";
import { BLOG_POSTS } from "@/lib/blog";
import { PublicArticleShell } from "@/components/content/public-article-shell";

export const metadata = createMetadata({
  title: "Taatom blog",
  description:
    "Notes from the Taatom team on journaling trips, writing better captions, planning return visits, and the thinking behind the product.",
  path: "/blog",
});

export default function BlogIndexPage() {
  return (
    <PublicArticleShell
      eyebrow="Blog"
      title="Notes from the Taatom team"
      description="Original long-form essays on journaling trips, captioning photos, and planning with your own memories — plus the reasoning behind how we build Taatom."
      metaLine={`${BLOG_POSTS.length} posts · Updated regularly`}
    >
      <ul className="space-y-4">
        {BLOG_POSTS.map((post) => (
          <li key={post.slug}>
            <Link
              href={`/blog/${post.slug}`}
              className="block rounded-3xl border border-slate-200/80 bg-white/95 p-5 shadow-soft transition hover:border-sky-300 dark:border-zinc-800/80 dark:bg-zinc-900/95 dark:hover:border-sky-700"
            >
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
                <time dateTime={post.updatedAt}>Updated {post.updatedAt}</time>
                <span aria-hidden>·</span>
                <span>{post.readingMinutes} min read</span>
              </div>
              <h2 className="mt-2 text-lg font-semibold text-slate-900 dark:text-zinc-50">{post.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-zinc-400">{post.description}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {post.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:bg-zinc-800 dark:text-zinc-300"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </PublicArticleShell>
  );
}
