"use client";

import * as React from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Heart, Lock, Trash2, X } from "lucide-react";
import { addComment, deleteComment, getPostById, toggleCommentLike } from "../../lib/api";
import { getFriendlyErrorMessage } from "../../lib/auth-errors";
import { useAuth } from "../../context/auth-context";
import { useConfirm } from "../../context/confirm-context";
import { Input } from "../ui/input";
import { Button } from "../ui/button";
import { Skeleton } from "../ui/skeleton";
import { toast } from "sonner";
import posthog from "posthog-js";
import type { Comment } from "../../types/post";
import { useMentionAutocomplete } from "../../hooks/useMentionAutocomplete";
import { MentionSuggestions, mentionOptionId } from "../mention-suggestions";
import { CaptionWithLinks } from "../caption-with-links";
import { subscribeSocket, unsubscribeSocket } from "../../lib/socket";

type PostCommentUpdate = { postId?: string };

function parentIdOf(c: Comment): string | null {
  const raw = c.parentCommentId as unknown;
  if (!raw) return null;
  if (typeof raw === "string") return raw;
  if (typeof raw === "object" && raw !== null && "_id" in (raw as object)) {
    return String((raw as { _id: string })._id);
  }
  return String(raw);
}

function displayHandle(c: Comment): string {
  return c.user?.username || c.user?.fullName || "user";
}

