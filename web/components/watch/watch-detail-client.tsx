"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Share2, Trash2, Trophy } from "lucide-react";
import { toast } from "sonner";
import { deleteLongVideo, getLongVideoById } from "../../lib/api";
import { invalidatePostListQueries } from "../../lib/post-list-queries";
import { useAuth } from "../../context/auth-context";
import { useConfirm } from "../../context/confirm-context";
import { getFriendlyErrorMessage } from "../../lib/auth-errors";
import type { AdSlot } from "../../lib/long-video-ad-schedule";
import type { Post } from "../../types/post";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Skeleton } from "../ui/skeleton";
import { TripComments } from "../trip/comments";
import { PostDetailActionBar } from "../trip/post-detail-action-bar";
import { SharePostModal } from "../trip/share-post-modal";
import { WatchPlayer } from "./watch-player";
import { ExpandableText } from "../ui/expandable-text";
import { canShowWatchAdBreak, getAdSenseWatchBreakSlot } from "../../lib/adsense";
import { AdSenseUnit } from "../ads/adsense-unit";
import { ContentViewPing } from "../content-view-ping";
import { formatViewCount } from "../../lib/number-format";
import { subscribeSocket, unsubscribeSocket } from "../../lib/socket";
import { isVideoStillProcessing } from "../../lib/shorts-playback";

