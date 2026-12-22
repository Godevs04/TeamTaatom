"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  ChevronLeft,
  Loader2,
  Users,
  Lock,
  ShieldCheck,
  AlertCircle,
} from "lucide-react";
import { CommunityHub } from "@/components/connect/community-hub";
import { getCommunityEvent, type CommunityEvent } from "@/lib/community-api";
import { connectPagePath } from "@/lib/connect-routes";
import { Button } from "@/components/ui/button";
import { getFriendlyErrorMessage } from "@/lib/auth-errors";
import { cn } from "@/lib/utils";
import { optimizeMediaUrl } from "@/lib/optimize-media-url";

/**
 * Standalone event screen — opened from Connect Event feed and Entries CTAs.
 * Shows that event’s entries/ops alone (not nested in the community Events list).
 */
export default function ConnectEventPage() {
  const params = useParams<{ eventId: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const eventId = String(params?.eventId || "");
  const pageIdParam = String(search.get("pageId") || "");
  const imageParam = String(search.get("image") || "");

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [event, setEvent] = React.useState<CommunityEvent | null>(null);

  const load = React.useCallback(async () => {
    if (!eventId) {
      setError("Event not found");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await getCommunityEvent(eventId);
      setEvent(res?.event || null);
      if (!res?.event) setError("Event not found");
    } catch (e) {
      setError(getFriendlyErrorMessage(e));
      setEvent(null);
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const pageId = pageIdParam || String(event?.connectPageId || event?.page?._id || "");
  const title = event?.title || "Event";
  const communityName = event?.page?.name || "this community";
  const canManage = !!event?.canManage;
  const requiresMembership = !!(event?.requiresMembership && !event?.isCommunityMember);
  // Real community membership (follow/role/owner) — not just already-registered.
  const isMember = !!(
    event?.isCommunityMember ||
    event?.canManage ||
    event?.isRegistered ||
    event?.isWaitlisted ||
    event?.myTeam ||
    event?.joinRequestPending ||
    event?.visibility === "public"
  );
  const isPrivateEvent = event?.visibility === "private";
  const membersOnlyError =
    !!error && /members only|join the community|permission|insufficient/i.test(error);

  return (
    <div className="relative mx-auto w-full max-w-3xl overflow-hidden rounded-3xl border border-emerald-500/15 bg-white px-3 pb-12 pt-3 text-slate-900 shadow-sm dark:border-white/10 dark:bg-zinc-950 dark:text-zinc-100 sm:px-4">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-44 bg-gradient-to-b from-emerald-500/15 via-emerald-500/5 to-transparent"
      />
      <div className="relative mb-5 flex items-start gap-3">
        <Button
          type="button"
          size="icon"
          variant="outline"
          className="mt-0.5 h-9 w-9 shrink-0 rounded-full border-slate-200/80 bg-white/90 shadow-sm dark:border-zinc-700 dark:bg-zinc-900/80"
          onClick={() => router.back()}
          aria-label="Back"
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        {(() => {
          // Event cover first; community profile (API or route hint) as fallback.
          const raw = String(
            event?.coverImage || event?.page?.profileImage || imageParam || ""
          ).trim();
          const profileUri = /^https?:\/\//i.test(raw)
            ? optimizeMediaUrl(raw, { width: 120, height: 120 })
            : "";
          const initial = (title || "?").trim().charAt(0).toUpperCase();
          return (
            <div className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-slate-200/80 bg-sky-500/10 dark:border-zinc-700 dark:bg-sky-500/15">
              {profileUri ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={profileUri} alt="" className="h-full w-full object-cover" />
              ) : (
                <span className="text-lg font-extrabold text-primary">{initial}</span>
              )}
            </div>
          );
        })()}
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-emerald-700 dark:text-emerald-400">
            Event details
          </p>
          <h1 className="mt-0.5 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-zinc-50">
            {title}
          </h1>
          {event?.page?.name ? (
            <p className="mt-1 truncate text-sm text-slate-500 dark:text-zinc-400">
              {event.page.name}
            </p>
          ) : null}
        </div>
        {pageId ? (
          <Button
            asChild
            size="sm"
            variant="outline"
            className={cn(
              "mt-1 shrink-0 rounded-full border-sky-200/80 bg-sky-50/80 text-primary",
              "dark:border-sky-900/50 dark:bg-sky-950/40"
            )}
          >
            <Link href={connectPagePath(pageId)} className="inline-flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5" />
              Community
            </Link>
          </Button>
        ) : null}
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-20 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading event…
        </div>
      ) : requiresMembership || membersOnlyError ? (
        <div className="mx-auto mt-6 max-w-md rounded-3xl border border-slate-200/80 bg-white/90 px-6 py-10 text-center shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-sky-500/10 text-primary dark:bg-sky-500/15">
            {isPrivateEvent ? <Lock className="h-7 w-7" /> : <ShieldCheck className="h-7 w-7" />}
          </div>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-primary">
            {isPrivateEvent ? "Invite only" : "Members only"}
          </p>
          <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-zinc-50">
            {isPrivateEvent
              ? "This event is private"
              : `Join ${communityName} to continue`}
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-500 dark:text-zinc-400">
            {isPrivateEvent
              ? `Only approved members of ${communityName} can open this event. Request to join the community, then come back to register.`
              : `Event details, registration, and entries unlock after you follow ${communityName}. It only takes a moment.`}
          </p>
          <div className="mt-6 flex flex-col items-center gap-3">
            {pageId ? (
              <Button asChild className="h-11 w-full rounded-xl bg-gradient-to-r from-teal-600 to-sky-600 font-bold text-white">
                <Link href={connectPagePath(pageId)}>
                  {isPrivateEvent ? "Request to join community" : "Open community to join"}
                </Link>
              </Button>
            ) : (
              <Button type="button" className="h-11 w-full rounded-xl" onClick={() => router.back()}>
                Go back
              </Button>
            )}
            <button
              type="button"
              className="text-sm font-semibold text-primary"
              onClick={() => void load()}
            >
              Try again
            </button>
          </div>
        </div>
      ) : error || !event || !pageId ? (
        <div className="mx-auto mt-6 max-w-md rounded-3xl border border-slate-200/80 bg-white/90 px-6 py-10 text-center shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
            <AlertCircle className="h-7 w-7" />
          </div>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-amber-700 dark:text-amber-300">
            Something went wrong
          </p>
          <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-zinc-50">
            {error || "Event not found"}
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-500 dark:text-zinc-400">
            We couldn’t load this event. Check your connection, then try again — or head back to
            Connect.
          </p>
          <div className="mt-6 flex flex-col items-center gap-3">
            <Button
              type="button"
              className="h-11 w-full rounded-xl bg-gradient-to-r from-teal-600 to-sky-600 font-bold text-white"
              onClick={() => void load()}
            >
              Try again
            </Button>
            {pageId ? (
              <Button asChild variant="ghost" className="text-primary">
                <Link href={connectPagePath(pageId)}>Open community</Link>
              </Button>
            ) : (
              <Button type="button" variant="ghost" className="text-primary" onClick={() => router.back()}>
                Go back
              </Button>
            )}
          </div>
        </div>
      ) : (
        <CommunityHub
          pageId={pageId}
          canManage={canManage}
          isMember={isMember}
          enabled
          communityName={communityName}
          communityProfileImage={
            event.page?.profileImage ||
            (!event.coverImage && /^https?:\/\//i.test(imageParam) ? imageParam : "") ||
            ""
          }
          initialTab="events"
          initialEventId={eventId}
          entriesScreen
        />
      )}
    </div>
  );
}
