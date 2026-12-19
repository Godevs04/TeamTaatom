"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { Search, PlusSquare, User2, Bell, LogOut, MessageCircle, Link2 } from "lucide-react";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { useAuth } from "../../context/auth-context";
import { useConfirm } from "../../context/confirm-context";
import { useMounted } from "../../hooks/use-mounted";
import { SocialConnect } from "./social-connect";
import { NotificationBadge, ChatUnreadBadge } from "./notification-badge";

const nav = [
  { href: "/feed", label: "Feed" },
  { href: "/search", label: "Search" },
];

export function SiteHeader() {
  const pathname = usePathname();
  const mounted = useMounted();
  const { user, isLoading, signOut } = useAuth();
  const confirm = useConfirm();
  const handleSignOut = async () => {
    const ok = await confirm({
      title: "Sign out?",
      description: "You will need to sign in again to use Taatom.",
      confirmText: "Sign out",
      cancelText: "Cancel",
      variant: "destructive",
    });
    if (!ok) return;
    await signOut();
  };
  const isLanding = pathname === "/";
  if (isLanding) return null;
  const isAuthMarketing =
    pathname === "/auth/login" ||
    pathname === "/auth/register" ||
    pathname === "/auth/forgot";
  const softHeader = isLanding || isAuthMarketing;
  const isAuthPage = isLanding || (pathname?.startsWith("/auth") ?? false);
  const showAppNav = mounted && user && !isAuthPage;

  return (
    <header
      className={cn(
        "sticky top-0 z-40 w-full backdrop-blur-lg transition-all duration-300",
        softHeader
          ? "border-b border-white/20 bg-white/45 shadow-none dark:border-zinc-850/30 dark:bg-zinc-950/45"
          : "border-b border-white/25 bg-white/55 shadow-[0_8px_32px_0_rgba(31,38,135,0.04)] dark:border-zinc-800/40 dark:bg-zinc-950/55 dark:shadow-black/15"
      )}
    >
      <div className="mx-auto flex h-14 min-h-[3.5rem] max-w-6xl items-center justify-between gap-2 px-3 sm:px-4 md:px-6">
        <div className="flex min-w-0 flex-shrink items-center gap-3 sm:gap-6">
          <Link href={mounted && user ? "/feed" : "/"} className="flex items-center gap-2.5 font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icon.png?v=2" alt="Taatom" className="h-8 w-8 rounded-xl object-contain" />
            <span className="text-sm sm:text-base">Taatom</span>
          </Link>
          {showAppNav && (
            <nav className="hidden items-center gap-1 sm:flex sm:gap-1.5">
              {nav.map((item) => {
                const active = pathname?.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "relative rounded-full px-3 py-1.5 text-sm font-medium text-muted-foreground hover:text-foreground",
                      active && "text-foreground"
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="nav-pill"
                        className="absolute inset-0 -z-10 rounded-full bg-slate-100 dark:bg-zinc-800"
                      />
                    )}
                    {active && !mounted && (
                      <span
                        aria-hidden
                        className="absolute inset-0 -z-10 rounded-full bg-slate-100 dark:bg-zinc-800"
                      />
                    )}
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          )}
        </div>

        <div className="flex flex-shrink-0 items-center gap-1 sm:gap-2">
          {showAppNav ? (
            <>
              <div className="hidden md:flex md:items-center md:pr-1">
                <SocialConnect variant="toolbar" />
              </div>
              <Link href="/create">
                <Button className="gap-2 rounded-xl px-3 shadow-lg shadow-primary/20 sm:px-4">
                  <PlusSquare className="h-4 w-4 shrink-0" />
                  <span className="hidden sm:inline">Create</span>
                </Button>
              </Link>
              <Link href="/chat" className="relative">
                <Button variant="ghost" size="icon" aria-label="Chat">
                  <MessageCircle className="h-5 w-5" />
                </Button>
                <ChatUnreadBadge />
              </Link>
              <Link href="/notifications" className="relative">
                <Button variant="ghost" size="icon" aria-label="Notifications">
                  <Bell className="h-5 w-5" />
                </Button>
                <NotificationBadge />
              </Link>
              <Link href="/search">
                <Button variant="ghost" size="icon" aria-label="Search">
                  <Search className="h-5 w-5" />
                </Button>
              </Link>
              <Link href="/connect">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Connect"
                  className={pathname?.startsWith("/connect") ? "text-foreground" : undefined}
                >
                  <Link2 className="h-5 w-5" />
                </Button>
              </Link>
              <Link href={user?._id ? `/profile/${user._id}` : "/"}>
                <Button variant="ghost" size="icon" aria-label="Profile">
                  <User2 className="h-5 w-5" />
                </Button>
              </Link>
              {!isLoading && (
                <>
                  <Button variant="ghost" size="icon" onClick={() => void handleSignOut()} className="md:hidden" aria-label="Sign out">
                    <LogOut className="h-5 w-5" />
                  </Button>
                  <Button variant="ghost" onClick={() => void handleSignOut()} className="hidden md:inline-flex">
                    Sign out
                  </Button>
                </>
              )}
            </>
          ) : (
            <>
              {(!mounted || !user) && (
                <>
                  <Link href="/auth/login">
                    <Button variant="ghost" className="rounded-full">
                      Sign in
                    </Button>
                  </Link>
                  <Link href="/auth/register">
                    <Button variant="outline" className="rounded-full">
                      Create account
                    </Button>
                  </Link>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </header>
  );
}