export function TripComments({ postId }: { postId: string }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const confirm = useConfirm();
  const [text, setText] = React.useState("");
  const [replyTo, setReplyTo] = React.useState<Comment | null>(null);
  const mentions = useMentionAutocomplete<HTMLInputElement>();
  const submittingCommentRef = React.useRef(false);
  const validId =
    typeof postId === "string" &&
    postId.length > 0 &&
    postId !== "undefined" &&
    /^[a-f0-9]{24}$/i.test(postId);

  const q = useQuery({
    queryKey: ["post", postId],
    queryFn: () => getPostById(postId),
    enabled: validId,
  });

  React.useEffect(() => {
    if (!validId) return;
    const onCommentUpdate = (payload: PostCommentUpdate) => {
      if (payload?.postId !== postId) return;
      qc.invalidateQueries({ queryKey: ["post", postId] });
    };
    subscribeSocket<PostCommentUpdate>("post:comment:update", onCommentUpdate);
    return () => unsubscribeSocket<PostCommentUpdate>("post:comment:update", onCommentUpdate);
  }, [validId, postId, qc]);

  const m = useMutation({
    mutationFn: async () => {
      if (!validId) throw new Error("Invalid post");
      // One-level threads: reply-to-reply still attaches under the root parent
      const parentId = replyTo
        ? parentIdOf(replyTo) || replyTo._id
        : null;
      const result = await addComment(postId, text.trim(), parentId);
      return { result, wasReply: !!parentId };
    },
    onSuccess: async (data) => {
      setText("");
      setReplyTo(null);
      posthog.capture("comment_added", { post_id: postId, is_reply: data.wasReply });
      toast.success(data.wasReply ? "Reply added" : "Comment added");
      await qc.invalidateQueries({ queryKey: ["post", postId] });
    },
    onError: (e: unknown) => toast.error(getFriendlyErrorMessage(e)),
    onSettled: () => {
      submittingCommentRef.current = false;
    },
  });

  const del = useMutation({
    mutationFn: (commentId: string) => deleteComment(postId, commentId),
    onMutate: async (commentId) => {
      await qc.cancelQueries({ queryKey: ["post", postId] });
      const prev = qc.getQueryData(["post", postId]);
      qc.setQueryData(["post", postId], (old: { comments?: Comment[]; commentsCount?: number } | undefined) => {
        if (!old) return old;
        const nextComments = (old.comments ?? []).filter((c) => {
          const pid = parentIdOf(c);
          return c._id !== commentId && pid !== commentId;
        });
        return {
          ...old,
          comments: nextComments,
          commentsCount: nextComments.length,
        };
      });
      return { prev };
    },
    onError: (e: unknown, _id, ctx) => {
      if (ctx?.prev) qc.setQueryData(["post", postId], ctx.prev);
      toast.error(getFriendlyErrorMessage(e));
    },
    onSuccess: () => toast.success("Comment deleted"),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["post", postId] });
    },
  });

  const like = useMutation({
    mutationFn: (commentId: string) => toggleCommentLike(postId, commentId),
    onMutate: async (commentId) => {
      await qc.cancelQueries({ queryKey: ["post", postId] });
      const prev = qc.getQueryData(["post", postId]);
      qc.setQueryData(
        ["post", postId],
        (old: { comments?: Comment[]; commentsCount?: number } | undefined) => {
          if (!old) return old;
          return {
            ...old,
            comments: (old.comments ?? []).map((c) => {
              if (c._id !== commentId) return c;
              const nextLiked = !c.isLiked;
              const nextCount = Math.max(0, (c.likesCount || 0) + (nextLiked ? 1 : -1));
              return { ...c, isLiked: nextLiked, likesCount: nextCount };
            }),
          };
        }
      );
      return { prev };
    },
    onError: (e: unknown, _id, ctx) => {
      if (ctx?.prev) qc.setQueryData(["post", postId], ctx.prev);
      toast.error(getFriendlyErrorMessage(e));
    },
    onSuccess: (data) => {
      qc.setQueryData(
        ["post", postId],
        (old: { comments?: Comment[]; commentsCount?: number } | undefined) => {
          if (!old) return old;
          return {
            ...old,
            comments: (old.comments ?? []).map((c) =>
              c._id === data.commentId
                ? { ...c, isLiked: data.isLiked, likesCount: data.likesCount }
                : c
            ),
          };
        }
      );
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["post", postId] });
    },
  });

  const comments: Comment[] = React.useMemo(() => q.data?.comments || [], [q.data?.comments]);
  const commentsDisabled = !!q.data?.commentsDisabled;
  const postOwnerId = q.data?.user?._id;

  const roots = React.useMemo(
    () => comments.filter((c) => !parentIdOf(c)),
    [comments]
  );

  const repliesByParent = React.useMemo(() => {
    const map = new Map<string, Comment[]>();
    for (const c of comments) {
      const pid = parentIdOf(c);
      if (!pid) continue;
      const list = map.get(pid) || [];
      list.push(c);
      map.set(pid, list);
    }
    for (const [, list] of map) {
      list.sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      );
    }
    return map;
  }, [comments]);

  if (!validId) {
    return <p className="text-sm text-muted-foreground">Comments unavailable.</p>;
  }

  if (q.isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  }

  if (q.isError || !q.data) {
    return <p className="text-sm text-destructive">Failed to load comments.</p>;
  }

  /** Mirrors the backend rule: comment author or post owner. */
  const canDelete = (c: Comment) =>
    !!user && (c.user?._id === user._id || postOwnerId === user._id);

  const handleDelete = async (commentId: string, isReply: boolean) => {
    if (del.isPending) return;
    const ok = await confirm({
      title: "Delete this comment?",
      description: isReply
        ? "This action cannot be undone."
        : "This will also remove replies. This action cannot be undone.",
      confirmText: "Delete",
      cancelText: "Cancel",
      variant: "destructive",
    });
    if (!ok) return;
    del.mutate(commentId);
  };

  const startReply = (c: Comment) => {
    setReplyTo(c);
    window.setTimeout(() => mentions.fieldRef.current?.focus(), 50);
  };

  const replyHandle = replyTo ? displayHandle(replyTo) : null;

  const renderCommentRow = (c: Comment, isReply: boolean) => {
    const profileId =
      c.user && typeof c.user === "object" && c.user._id && c.user._id !== "unknown"
        ? String(c.user._id)
        : null;
    const displayName = c.user?.fullName || c.user?.username || "User";
    const avatar = (
      <div
        className={`shrink-0 overflow-hidden rounded-full bg-muted ${isReply ? "h-7 w-7" : "h-9 w-9"}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={c.user?.profilePic || ""}
          alt={displayName}
          className="h-full w-full object-cover"
        />
      </div>
    );
    const nameBlock = (
      <div className="flex items-center gap-2">
        <span className="text-sm font-semibold hover:underline">{displayName}</span>
        {c.user?.username ? (
          <span className="text-xs text-muted-foreground">@{c.user.username}</span>
        ) : null}
      </div>
    );
    return (
      <div
        key={c._id}
        className={`flex items-start gap-3 rounded-2xl border bg-card p-4 ${isReply ? "ml-10" : ""}`}
      >
        {profileId ? (
          <Link
            href={`/profile/${profileId}`}
            className="shrink-0 rounded-full outline-none ring-offset-2 focus-visible:ring-2 focus-visible:ring-primary"
            aria-label={`Open ${displayName}'s profile`}
          >
            {avatar}
          </Link>
        ) : (
          avatar
        )}
        <div className="min-w-0 flex-1">
          {profileId ? (
            <Link
              href={`/profile/${profileId}`}
              className="inline-flex max-w-full items-center gap-2 rounded-sm outline-none ring-offset-2 focus-visible:ring-2 focus-visible:ring-primary"
              aria-label={`Open ${displayName}'s profile`}
            >
              {nameBlock}
            </Link>
          ) : (
            nameBlock
          )}
          <CaptionWithLinks
            text={c.text}
            as="p"
            className="mt-1 text-sm text-foreground/90"
          />
          {!commentsDisabled && user ? (
            <button
              type="button"
              className="mt-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
              onClick={() => startReply(c)}
            >
              Reply
            </button>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col items-center gap-1">
          {user ? (
            <button
              type="button"
              className="flex flex-col items-center rounded-md p-1 text-muted-foreground hover:text-foreground disabled:opacity-50"
              aria-label={c.isLiked ? "Unlike comment" : "Like comment"}
              disabled={like.isPending}
              onClick={() => like.mutate(c._id)}
            >
              <Heart
                className={`h-4 w-4 ${c.isLiked ? "fill-rose-500 text-rose-500" : ""}`}
              />
              {(c.likesCount || 0) > 0 ? (
                <span className="text-[11px] tabular-nums">{c.likesCount}</span>
              ) : null}
            </button>
          ) : null}
          {canDelete(c) && (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
              aria-label="Delete comment"
              disabled={del.isPending}
              onClick={() => handleDelete(c._id, isReply)}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold">Comments</h3>
        <span className="text-sm text-muted-foreground">{comments.length}</span>
      </div>

      <div className="rounded-2xl border bg-card p-4">
        {commentsDisabled ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Lock className="h-4 w-4" />
            Comments are turned off
          </div>
        ) : !user ? (
          <p className="text-sm text-muted-foreground">Sign in to comment.</p>
        ) : (
          <div className="space-y-2">
            {replyTo && replyHandle ? (
              <div className="flex items-center justify-between rounded-lg bg-muted/60 px-3 py-1.5 text-sm text-muted-foreground">
                <span>
                  Replying to <span className="font-semibold text-foreground">@{replyHandle}</span>
                </span>
                <button
                  type="button"
                  aria-label="Cancel reply"
                  className="rounded p-0.5 hover:bg-muted"
                  onClick={() => setReplyTo(null)}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : null}
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Input
                  ref={mentions.fieldRef}
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    mentions.sync(e.currentTarget);
                  }}
                  onClick={(e) => mentions.sync(e.currentTarget)}
                  onKeyUp={(e) => mentions.sync(e.currentTarget)}
                  onKeyDown={(e) => {
                    if (mentions.suggestions.length > 0) {
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        mentions.moveHighlight(1);
                        return;
                      }
                      if (e.key === "ArrowUp") {
                        e.preventDefault();
                        mentions.moveHighlight(-1);
                        return;
                      }
                      if (e.key === "Enter") {
                        e.preventDefault();
                        const next = mentions.selectHighlighted();
                        if (next !== null) setText(next);
                        return;
                      }
                    }
                    if (e.key === "Escape") {
                      if (replyTo) {
                        e.preventDefault();
                        setReplyTo(null);
                        return;
                      }
                      mentions.dismiss();
                    }
                  }}
                  onBlur={() => mentions.dismiss()}
                  placeholder={
                    replyHandle ? `Reply to @${replyHandle}…` : "Write a comment…"
                  }
                  aria-activedescendant={
                    mentions.highlightedIndex >= 0
                      ? mentionOptionId(
                          mentions.listboxId,
                          mentions.suggestions[mentions.highlightedIndex]?._id ?? ""
                        )
                      : undefined
                  }
                />
                <MentionSuggestions
                  listboxId={mentions.listboxId}
                  users={mentions.suggestions}
                  highlightedIndex={mentions.highlightedIndex}
                  onHighlight={mentions.highlight}
                  onSelect={(u) => {
                    const next = mentions.select(u);
                    if (next !== null) setText(next);
                  }}
                />
              </div>
              <Button
                disabled={m.isPending || text.trim().length === 0}
                onClick={() => {
                  if (submittingCommentRef.current) return;
                  submittingCommentRef.current = true;
                  m.mutate();
                }}
              >
                {m.isPending ? "Posting…" : replyTo ? "Reply" : "Post"}
              </Button>
            </div>
          </div>
        )}
      </div>

      {comments.length === 0 ? (
        <p className="text-sm text-muted-foreground">No comments yet.</p>
      ) : (
        <div className="space-y-3">
          {roots.map((root) => (
            <div key={root._id} className="space-y-2">
              {renderCommentRow(root, false)}
              {(repliesByParent.get(root._id) || []).map((reply) =>
                renderCommentRow(reply, true)
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
