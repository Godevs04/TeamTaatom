"use client";

import Link from "next/link";
import { useRef, useState, useEffect } from "react";
import { Heart, MessageCircle, MessageCircleOff, Share2, MoreHorizontal, Archive, EyeOff, Pencil, Trash2, Flag, X, Bookmark, FolderPlus } from "lucide-react";
import { motion } from "framer-motion";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  toggleLike,
  deletePost,
  deleteLongVideo,
  archivePost,
  hidePost,
  toggleComments,
  createReport,
  type ReportReason,
} from "../../lib/api";
import { getFriendlyErrorMessage } from "../../lib/auth-errors";
import { invalidatePostListQueries } from "../../lib/post-list-queries";
import { getPlayableVideoUrl, getPostDisplayLocation } from "../../lib/post-utils";
import type { Post } from "../../types/post";
import { Button } from "../ui/button";
import { cn, getLikedPostIds, setLikedPostIds, getSavedPostIds, setSavedPostIds } from "../../lib/utils";
import { toast } from "sonner";
import { useAuth } from "../../context/auth-context";
import { useConfirm } from "../../context/confirm-context";
import { AddToCollectionModal } from "./AddToCollectionModal";
import { SharePostModal } from "./share-post-modal";
import { PostLikesCount } from "./post-likers-modal";
import { EditPostModal } from "./edit-post-modal";
import { ExpandableText } from "../ui/expandable-text";
import { RecoverableHlsVideo } from "../media/recoverable-hls-video";

const REPORT_REASONS: { id: ReportReason; label: string }[] = [
  { id: "spam", label: "Spam" },
  { id: "abuse", label: "Abuse" },
  { id: "inappropriate_content", label: "Inappropriate Content" },
  { id: "harassment", label: "Harassment" },
  { id: "other", label: "Other" },
];

type FeedData = {
  pages: Array<{ posts: Post[]; pagination?: unknown }>;
  pageParams: unknown[];
};

type SavedPostsCache = { posts: Post[]; savedIds: string[] };

/** Infinite lists rendered with PostCard: the photo feed and the Videos (watch) tab. */
const CARD_LIST_KEYS = [["feed"], ["watch"]] as const;

function patchAllFeedQueries(
  qc: ReturnType<typeof useQueryClient>,
  updater: (old: FeedData | undefined) => FeedData | undefined
) {
  for (const queryKey of CARD_LIST_KEYS) {
    qc.setQueriesData<FeedData>({ queryKey }, updater);
  }
}

function snapshotFeedQueries(qc: ReturnType<typeof useQueryClient>) {
  return CARD_LIST_KEYS.flatMap((queryKey) => qc.getQueriesData<FeedData>({ queryKey }));
}

function patchSavedPostsForLike(
  qc: ReturnType<typeof useQueryClient>,
  postId: string,
  mapPost: (p: Post) => Post
) {
  qc.setQueriesData<SavedPostsCache>({ queryKey: ["saved-posts"] }, (old) => {
    if (!old) return old;
    return {
      ...old,
      posts: old.posts.map((p) => (p._id === postId ? mapPost(p) : p)),
    };
  });
}

