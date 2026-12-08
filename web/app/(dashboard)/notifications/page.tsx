"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { getNotifications, markAllNotificationsAsRead } from "../../../lib/api";
import { groupNotificationsByTime, getNotificationLink, isCommentMention } from "../../../lib/notifications";
import { contentNoun, refId } from "../../../lib/content-routes";
import { subscribeSocket, unsubscribeSocket } from "../../../lib/socket";
import type { Notification, NotificationResponse, NotificationType } from "../../../types/notification";
import { Button } from "../../../components/ui/button";
import { AtSign, Bell, Check, Heart, MessageCircle, UserPlus, UserCheck } from "lucide-react";
import { Skeleton } from "../../../components/ui/skeleton";
import { FollowRequestModal } from "../../../components/notifications/follow-request-modal";
import { cn } from "../../../lib/utils";
import { useMounted } from "../../../hooks/use-mounted";
import { acceptEventTeamInvite, declineEventTeamInvite } from "../../../lib/community-api";
import { getFriendlyErrorMessage } from "../../../lib/auth-errors";

type NotificationSocketPayload = { userId?: string; notification?: Notification };

function actorName(n: Notification): string {
  const fromUser = n.fromUser && typeof n.fromUser === "object" ? n.fromUser : null;
  return (fromUser && (fromUser.fullName || fromUser.username)) || "Someone";
}

function isConnectPageFollow(n: Notification): boolean {
  return !!(n.metadata?.kind === "connect_page_follow" || n.metadata?.connectPageId);
}

