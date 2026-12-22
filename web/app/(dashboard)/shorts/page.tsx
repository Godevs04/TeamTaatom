"use client";

import * as React from "react";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { toast } from "sonner";
import { useSearchParams } from "next/navigation";
import { getShorts, getUserShorts, toggleLike, getPostById, deletePost, createReport, type ShortsPagination, type ReportReason } from "../../../lib/api";
import { Skeleton } from "../../../components/ui/skeleton";
import { Button } from "../../../components/ui/button";
import { TripComments } from "../../../components/trip/comments";
import { SharePostModal } from "../../../components/trip/share-post-modal";
import { useAuth } from "../../../context/auth-context";
import { useConfirm } from "../../../context/confirm-context";
import { useMounted } from "../../../hooks/use-mounted";
import {
  cn,
  getLikedPostIds,
  setLikedPostIds,
  getSavedPostIds,
  setSavedPostIds,
  mergeLikedIntoPosts,
  mergeSavedIntoPosts,
} from "../../../lib/utils";
import { getFriendlyErrorMessage } from "../../../lib/auth-errors";
import type { Post } from "../../../types/post";
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  Flag,
  Heart,
  Link2,
  Loader2,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  Music2,
  Play,
  RefreshCw,
  Share2,
  Trash2,
  Trophy,
  UserPlus,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import Link from "next/link";
import { canShowFeedAd } from "../../../lib/adsense";
import { FeedAdCard } from "../../../components/ads/feed-ad-card";
import {
  injectFeedAds,
  isFeedAdSlot,
  SHORTS_AD_EVERY_N_REELS,
  type FeedListItem,
} from "../../../lib/feed-ads";
import {
  shortHasLibrarySong,
  ShortsSoundtrack,
} from "../../../components/shorts/shorts-slide-media";
import { ShortVideoStage } from "../../../components/shorts/short-video-stage";
import { PostLikesCount } from "../../../components/trip/post-likers-modal";
import { subscribeSocket, unsubscribeSocket } from "../../../lib/socket";
import { ContentViewPing } from "../../../components/content-view-ping";
import { CaptionWithLinks } from "../../../components/caption-with-links";
import { getPlayableVideoUrl, getPostDisplayLocation } from "../../../lib/post-utils";
import { isShortPlaybackReady, isShortStillProcessing } from "../../../lib/shorts-playback";

function getThumbnailUrl(short: Post): string {
  const raw =
    short.imageUrl ||
    short.thumbnailUrl ||
    (Array.isArray(short.images) && short.images[0]) ||
    "";
  if (!raw || typeof raw !== "string") return "";
  if (typeof window !== "undefined" && raw.startsWith("/")) {
    return window.location.origin + raw;
  }
  return raw;
}

function getVideoUrl(short: Post): string {
  return getPlayableVideoUrl(short);
}

type ShortsPage = { shorts: Post[]; pagination?: ShortsPagination; nextPage?: number };

/** Signed media URLs expire after ~15 min; refresh the list before that (mobile caches 10 min). */
const SHORTS_STALE_MS = 10 * 60 * 1000;
const USER_SHORTS_PAGE_SIZE = 20;

function getSongTitle(short: Post): string {
  const song = short.song;
  if (!song) return "";
  const populated = typeof song.songId === "object" && song.songId ? song.songId : null;
  const title = populated?.title || song.title || "";
  const artist = populated?.artist || song.artist || "";
  if (!title) return "";
  return artist ? `${title} · ${artist}` : title;
}

/** Caption clamped to 2 lines with tap to expand (mobile ShortsCellFeed). */
function ShortCaption({ text }: { text: string }) {
  const [expanded, setExpanded] = React.useState(false);
  return (
    // div (not button): the caption now contains real links / @mentions / #hashtags.
    <div
      onClick={() => setExpanded((prev) => !prev)}
      className={cn(
        "block w-full cursor-pointer text-left text-sm leading-relaxed text-zinc-200",
        expanded ? "max-h-40 overflow-y-auto" : "line-clamp-2"
      )}
      data-expanded={expanded}
    >
      <CaptionWithLinks
        text={text}
        className="text-sm"
        linkClassName="text-sky-300"
      />
    </div>
  );
}
type ShortsData = { pages: ShortsPage[]; pageParams: unknown[] };

/** Patches every loaded page of the shorts infinite query in place -- mirrors
 * post-card.tsx's patchAllFeedQueries pattern for ["feed"]. */
function patchShortsQueries(
  qc: ReturnType<typeof useQueryClient>,
  updater: (old: ShortsData | undefined) => ShortsData | undefined
) {
  qc.setQueriesData<ShortsData>({ queryKey: ["shorts"] }, updater);
}

const REPORT_REASONS: { id: ReportReason; label: string }[] = [
  { id: "spam", label: "Spam" },
  { id: "abuse", label: "Abuse" },
  { id: "inappropriate_content", label: "Inappropriate Content" },
  { id: "harassment", label: "Harassment" },
  { id: "other", label: "Other" },
];

export default function ShortsPage() {
  return (
    <React.Suspense fallback={null}>
      <ShortsFeed />
    </React.Suspense>
  );
}

