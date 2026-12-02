"use client";

import * as React from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, Trash2 } from "lucide-react";
import { addComment, deleteComment, getPostById } from "../../lib/api";
import { getFriendlyErrorMessage } from "../../lib/auth-errors";
import { useAuth } from "../../context/auth-context";
import { useConfirm } from "../../context/confirm-context";
import { Input } from "../ui/input";
import { Button } from "../ui/button";
import { Skeleton } from "../ui/skeleton";
import { toast } from "sonner";
import type { Comment } from "../../types/post";
import { useMentionAutocomplete } from "../../hooks/useMentionAutocomplete";
import { MentionSuggestions, mentionOptionId } from "../mention-suggestions";
import { CaptionWithLinks } from "../caption-with-links";
import { subscribeSocket, unsubscribeSocket } from "../../lib/socket";

type PostCommentUpdate = { postId?: string };

export function TripComments({ postId }: { postId: string }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const confirm = useConfirm();
  const [text, setText] = React.useState("");
  const mentions = useMentionAutocomplete<HTMLInputElement>();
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

  // Live comment updates (add/delete, from any user, any client). Global
  // broadcast -- filter to this post -- then refetch rather than hand-patch,
  // since comment payloads/threading are more complex to patch correctly than
  // a simple counter (mirrors chat:update's invalidate-not-patch choice).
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
      return addComment(postId, text.trim());
    },
    onSuccess: async () => {
      setText("");
      toast.success("Comment added");
      await qc.invalidateQueries({ queryKey: ["post", postId] });
    },
    onError: (e: unknown) => toast.error(getFriendlyErrorMessage(e)),
  });

  const del = useMutation({
    mutationFn: (commentId: string) => deleteComment(postId, commentId),
    onMutate: async (commentId) => {
      await qc.cancelQueries({ queryKey: ["post", postId] });
      const prev = qc.getQueryData(["post", postId]);
      qc.setQueryData(["post", postId], (old: { comments?: Comment[]; commentsCount?: number } | undefined) => {
        if (!old) return old;
        const comments = (old.comments ?? []).filter((c) => c._id !== commentId);
        return {
          ...old,
          comments,
          commentsCount: Math.max(0, (old.commentsCount ?? old.comments?.length ?? 1) - 1),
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

  const comments: Comment[] = q.data.comments || [];
  const commentsDisabled = !!q.data.commentsDisabled;
  const postOwnerId = q.data.user?._id;
  /** Mirrors the backend rule: comment author or post owner. */
  const canDelete = (c: Comment) =>
    !!user && (c.user?._id === user._id || postOwnerId === user._id);

  const handleDelete = async (commentId: string) => {
    if (del.isPending) return;
    const ok = await confirm({
      title: "Delete this comment?",
      description: "This action cannot be undone.",
      confirmText: "Delete",
      cancelText: "Cancel",
      variant: "destructive",
    });
    if (!ok) return;
    del.mutate(commentId);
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
                  if (e.key === "Escape") mentions.dismiss();
                }}
                onBlur={() => mentions.dismiss()}
                placeholder="Write a comment…"
                aria-activedescendant={
                  mentions.highlightedIndex >= 0
                    ? mentionOptionId(mentions.listboxId, mentions.suggestions[mentions.highlightedIndex]?._id ?? "")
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
            <Button disabled={m.isPending || text.trim().length === 0} onClick={() => m.mutate()}>
              {m.isPending ? "Posting…" : "Post"}
            </Button>
          </div>
        )}
      </div>

      {comments.length === 0 ? (
        <p className="text-sm text-muted-foreground">No comments yet.</p>
      ) : (
        <div className="space-y-3">
          {comments.map((c) => {
            const profileId =
              c.user && typeof c.user === "object" && c.user._id && c.user._id !== "unknown"
                ? String(c.user._id)
                : null;
            const displayName = c.user?.fullName || c.user?.username || "User";
            const avatar = (
              <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-muted">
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
              <div key={c._id} className="flex items-start gap-3 rounded-2xl border bg-card p-4">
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
                </div>
                {canDelete(c) && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                    aria-label="Delete comment"
                    disabled={del.isPending}
                    onClick={() => handleDelete(c._id)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