function actionCopy(n: Notification): string {
  const noun = contentNoun(n.post?.type || n.metadata?.postType);
  const pageName = (n.metadata?.pageName as string) || "community";
  const connect = isConnectPageFollow(n);
  switch (n.type) {
    case "like":
      return `liked your ${noun}`;
    case "comment_like":
      return "liked your comment";
    case "comment":
      return `commented on your ${noun}`;
    case "follow":
      return "started following you";
    case "follow_request":
      return connect ? `requested to join ${pageName}` : "wants to follow you";
    case "follow_approved":
      return connect
        ? `accepted your request to join ${pageName}`
        : "approved your follow request";
    case "follow_request_accepted":
      return connect
        ? `— you accepted their request to join ${pageName}`
        : "— you accepted their follow request";
    case "follow_request_rejected":
      return connect
        ? `— you declined their request to join ${pageName}`
        : "declined your follow request";
    case "post_mention":
      return isCommentMention(n) ? "mentioned you in a comment" : `mentioned you in a ${noun}`;
    case "subscription_active":
      return "subscribed to your Connect page";
    case "route_access_request":
      return "requested access to your route";
    case "route_access_approved":
    case "route_access_accepted":
      return "approved your route access request";
    case "route_access_rejected":
      return "declined your route access request";
    case "community_group_join": {
      const groupName = (n.metadata?.groupName as string) || "a group chat";
      return n.metadata?.message || `requested to join ${groupName}`;
    }
    case "community_group_join_approved": {
      const groupName = (n.metadata?.groupName as string) || "the group chat";
      return n.metadata?.message || `accepted your request to join ${groupName}`;
    }
    case "community_event_published": {
      const eventTitle = (n.metadata?.eventTitle as string) || "a new event";
      return n.metadata?.message || `published ${eventTitle}`;
    }
    case "community_event_team_invite": {
      const teamName = (n.metadata?.teamName as string) || "a team";
      const eventTitle = (n.metadata?.eventTitle as string) || "an event";
      if (n.metadata?.inviteDecision === "accepted") {
        if (
          n.metadata?.communityApprovalPending ||
          n.metadata?.inviteStatus === "pending_community"
        ) {
          return `— you accepted team ${teamName}; waiting for community approval for ${eventTitle}`;
        }
        return n.metadata?.joinRequestPending
          ? `— you joined team ${teamName}; waiting for host approval for ${eventTitle}`
          : `— you joined team ${teamName} for ${eventTitle}`;
      }
      if (n.metadata?.inviteDecision === "rejected") {
        return `— you declined the invite to team ${teamName}`;
      }
      if (
        n.metadata?.inviteDecision === "cancelled" ||
        n.metadata?.inviteStatus === "cancelled"
      ) {
        return n.metadata?.message || `cancelled your invite to team ${teamName}`;
      }
      if (
        n.metadata?.inviteDecision === "expired" ||
        n.metadata?.inviteStatus === "expired" ||
        n.metadata?.inviteStatus === "superseded"
      ) {
        return `invite to team ${teamName} for ${eventTitle} expired — a fresh invite may have been sent`;
      }
      return n.metadata?.message || `invited you to join team ${teamName} for ${eventTitle}`;
    }
    case "community_event_join": {
      const eventTitle = (n.metadata?.eventTitle as string) || "an event";
      return n.metadata?.message || `requested to join ${eventTitle}`;
    }
    case "community_event_join_approved": {
      const eventTitle = (n.metadata?.eventTitle as string) || "the event";
      return n.metadata?.message || `accepted your request to join ${eventTitle}`;
    }
    case "community_event_join_rejected": {
      const eventTitle = (n.metadata?.eventTitle as string) || "the event";
      return n.metadata?.message || `declined your request to join ${eventTitle}`;
    }
    case "community_competition_removed": {
      const eventTitle = (n.metadata?.eventTitle as string) || "the event";
      return (
        n.metadata?.message ||
        `removed your competition entry for ${eventTitle}. Upload a new post, short, or video for this event — counts start fresh.`
      );
    }
    case "community_event_reminder": {
      const eventTitle = (n.metadata?.eventTitle as string) || "an event";
      return n.metadata?.message || `${eventTitle} is coming up soon`;
    }
    case "community_competition_closing": {
      const eventTitle = (n.metadata?.eventTitle as string) || "the event";
      return n.metadata?.message || `competition for ${eventTitle} closes soon`;
    }
    case "community_event_waitlist_promoted": {
      const eventTitle = (n.metadata?.eventTitle as string) || "the event";
      return n.metadata?.message || `a spot opened — you're in for ${eventTitle}`;
    }
    case "community_event_showcase_published": {
      const eventTitle = (n.metadata?.eventTitle as string) || "the event";
      return n.metadata?.message || `published winners for ${eventTitle}`;
    }
    case "community_admin_removed": {
      const pageName = (n.metadata?.pageName as string) || "your community";
      const reason = (n.metadata?.reason as string) || "";
      return (
        n.metadata?.message ||
        `removed "${pageName}"${reason ? `. Reason: ${reason}` : ""}`
      );
    }
    case "community_event_admin_cancelled": {
      const eventTitle = (n.metadata?.eventTitle as string) || "your event";
      const reason = (n.metadata?.reason as string) || "";
      return (
        n.metadata?.message ||
        `cancelled event "${eventTitle}"${reason ? `. Reason: ${reason}` : ""}`
      );
    }
    case "community_event_settings_updated": {
      const eventTitle = (n.metadata?.eventTitle as string) || "an event";
      return n.metadata?.message || `updated settings for ${eventTitle}`;
    }
    case "connect_admin_nomination":
      return `nominated a member as co-admin of ${pageName}`;
    case "connect_admin_accepted":
      return `approved a co-admin for ${pageName}`;
    case "connect_admin_rejected":
      return `declined a co-admin nomination for ${pageName}`;
    case "connect_admin_change_request":
      return `requested a change for ${pageName}`;
    case "connect_admin_change_accepted":
      return `approved your change for ${pageName}`;
    case "connect_admin_change_rejected":
      return `declined your change for ${pageName}`;
    case "creator_program":
      return n.metadata?.message || "updated Creator Monetization";
    default:
      return "sent you a notification";
  }
}

function TypeGlyph({ type }: { type?: NotificationType }) {
  const wrap = "flex h-4 w-4 items-center justify-center rounded-full text-white shadow-sm ring-2 ring-white dark:ring-zinc-900";
  switch (type) {
    case "like":
    case "comment_like":
      return (
        <span className={cn(wrap, "bg-rose-500")}>
          <Heart className="h-2.5 w-2.5 fill-current" />
        </span>
      );
    case "comment":
    case "post_mention":
      return (
        <span className={cn(wrap, "bg-sky-500")}>
          {type === "post_mention" ? <AtSign className="h-2.5 w-2.5" /> : <MessageCircle className="h-2.5 w-2.5" />}
        </span>
      );
    case "follow_approved":
    case "follow_request_accepted":
    case "route_access_approved":
    case "route_access_accepted":
    case "community_group_join_approved":
    case "community_event_join_approved":
    case "connect_admin_accepted":
    case "connect_admin_change_accepted":
      return (
        <span className={cn(wrap, "bg-emerald-500")}>
          <UserCheck className="h-2.5 w-2.5" />
        </span>
      );
    case "follow":
    case "follow_request":
    case "community_group_join":
    case "community_event_team_invite":
    case "community_event_join":
    case "connect_admin_nomination":
    case "connect_admin_change_request":
      return (
        <span className={cn(wrap, "bg-primary")}>
          <UserPlus className="h-2.5 w-2.5" />
        </span>
      );
    default:
      return (
        <span className={cn(wrap, "bg-slate-400")}>
          <Bell className="h-2.5 w-2.5" />
        </span>
      );
  }
}

