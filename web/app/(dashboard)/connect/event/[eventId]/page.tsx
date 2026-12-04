"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, Loader2, Users } from "lucide-react";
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

  const pageId = pageIdParam || String(event?.connectPageId || "");
  const title = event?.title || "Event";
  const communityName = event?.page?.name || title;
  const canManage = !!event?.canManage;
  const isMember = !!(
    event?.isRegistered ||
    event?.isWaitlisted ||
    event?.myTeam ||
    event?.canManage ||
    event?.joinRequestPending
  );

  return (
    <div className="relative mx-auto w-full max-w-3xl px-3 pb-12 pt-3 sm:px-4">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-44 bg-gradient-to-b from-sky-500/10 via-amber-500/5 to-transparent dark:from-sky-400/10 dark:via-amber-400/5"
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
          <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-primary">
            Event entries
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
      ) : error || !event || !pageId ? (
        <div className="rounded-2xl border border-slate-200 px-4 py-10 text-center dark:border-zinc-800">
          <p className="font-semibold text-slate-900 dark:text-zinc-50">{error || "Event not found"}</p>
          <Button type="button" size="sm" className="mt-3" onClick={() => void load()}>
            Retry
          </Button>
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
