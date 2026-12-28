import Link from "next/link";
import { cn } from "@/lib/utils";

const FOOTER_LINKS = [
  { href: "/", label: "Home" },
  { href: "/about", label: "About" },
  { href: "/features", label: "Features" },
  { href: "/guides", label: "Guides" },
  { href: "/blog", label: "Blog" },
  { href: "/help", label: "Help" },
  { href: "/editorial-standards", label: "Editorial standards" },
  { href: "/download", label: "Download" },
  { href: "/community-guidelines", label: "Guidelines" },
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/terms", label: "Terms of Service" },
  { href: "/copyrights", label: "Copyright Consent" },
  { href: "/child-safety", label: "Child Safety" },
  { href: "/contact", label: "Contact Us" },
] as const;

type SiteFooterProps = {
  variant?: "default" | "landing";
};

export function SiteFooter({ variant = "default" }: SiteFooterProps) {
  const isLanding = variant === "landing";

  return (
    <footer
      className={cn(
        "border-t py-8 sm:py-10",
        isLanding
          ? "landing-page-footer relative z-10 border-[var(--landing-border)] bg-[var(--landing-surface)] text-[var(--landing-muted)]"
          : "site-footer-root border-border bg-card text-muted-foreground"
      )}
    >
      <div
        className={cn(
          "mx-auto flex flex-col items-center gap-5 px-4 text-center md:px-6",
          isLanding ? "max-w-7xl lg:px-8" : "max-w-6xl"
        )}
      >
        <Link href="/" className="font-display text-2xl font-medium tracking-tight text-foreground">
          Taatom
        </Link>
        <nav aria-label="Footer" className="flex flex-wrap items-center justify-center gap-x-1 gap-y-3 text-[13px] leading-none">
          {FOOTER_LINKS.map((link, i) => (
            <span key={link.href} className="inline-flex items-center">
              {i > 0 ? (
                <span
                  className={cn(
                    "mx-2 opacity-50",
                    isLanding ? "text-[var(--landing-subtle)]" : "text-slate-400 dark:text-zinc-600"
                  )}
                  aria-hidden
                >
                  ·
                </span>
              ) : null}
              <Link
                href={link.href}
                className={cn(
                  "transition-colors",
                  isLanding
                    ? "hover:text-[var(--landing-ink)]"
                    : "hover:text-slate-900 hover:underline dark:hover:text-zinc-100"
                )}
              >
                {link.label}
              </Link>
            </span>
          ))}
        </nav>
        <p
          className={cn(
            "shrink-0 border-t border-border pt-4 text-center text-[13px] leading-none w-full",
            isLanding ? "text-[var(--landing-muted)]" : ""
          )}
        >
          © {new Date().getFullYear()} Taatom. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