function ShortsFeed() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const confirm = useConfirm();
  const mounted = useMounted();
  const searchParams = useSearchParams();
  // Profile-scoped player: /shorts?userId=<id>&postId=<start short>
  const scopeUserId = searchParams.get("userId") || "";
  const startPostId = searchParams.get("postId") || "";
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [muted, setMuted] = React.useState(true);
  const [manuallyPaused, setManuallyPaused] = React.useState<Set<string>>(() => new Set());
  const [failedVideoIds, setFailedVideoIds] = React.useState<Set<string>>(() => new Set());
  const [processingVideoIds, setProcessingVideoIds] = React.useState<Set<string>>(() => new Set());
  const [playAttempts, setPlayAttempts] = React.useState<Record<string, number>>({});
  const [menuShortId, setMenuShortId] = React.useState<string | null>(null);
  const retriedIdsRef = React.useRef<Set<string>>(new Set());
  const startScrolledRef = React.useRef(false);
  const [commentsShort, setCommentsShort] = React.useState<Post | null>(null);
  const [shareShort, setShareShort] = React.useState<Post | null>(null);
  const [reportShort, setReportShort] = React.useState<Post | null>(null);
  const [reportPending, setReportPending] = React.useState(false);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const feedRef = React.useRef<HTMLDivElement | null>(null);
  const mediaTimeRef = React.useRef(0);

  const q = useInfiniteQuery({
    queryKey: ["shorts", scopeUserId || "feed"],
    queryFn: async ({ pageParam }): Promise<ShortsPage> => {
      if (scopeUserId) {
        const page = typeof pageParam === "number" ? pageParam : 1;
        const res = await getUserShorts(scopeUserId, page, USER_SHORTS_PAGE_SIZE);
        const hasMore = page * USER_SHORTS_PAGE_SIZE < res.totalShorts;
        return { shorts: res.shorts, nextPage: hasMore ? page + 1 : undefined };
      }
      return getShorts({ cursor: typeof pageParam === "string" ? pageParam : null, limit: 10 });
    },
    initialPageParam: (scopeUserId ? 1 : null) as string | number | null,
    getNextPageParam: (lastPage) => {
      if (scopeUserId) return lastPage?.nextPage;
      const pagination: ShortsPagination | undefined = lastPage?.pagination;
      if (!pagination?.hasNextPage || !pagination.nextCursor) return undefined;
      return pagination.nextCursor;
    },
    staleTime: SHORTS_STALE_MS,
    refetchOnWindowFocus: true,
  });

  const rawShorts = React.useMemo<Post[]>(
    () => q.data?.pages.flatMap((p) => (p as { shorts?: Post[] }).shorts ?? []) ?? [],
    [q.data]
  );
  // getShorts never sets isLiked, and isSaved is never server-side on either
  // platform (mobile's save is also purely local AsyncStorage) -- so both
  // are merged in from localStorage here, same as feed/page.tsx does.
  const likedIds = React.useMemo(() => (mounted ? getLikedPostIds() : []), [mounted]);
  const savedIds = React.useMemo(() => (mounted ? getSavedPostIds() : []), [mounted]);
  const shorts = React.useMemo<Post[]>(
    () => mergeSavedIntoPosts(mergeLikedIntoPosts(rawShorts, likedIds), savedIds),
    [rawShorts, likedIds, savedIds]
  );

  /** Snap list with sponsored slides every 5 reels (mobile Shorts cadence). */
  const shortsItems = React.useMemo<FeedListItem<Post>[]>(() => {
    if (!canShowFeedAd() || shorts.length === 0) return shorts;
    return injectFeedAds(shorts, { everyN: SHORTS_AD_EVERY_N_REELS });
  }, [shorts]);

  const nextPlayableIndex = React.useMemo(() => {
    for (let i = activeIndex + 1; i < shortsItems.length; i += 1) {
      if (!isFeedAdSlot(shortsItems[i])) return i;
    }
    return -1;
  }, [activeIndex, shortsItems]);

  const activeShort = React.useMemo(() => {
    const item = shortsItems[activeIndex];
    if (!item || isFeedAdSlot(item)) return null;
    return item;
  }, [activeIndex, shortsItems]);

  const activeShortId = activeShort?._id || "";

  React.useEffect(() => {
    mediaTimeRef.current = 0;
  }, [activeShort?._id]);

  React.useEffect(() => {
    if (shortsItems.length === 0) return;
    const root = feedRef.current;
    if (!root) return;

    const observer = new IntersectionObserver(
      (entries) => {
        let best: { idx: number; ratio: number } | null = null;
        for (const entry of entries) {
          if (!(entry.target instanceof HTMLElement)) continue;
          const idxAttr = entry.target.dataset.idx;
          if (!idxAttr) continue;
          const idx = Number(idxAttr);
          if (Number.isNaN(idx)) continue;
          if (!best || entry.intersectionRatio > best.ratio) {
            best = { idx, ratio: entry.intersectionRatio };
          }
        }
        if (best && best.ratio >= 0.6) {
          setActiveIndex(best.idx);
        }
      },
      { root, threshold: [0.25, 0.5, 0.6, 0.8] }
    );

    const sections = root.querySelectorAll<HTMLElement>("[data-short-slide]");
    sections.forEach((section) => observer.observe(section));

    return () => observer.disconnect();
  }, [shortsItems.length]);

  React.useEffect(() => {
    if (!q.hasNextPage || q.isFetchingNextPage) return;
    if (shortsItems.length - activeIndex <= 3) {
      void q.fetchNextPage();
    }
  }, [activeIndex, q, shortsItems.length]);

  const goToIndex = React.useCallback((targetIdx: number) => {
    const root = feedRef.current;
    if (!root) return;
    const sections = root.querySelectorAll<HTMLElement>("[data-short-slide]");
    const target = sections.item(targetIdx);
    if (!target) return;
    target.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);

  const overlayOpen = !!commentsShort || !!shareShort || !!reportShort;
  React.useEffect(() => {
    if (overlayOpen) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        goToIndex(Math.min(activeIndex + 1, shortsItems.length - 1));
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        goToIndex(Math.max(activeIndex - 1, 0));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeIndex, goToIndex, overlayOpen, shortsItems.length]);

  const togglePause = React.useCallback((shortId: string) => {
    setManuallyPaused((prev) => {
      const next = new Set(prev);
      if (next.has(shortId)) next.delete(shortId);
      else next.add(shortId);
      return next;
    });
  }, []);

  /** Patch one short in every loaded shorts page. */
  const patchShort = React.useCallback(
    (shortId: string, patch: Partial<Post>) => {
      patchShortsQueries(qc, (old) => {
        if (!old) return old;
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            shorts: page.shorts.map((s) => (s._id === shortId ? { ...s, ...patch } : s)),
          })),
        };
      });
    },
    [qc]
  );

  const remountPlayer = React.useCallback((shortId: string) => {
    setPlayAttempts((prev) => ({ ...prev, [shortId]: (prev[shortId] ?? 0) + 1 }));
  }, []);

  const applyFreshShort = React.useCallback(
    (shortId: string, fresh: Post) => {
      patchShort(shortId, {
        mediaUrl: fresh.mediaUrl,
        videoUrl: fresh.videoUrl,
        storageKey: fresh.storageKey,
        playbackReady: fresh.playbackReady,
        thumbnailUrl: fresh.thumbnailUrl,
        imageUrl: fresh.imageUrl,
      });
    },
    [patchShort]
  );

  /**
   * First failure: refetch the post for fresh signed URLs and remount the player
   * (mobile shorts.tsx does the same). Pre-HLS raw failures poll until ready.
   * Second hard failure: show "Tap to retry".
   */
  const handleVideoError = React.useCallback(
    async (shortId: string) => {
      try {
        const fresh = await getPostById(shortId);
        applyFreshShort(shortId, fresh);
        if (isShortPlaybackReady(fresh)) {
          setFailedVideoIds((prev) => {
            const next = new Set(prev);
            next.delete(shortId);
            return next;
          });
          setProcessingVideoIds((prev) => {
            const next = new Set(prev);
            next.delete(shortId);
            return next;
          });
          remountPlayer(shortId);
          return;
        }
        if (fresh.playbackReady === false || isShortStillProcessing(fresh)) {
          setProcessingVideoIds((prev) => new Set(prev).add(shortId));
          setFailedVideoIds((prev) => {
            const next = new Set(prev);
            next.delete(shortId);
            return next;
          });
          return;
        }
      } catch {
        /* fall through to hard-fail path */
      }

      if (retriedIdsRef.current.has(shortId)) {
        setProcessingVideoIds((prev) => {
          const next = new Set(prev);
          next.delete(shortId);
          return next;
        });
        setFailedVideoIds((prev) => new Set(prev).add(shortId));
        return;
      }
      retriedIdsRef.current.add(shortId);
      remountPlayer(shortId);
    },
    [applyFreshShort, remountPlayer]
  );

  const handleRetry = React.useCallback(
    (shortId: string) => {
      retriedIdsRef.current.delete(shortId);
      setFailedVideoIds((prev) => {
        const next = new Set(prev);
        next.delete(shortId);
        return next;
      });
      setProcessingVideoIds((prev) => {
        const next = new Set(prev);
        next.delete(shortId);
        return next;
      });
      void handleVideoError(shortId);
    },
    [handleVideoError]
  );

  // Backend deletes the raw upload once HLS transcoding finishes — repoint the short to its stream.
  React.useEffect(() => {
    const onTranscoded = (payload: { shortId?: string }) => {
      const shortId = payload?.shortId;
      if (!shortId) return;
      const hlsUrl = `/api/v1/shorts?hls=master&postId=${shortId}&ext=.m3u8`;
      patchShort(shortId, {
        mediaUrl: hlsUrl,
        videoUrl: hlsUrl,
        storageKey: `shorts/hls/${shortId}/index.m3u8`,
        playbackReady: true,
      });
      setFailedVideoIds((prev) => {
        const next = new Set(prev);
        next.delete(shortId);
        return next;
      });
      setProcessingVideoIds((prev) => {
        const next = new Set(prev);
        next.delete(shortId);
        return next;
      });
      remountPlayer(shortId);
    };
    subscribeSocket<{ shortId?: string }>("short:transcoded", onTranscoded);
    return () => unsubscribeSocket<{ shortId?: string }>("short:transcoded", onTranscoded);
  }, [patchShort, remountPlayer]);

  // Seed processing state for feed items that arrived still on raw MP4.
  React.useEffect(() => {
    const pending = shortsItems.filter(
      (item): item is Post => !isFeedAdSlot(item) && isShortStillProcessing(item)
    );
    if (pending.length === 0) return;
    setProcessingVideoIds((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (const short of pending) {
        if (!next.has(short._id)) {
          next.add(short._id);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [shortsItems]);

  // Poll shorts that are still waiting on HLS after upload.
  React.useEffect(() => {
    if (processingVideoIds.size === 0) return;
    const ids = Array.from(processingVideoIds);
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      if (Date.now() - startedAt > 120000) {
        setProcessingVideoIds((prev) => {
          const next = new Set(prev);
          ids.forEach((id) => next.delete(id));
          return next;
        });
        setFailedVideoIds((prev) => {
          const next = new Set(prev);
          ids.forEach((id) => next.add(id));
          return next;
        });
        return;
      }
      ids.forEach((id) => {
        void getPostById(id)
          .then((fresh) => {
            applyFreshShort(id, fresh);
            if (!isShortPlaybackReady(fresh)) return;
            setProcessingVideoIds((prev) => {
              const next = new Set(prev);
              next.delete(id);
              return next;
            });
            setFailedVideoIds((prev) => {
              const next = new Set(prev);
              next.delete(id);
              return next;
            });
            remountPlayer(id);
          })
          .catch(() => {});
      });
    }, 3000);
    return () => window.clearInterval(timer);
  }, [processingVideoIds, applyFreshShort, remountPlayer]);

  // Profile-scoped player opens at the tapped short.
  React.useEffect(() => {
    if (!startPostId || startScrolledRef.current) return;
    const targetIdx = shortsItems.findIndex((item) => !isFeedAdSlot(item) && item._id === startPostId);
    if (targetIdx < 0) return;
    startScrolledRef.current = true;
    const target = feedRef.current?.querySelectorAll<HTMLElement>("[data-short-slide]").item(targetIdx);
    target?.scrollIntoView({ block: "start" });
    setActiveIndex(targetIdx);
  }, [shortsItems, startPostId]);

  const likeMutation = useMutation({
    mutationFn: (postId: string) => toggleLike(postId),
    onMutate: async (postId: string) => {
      await qc.cancelQueries({ queryKey: ["shorts"] });
      const previous = qc.getQueriesData<ShortsData>({ queryKey: ["shorts"] });
      patchShortsQueries(qc, (old) => {
        if (!old) return old;
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            shorts: page.shorts.map((s) => {
              if (s._id !== postId) return s;
              const nextLiked = !s.isLiked;
              return {
                ...s,
                isLiked: nextLiked,
                likesCount: Math.max((s.likesCount ?? 0) + (nextLiked ? 1 : -1), 0),
              };
            }),
          })),
        };
      });
      return { previous };
    },
    onSuccess: (data, postId) => {
      const nextLiked = data?.isLiked;
      const likesCount = data?.likesCount;
      if (typeof nextLiked === "boolean" && typeof likesCount === "number") {
        patchShortsQueries(qc, (old) => {
          if (!old) return old;
          return {
            ...old,
            pages: old.pages.map((page) => ({
              ...page,
              shorts: page.shorts.map((s) => (s._id === postId ? { ...s, isLiked: nextLiked, likesCount } : s)),
            })),
          };
        });
      }
      const liked = nextLiked ?? false;
      const ids = getLikedPostIds();
      const idSet = new Set(ids);
      if (liked) idSet.add(postId);
      else idSet.delete(postId);
      setLikedPostIds(Array.from(idSet));
    },
    onError: (e: unknown, _postId, ctx) => {
      ctx?.previous?.forEach(([key, data]) => {
        qc.setQueryData(key, data);
      });
      toast.error(getFriendlyErrorMessage(e));
    },
  });

  const handleSave = React.useCallback(
    (short: Post) => {
      const ids = getSavedPostIds();
      const idSet = new Set(ids);
      const nextSaved = !short.isSaved;
      if (nextSaved) idSet.add(short._id);
      else idSet.delete(short._id);
      setSavedPostIds(Array.from(idSet));
      patchShortsQueries(qc, (old) => {
        if (!old) return old;
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            shorts: page.shorts.map((s) => (s._id === short._id ? { ...s, isSaved: nextSaved } : s)),
          })),
        };
      });
      toast.success(nextSaved ? "Saved" : "Removed from saved");
    },
    [qc]
  );

  const handleReport = React.useCallback(
    async (reason: ReportReason) => {
      const authorId = reportShort?.user?._id;
      if (!user) {
        toast.error("You must be signed in to report.");
        return;
      }
      if (!reportShort || !authorId) {
        toast.error("This short can’t be reported.");
        return;
      }
      if (user._id === authorId) {
        toast.error("You cannot report your own short.");
        setReportShort(null);
        return;
      }
      setReportPending(true);
      try {
        await createReport({
          type: reason,
          reportedUserId: authorId,
          postId: reportShort._id,
          reason,
        });
        toast.success("Report submitted. Our team will review it.");
        setReportShort(null);
      } catch (error) {
        toast.error(getFriendlyErrorMessage(error));
      } finally {
        setReportPending(false);
      }
    },
    [reportShort, user]
  );

  const handleDelete = React.useCallback(
    async (short: Post) => {
      if (!user || short.user?._id !== user._id) return;
      const ok = await confirm({
        title: "Delete this short?",
        description: "This removes it for everyone. You can’t undo this.",
        confirmText: "Delete",
        cancelText: "Cancel",
        variant: "destructive",
      });
      if (!ok) return;
      setDeletingId(short._id);
      const previous = qc.getQueriesData<ShortsData>({ queryKey: ["shorts"] });
      patchShortsQueries(qc, (old) => {
        if (!old) return old;
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            shorts: page.shorts.filter((item) => item._id !== short._id),
          })),
        };
      });
      try {
        await deletePost(short._id);
        const saved = getSavedPostIds().filter((id) => id !== short._id);
        setSavedPostIds(saved);
        toast.success("Short deleted");
      } catch (error) {
        previous.forEach(([key, data]) => {
          qc.setQueryData(key, data);
        });
        toast.error(getFriendlyErrorMessage(error));
      } finally {
        setDeletingId(null);
      }
    },
    [confirm, qc, user]
  );

  // TripComments manages its own ["post", id] query and doesn't notify the
  // parent when a comment is posted, so the commentsCount badge on this page
  // would otherwise go stale until the next full ["shorts"] refetch (the
  // same is true of feed/page.tsx's comment sheet). Refetching the whole
  // ["shorts"] infinite query on close isn't safe here -- getShorts is a
  // personalized, session-deduped ranking, not a stable page list, so a
  // refetch could reorder or drop already-visible shorts. Fetching just this
  // one post and patching its count in-place avoids that.
  const handleCloseComments = React.useCallback(async () => {
    const short = commentsShort;
    setCommentsShort(null);
    if (!short) return;
    try {
      const fresh = await getPostById(short._id);
      patchShortsQueries(qc, (old) => {
        if (!old) return old;
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            shorts: page.shorts.map((s) =>
              s._id === short._id ? { ...s, commentsCount: fresh.commentsCount } : s
            ),
          })),
        };
      });
    } catch {
      // best-effort refresh only
    }
  }, [commentsShort, qc]);

  return (
    <div className="h-full bg-transparent">
      {activeShortId ? <ContentViewPing postId={activeShortId} delayMs={1000} watchMs={1000} /> : null}
      {q.isPending ? (
        <div className="grid h-full place-items-center p-6">
          <div className="w-full max-w-[440px] space-y-4">
            {Array.from({ length: 2 }).map((_, i) => (
              <Skeleton key={i} className="aspect-[9/16] rounded-3xl bg-zinc-200 dark:bg-zinc-800" />
            ))}
          </div>
        </div>
      ) : q.isError ? (
        <div className="grid h-full place-items-center p-6">
          <div className="w-full max-w-md rounded-2xl border border-slate-200/80 bg-white/90 p-8 text-center shadow-soft dark:border-zinc-800/80 dark:bg-zinc-900/90">
            <p className="text-sm text-red-600 dark:text-red-300">Failed to load shorts.</p>
            <Button className="mt-3" onClick={() => q.refetch()}>
              Try again
            </Button>
          </div>
        </div>
      ) : shorts.length === 0 ? (
        <div className="grid h-full place-items-center p-6">
          <div className="rounded-2xl border border-slate-200/80 bg-white/90 p-12 text-center shadow-soft dark:border-zinc-800/80 dark:bg-zinc-900/90">
            <Play className="mx-auto h-12 w-12 text-slate-400 dark:text-zinc-400" />
            <p className="mt-3 text-slate-500 dark:text-zinc-300">No shorts yet.</p>
          </div>
        </div>
      ) : (
        <div className="mx-auto flex h-full w-full max-w-6xl flex-col gap-3 px-2 py-3 sm:px-5 sm:py-5">
          <div className="flex items-center justify-between rounded-2xl border border-slate-200/80 bg-gradient-to-r from-white/95 to-slate-50/90 px-4 py-3 shadow-soft dark:border-zinc-800/80 dark:from-zinc-900/95 dark:to-zinc-900/80">
            <div>
              <p className="text-base font-semibold tracking-tight text-slate-900 dark:text-zinc-100">Shorts</p>
              <p className="text-xs text-slate-500 dark:text-zinc-400">Scroll or use ↑ ↓ to watch more · double-click to like</p>
            </div>
            <div className="flex items-center gap-2">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-9 w-9 rounded-full border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
              onClick={() => {
                retriedIdsRef.current.clear();
                setFailedVideoIds(new Set());
                void q.refetch();
              }}
              disabled={q.isRefetching}
              aria-label="Refresh shorts"
            >
              <RefreshCw className={cn("h-4 w-4", q.isRefetching && "animate-spin")} />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-9 w-9 rounded-full border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
              onClick={() => setMuted((prev) => !prev)}
              aria-label={muted ? "Unmute shorts" : "Mute shorts"}
            >
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </Button>
            </div>
          </div>

          <div className="relative flex-1 overflow-hidden rounded-3xl border border-zinc-900/15 bg-gradient-to-br from-slate-100/90 via-slate-100/70 to-slate-200/60 shadow-soft dark:border-white/15 dark:from-slate-950 dark:via-slate-950 dark:to-zinc-950">
            <div
              ref={feedRef}
              className="h-full snap-y snap-mandatory overflow-y-auto overscroll-y-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {shortsItems.map((item, idx) => {
                if (isFeedAdSlot(item)) {
                  return (
                    <section
                      key={`shorts-ad-${item.adIndex}-${item.afterCount}`}
                      data-short-slide
                      data-idx={idx}
                      className="flex h-full min-h-[calc(100vh-10rem)] snap-start items-center justify-center p-2 sm:p-4"
                    >
                      <div className="flex h-full w-full max-w-[700px] items-center justify-center gap-3 sm:gap-5">
                        <div className="relative aspect-[9/16] h-[90%] max-h-[760px] w-full max-w-[440px] overflow-hidden rounded-3xl border border-zinc-900/20 bg-slate-900 shadow-[0_0_0_1px_rgba(2,6,23,0.12),0_20px_65px_rgba(0,0,0,0.35)] dark:border-white/20 dark:bg-zinc-900">
                          <FeedAdCard
                            adIndex={item.adIndex}
                            className="h-full rounded-none border-0 shadow-none"
                          />
                        </div>
                        <div className="mt-1 flex flex-col gap-2 self-end pb-5">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-10 w-10 rounded-full border border-zinc-900/20 bg-white/75 text-slate-700 backdrop-blur hover:bg-primary/20 disabled:opacity-40 dark:border-white/15 dark:bg-black/35 dark:text-white dark:hover:bg-primary/30"
                            onClick={() => goToIndex(idx - 1)}
                            disabled={idx === 0}
                            aria-label="Previous short"
                          >
                            <ChevronUp className="h-5 w-5" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-10 w-10 rounded-full border border-zinc-900/20 bg-white/75 text-slate-700 backdrop-blur hover:bg-primary/20 disabled:opacity-40 dark:border-white/15 dark:bg-black/35 dark:text-white dark:hover:bg-primary/30"
                            onClick={() => goToIndex(idx + 1)}
                            disabled={idx >= shortsItems.length - 1}
                            aria-label="Next short"
                          >
                            <ChevronDown className="h-5 w-5" />
                          </Button>
                        </div>
                      </div>
                    </section>
                  );
                }

                const short = item;
                const videoUrl = getVideoUrl(short);
                const thumbUrl = getThumbnailUrl(short);
                const isPaused = manuallyPaused.has(short._id);
                const isVideoFailed = failedVideoIds.has(short._id);
                const isVideoProcessing =
                  processingVideoIds.has(short._id) || isShortStillProcessing(short);

                return (
                  <section
                    key={short._id}
                    data-short-slide
                    data-idx={idx}
                    className="flex h-full min-h-[calc(100vh-10rem)] snap-start items-center justify-center p-2 sm:p-4"
                  >
                    <div className="flex h-full w-full max-w-[700px] items-center justify-center gap-3 sm:gap-5">
                      <div className="relative aspect-[9/16] h-[90%] max-h-[760px] w-full max-w-[440px] overflow-hidden rounded-3xl border border-zinc-900/20 bg-slate-900 shadow-[0_0_0_1px_rgba(2,6,23,0.12),0_20px_65px_rgba(0,0,0,0.35)] dark:border-white/20 dark:bg-zinc-900 dark:shadow-[0_0_0_1px_rgba(255,255,255,0.08),0_20px_65px_rgba(0,0,0,0.6)]">
                        {videoUrl ? (
                          <ShortVideoStage
                            key={`${short._id}:${playAttempts[short._id] ?? 0}`}
                            url={videoUrl}
                            poster={thumbUrl}
                            caption={short.caption}
                            shouldLoad={idx === activeIndex || idx === nextPlayableIndex}
                            isActive={idx === activeIndex}
                            isPaused={isPaused}
                            muted={muted || shortHasLibrarySong(short)}
                            failed={isVideoFailed}
                            processing={isVideoProcessing}
                            onTogglePause={() => togglePause(short._id)}
                            onDoubleTapLike={() => {
                              if (!short.isLiked) likeMutation.mutate(short._id);
                            }}
                            onError={() => void handleVideoError(short._id)}
                            onRetry={() => handleRetry(short._id)}
                            onMediaTime={
                              idx === activeIndex
                                ? (currentTime) => {
                                    mediaTimeRef.current = currentTime;
                                  }
                                : undefined
                            }
                          />
                        ) : thumbUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={thumbUrl}
                            alt={short.caption || "Short"}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center bg-zinc-800">
                            <Play className="h-14 w-14 text-zinc-500" />
                          </div>
                        )}

                        <div className="pointer-events-none absolute inset-x-0 bottom-0 space-y-2 bg-gradient-to-t from-black/90 via-black/40 to-transparent p-5 pb-7">
                          <div className="pointer-events-auto flex items-center gap-2">
                            <p className="truncate text-sm font-semibold text-zinc-100">
                              {short.user?._id ? (
                                <Link href={`/profile/${short.user._id}`} className="hover:underline">
                                  {short.user.username
                                    ? `@${short.user.username}`
                                    : short.user.fullName || "Traveler"}
                                </Link>
                              ) : (
                                "Traveler"
                              )}
                            </p>
                            {short.user?.isFollowing && short.user._id !== user?._id ? (
                              <span className="shrink-0 rounded-full border border-white/40 px-2 py-0.5 text-[11px] font-medium text-white/90">
                                Following
                              </span>
                            ) : null}
                          </div>
                          {short.caption ? (
                            <div className="pointer-events-auto">
                              <ShortCaption text={short.caption} />
                            </div>
                          ) : null}
                          <div className="pointer-events-auto flex flex-wrap items-center gap-2">
                            {getSongTitle(short) ? (
                              <span className="flex max-w-full items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-xs text-white backdrop-blur">
                                <Music2 className="h-3.5 w-3.5 shrink-0" />
                                <span className="truncate">{getSongTitle(short)}</span>
                              </span>
                            ) : null}
                            {short.communityEventId || short.isCommunityEventEntry ? (
                              short.connectPageId ? (
                                <Link
                                  href={`/connect/event/${encodeURIComponent(String(short.communityEventId || ""))}?pageId=${encodeURIComponent(String(short.connectPageId || ""))}`}
                                  className="flex max-w-full items-center gap-1.5 rounded-full bg-sky-500/25 px-2.5 py-1 text-xs font-medium text-sky-100 ring-1 ring-sky-300/30 backdrop-blur hover:bg-sky-500/40"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <Trophy className="h-3.5 w-3.5 shrink-0" />
                                  <span className="truncate">
                                    {(
                                      short.communityEventTitle ||
                                      short.communityPageName ||
                                      "Community event"
                                    ).trim()}{" "}
                                    · Event
                                  </span>
                                </Link>
                              ) : (
                                <span className="flex max-w-full items-center gap-1.5 rounded-full bg-sky-500/25 px-2.5 py-1 text-xs font-medium text-sky-100 ring-1 ring-sky-300/30 backdrop-blur">
                                  <Trophy className="h-3.5 w-3.5 shrink-0" />
                                  <span className="truncate">
                                    {(
                                      short.communityEventTitle ||
                                      short.communityPageName ||
                                      "Community event"
                                    ).trim()}{" "}
                                    · Event
                                  </span>
                                </span>
                              )
                            ) : null}
                            {getPostDisplayLocation(short) !== "Unknown location" &&
                            !(
                              (short.communityEventId || short.isCommunityEventEntry) &&
                              getPostDisplayLocation(short).toLowerCase() === "event entry"
                            ) ? (
                              <Link
                                href={`/trip/${short._id}`}
                                className="flex max-w-full items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-xs text-white backdrop-blur hover:bg-white/25"
                              >
                                <MapPin className="h-3.5 w-3.5 shrink-0" />
                                <span className="truncate">{getPostDisplayLocation(short)}</span>
                              </Link>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col items-center gap-2 self-end pb-5">
                        {short.user?._id ? (
                          <Link
                            href={`/profile/${short.user._id}`}
                            className="relative flex h-12 w-12 items-center justify-center overflow-hidden rounded-full border border-zinc-900/20 bg-white/75 text-slate-700 backdrop-blur hover:bg-primary/20 dark:border-white/15 dark:bg-black/35 dark:text-white dark:hover:bg-primary/30"
                            aria-label={`View ${short.user.username || short.user.fullName || "user"} profile`}
                          >
                            {short.user.profilePic ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={short.user.profilePic}
                                alt={short.user.fullName || "Profile"}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <span className="text-sm font-semibold">
                                {(short.user.fullName || short.user.username || "U").charAt(0).toUpperCase()}
                              </span>
                            )}
                            <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border border-white/70 bg-primary text-on-primary dark:border-zinc-900">
                              {short.user.isFollowing ? <Check className="h-3 w-3" /> : <UserPlus className="h-3 w-3" />}
                            </span>
                          </Link>
                        ) : null}
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-11 w-11 rounded-full border border-zinc-900/20 bg-white/75 text-slate-700 backdrop-blur hover:bg-primary/20 dark:border-white/15 dark:bg-black/35 dark:text-white dark:hover:bg-primary/30"
                          onClick={() => likeMutation.mutate(short._id)}
                          aria-label={short.isLiked ? "Unlike" : "Like"}
                        >
                          <motion.span whileTap={{ scale: 0.9 }}>
                            <Heart
                              className={cn(
                                "h-5 w-5",
                                short.isLiked ? "fill-red-500 text-red-500" : undefined
                              )}
                            />
                          </motion.span>
                        </Button>
                        <PostLikesCount
                          postId={short._id}
                          likesCount={short.likesCount ?? 0}
                          className="text-xs text-slate-700 hover:underline dark:text-zinc-300"
                        />
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-11 w-11 rounded-full border border-zinc-900/20 bg-white/75 text-slate-700 backdrop-blur hover:bg-primary/20 dark:border-white/15 dark:bg-black/35 dark:text-white dark:hover:bg-primary/30"
                          onClick={() => setCommentsShort(short)}
                          aria-label="Comments"
                        >
                          <MessageCircle className="h-5 w-5" />
                        </Button>
                        <p className="text-xs text-slate-700 dark:text-zinc-300">{short.commentsCount ?? 0}</p>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-11 w-11 rounded-full border border-zinc-900/20 bg-white/75 text-slate-700 backdrop-blur hover:bg-primary/20 dark:border-white/15 dark:bg-black/35 dark:text-white dark:hover:bg-primary/30"
                          onClick={() => setShareShort(short)}
                          aria-label="Share short"
                        >
                          <Share2 className="h-5 w-5" />
                        </Button>
                        <p className="flex items-center gap-1 text-xs text-slate-700 dark:text-zinc-300" aria-label={`${short.viewsCount ?? 0} views`}>
                          <Eye className="h-3.5 w-3.5" />
                          {short.viewsCount ?? 0}
                        </p>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-11 w-11 rounded-full border border-zinc-900/20 bg-white/75 text-slate-700 backdrop-blur hover:bg-primary/20 dark:border-white/15 dark:bg-black/35 dark:text-white dark:hover:bg-primary/30"
                          onClick={() => handleSave(short)}
                          aria-label={short.isSaved ? "Remove from saved" : "Save short"}
                        >
                          <Bookmark
                            className={cn(
                              "h-5 w-5",
                              short.isSaved ? "fill-sky-500 text-sky-500" : undefined
                            )}
                          />
                        </Button>
                        <div className="relative">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-11 w-11 rounded-full border border-zinc-900/20 bg-white/75 text-slate-700 backdrop-blur hover:bg-primary/20 dark:border-white/15 dark:bg-black/35 dark:text-white dark:hover:bg-primary/30"
                            onClick={() => setMenuShortId((prev) => (prev === short._id ? null : short._id))}
                            aria-label="More options"
                            aria-expanded={menuShortId === short._id}
                          >
                            {deletingId === short._id ? (
                              <Loader2 className="h-5 w-5 animate-spin" />
                            ) : (
                              <MoreHorizontal className="h-5 w-5" />
                            )}
                          </Button>
                          {menuShortId === short._id ? (
                            <>
                              <div className="fixed inset-0 z-30" role="presentation" onClick={() => setMenuShortId(null)} />
                              <div
                                role="menu"
                                /* contrast-ok: items set explicit dark text */
                                className="absolute bottom-0 right-full z-40 mr-2 w-48 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl dark:border-zinc-700 dark:bg-zinc-900"
                              >
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50 dark:text-zinc-200 dark:hover:bg-zinc-800"
                                  onClick={() => {
                                    setMenuShortId(null);
                                    void navigator.clipboard
                                      ?.writeText(`${window.location.origin}/trip/${short._id}`)
                                      .then(() => toast.success("Link copied"))
                                      .catch(() => toast.error("Couldn’t copy link"));
                                  }}
                                >
                                  <Link2 className="h-4 w-4" />
                                  Copy link
                                </button>
                                {user?._id && short.user?._id === user._id ? (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    disabled={deletingId === short._id}
                                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-red-600 hover:bg-red-50 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-500/10"
                                    onClick={() => {
                                      setMenuShortId(null);
                                      void handleDelete(short);
                                    }}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                    Delete short
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50 dark:text-zinc-200 dark:hover:bg-zinc-800"
                                    onClick={() => {
                                      setMenuShortId(null);
                                      if (!user) {
                                        toast.error("You must be signed in to report.");
                                        return;
                                      }
                                      setReportShort(short);
                                    }}
                                  >
                                    <Flag className="h-4 w-4" />
                                    Report
                                  </button>
                                )}
                              </div>
                            </>
                          ) : null}
                        </div>
                        <div className="mt-1 flex flex-col gap-2">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-10 w-10 rounded-full border border-zinc-900/20 bg-white/75 text-slate-700 backdrop-blur hover:bg-primary/20 disabled:opacity-40 dark:border-white/15 dark:bg-black/35 dark:text-white dark:hover:bg-primary/30"
                            onClick={() => goToIndex(idx - 1)}
                            disabled={idx === 0}
                            aria-label="Previous short"
                          >
                            <ChevronUp className="h-5 w-5" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-10 w-10 rounded-full border border-zinc-900/20 bg-white/75 text-slate-700 backdrop-blur hover:bg-primary/20 disabled:opacity-40 dark:border-white/15 dark:bg-black/35 dark:text-white dark:hover:bg-primary/30"
                            onClick={() => goToIndex(idx + 1)}
                            disabled={idx >= shortsItems.length - 1}
                            aria-label="Next short"
                          >
                            <ChevronDown className="h-5 w-5" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  </section>
                );
              })}
            </div>
            {q.isFetchingNextPage && (
              <div className="pointer-events-none absolute bottom-5 left-1/2 z-20 -translate-x-1/2 rounded-full border border-white/20 bg-black/55 px-3 py-2 backdrop-blur">
                <div className="flex items-center gap-2 text-xs text-zinc-100">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Loading more
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {commentsShort && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm"
          role="presentation"
          onClick={handleCloseComments}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Comments"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 340, damping: 36 }}
            className="flex max-h-[80vh] w-full max-w-lg flex-col rounded-t-3xl border border-zinc-800 bg-zinc-950 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-center justify-between border-b border-zinc-800 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-zinc-50">
                  {commentsShort.caption || "Comments"}
                </p>
                <p className="text-xs text-zinc-400">
                  {commentsShort.user?.fullName || commentsShort.user?.username || "Traveler"}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-9 w-9 shrink-0 rounded-xl text-zinc-200 hover:bg-zinc-800 hover:text-white"
                aria-label="Close comments"
                onClick={handleCloseComments}
              >
                <X className="h-5 w-5" />
              </Button>
            </div>
            <div className="dark min-h-0 flex-1 overflow-y-auto p-4 text-zinc-100">
              <TripComments postId={commentsShort._id} />
            </div>
          </motion.div>
        </div>
      )}

      <SharePostModal
        open={!!shareShort}
        onClose={() => setShareShort(null)}
        post={shareShort ?? ({} as Post)}
        currentUserId={user?._id}
      />
      <ShortsSoundtrack
        short={activeShort && !failedVideoIds.has(activeShort._id) ? activeShort : null}
        shouldPlay={
          !!activeShort &&
          !muted &&
          !manuallyPaused.has(activeShort._id) &&
          !failedVideoIds.has(activeShort._id)
        }
        mediaTimeRef={mediaTimeRef}
      />
      {reportShort && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center"
          onClick={() => {
            if (!reportPending) setReportShort(null);
          }}
          role="presentation"
        >
          <div
            /* contrast-ok: children set explicit dark text */
            className="w-full max-w-sm rounded-t-2xl border border-slate-200 bg-white p-4 shadow-xl dark:border-zinc-700 dark:bg-zinc-900 sm:rounded-2xl"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-label="Report short"
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-slate-900 dark:text-zinc-50">Report short</h3>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-lg"
                onClick={() => setReportShort(null)}
                disabled={reportPending}
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </Button>
            </div>
            <p className="mb-4 text-sm text-slate-500 dark:text-zinc-400">Choose a reason for your report</p>
            <ul className="space-y-1">
              {REPORT_REASONS.map((reason) => (
                <li key={reason.id}>
                  <button
                    type="button"
                    disabled={reportPending}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:text-zinc-200 dark:hover:bg-zinc-800"
                    onClick={() => void handleReport(reason.id)}
                  >
                    {reason.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
