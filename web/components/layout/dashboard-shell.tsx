"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MobileBottomNav } from "./mobile-bottom-nav";
import {
  LayoutDashboard,
  Search,
  PlusSquare,
  User2,
  Settings,
  Smartphone,
  MapPin,
  Music,
  Utensils,
  Mountain,
  MapPinned,
  PlayCircle,
  Sparkles,
  Footprints,
  Navigation,
  MessageCircle,
  Bell,
  Bookmark,
  Compass,
  Link2,
} from "lucide-react";
import { cn } from "../../lib/utils";
import { useAuth } from "../../context/auth-context";
import { useMounted } from "../../hooks/use-mounted";
import { SocialConnect } from "./social-connect";
import { BrandCampaignHost } from "../brand-campaign-host";

const leftNav = [
  { href: "/feed", label: "News Feed", icon: LayoutDashboard },
  { href: "/shorts", label: "Shorts", icon: PlayCircle },
  { href: "/chat", label: "Chat", icon: MessageCircle },
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/locale", label: "Locale", icon: MapPinned },
  { href: "/search", label: "Search", icon: Search },
  { href: "/discover", label: "Discover", icon: Compass },
  { href: "/connect", label: "Connect", icon: Link2 },
  { href: "/journeys", label: "Journeys", icon: Footprints },
  { href: "/navigate", label: "Navigate", icon: Navigation },
  { href: "/create", label: "Create", icon: PlusSquare },
  { href: "/saved", label: "Saved", icon: Bookmark },
  { href: "/profile", label: "Profile", icon: User2 },
];

