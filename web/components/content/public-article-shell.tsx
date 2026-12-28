import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

type PublicArticleShellProps = {
  eyebrow?: string;
  title: string;
  description?: string;
  metaLine?: string;
  children: ReactNode;
  backHref?: string;
  backLabel?: string;
};

export function PublicArticleShell({
  eyebrow,
  title,
  description,
  metaLine,
  children,
  backHref = "/",
  backLabel = "Back to Home",
}: PublicArticleShellProps) {
  return (
    <div className="elegant-editorial min-h-screen text-foreground">
      <div className="mx-auto w-full max-w-4xl space-y-6 px-3 py-6 sm:px-4 sm:py-12 md:px-6">
        <Link
          href={backHref}
          className="inline-flex items-center gap-2 text-sm text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100"
        >
          <ArrowLeft className="h-4 w-4" />
          {backLabel}
        </Link>

        <header className="elegant-banner overflow-hidden rounded-[28px] px-5 py-8 sm:px-10 sm:py-12">
          <div className="max-w-3xl text-slate-50">
            {eyebrow ? (
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-white">
                {eyebrow}
              </p>
            ) : null}
            <h1 className="mt-3 font-display text-3xl font-medium leading-tight tracking-tight sm:text-5xl">{title}</h1>
            {description ? (
              <p className="mt-4 max-w-2xl text-base leading-relaxed text-white">
                {description}
              </p>
            ) : null}
            {metaLine ? (
              <p className="mt-4 text-xs font-medium text-sky-50/90">{metaLine}</p>
            ) : null}
          </div>
        </header>

        <article className="space-y-6">{children}</article>

        <nav
          aria-label="Related pages"
          className="flex flex-wrap gap-3 rounded-3xl border border-slate-200/80 bg-white/95 p-5 text-sm dark:border-zinc-800/80 dark:bg-zinc-900/95"
        >
          <Link href="/features" className="font-medium text-sky-700 hover:underline dark:text-sky-300">
            Features
          </Link>
          <span className="text-slate-300 dark:text-zinc-600">·</span>
          <Link href="/guides" className="font-medium text-sky-700 hover:underline dark:text-sky-300">
            Travel guides
          </Link>
          <span className="text-slate-300 dark:text-zinc-600">·</span>
          <Link href="/blog" className="font-medium text-sky-700 hover:underline dark:text-sky-300">
            Blog
          </Link>
          <span className="text-slate-300 dark:text-zinc-600">·</span>
          <Link href="/about" className="font-medium text-sky-700 hover:underline dark:text-sky-300">
            About Taatom
          </Link>
          <span className="text-slate-300 dark:text-zinc-600">·</span>
          <Link href="/help" className="font-medium text-sky-700 hover:underline dark:text-sky-300">
            Help center
          </Link>
          <span className="text-slate-300 dark:text-zinc-600">·</span>
          <Link
            href="/editorial-standards"
            className="font-medium text-sky-700 hover:underline dark:text-sky-300"
          >
            Editorial standards
          </Link>
          <span className="text-slate-300 dark:text-zinc-600">·</span>
          <Link href="/contact" className="font-medium text-sky-700 hover:underline dark:text-sky-300">
            Contact
          </Link>
        </nav>
      </div>
    </div>
  );
}

export function ArticleSection({
  heading,
  children,
}: {
  heading: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white/95 p-6 shadow-soft dark:border-zinc-800/80 dark:bg-zinc-900/95 md:p-8">
      <h2 className="font-display text-xl font-medium text-slate-900 md:text-2xl dark:text-zinc-50">{heading}</h2>
      <div className="mt-3 space-y-3 text-base leading-7 text-slate-700 dark:text-zinc-300">
        {children}
      </div>
    </section>
  );
}