export function PostCard({
  post,
  onPostRemoved,
  onOpenComments,
}: {
  post: Post;
  onPostRemoved?: () => void;
  onOpenComments?: (post: Post) => void;
}) {
  const qc = useQueryClient();
  const { user: currentUser } = useAuth();
  const confirm = useConfirm();
  const [menuOpen, setMenuOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [collectionModalOpen, setCollectionModalOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [menuLoading, setMenuLoading] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menuOpen]);

  const removeFromFeed = () => {
    patchAllFeedQueries(qc, (old) => {
      if (!old?.pages) return old;
      return {
        ...old,
        pages: old.pages.map((page) => ({
          ...page,
          posts: page.posts.filter((p: Post) => p._id !== post._id),
        })),
      };
    });
    // The feed patch is only an instant local removal; other post lists (hashtag
    // pages, saved posts) need a refetch or they keep rendering the gone post.
    invalidatePostListQueries(qc);
    onPostRemoved?.();
  };

  const handleDelete = async () => {
    setMenuOpen(false);
    const isVideo = post.type === "long_video";
    const ok = await confirm({
      title: isVideo ? "Delete Video" : "Delete Post",
      description: `Are you sure you want to delete this ${isVideo ? "video" : "post"}? This action cannot be undone.`,
      confirmText: "Delete",
      variant: "destructive",
    });
    if (!ok) return;

    setMenuLoading(true);
    try {
      if (isVideo) await deleteLongVideo(post._id);
      else await deletePost(post._id);
      toast.success(isVideo ? "Video deleted" : "Post deleted");
      removeFromFeed();
    } catch (e) {
      toast.error(getFriendlyErrorMessage(e));
    } finally {
      setMenuLoading(false);
    }
  };

  const handleArchive = async () => {
    setMenuOpen(false);
    const ok = await confirm({
      title: "Archive Post",
      description: "Archive this post? It will be hidden from your profile but can be restored later.",
      confirmText: "Archive",
      variant: "warning",
    });
    if (!ok) return;

    setMenuLoading(true);
    try {
      await archivePost(post._id);
      toast.success("Post archived");
      removeFromFeed();
    } catch (e) {
      toast.error(getFriendlyErrorMessage(e));
    } finally {
      setMenuLoading(false);
    }
  };

  const handleHide = async () => {
    setMenuOpen(false);
    const ok = await confirm({
      title: "Hide Post",
      description: "Hide this post? It will be hidden from your feed.",
      confirmText: "Hide",
      variant: "warning",
    });
    if (!ok) return;

    setMenuLoading(true);
    try {
      await hidePost(post._id);
      toast.success("Post hidden");
      removeFromFeed();
    } catch (e) {
      toast.error(getFriendlyErrorMessage(e));
    } finally {
      setMenuLoading(false);
    }
  };

  const handleToggleComments = async () => {
    setMenuLoading(true);
    setMenuOpen(false);
    try {
      const { commentsDisabled } = await toggleComments(post._id);
      patchAllFeedQueries(qc, (old) => {
        if (!old) return old;
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            posts: page.posts.map((p: Post) =>
              p._id === post._id ? { ...p, commentsDisabled } : p
            ),
          })),
        };
      });
      invalidatePostListQueries(qc);
      qc.invalidateQueries({ queryKey: ["post", post._id] });
      toast.success(commentsDisabled ? "Comments turned off" : "Comments turned on");
    } catch (e) {
      toast.error(getFriendlyErrorMessage(e));
    } finally {
      setMenuLoading(false);
    }
  };

  const handleShare = () => {
    setMenuOpen(false);
    setShareModalOpen(true);
  };

  const handleSave = () => {
    const ids = getSavedPostIds();
    const set = new Set(ids);
    const nextSaved = !post.isSaved;
    if (nextSaved) set.add(post._id);
    else set.delete(post._id);
    setSavedPostIds(Array.from(set));
    patchAllFeedQueries(qc, (old) => {
      if (!old) return old;
      return {
        ...old,
        pages: old.pages.map((page) => ({
          ...page,
          posts: page.posts.map((p: Post) =>
            p._id === post._id ? { ...p, isSaved: nextSaved } : p
          ),
        })),
      };
    });
    if (!nextSaved) {
      qc.invalidateQueries({ queryKey: ["saved-posts"] });
    }
    toast.success(nextSaved ? "Saved" : "Removed from saved");
  };

  const handleCopyLink = async () => {
    try {
      const url =
        post.type === "long_video"
          ? `${window.location.origin}/watch/${post._id}`
          : `${window.location.origin}/trip/${post._id}`;
      await navigator.clipboard.writeText(url);
      toast.success("Post link copied to clipboard");
    } catch {
      toast.error("Failed to copy link");
    } finally {
      setMenuOpen(false);
    }
  };

  const openAddToCollection = () => {
    setMenuOpen(false);
    setCollectionModalOpen(true);
  };

  const openEditPost = () => {
    setMenuOpen(false);
    setEditModalOpen(true);
  };

  const handleReportSubmit = async (reason: ReportReason) => {
    const authorId = post.user?._id;
    if (!currentUser || !authorId) {
      toast.error("You must be signed in to report.");
      return;
    }
    if (currentUser._id === authorId) {
      toast.error("You cannot report your own post.");
      return;
    }
    setMenuLoading(true);
    setReportOpen(false);
    setMenuOpen(false);
    try {
      await createReport({
        type: reason,
        reportedUserId: authorId,
        postId: post._id,
        reason,
      });
      toast.success("Report submitted. Our team will review it.");
    } catch (e) {
      toast.error(getFriendlyErrorMessage(e));
    } finally {
      setMenuLoading(false);
    }
  };

  const likeMutation = useMutation({
    mutationFn: () => toggleLike(post._id),
    onMutate: async () => {
      await qc.cancelQueries({ queryKey: ["feed"] });
      await qc.cancelQueries({ queryKey: ["watch"] });
      await qc.cancelQueries({ queryKey: ["saved-posts"] });
      const previousFeeds = snapshotFeedQueries(qc);
      const previousSaved = qc.getQueriesData<SavedPostsCache>({ queryKey: ["saved-posts"] });

      const applyOptimisticToggle = (p: Post): Post => {
        if (p._id !== post._id) return p;
        const nextLiked = !p.isLiked;
        return {
          ...p,
          isLiked: nextLiked,
          likesCount: Math.max((p.likesCount ?? 0) + (nextLiked ? 1 : -1), 0),
        };
      };

      patchAllFeedQueries(qc, (old) => {
        if (!old) return old;
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            posts: page.posts.map((p: Post) => applyOptimisticToggle(p)),
          })),
        };
      });
      patchSavedPostsForLike(qc, post._id, applyOptimisticToggle);

      return { previousFeeds, previousSaved };
    },
    onSuccess: (data) => {
      const nextLiked = data?.isLiked;
      const likesCount = data?.likesCount;
      if (typeof nextLiked === "boolean" && typeof likesCount === "number") {
        const sync = (p: Post): Post =>
          p._id === post._id ? { ...p, isLiked: nextLiked, likesCount } : p;
        patchAllFeedQueries(qc, (old) => {
          if (!old) return old;
          return {
            ...old,
            pages: old.pages.map((page) => ({
              ...page,
              posts: page.posts.map((p: Post) => sync(p)),
            })),
          };
        });
        patchSavedPostsForLike(qc, post._id, sync);
      }

      const liked = data?.isLiked ?? !post.isLiked;
      const ids = getLikedPostIds();
      const next = new Set(ids);
      if (liked) next.add(post._id);
      else next.delete(post._id);
      setLikedPostIds(Array.from(next));
    },
    onError: (e: unknown, _v, ctx) => {
      ctx?.previousFeeds?.forEach(([key, data]) => {
        qc.setQueryData(key, data);
      });
      ctx?.previousSaved?.forEach(([key, data]) => {
        qc.setQueryData(key, data);
      });
      toast.error(getFriendlyErrorMessage(e));
    },
    onSettled: () => {
      invalidatePostListQueries(qc);
    },
  });

  const media = post.imageUrl || post.thumbnailUrl || post.mediaUrl || "";
  const isShort = post.type === "short";
  const isLongVideo = post.type === "long_video";
  const videoUrl = getPlayableVideoUrl(post);
  // Only ever a genuine image -- never mediaUrl, which for a short with no
  // dedicated thumbnail file is the video's own URL (see getPostById).
  const posterUrl = post.imageUrl || post.thumbnailUrl || undefined;
  const isOwnPost = !!currentUser && post.user?._id === currentUser._id;
  const displayName = post.user?.fullName || post.user?.username || (isLongVideo ? "Taatom" : "Traveler");
  const avatarInitial = displayName.trim().charAt(0).toUpperCase();
  const isEventEntry = !!(post.communityEventId || post.isCommunityEventEntry);
  const eventHighlight =
    (post.communityEventTitle && post.communityEventTitle.trim()) ||
    (post.communityPageName && post.communityPageName.trim()) ||
    "Community event";
  const rawLocation = isLongVideo
    ? post.user?.fullName || post.user?.username || "Videos"
    : getPostDisplayLocation(post);
  const locationLine =
    isEventEntry &&
    (!rawLocation ||
      rawLocation === "Unknown location" ||
      rawLocation.toLowerCase() === "event entry")
      ? null
      : rawLocation;

  return (
    <article className="flex h-full min-h-0 w-full flex-col overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-premium transition-shadow duration-200 hover:shadow-premium-hover border-premium dark:border-zinc-800/80 dark:bg-zinc-900/95">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 sm:px-6 sm:py-4">
        <div className="flex min-w-0 items-center gap-4">
          <Link
            href={`/profile/${post.user?._id}`}
            className="h-12 w-12 shrink-0 overflow-hidden rounded-full bg-slate-100 ring-1 ring-slate-200/80 dark:bg-zinc-800 dark:ring-zinc-700/80"
          >
            {post.user?.profilePic ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={post.user.profilePic}
                alt={post.user?.fullName || "User"}
                className="h-full w-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-primary/10 to-violet-500/10">
                <span className="text-sm font-semibold text-primary/70">{avatarInitial}</span>
              </div>
            )}
          </Link>
          <div className="min-w-0 leading-tight">
            <Link
              href={`/profile/${post.user?._id}`}
              className="block text-[15px] font-semibold text-slate-900 hover:underline dark:text-zinc-50"
            >
              {displayName}
            </Link>
            {isEventEntry && post.connectPageId ? (
              <Link
                href={`/connect/event/${encodeURIComponent(String(post.communityEventId || ""))}?pageId=${encodeURIComponent(String(post.connectPageId || ""))}`}
                className="line-clamp-1 text-xs font-semibold leading-snug text-[#1C73B4] hover:underline dark:text-sky-400"
              >
                {eventHighlight} · Event
              </Link>
            ) : isEventEntry ? (
              <div className="line-clamp-1 text-xs font-semibold leading-snug text-[#1C73B4] dark:text-sky-400">
                {eventHighlight} · Event
              </div>
            ) : null}
            {locationLine ? (
              <div className="line-clamp-1 text-xs font-medium leading-snug text-slate-500 dark:text-zinc-400">
                {locationLine}
              </div>
            ) : null}
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Link
            href={isLongVideo ? `/watch/${post._id}` : `/trip/${post._id}`}
            className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            View
          </Link>
          {currentUser && (
            <div className="relative" ref={menuRef}>
              <Button
                variant="ghost"
                size="icon"
                className="h-9 w-9 rounded-xl hover:bg-slate-100 dark:hover:bg-zinc-800"
                aria-label="More options"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setMenuOpen((o) => !o);
                }}
                disabled={menuLoading}
              >
                <MoreHorizontal className="h-5 w-5 text-slate-600 dark:text-zinc-300" />
              </Button>
              {menuOpen && (
                <div
                  className="absolute right-0 top-full z-50 mt-1 min-w-[180px] rounded-xl border border-slate-200 bg-white py-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-900"
                  onClick={(e) => e.stopPropagation()}
                >
                  {isOwnPost ? (
                    <>
                      <button
                        type="button"
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        onClick={handleCopyLink}
                      >
                        <Share2 className="h-4 w-4 text-slate-500 dark:text-zinc-400" />
                        Copy Link
                      </button>
                      <button
                        type="button"
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        onClick={openEditPost}
                      >
                        <Pencil className="h-4 w-4 text-slate-500 dark:text-zinc-400" />
                        Edit
                      </button>
                      <button
                        type="button"
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        onClick={handleArchive}
                      >
                        <Archive className="h-4 w-4 text-slate-500 dark:text-zinc-400" />
                        Archive
                      </button>
                      <button
                        type="button"
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        onClick={handleHide}
                      >
                        <EyeOff className="h-4 w-4 text-slate-500 dark:text-zinc-400" />
                        Hide
                      </button>
                      <button
                        type="button"
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        onClick={openAddToCollection}
                      >
                        <FolderPlus className="h-4 w-4 text-slate-500 dark:text-zinc-400" />
                        Add to Collection
                      </button>
                      <button
                        type="button"
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        onClick={handleToggleComments}
                      >
                        <MessageCircleOff className="h-4 w-4 text-slate-500 dark:text-zinc-400" />
                        {post.commentsDisabled ? "Turn On Comments" : "Turn Off Comments"}
                      </button>
                      <button
                        type="button"
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        onClick={handleShare}
                      >
                        <Share2 className="h-4 w-4 text-slate-500 dark:text-zinc-400" />
                        Share to Chat
                      </button>
                      <button
                        type="button"
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/50"
                        onClick={handleDelete}
                      >
                        <Trash2 className="h-4 w-4" />
                        Delete
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        onClick={handleCopyLink}
                      >
                        <Share2 className="h-4 w-4 text-slate-500 dark:text-zinc-400" />
                        Copy Link
                      </button>
                      <button
                        type="button"
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        onClick={() => setReportOpen(true)}
                      >
                        <Flag className="h-4 w-4 text-slate-500 dark:text-zinc-400" />
                        Report
                      </button>
                      <button
                        type="button"
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        onClick={openAddToCollection}
                      >
                        <FolderPlus className="h-4 w-4 text-slate-500 dark:text-zinc-400" />
                        Add to Collection
                      </button>
                      <button
                        type="button"
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        onClick={handleShare}
                      >
                        <Share2 className="h-4 w-4 text-slate-500 dark:text-zinc-400" />
                        Share to Chat
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Media */}
      {isShort && videoUrl ? (
        <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100/50 dark:bg-zinc-950/80">
          <RecoverableHlsVideo
            postId={post._id}
            src={videoUrl}
            poster={posterUrl}
            playbackReady={post.playbackReady}
            storageKey={post.storageKey}
            controls
            playsInline
            preload="metadata"
            className="h-full w-full bg-black object-contain"
            onClick={(e) => e.stopPropagation()}
          />
          {/* Picture area opens the post; native controls sit in the bottom strip. */}
          <Link
            href={`/trip/${post._id}`}
            className="absolute inset-x-0 top-0 bottom-12 z-10"
            aria-label="Open post"
          />
        </div>
      ) : isLongVideo ? (
        <Link href={`/watch/${post._id}`} className="block bg-slate-100/50 dark:bg-zinc-950/80">
          <div className="relative aspect-video w-full overflow-hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={media}
              alt={post.caption || "Watch"}
              className="h-full w-full object-cover transition-transform duration-300 hover:scale-[1.02]"
              loading="lazy"
            />
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25">
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-black/55 ring-1 ring-white/40">
                <span className="ml-1 border-y-[8px] border-l-[14px] border-y-transparent border-l-white" />
              </span>
            </div>
            {post.playbackReady === false ? (
              <span className="absolute bottom-2 right-2 rounded-md bg-black/75 px-1.5 py-0.5 text-[11px] font-semibold text-white">
                Processing
              </span>
            ) : typeof post.durationSeconds === "number" && post.durationSeconds > 0 ? (
              <span className="absolute bottom-2 right-2 rounded-md bg-black/75 px-1.5 py-0.5 text-[11px] font-semibold text-white">
                {Math.floor(post.durationSeconds / 60)}:
                {String(Math.floor(post.durationSeconds % 60)).padStart(2, "0")}
              </span>
            ) : null}
          </div>
        </Link>
      ) : (
        <Link href={`/trip/${post._id}`} className="block bg-slate-100/50 dark:bg-zinc-950/80">
          <div className="relative aspect-[4/3] w-full overflow-hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={media}
              alt={post.caption || "Trip"}
              className="h-full w-full object-cover transition-transform duration-300 hover:scale-[1.02]"
              loading="lazy"
            />
          </div>
        </Link>
      )}

      {/* Caption & actions */}
      <div className="mt-auto space-y-4 border-t border-slate-100 px-4 py-3 dark:border-zinc-800 sm:px-6 sm:py-4">
        <div className="min-h-[72px]">
          {post.caption ? (
            <ExpandableText
              text={`${post.user?.username ? `@${post.user.username} ` : ""}${post.caption}`}
              maxLines={3}
              charLimit={180}
              className="text-[15px] leading-6 text-slate-700 dark:text-zinc-200"
              linkClassName="text-primary"
            />
          ) : (
            <p className="opacity-0 text-[15px] leading-6">placeholder</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            className="h-10 w-10 rounded-xl hover:bg-slate-100 dark:hover:bg-zinc-800"
            onClick={() => likeMutation.mutate()}
            aria-label={post.isLiked ? "Unlike" : "Like"}
          >
            <motion.span whileTap={{ scale: 0.9 }}>
              <Heart
                className={cn(
                  "h-5 w-5",
                  post.isLiked ? "fill-red-500 text-red-500" : "text-slate-600 dark:text-zinc-300"
                )}
              />
            </motion.span>
          </Button>
          <PostLikesCount
            postId={post._id}
            likesCount={post.likesCount ?? 0}
            live
            className="min-w-[1.25rem] text-sm font-semibold text-slate-700 dark:text-zinc-200"
          />

          {onOpenComments ? (
            <Button
              variant="ghost"
              size="icon"
              className="h-10 w-10 rounded-xl hover:bg-slate-100 dark:hover:bg-zinc-800"
              aria-label="Comments"
              onClick={() => onOpenComments(post)}
            >
              <MessageCircle className="h-5 w-5 text-slate-600 dark:text-zinc-300" />
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              className="h-10 w-10 rounded-xl hover:bg-slate-100 dark:hover:bg-zinc-800"
              aria-label="Comments"
              asChild
            >
              <Link href={isLongVideo ? `/watch/${post._id}#comments` : `/trip/${post._id}#comments`}>
                <MessageCircle className="h-5 w-5 text-slate-600 dark:text-zinc-300" />
              </Link>
            </Button>
          )}
          <span className="min-w-[1.25rem] text-sm font-semibold text-slate-700 dark:text-zinc-200">
            {post.commentsCount ?? 0}
          </span>

          {currentUser && (
            <Button
              variant="ghost"
              size="icon"
              className="h-10 w-10 rounded-xl hover:bg-slate-100 dark:hover:bg-zinc-800"
              aria-label={post.isSaved ? "Remove from saved" : "Save post"}
              onClick={handleSave}
            >
              <Bookmark
                className={cn(
                  "h-5 w-5",
                  post.isSaved ? "fill-sky-500 text-sky-500" : "text-slate-600 dark:text-zinc-300"
                )}
              />
            </Button>
          )}

          <div className="flex-1" />

          <Button
            variant="ghost"
            size="icon"
            className="h-10 w-10 rounded-xl hover:bg-slate-100 dark:hover:bg-zinc-800"
            aria-label="Share"
            onClick={() => setShareModalOpen(true)}
          >
            <Share2 className="h-5 w-5 text-slate-600 dark:text-zinc-300" />
          </Button>
        </div>
      </div>

      <AddToCollectionModal
        visible={collectionModalOpen}
        postId={post._id}
        onClose={() => setCollectionModalOpen(false)}
        onSuccess={() => qc.invalidateQueries({ queryKey: ["feed"] })}
      />

      <SharePostModal
        open={shareModalOpen}
        onClose={() => setShareModalOpen(false)}
        post={post}
        currentUserId={currentUser?._id}
      />

      <EditPostModal open={editModalOpen} post={post} onClose={() => setEditModalOpen(false)} />

      {/* Report reason modal */}
      {reportOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center"
          onClick={() => setReportOpen(false)}
          role="presentation"
        >
          <div
            className="w-full max-w-sm rounded-t-2xl border border-slate-200 bg-white p-4 shadow-xl dark:border-zinc-700 dark:bg-zinc-900 sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Report post"
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-slate-900 dark:text-zinc-50">Report post</h3>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-lg"
                onClick={() => setReportOpen(false)}
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </Button>
            </div>
            <p className="mb-4 text-sm text-slate-500 dark:text-zinc-400">Choose a reason for your report</p>
            <ul className="space-y-1">
              {REPORT_REASONS.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50 dark:text-zinc-200 dark:hover:bg-zinc-800"
                    onClick={() => handleReportSubmit(r.id)}
                  >
                    {r.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </article>
  );
}