function formatDuration(seconds?: number | null): string {
  if (seconds == null || Number.isNaN(Number(seconds))) return "";
  const s = Math.max(0, Math.floor(Number(seconds)));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

function normalizeWatchPost(raw: Post): Post {
  const videoUrl = raw.videoUrl || raw.mediaUrl || "";
  const looksLikeImage = /\.(jpe?g|png|webp|gif)(\?|$)/i.test((videoUrl || "").split("?")[0] || "");
  const playable = looksLikeImage ? raw.videoUrl || "" : videoUrl;
  return {
    ...raw,
    type: "long_video",
    caption: raw.caption || "",
    videoUrl: playable || raw.videoUrl || "",
    mediaUrl: playable || raw.mediaUrl || "",
    thumbnailUrl: raw.thumbnailUrl || raw.imageUrl,
    imageUrl: raw.imageUrl || raw.thumbnailUrl,
    viewsCount: Number(raw.viewsCount ?? (raw as Post & { views?: number }).views ?? 0) || 0,
  };
}

export function WatchDetailClient({ id }: { id: string }) {
  const router = useRouter();
  const qc = useQueryClient();
  const { user: currentUser } = useAuth();
  const confirm = useConfirm();
  const [shareOpen, setShareOpen] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);

  const q = useQuery({
    queryKey: ["long-video", id],
    queryFn: () => getLongVideoById(id),
    enabled: !!id && /^[a-f0-9]{24}$/i.test(id),
  });

  const post = React.useMemo(
    () => (q.data ? normalizeWatchPost(q.data) : null),
    [q.data]
  );
  const postId = post?._id;
  const isProcessing = !!post && isVideoStillProcessing(post);

  React.useEffect(() => {
    if (!id) return;
    const onTranscoded = (payload: { shortId?: string; videoId?: string }) => {
      const matchId = payload?.videoId || payload?.shortId;
      if (!matchId || String(matchId) !== String(id)) return;
      void qc.invalidateQueries({ queryKey: ["long-video", id] });
    };
    subscribeSocket<{ shortId?: string; videoId?: string }>("short:transcoded", onTranscoded);
    subscribeSocket<{ shortId?: string; videoId?: string }>("long:transcoded", onTranscoded);
    return () => {
      unsubscribeSocket<{ shortId?: string; videoId?: string }>("short:transcoded", onTranscoded);
      unsubscribeSocket<{ shortId?: string; videoId?: string }>("long:transcoded", onTranscoded);
    };
  }, [id, qc]);

  React.useEffect(() => {
    if (!isProcessing || !id) return;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      if (Date.now() - startedAt > 180000) return;
      void q.refetch();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [isProcessing, id, q]);

  // The comments section only exists once the video has loaded, so the browser's own
  // #comments jump (from a comment notification) lands before it renders.
  React.useEffect(() => {
    if (!postId || typeof window === "undefined" || window.location.hash !== "#comments") return;
    const timer = window.setTimeout(() => {
      document.getElementById("comments")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [postId]);

  const isOwner = !!currentUser?._id && !!post?.user?._id && currentUser._id === post.user._id;

  const handleDelete = async () => {
    if (!post || deleting) return;
    const ok = await confirm({
      title: "Delete Video",
      description: "Are you sure you want to delete this video? This action cannot be undone.",
      confirmText: "Delete",
      variant: "destructive",
    });
    if (!ok) return;
    setDeleting(true);
    try {
      await deleteLongVideo(post._id);
      toast.success("Video deleted");
      qc.removeQueries({ queryKey: ["long-video", id] });
      invalidatePostListQueries(qc);
      router.replace("/feed?tab=watch");
    } catch (e) {
      toast.error(getFriendlyErrorMessage(e));
      setDeleting(false);
    }
  };

  const videoUrl = post?.videoUrl || post?.mediaUrl || "";
  const posterUrl = post?.thumbnailUrl || post?.imageUrl || undefined;
  const adSchedule = post?.adSchedule
    ? {
        adsSuppressedUntil: post.adSchedule.adsSuppressedUntil ?? null,
        slots: (post.adSchedule.slots ?? []).map((s) => ({
          atSeconds: s.atSeconds,
          type: (s.type === "interstitial" ? "interstitial" : "rewarded") as AdSlot["type"],
          preferRewarded: s.preferRewarded,
        })),
      }
    : undefined;
  const watchSlot = getAdSenseWatchBreakSlot();

  if (q.isLoading) {
    return (
      <div className="mx-auto w-full max-w-4xl space-y-4 pb-16">
        <Skeleton className="h-14 w-full rounded-2xl" />
        <Skeleton className="aspect-video w-full rounded-2xl" />
        <Skeleton className="h-24 w-full rounded-2xl" />
      </div>
    );
  }

  if (q.isError || !post) {
    return (
      <div className="mx-auto max-w-3xl pb-16">
        <Card className="space-y-4 p-10 text-center">
          <p className="text-sm text-muted-foreground">
            {q.isError ? getFriendlyErrorMessage(q.error) : "Video not found."}
          </p>
          <Button type="button" variant="outline" onClick={() => router.push("/feed?tab=watch")}>
            Back to Videos
          </Button>
        </Card>
      </div>
    );
  }

  const creatorName = post.user?.fullName || post.user?.username || "Creator";
  const durationLabel = formatDuration(post.durationSeconds);

  return (
    <div className="mx-auto grid w-full max-w-4xl gap-5 pb-16">
      <ContentViewPing postId={post._id} delayMs={2000} watchMs={2000} />
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/90 px-3 py-2.5 shadow-sm backdrop-blur dark:border-zinc-800/80 dark:bg-zinc-900/90">
        <button
          type="button"
          onClick={() => router.back()}
          className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
          aria-label="Go back"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="min-w-0 text-center">
          <p className="text-[10px] font-extrabold tracking-[0.16em] text-primary">VIDEOS</p>
          <p className="truncate text-sm font-semibold text-slate-900 dark:text-zinc-50">Now playing</p>
        </div>
        <div className="flex items-center gap-1">
          {isOwner ? (
            <button
              type="button"
              onClick={() => void handleDelete()}
              disabled={deleting}
              className="flex h-10 w-10 items-center justify-center rounded-xl text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:text-rose-400 dark:hover:bg-rose-500/10"
              aria-label="Delete video"
            >
              <Trash2 className="h-5 w-5" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
            aria-label="Share video"
          >
            <Share2 className="h-5 w-5" />
          </button>
        </div>
      </div>

      {videoUrl ? (
        <WatchPlayer
          postId={post._id}
          videoUrl={videoUrl}
          posterUrl={posterUrl}
          durationSeconds={post.durationSeconds}
          adSchedule={adSchedule}
          processing={isProcessing}
          onProcessingError={() => void q.refetch()}
          onRetry={() => void q.refetch()}
        />
      ) : isProcessing ? (
        <Card className="flex aspect-video flex-col items-center justify-center gap-2 bg-black text-sm text-white/80">
          <span>Processing video…</span>
        </Card>
      ) : (
        <Card className="flex aspect-video items-center justify-center bg-black text-sm text-white/70">
          Video unavailable
        </Card>
      )}

      <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-premium dark:border-zinc-800/80 dark:bg-zinc-900/90 sm:p-6">
        {post.caption ? (
          <ExpandableText
            text={post.caption}
            maxLines={3}
            charLimit={200}
            className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-zinc-50 sm:text-2xl"
            linkClassName="text-primary"
          />
        ) : (
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-zinc-50 sm:text-2xl">
            Untitled journey
          </h1>
        )}
        <p className="mt-1.5 text-sm font-semibold text-slate-500 dark:text-zinc-400">
          {formatViewCount(post.viewsCount)} {post.viewsCount === 1 ? "view" : "views"}
        </p>

        {(post.isCommunityEventEntry || post.communityEventId) &&
        (post.communityEventTitle || post.communityPageName) ? (
          post.connectPageId ? (
            <Link
              href={`/connect/event/${encodeURIComponent(String(post.communityEventId || ""))}?pageId=${encodeURIComponent(String(post.connectPageId || ""))}`}
              className="mt-3 flex items-center gap-2.5 rounded-2xl border border-amber-300/70 bg-amber-50 px-3.5 py-2.5 transition hover:border-amber-400 hover:bg-amber-100/80 dark:border-amber-500/30 dark:bg-amber-950/30 dark:hover:bg-amber-950/50"
            >
              <Trophy className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" />
              <div className="min-w-0">
                <p className="truncate text-xs font-extrabold text-amber-900 dark:text-amber-200">
                  {post.communityEventTitle || "Community event"}
                </p>
                <p className="truncate text-[11px] font-semibold text-amber-800/80 dark:text-amber-300/80">
                  {[post.communityPageName, "Event entry"].filter(Boolean).join(" · ")}
                </p>
              </div>
            </Link>
          ) : (
            <div className="mt-3 flex items-center gap-2.5 rounded-2xl border border-amber-300/70 bg-amber-50 px-3.5 py-2.5 dark:border-amber-500/30 dark:bg-amber-950/30">
              <Trophy className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" />
              <div className="min-w-0">
                <p className="truncate text-xs font-extrabold text-amber-900 dark:text-amber-200">
                  {post.communityEventTitle || "Community event"}
                </p>
                <p className="truncate text-[11px] font-semibold text-amber-800/80 dark:text-amber-300/80">
                  {[post.communityPageName, "Event entry"].filter(Boolean).join(" · ")}
                </p>
              </div>
            </div>
          )
        ) : null}

        <div className="mt-4 flex items-center gap-3 rounded-2xl border border-slate-100 bg-slate-50/80 p-3 dark:border-zinc-800 dark:bg-zinc-950/50">
          <Link
            href={`/profile/${post.user?._id}`}
            className="relative block h-11 w-11 shrink-0 overflow-hidden rounded-full bg-slate-200 dark:bg-zinc-800"
          >
            {post.user?.profilePic ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={post.user.profilePic}
                alt={creatorName}
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="flex h-full w-full items-center justify-center text-sm font-bold text-primary">
                {creatorName.charAt(0).toUpperCase()}
              </span>
            )}
          </Link>
          <div className="min-w-0 flex-1">
            <Link
              href={`/profile/${post.user?._id}`}
              className="block truncate font-semibold text-slate-900 hover:underline dark:text-zinc-50"
            >
              {creatorName}
            </Link>
            <p className="truncate text-xs font-medium text-slate-500 dark:text-zinc-400">
              {post.isCommunityEventEntry || post.communityEventId
                ? "Event entry on Videos"
                : "Long-form on Videos"}
              {durationLabel ? ` · ${durationLabel}` : ""}
            </p>
          </div>
        </div>

        <div className="mt-4">
          <PostDetailActionBar post={post} />
        </div>
      </div>

      {canShowWatchAdBreak() && watchSlot ? (
        <AdSenseUnit
          slot={watchSlot}
          format="fluid"
          layout="in-article"
          className="rounded-2xl border border-slate-200/60 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900"
        />
      ) : null}

      <section id="comments" className="space-y-4">
        <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-premium dark:border-zinc-800/80 dark:bg-zinc-900/90 sm:p-6">
          <h2 className="mb-4 text-lg font-semibold text-slate-900 dark:text-zinc-50">Conversation</h2>
          <TripComments postId={id} />
        </div>
      </section>

      <SharePostModal post={post} open={shareOpen} onClose={() => setShareOpen(false)} />
    </div>
  );
}