const recommendations = [
  { label: "Travel", icon: MapPin, href: "/search?q=travel", color: "from-emerald-500/15 to-teal-500/10" },
  { label: "Music", icon: Music, href: "/search?q=music", color: "from-violet-500/15 to-purple-500/10" },
  { label: "Food", icon: Utensils, href: "/search?q=food", color: "from-amber-500/15 to-orange-500/10" },
  { label: "Adventure", icon: Mountain, href: "/search?q=adventure", color: "from-sky-500/15 to-blue-500/10" },
];

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isShortsRoute = Boolean(pathname?.startsWith("/shorts"));
  const mounted = useMounted();
  const { user, isLoading: authLoading } = useAuth();
  // Logged-out visitors can read public pages (places, trips, profiles).
  const isGuest = mounted && !authLoading && !user;
  const profileHref = mounted && user?._id ? `/profile/${user._id}` : "/feed";

  return (
    <div className="relative flex min-h-[calc(100vh-3.5rem)] w-full bg-gradient-to-b from-slate-50/90 via-[#f8fafc] to-slate-100/40 dark:from-zinc-950 dark:via-zinc-900 dark:to-zinc-950 overflow-hidden">
      {/* Liquid morphing background orbs to enhance frosted glass blur contrast */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-0">
        <div className="feed-orb absolute left-[8%] top-[12%] h-[24rem] w-[24rem] rounded-full bg-primary/10 blur-3xl opacity-50 dark:bg-primary/5" />
        <div className="feed-orb-delayed absolute right-[12%] top-[8%] h-[28rem] w-[28rem] rounded-full bg-accent/15 blur-3xl opacity-45 dark:bg-accent/8" />
        <div className="feed-orb-late absolute left-[22%] bottom-[12%] h-80 w-80 rounded-full bg-violet-400/10 blur-3xl opacity-35 dark:bg-violet-500/5" />
        <div className="feed-orb absolute right-[5%] bottom-[5%] h-96 w-96 rounded-full bg-pink-500/5 blur-3xl opacity-25 dark:bg-pink-600/3" />
      </div>

      {/* Left sidebar — premium card style */}
      <aside className={cn("hidden w-[280px] shrink-0 flex-col lg:flex z-10", isShortsRoute && "lg:hidden")}>
        <div className="sticky top-20 flex flex-col gap-6 p-5">
          {/* Profile block */}
          <Link
            href={profileHref}
            className="ui-panel group flex items-center gap-4 rounded-2xl border border-slate-200/80 dark:border-zinc-800/80 p-4 shadow-premium transition-all duration-300 hover:shadow-premium-hover hover:scale-[1.01] hover:border-slate-300/80 dark:hover:border-zinc-700/80"
          >
            <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-2xl bg-gradient-to-br from-primary/20 via-primary/10 to-violet-500/20 ring-1 ring-black/5 dark:ring-white/10">
              {mounted && user?.profilePic ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={user.profilePic}
                  alt={user?.fullName || "Profile"}
                  className="h-full w-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <User2 className="h-7 w-7 text-primary/70" />
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[15px] font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
                {mounted ? (user?.fullName || "Traveler") : "…"}
              </div>
              <div className="truncate text-xs font-medium text-slate-500 dark:text-zinc-400">
                @{mounted ? (user?.username || "user") : "…"}
              </div>
            </div>
          </Link>

          {/* Nav */}
          <nav className="space-y-1">
            {leftNav.map((item) => {
              const active = pathname === item.href || (item.href !== "/feed" && pathname?.startsWith(item.href));
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href === "/profile" ? profileHref : item.href}
                  className={cn(
                    "flex items-center gap-3 rounded-xl px-4 py-3 text-[15px] font-medium transition-all duration-200",
                    active
                      ? "bg-primary text-on-primary shadow-lg shadow-primary/20 [&_svg]:text-white"
                      : "border border-transparent text-slate-600 hover:border-premium hover:bg-white hover:text-slate-900 hover:shadow-premium dark:text-zinc-300 dark:hover:border-zinc-700/80 dark:hover:bg-zinc-800/90 dark:hover:text-white dark:hover:shadow-premium"
                  )}
                >
                  <Icon className="h-5 w-5 shrink-0 opacity-90" />
                  {item.label}
                </Link>
              );
            })}
            <Link
              href="/settings"
              className="flex items-center gap-3 rounded-xl border border-transparent px-4 py-3 text-[15px] font-medium text-slate-600 transition-all duration-200 hover:bg-white/40 hover:text-slate-900 hover:shadow-premium hover:border-white/20 dark:text-zinc-300 dark:hover:bg-zinc-800/40 dark:hover:text-white dark:hover:border-zinc-850/30"
            >
              <Settings className="h-5 w-5 shrink-0" />
              Settings
            </Link>
          </nav>

          <div className="rounded-2xl border border-white/20 ui-panel px-4 py-3 shadow-premium dark:border-zinc-800/40 dark:bg-zinc-900/45 transition-all duration-300">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-slate-500 dark:text-zinc-400">Follow</p>
            <SocialConnect variant="toolbar" className="justify-start" />
          </div>

          {/* Download app — show on smaller viewports; hide on xl for desktop web-first feel */}
          <div className="rounded-2xl border border-white/25 ui-panel p-5 shadow-premium dark:border-zinc-800/40 dark:bg-zinc-900/40 transition-all duration-300 xl:hidden">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10">
                <Smartphone className="h-5 w-5 text-primary" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-zinc-100">Download the App</p>
                <p className="text-xs text-slate-500 dark:text-zinc-400">Best experience on mobile</p>
              </div>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
              Get the full Taatom experience with offline maps and instant sharing.
            </p>
            <div className="mt-4 flex flex-col gap-2">
              <a
                href="https://apps.apple.com/app/id6757185352"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2.5 rounded-xl border border-white/25 bg-white/50 px-4 py-3 text-sm font-semibold text-slate-800 shadow-sm transition-all duration-200 hover:border-primary/30 hover:bg-white/80 hover:shadow-md dark:border-zinc-700/50 dark:bg-zinc-800/50 dark:text-zinc-100 dark:hover:border-primary/40 dark:hover:bg-zinc-700/60"
              >
                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M13 3.5c.73-.83 1.94-1.46 2.94-1.5.13 1.17-.34 2.35-1.04 3.19-.69.85-1.83 1.51-2.95 1.42-.15-1.15.41-2.35 1.05-3.11z" />
                </svg>
                Download for iOS
              </a>
              <a
                href="https://play.google.com/store/apps/details?id=com.taatom.app&pcampaignid=web_share"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2.5 rounded-xl border border-white/25 bg-white/50 px-4 py-3 text-sm font-semibold text-slate-800 shadow-sm transition-all duration-200 hover:border-primary/30 hover:bg-white/80 hover:shadow-md dark:border-zinc-700/50 dark:bg-zinc-800/50 dark:text-zinc-100 dark:hover:border-primary/40 dark:hover:bg-zinc-700/60"
              >
                <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden>
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                </svg>
                Download for Android
              </a>
            </div>
          </div>
          {/* Desktop: subtle "Also on mobile" link instead of full CTA */}
          <p className="hidden text-xs text-slate-500 dark:text-zinc-400 xl:block">
            <a href="https://apps.apple.com/app/id6757185352" target="_blank" rel="noopener noreferrer" className="hover:text-primary hover:underline">iOS</a>
            {" · "}
            <a href="https://play.google.com/store/apps/details?id=com.taatom.app&pcampaignid=web_share" target="_blank" rel="noopener noreferrer" className="hover:text-primary hover:underline">Android</a>
          </p>
        </div>
      </aside>

      {/* Main content — desktop-first: use horizontal space (YouTube-web style) */}
      <div className={cn("flex-1 overflow-auto", isShortsRoute && "overflow-hidden")}>
        <div
          className={cn(
            "mx-auto w-full max-w-2xl px-3 py-6 pb-24 sm:px-4 sm:py-8 md:max-w-4xl md:px-6 lg:max-w-5xl lg:px-10 lg:pb-8 xl:max-w-6xl xl:px-12",
            isShortsRoute && "h-[calc(100vh-3.5rem)] max-w-none p-0"
          )}
        >
          {isGuest ? (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/20 bg-primary/5 px-4 py-3">
              <p className="text-sm text-slate-700 dark:text-zinc-200">
                You&apos;re browsing Taatom as a guest. Sign in to like, comment, save and follow travelers.
              </p>
              <Link
                href={`/auth/login?next=${encodeURIComponent(pathname || "/feed")}`}
                className="rounded-full bg-primary px-4 py-1.5 text-sm font-semibold text-on-primary hover:opacity-90"
              >
                Sign in
              </Link>
            </div>
          ) : null}
          {children}
        </div>
      </div>

      {/* Mobile bottom nav — shown when left sidebar is hidden (< lg) */}
      {!isShortsRoute && <MobileBottomNav />}

      {/* Right sidebar — Suggestions & Recommendations */}
      <aside className={cn("hidden w-[320px] shrink-0 flex-col gap-8 p-6 xl:flex z-10", isShortsRoute && "xl:hidden")}>
        <section className="rounded-2xl border border-white/20 ui-panel p-6 shadow-premium dark:border-zinc-800/40 dark:bg-zinc-900/45 transition-all duration-300">
          <div className="mb-4 flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-amber-500" />
            <h3 className="text-xs font-semibold uppercase tracking-widest text-slate-500 dark:text-zinc-400">
              Discover
            </h3>
          </div>
          <p className="text-[15px] leading-relaxed text-slate-600 dark:text-zinc-300">
            <Link href="/search" className="font-semibold text-primary hover:underline">
              Find travelers
            </Link>{" "}
            to follow and see their trips in your feed.
          </p>
          <div className="mt-4 flex flex-col gap-2">
            <Link href="/search" className="inline-flex items-center text-sm font-semibold text-primary hover:underline">
              Search →
            </Link>
            <Link href="/discover" className="inline-flex items-center text-sm font-semibold text-primary hover:underline">
              Trending hashtags →
            </Link>
          </div>
        </section>

        <section className="rounded-2xl border border-white/20 ui-panel p-6 shadow-premium dark:border-zinc-800/40 dark:bg-zinc-900/45 transition-all duration-300">
          <h3 className="mb-4 text-xs font-semibold uppercase tracking-widest text-slate-500 dark:text-zinc-400">
            Recommendations
          </h3>
          <div className="grid grid-cols-2 gap-3">
            {recommendations.map((rec) => {
              const Icon = rec.icon;
              return (
                <Link
                  key={rec.label}
                  href={rec.href}
                  className={cn(
                    "group flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-gradient-to-br py-6 transition-all duration-200 hover:shadow-premium-hover dark:border-zinc-700/50",
                    rec.color
                  )}
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/80 shadow-sm group-hover:bg-white dark:bg-zinc-850/80 dark:group-hover:bg-zinc-800">
                    <Icon className="h-6 w-6 text-slate-700 dark:text-zinc-200" />
                  </div>
                  <span className="text-sm font-semibold text-slate-800 dark:text-zinc-100">{rec.label}</span>
                </Link>
              );
            })}
          </div>
        </section>

        <SocialConnect variant="sidebar" />
      </aside>

      {!isGuest ? <BrandCampaignHost /> : null}
    </div>
  );
}