function formatTime(createdAt: string | undefined): string {
  if (!createdAt) return "";
  const d = new Date(createdAt);
  const now = new Date();
  const diff = now.getTime() - d.getTime();
  if (diff < 60000) return "Just now";
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

function NotificationTime({ iso }: { iso?: string }) {
  const mounted = useMounted();
  if (!iso) return null;
  if (!mounted) {
    return <time dateTime={iso}>{iso.slice(0, 10)}</time>;
  }
  return <time dateTime={iso}>{formatTime(iso)}</time>;
}

function NotificationRow({ n, onOpenRequest }: { n: Notification; onOpenRequest: (n: Notification) => void }) {
  const link = getNotificationLink(n);
  const fromUser = n.fromUser && typeof n.fromUser === "object" ? n.fromUser : null;
  const fromId = refId(n.fromUser);
  const profileHref = fromId ? `/profile/${fromId}` : null;
  const avatar = fromUser && "profilePic" in fromUser ? fromUser.profilePic : undefined;
  const postThumb =
    n.post && typeof n.post === "object"
      ? n.post.thumbnailUrl || n.post.imageUrl
      : undefined;
  const showPostThumb = !!postThumb && ["like", "comment", "post_mention"].includes(n.type ?? "");
  const name = actorName(n);
  const unread = !n.isRead;

  const inviteDecided =
    n.metadata?.inviteDecision === "accepted" ||
    n.metadata?.inviteDecision === "rejected" ||
    n.metadata?.inviteDecision === "cancelled" ||
    n.metadata?.inviteDecision === "expired" ||
    n.metadata?.inviteStatus === "cancelled" ||
    n.metadata?.inviteStatus === "declined" ||
    n.metadata?.inviteStatus === "expired" ||
    n.metadata?.inviteStatus === "superseded";

  const openTeamInviteTarget = () => {
    const pageId = n.metadata?.connectPageId as string | undefined;
    if (!pageId) return;
    const eventId = n.metadata?.eventId as string | undefined;
    window.location.href = eventId
      ? `/connect/event/${encodeURIComponent(eventId)}?pageId=${encodeURIComponent(pageId)}`
      : `/connect/page/${pageId}`;
  };

  const handleTeamInviteAccept = async () => {
    const teamId = n.metadata?.teamId as string | undefined;
    try {
      if (teamId) {
        const res = await acceptEventTeamInvite(teamId);
        n.metadata = {
          ...(n.metadata || {}),
          inviteDecision: "accepted",
          joinRequestPending: !!res?.joinRequestPending,
          communityApprovalPending: !!res?.communityApprovalPending,
          inviteStatus: res?.communityApprovalPending ? "pending_community" : "accepted",
        };
        toast.success(
          res?.communityApprovalPending
            ? "Invite accepted — waiting for community approval"
            : res?.joinRequestPending
              ? "Joined the team — waiting for host approval"
              : "Joined the event team",
        );
      }
      openTeamInviteTarget();
    } catch (e) {
      toast.error(getFriendlyErrorMessage(e));
    }
  };

  const handleTeamInviteDecline = async () => {
    const teamId = n.metadata?.teamId as string | undefined;
    try {
      if (teamId) {
        await declineEventTeamInvite(teamId);
        n.metadata = { ...(n.metadata || {}), inviteDecision: "rejected" };
        toast.success("Invite declined");
      }
    } catch (e) {
      toast.error(getFriendlyErrorMessage(e));
    }
  };

  const handleBodyActivate = () => {
    if (n.type === "follow_request") {
      onOpenRequest(n);
      return;
    }
    if (n.type === "community_event_team_invite") {
      // Open event only — Accept/Deny are explicit actions.
      if (link?.href) window.location.href = link.href;
      else openTeamInviteTarget();
      return;
    }
    if (link?.href) {
      window.location.href = link.href;
    }
  };

  const bodyIsButton =
    n.type === "follow_request" || n.type === "community_event_team_invite" || !link?.href;

  // Keep name and content as sibling targets — never nest <a> inside <a>.
  const actionText = (() => {
    if (
      (n.type === "connect_admin_nomination" ||
        n.type === "connect_admin_accepted" ||
        n.type === "connect_admin_rejected" ||
        n.type === "connect_admin_change_request" ||
        n.type === "connect_admin_change_accepted" ||
        n.type === "connect_admin_change_rejected") &&
      n.metadata?.message
    ) {
      const full = String(n.metadata.message);
      return full.startsWith(name) ? full.slice(name.length).replace(/^\s+/, "") : full;
    }
    if (n.type === "creator_program") {
      return (
        n.metadata?.message ||
        "Creator Monetization was updated. Open Creator Dashboard for the current rules."
      );
    }
    return actionCopy(n);
  })();

  const showActorName =
    n.type !== "creator_program" &&
    !(
      (n.type === "connect_admin_nomination" ||
        n.type === "connect_admin_accepted" ||
        n.type === "connect_admin_rejected" ||
        n.type === "connect_admin_change_request" ||
        n.type === "connect_admin_change_accepted" ||
        n.type === "connect_admin_change_rejected") &&
      n.metadata?.message &&
      !String(n.metadata.message).startsWith(name)
    );

  const avatarNode = (
    <div className="relative h-11 w-11 shrink-0">
      <div className="h-11 w-11 overflow-hidden rounded-full bg-slate-100 ring-1 ring-slate-200/70 dark:bg-zinc-800 dark:ring-zinc-700/70">
        {avatar ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img src={avatar} alt="" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-sm font-semibold text-slate-400 dark:text-zinc-500">
            {name.trim().charAt(0).toUpperCase()}
          </div>
        )}
      </div>
      <span className="pointer-events-none absolute -bottom-0.5 -right-0.5">
        <TypeGlyph type={n.type} />
      </span>
    </div>
  );

  const nameNode = showActorName ? (
    profileHref ? (
      <Link
        href={profileHref}
        className="font-semibold text-slate-900 hover:underline dark:text-zinc-50"
      >
        {name}
      </Link>
    ) : (
      <span className="font-semibold text-slate-900 dark:text-zinc-50">{name}</span>
    )
  ) : null;

  const actionNode = bodyIsButton ? (
    <button
      type="button"
      onClick={handleBodyActivate}
      className="inline text-left text-inherit"
    >
      {actionText}
    </button>
  ) : (
    <Link href={link!.href} className="text-inherit no-underline">
      {actionText}
    </Link>
  );

  const timeNode = bodyIsButton ? (
    <button
      type="button"
      onClick={handleBodyActivate}
      className="mt-0.5 block text-left text-[12px] text-slate-400 dark:text-zinc-500"
    >
      <NotificationTime iso={n.createdAt} />
    </button>
  ) : (
    <Link
      href={link!.href}
      className="mt-0.5 block text-[12px] text-slate-400 no-underline dark:text-zinc-500"
    >
      <NotificationTime iso={n.createdAt} />
    </Link>
  );

  const trailing = (
    <>
      {n.type === "follow_request" ? (
        <button
          type="button"
          onClick={() => onOpenRequest(n)}
          className="shrink-0 rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary"
        >
          Review
        </button>
      ) : null}
      {n.type === "community_event_team_invite" && !inviteDecided ? (
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleTeamInviteAccept()}
            className="rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400"
          >
            Accept
          </button>
          <button
            type="button"
            onClick={() => void handleTeamInviteDecline()}
            className="rounded-full bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400"
          >
            Deny
          </button>
        </div>
      ) : null}
      {showPostThumb ? (
        bodyIsButton ? (
          <button
            type="button"
            onClick={handleBodyActivate}
            className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-slate-100 ring-1 ring-slate-200/60 dark:bg-zinc-800 dark:ring-zinc-700/60"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={postThumb} alt="" className="h-full w-full object-cover" />
          </button>
        ) : (
          <Link
            href={link!.href}
            className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-slate-100 ring-1 ring-slate-200/60 dark:bg-zinc-800 dark:ring-zinc-700/60"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={postThumb} alt="" className="h-full w-full object-cover" />
          </Link>
        )
      ) : null}
      {unread ? (
        <span className="h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />
      ) : (
        <span className="w-2 shrink-0" aria-hidden />
      )}
    </>
  );

  return (
    <div
      className={cn(
        "group flex items-center gap-3 px-4 py-3 transition-colors",
        unread
          ? "bg-primary/[0.045] hover:bg-primary/[0.07] dark:bg-primary/10 dark:hover:bg-primary/[0.14]"
          : "hover:bg-slate-50/90 dark:hover:bg-zinc-800/40",
      )}
    >
      {profileHref ? (
        <Link
          href={profileHref}
          className="shrink-0 rounded-full outline-none ring-offset-2 focus-visible:ring-2 focus-visible:ring-primary"
          aria-label={`Open ${name}'s profile`}
        >
          {avatarNode}
        </Link>
      ) : (
        avatarNode
      )}

      <div className="min-w-0 flex-1">
        <div className="text-[14px] leading-5 text-slate-600 dark:text-zinc-300">
          {nameNode}
          {nameNode ? " " : null}
          {actionNode}
        </div>
        {timeNode}
      </div>

      {trailing}
    </div>
  );
}

