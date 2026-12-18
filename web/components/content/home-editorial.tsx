import Link from "next/link";
import { GUIDES } from "@/lib/guides";
import { BLOG_POSTS } from "@/lib/blog";

/**
 * Server-rendered editorial block for the marketing homepage.
 * Gives crawlers / AdSense reviewers real HTML publisher content on `/`
 * without placing ads on the conversion shell itself.
 */
export function HomeEditorial() {
  const featuredGuides = GUIDES.slice(0, 4);
  const featuredPosts = BLOG_POSTS.slice(0, 3);

  return (
    <section
      aria-labelledby="home-editorial-heading"
      className="border-t border-slate-200/80 bg-slate-50 px-4 py-16 text-slate-900 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-50 sm:px-6 sm:py-20"
    >
      <div className="mx-auto max-w-5xl">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-sky-700 dark:text-sky-300">
          From the Taatom journal
        </p>
        <h2
          id="home-editorial-heading"
          className="mt-3 text-2xl font-extrabold tracking-tight sm:text-3xl"
        >
          Original guides and essays for travelers who keep stories, not just albums
        </h2>
        <div className="mt-5 space-y-4 text-sm leading-relaxed text-slate-700 dark:text-zinc-300 sm:text-[15px]">
          <p>
            Taatom is a travel storytelling product: you pin the places you visited, attach photos
            and Shorts, optionally add the song that was playing, and keep privacy controls close
            while you write. The public site exists to explain that craft clearly — how to journal a
            trip you will reopen, how TripScore maps where you have been, how Connect communities
            share destination knowledge, and how to geotag without harming fragile places.
          </p>
          <p>
            Below are starting points from our editorial library. Each article is written by the
            Taatom team as original guidance, not scraped destination filler. If you are evaluating
            the product, read a guide first; if you are planning a trip, use the journaling essays to
            decide what is worth capturing before you leave home.
          </p>
          <p>
            Prefer a product tour? See{" "}
            <Link href="/features" className="font-semibold text-sky-700 underline-offset-2 hover:underline dark:text-sky-300">
              Features
            </Link>
            , the{" "}
            <Link href="/about" className="font-semibold text-sky-700 underline-offset-2 hover:underline dark:text-sky-300">
              About
            </Link>{" "}
            page, or{" "}
            <Link href="/download" className="font-semibold text-sky-700 underline-offset-2 hover:underline dark:text-sky-300">
              Download
            </Link>
            . Need policy detail?{" "}
            <Link href="/editorial-standards" className="font-semibold text-sky-700 underline-offset-2 hover:underline dark:text-sky-300">
              Editorial standards
            </Link>
            ,{" "}
            <Link href="/community-guidelines" className="font-semibold text-sky-700 underline-offset-2 hover:underline dark:text-sky-300">
              Community guidelines
            </Link>
            ,{" "}
            <Link href="/privacy" className="font-semibold text-sky-700 underline-offset-2 hover:underline dark:text-sky-300">
              Privacy
            </Link>
            , and{" "}
            <Link href="/help" className="font-semibold text-sky-700 underline-offset-2 hover:underline dark:text-sky-300">
              Help
            </Link>{" "}
            are public.
          </p>
        </div>

        <div className="mt-10 grid gap-8 lg:grid-cols-2">
          <div>
            <div className="mb-4 flex items-end justify-between gap-3">
              <h3 className="text-lg font-bold">Guides</h3>
              <Link
                href="/guides"
                className="text-sm font-semibold text-sky-700 hover:underline dark:text-sky-300"
              >
                All {GUIDES.length} guides
              </Link>
            </div>
            <ul className="space-y-3">
              {featuredGuides.map((guide) => (
                <li key={guide.slug}>
                  <Link
                    href={`/guides/${guide.slug}`}
                    className="block rounded-2xl border border-slate-200/80 bg-white p-4 transition hover:border-sky-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-sky-700"
                  >
                    <p className="text-sm font-semibold text-slate-900 dark:text-zinc-50">
                      {guide.title}
                    </p>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-zinc-400">
                      {guide.description}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <div className="mb-4 flex items-end justify-between gap-3">
              <h3 className="text-lg font-bold">Blog</h3>
              <Link
                href="/blog"
                className="text-sm font-semibold text-sky-700 hover:underline dark:text-sky-300"
              >
                All {BLOG_POSTS.length} posts
              </Link>
            </div>
            <ul className="space-y-3">
              {featuredPosts.map((post) => (
                <li key={post.slug}>
                  <Link
                    href={`/blog/${post.slug}`}
                    className="block rounded-2xl border border-slate-200/80 bg-white p-4 transition hover:border-sky-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-sky-700"
                  >
                    <p className="text-sm font-semibold text-slate-900 dark:text-zinc-50">
                      {post.title}
                    </p>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-zinc-400">
                      {post.description}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