export default function NotificationsPage() {
  const queryClient = useQueryClient();
  const mounted = useMounted();
  const [activeRequest, setActiveRequest] = React.useState<Notification | null>(null);
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["notifications"],
    queryFn: () => getNotifications(1, 50),
  });

  const markAllRead = useMutation({
    mutationFn: markAllNotificationsAsRead,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      queryClient.setQueryData(["notificationsUnreadCount"], { unreadCount: 0 });
    },
  });

  React.useEffect(() => {
    const onNotification = (payload: NotificationSocketPayload) => {
      const incoming = payload?.notification;
      if (!incoming?._id) return;
      queryClient.setQueriesData<NotificationResponse>({ queryKey: ["notifications"] }, (old) => {
        if (!old) return old;
        if (old.notifications.some((n) => n._id === incoming._id)) return old;
        return {
          ...old,
          notifications: [incoming, ...old.notifications],
          unreadCount: (old.unreadCount ?? 0) + 1,
        };
      });
    };
    subscribeSocket<NotificationSocketPayload>("notification", onNotification);
    return () => unsubscribeSocket<NotificationSocketPayload>("notification", onNotification);
  }, [queryClient]);

  const notifications = data?.notifications ?? [];
  const unreadCount = data?.unreadCount ?? notifications.filter((n) => !n.isRead).length;
  const sections = groupNotificationsByTime(notifications);

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5">
      <header className="flex items-center justify-between gap-3 px-0.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
              Notifications
            </h1>
            {unreadCount > 0 ? (
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-primary">
                {unreadCount} new
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-zinc-400">Likes, comments, and follows</p>
        </div>
        {unreadCount > 0 ? (
          <Button
            variant="ghost"
            size="sm"
            className="h-8 shrink-0 gap-1.5 rounded-full px-3 text-xs font-semibold text-slate-600 dark:text-zinc-300"
            onClick={() => markAllRead.mutate()}
            disabled={markAllRead.isPending}
          >
            <Check className="h-3.5 w-3.5" />
            Mark all read
          </Button>
        ) : null}
      </header>

      {!mounted || isPending ? (
        <div className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white dark:border-zinc-800/80 dark:bg-zinc-900/90">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 last:border-0 dark:border-zinc-800/80">
              <Skeleton className="h-11 w-11 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3.5 w-3/4" />
                <Skeleton className="h-3 w-16" />
              </div>
              <Skeleton className="h-11 w-11 rounded-lg" />
            </div>
          ))}
        </div>
      ) : isError ? (
        <div className="rounded-2xl border border-slate-200/70 bg-white px-6 py-14 text-center dark:border-zinc-800/80 dark:bg-zinc-900/90">
          <p className="text-sm text-slate-600 dark:text-zinc-400">Couldn’t load notifications.</p>
          <Button className="mt-4 rounded-full" size="sm" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      ) : sections.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white/60 px-6 py-16 text-center dark:border-zinc-800 dark:bg-zinc-900/40">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 dark:bg-zinc-800">
            <Bell className="h-5 w-5 text-slate-400 dark:text-zinc-500" />
          </div>
          <h3 className="mt-4 text-base font-semibold text-slate-900 dark:text-zinc-50">You&apos;re all caught up</h3>
          <p className="mx-auto mt-1 max-w-xs text-sm text-slate-500 dark:text-zinc-400">
            Likes, comments, and new followers will appear here.
          </p>
          <Button className="mt-5 rounded-full" size="sm" asChild>
            <Link href="/feed">Explore feed</Link>
          </Button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white dark:border-zinc-800/80 dark:bg-zinc-900/90">
          {sections.map((section, sIdx) => (
            <section key={section.title}>
              <h2
                className={cn(
                  "bg-slate-50/90 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400 dark:bg-zinc-800/50 dark:text-zinc-500",
                  sIdx > 0 && "border-t border-slate-100 dark:border-zinc-800/80"
                )}
              >
                {section.title}
              </h2>
              <ul className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                {section.data.map((n) => (
                  <li key={n._id}>
                    <NotificationRow n={n} onOpenRequest={setActiveRequest} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <FollowRequestModal
        open={activeRequest !== null}
        notification={activeRequest}
        onClose={() => setActiveRequest(null)}
      />
    </div>
  );
}
