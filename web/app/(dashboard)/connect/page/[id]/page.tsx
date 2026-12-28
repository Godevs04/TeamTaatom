"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import posthog from "posthog-js";
import {
  Loader2,
  LayoutDashboard,
  Users,
  Trash2,
  ExternalLink,
  Info,
  MessageCircle,
  X,
  User,
  ShoppingBag,
  Pencil,
  Archive,
} from "lucide-react";
import {
  connectGetPageDetail,
  connectFollowPage,
  connectUnfollowPage,
  connectAcceptFollowRequest,
  connectRejectFollowRequest,
  connectPromoteGroupAdmin,
  connectAcceptGroupAdmin,
  connectRejectGroupAdmin,
  connectDemoteGroupAdmin,
  connectRemoveGroupMember,
  connectAcceptAdminChangeRequest,
  connectRejectAdminChangeRequest,
  connectGetPendingAdminChanges,
  connectRecordView,
  connectSubscribe,
  connectGetSubscriptionStatus,
  connectCancelSubscription,
  connectDeletePage,
  connectGetPayoutPreview,
  connectGetPageFollowers,
  connectCreateBuyOrder,
  connectVerifyBuyOrder,
  cashfreeCheckoutUrl,
  connectUpdatePage,
  connectArchivePage,
} from "@/lib/connect-api";
import type { ConnectFollower } from "@/lib/connect-api";
import type { BuyItem } from "@/types/connect";
import { openCashfreeSubscriptionCheckout } from "@/lib/cashfree-client";
import { getFriendlyErrorMessage } from "@/lib/auth-errors";
import { ConnectContentBlocks } from "@/components/connect/connect-content-blocks";
import { CommunityHub } from "@/components/connect/community-hub";
import {
  assignCommunityRole,
  listCommunityRoles,
  revokeCommunityRole,
} from "@/lib/community-api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { isCommunitySurface } from "@/lib/community-surface";
import { useConfirm, type ConfirmOptions } from "@/context/confirm-context";
import { useAuth } from "@/context/auth-context";

type Tab = "website" | "subscription" | "community" | "buy" | "shop";

type PendingBuyOrder = {
  orderId?: string;
  cashfreeOrderId?: string;
  pageId?: string;
};

const PENDING_BUY_KEY = "taatom_pending_buy_order";

export default function ConnectPageDetailPage() {
  const confirm = useConfirm();
  const { user: me } = useAuth();
  const myId = me?._id ?? "";
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const id = typeof params?.id === "string" ? params.id : "";
  const qc = useQueryClient();

  const [tab, setTab] = React.useState<Tab>("website");
  const [followBusy, setFollowBusy] = React.useState(false);
  const [subBusy, setSubBusy] = React.useState(false);
  const [payoutBreakdownOpen, setPayoutBreakdownOpen] = React.useState(false);
  const [followersOpen, setFollowersOpen] = React.useState(
    () => searchParams.get("members") === "1" || searchParams.get("members") === "true"
  );

  React.useEffect(() => {
    if (searchParams.get("members") === "1" || searchParams.get("members") === "true") {
      setFollowersOpen(true);
    }
  }, [searchParams]);
  const [adminActionBusyId, setAdminActionBusyId] = React.useState<string | null>(null);
  const [checkoutOpen, setCheckoutOpen] = React.useState(false);
  const [selectedItem, setSelectedItem] = React.useState<BuyItem | null>(null);
  const [buyerName, setBuyerName] = React.useState("");
  const [buyerPhone, setBuyerPhone] = React.useState("");
  const [deliveryAddress, setDeliveryAddress] = React.useState("");
  const [buying, setBuying] = React.useState(false);
  const buyingRef = React.useRef(false);
  const subBusyRef = React.useRef(false);
  const [bioEditOpen, setBioEditOpen] = React.useState(false);
  const [bioInput, setBioInput] = React.useState("");
  const [bioSaving, setBioSaving] = React.useState(false);
  const [archiveBusy, setArchiveBusy] = React.useState(false);
  const cashfreeReturnDoneRef = React.useRef(false);
  const buyReturnDoneRef = React.useRef(false);

  const handleBuyItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem?._id || buyingRef.current) return;
    buyingRef.current = true;
    if (!buyerName.trim() || !buyerPhone.trim() || !deliveryAddress.trim()) {
      toast.error("Please fill in name, phone, and delivery address.");
      return;
    }
    setBuying(true);
    try {
      const result = await connectCreateBuyOrder(id, {
        itemId: selectedItem._id,
        buyerName: buyerName.trim(),
        buyerPhone: buyerPhone.trim(),
        deliveryAddress: deliveryAddress.trim(),
      });
      sessionStorage.setItem(
        PENDING_BUY_KEY,
        JSON.stringify({
          orderId: result.orderId,
          cashfreeOrderId: result.cashfreeOrderId,
          pageId: id,
        })
      );
      setCheckoutOpen(false);
      posthog.capture("connect_purchase_checkout_started", {
        connect_page_id: id,
        item_id: selectedItem._id,
      });
      window.location.href = cashfreeCheckoutUrl(result.paymentSessionId);
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err));
    } finally {
      buyingRef.current = false;
      setBuying(false);
    }
  };


  const detailQ = useQuery({
    queryKey: ["connect-page", id],
    queryFn: () => connectGetPageDetail(id),
    enabled: !!id,
    // Keep community page painted when navigating chat ↔ page.
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const subQ = useQuery({
    queryKey: ["connect-sub-status", id],
    queryFn: () => connectGetSubscriptionStatus(id),
    enabled:
      !!id &&
      !!detailQ.data?.page &&
      !detailQ.data.isOwner &&
      !!detailQ.data.page.features?.subscription,
  });

  const showSubTabEarly = !!detailQ.data?.page?.features?.subscription;
  const hasPriceEarly = !!(
    detailQ.data?.page?.subscriptionPrice &&
    detailQ.data.page.subscriptionPrice >= 100
  );
  const priceApprovedEarly = detailQ.data?.page?.subscriptionApproval?.status === "approved";
  const isOwnerEarly = detailQ.data?.isOwner ?? false;

  const payoutPreviewQ = useQuery({
    queryKey: ["connect-payout-preview", id],
    queryFn: () => connectGetPayoutPreview(id),
    enabled:
      !!id &&
      payoutBreakdownOpen &&
      isOwnerEarly &&
      showSubTabEarly &&
      hasPriceEarly &&
      priceApprovedEarly,
  });

  const followersQ = useQuery({
    queryKey: ["connect-page-followers", id],
    queryFn: () => connectGetPageFollowers(id, 1, 50),
    enabled: !!id && followersOpen,
  });

  const page = detailQ.data?.page;
  const isOwner = detailQ.data?.isOwner ?? false;
  const isFollowing = detailQ.data?.isFollowing ?? page?.isFollowing ?? false;
  const followRequestPending =
    detailQ.data?.followRequestPending ?? page?.followRequestPending ?? false;
  const isPrivateLocked =
    detailQ.data?.isPrivateLocked ?? page?.isPrivateLocked ?? false;
  // Unified community surface — include legacy `connect` so Events/hub always mount.
  const isCommunityPage = isCommunitySurface(page);

  const pendingChangesRoomId =
    followersQ.data?.chatRoomId || page?.chatRoomId || null;
  const pendingAdminChangesQ = useQuery({
    queryKey: ["connect-admin-changes", pendingChangesRoomId],
    queryFn: () => connectGetPendingAdminChanges(String(pendingChangesRoomId)),
    enabled: !!pendingChangesRoomId && followersOpen && !isCommunityPage,
  });

  const communityRolesQ = useQuery({
    queryKey: ["community-roles", id],
    queryFn: () => listCommunityRoles(id),
    enabled: !!id && isCommunityPage,
  });
  const myCommunityRole = communityRolesQ.data?.myRole || null;

  // Backend may lazily create group chat when owner opens Members — sync into page cache
  // so Group Chat link + promote buttons stay available without a full reload.
  const pageDetail = detailQ.data;
  React.useEffect(() => {
    const roomId = followersQ.data?.chatRoomId;
    if (!id || !roomId || !pageDetail?.page) return;
    if (pageDetail.page.chatRoomId === roomId && pageDetail.page.features?.groupChat) return;
    qc.setQueryData(["connect-page", id], (old: typeof pageDetail) => {
      if (!old?.page) return old;
      return {
        ...old,
        page: {
          ...old.page,
          chatRoomId: roomId,
          features: { ...old.page.features, groupChat: true },
        },
      };
    });
  }, [followersQ.data?.chatRoomId, id, pageDetail, qc]);

  React.useEffect(() => {
    if (id) void connectRecordView(id);
  }, [id]);

  const refreshMembersAndPage = React.useCallback(async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["connect-page-followers", id] }),
      qc.invalidateQueries({ queryKey: ["connect-page", id] }),
      qc.invalidateQueries({ queryKey: ["community-roles", id] }),
    ]);
  }, [qc, id]);

  /** After Cashfree redirect: refresh subscription state and strip query params (avoids broken `{subscription_status}` macros). */
  React.useEffect(() => {
    if (!id || cashfreeReturnDoneRef.current) return;
    const returned = searchParams.get("subscription_return");
    const status = searchParams.get("subscription_status");
    const brokenMacro = status?.includes("{");
    if (returned !== "1" && !status && !brokenMacro) return;

    cashfreeReturnDoneRef.current = true;
    if (returned === "1" || (status && !brokenMacro)) {
      toast.success("Payment completed. Refreshing your subscription…");
    } else if (brokenMacro) {
      toast.message("Back from checkout. Syncing subscription status…");
    }
    void qc.invalidateQueries({ queryKey: ["connect-sub-status", id] });
    void qc.invalidateQueries({ queryKey: ["connect-page", id] });
    router.replace(`/connect/page/${id}`, { scroll: false });

    const delaysMs = [1200, 3500, 8000];
    delaysMs.forEach((delay) => {
      window.setTimeout(() => {
        void qc.invalidateQueries({ queryKey: ["connect-sub-status", id] });
      }, delay);
    });
  }, [id, searchParams, qc, router]);

  React.useEffect(() => {
    cashfreeReturnDoneRef.current = false;
    buyReturnDoneRef.current = false;
  }, [id]);

  /** After Cashfree buy redirect (mirrors mobile verifyBuyOrder). */
  React.useEffect(() => {
    if (!id || buyReturnDoneRef.current) return;
    if (searchParams.get("order_return") !== "1") return;
    buyReturnDoneRef.current = true;

    const raw = sessionStorage.getItem(PENDING_BUY_KEY);
    sessionStorage.removeItem(PENDING_BUY_KEY);
    let pending: PendingBuyOrder | null = null;
    if (raw) {
      try {
        pending = JSON.parse(raw) as PendingBuyOrder;
      } catch {
        pending = null;
      }
    }

    const cashfreePaymentId =
      searchParams.get("cashfree_payment_id") ||
      searchParams.get("payment_id") ||
      undefined;

    void (async () => {
      try {
        await connectVerifyBuyOrder(id, {
          orderId: pending?.pageId === id ? pending.orderId : undefined,
          cashfreeOrderId: pending?.cashfreeOrderId,
          cashfreePaymentId,
        });
        posthog.capture("connect_purchase_completed", { connect_page_id: id });
        toast.success("Payment verified. Your order is confirmed.");
      } catch (e) {
        toast.error(getFriendlyErrorMessage(e));
      }
      router.replace(`/connect/page/${id}`, { scroll: false });
    })();
  }, [id, searchParams, router]);

  React.useEffect(() => {
    if (page && !page.features?.website && page.features?.subscription) {
      setTab("subscription");
    }
  }, [page]);

  const ownerUser =
    page && typeof page.userId === "object" && page.userId !== null
      ? page.userId
      : null;

  const canViewSubscriptionContent =
    isOwner ||
    (subQ.data?.isSubscribed &&
      subQ.data?.subscription?.status === "active");

  const handleFollow = async () => {
    if (!page) return;
    if (isFollowing || followRequestPending) {
      const name = page.name || "this page";
      const hasChatOrCommunity =
        isCommunityPage || !!page.chatRoomId || !!page.features?.groupChat;
      const ok = await confirm(
        followRequestPending
          ? {
              title: "Cancel join request?",
              description: `Your request to join ${name} will be withdrawn.`,
              confirmText: "Cancel request",
              cancelText: "Keep request",
              variant: "warning",
            }
          : hasChatOrCommunity
            ? {
                title: `Leave ${name}?`,
                description: isCommunityPage
                  ? "You will leave this community and lose access to its group chat and member content."
                  : "You will unfollow this page and leave its group chat.",
                confirmText: "Leave",
                cancelText: "Stay",
                variant: "destructive",
              }
            : {
                title: `Unfollow ${name}?`,
                description: "You will stop seeing updates from this page.",
                confirmText: "Unfollow",
                cancelText: "Cancel",
                variant: "destructive",
              },
      );
      if (!ok) return;
    }
    setFollowBusy(true);
    try {
      if (isFollowing || followRequestPending) {
        await connectUnfollowPage(page._id);
        toast.success(followRequestPending ? "Request cancelled" : "Unfollowed");
      } else {
        const result = await connectFollowPage(page._id);
        posthog.capture("connect_page_followed", {
          connect_page_id: page._id,
          is_request: !!(result.followRequestPending || result.status === "pending"),
        });
        if (result.followRequestPending || result.status === "pending") {
          toast.success("Join request sent");
        } else {
          toast.success("Following");
        }
      }
      await qc.invalidateQueries({ queryKey: ["connect-page", id] });
    } catch (e) {
      toast.error(getFriendlyErrorMessage(e));
    } finally {
      setFollowBusy(false);
    }
  };

  const handleSubscribe = async () => {
    if (!page || subBusyRef.current) return;
    subBusyRef.current = true;
    setSubBusy(true);
    try {
      const res = await connectSubscribe(page._id);
      if (res.paymentSessionId) {
        posthog.capture("connect_subscription_checkout_started", { connect_page_id: page._id });
        await openCashfreeSubscriptionCheckout(res.paymentSessionId);
        toast.message("Complete payment on the Cashfree page, then return here if needed.");
      }
      await qc.invalidateQueries({ queryKey: ["connect-sub-status", id] });
    } catch (e) {
      toast.error(getFriendlyErrorMessage(e));
    } finally {
      subBusyRef.current = false;
      setSubBusy(false);
    }
  };

  const handleCancelSub = async () => {
    const subId = subQ.data?.subscription?._id;
    if (!subId) return;
    const ok = await confirm({
      title: "Cancel Subscription?",
      description: "Are you sure you want to cancel? You will retain access until the end of the current billing period.",
      confirmText: "Cancel Subscription",
      cancelText: "Keep Subscription",
      variant: "warning",
    });
    if (!ok) return;
    try {
      await connectCancelSubscription(subId);
      toast.success(isCommunityPage ? "Your purchase has been cancelled." : "Your subscription has been cancelled.");
      await qc.invalidateQueries({ queryKey: ["connect-sub-status", id] });
    } catch (e) {
      toast.error(getFriendlyErrorMessage(e));
    }
  };

  const handleDelete = async () => {
    if (!page || !isOwner) return;
    const ok = await confirm({
      title: "Delete Connect Page?",
      description: "Are you sure you want to delete this Connect page permanently? This action cannot be undone.",
      confirmText: "Delete Page",
      cancelText: "Cancel",
      variant: "destructive",
    });
    if (!ok) return;
    try {
      await connectDeletePage(page._id);
      toast.success("Page deleted.");
      router.replace("/connect");
    } catch (e) {
      toast.error(getFriendlyErrorMessage(e));
    }
  };

  const handleArchive = async () => {
    if (!page || !isOwner) return;
    const ok = await confirm({
      title: "Archive Connect Page?",
      description: "Are you sure you want to archive this page? You can restore it later from Archived pages.",
      confirmText: "Archive Page",
      cancelText: "Cancel",
      variant: "warning",
    });
    if (!ok) return;
    setArchiveBusy(true);
    try {
      await connectArchivePage(page._id);
      toast.success("Page archived.");
      router.replace("/connect/archived");
    } catch (e) {
      toast.error(getFriendlyErrorMessage(e));
    } finally {
      setArchiveBusy(false);
    }
  };

  const handleSaveBio = async () => {
    if (!page || !isOwner) return;
    const trimmed = bioInput.trim();
    if (trimmed.length > 300) {
      toast.error("Description must be 300 characters or less.");
      return;
    }
    setBioSaving(true);
    try {
      await connectUpdatePage(page._id, { bio: trimmed });
      toast.success("Description updated.");
      setBioEditOpen(false);
      await qc.invalidateQueries({ queryKey: ["connect-page", id] });
    } catch (e) {
      toast.error(getFriendlyErrorMessage(e));
    } finally {
      setBioSaving(false);
    }
  };

  if (detailQ.isLoading || !page) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <Loader2 className="h-10 w-10 animate-spin text-primary" />
      </div>
    );
  }

  if (detailQ.isError) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <p className="text-destructive">Could not load this page.</p>
        <Link href="/connect" className="mt-4 inline-block text-primary underline">
          Back to Connect
        </Link>
      </div>
    );
  }

  const showSubTab = page.features?.subscription;
  const priceApproved = page.subscriptionApproval?.status === "approved";
  const hasPrice = !!(page.subscriptionPrice && page.subscriptionPrice >= 100);

  return (
    <div className="mx-auto max-w-3xl space-y-6 pb-28 lg:pb-10">
      <Link href="/connect" className="text-sm font-medium text-primary hover:underline">
        ← Connect
      </Link>

      <div className="overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-premium dark:border-zinc-800 dark:bg-zinc-900/70">
        <div className="relative h-36 bg-gradient-to-br from-primary/25 to-violet-500/15 md:h-44">
          {page.bannerImage ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img src={page.bannerImage} alt="" className="h-full w-full object-cover" />
          ) : null}
        </div>
        <div className="relative px-5 pb-6 pt-0 md:px-8">
          <div className="-mt-14 flex flex-col gap-4">
            {/* Avatar overlaps the banner; name/details start below it so long names never sit on the photo. */}
            <div className="flex items-start gap-4">
              <div className="h-28 w-28 shrink-0 overflow-hidden rounded-2xl border-4 border-white bg-white shadow-lg dark:border-zinc-900 dark:bg-zinc-900">
                {page.profileImage ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img src={page.profileImage} alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-3xl font-bold text-primary">
                    {page.name?.slice(0, 1)}
                  </div>
                )}
              </div>
              <div className="min-w-0 pt-16">
                <h1 className="font-display text-2xl font-bold leading-tight tracking-tight text-slate-900 dark:text-white md:text-3xl">
                  {page.name}
                </h1>
                {ownerUser && (
                  <p className="text-sm text-slate-500 dark:text-zinc-400">
                    @{ownerUser.username} · {ownerUser.fullName}
                  </p>
                )}
                <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-500">
                  {!isPrivateLocked && (
                  <button
                    type="button"
                    onClick={() => setFollowersOpen((v) => !v)}
                    className="underline decoration-slate-300 underline-offset-2 transition hover:text-primary hover:decoration-primary dark:decoration-zinc-600"
                  >
                    {Math.max(0, (page.followerCount ?? 0) + 1)}{" "}
                    Members
                  </button>
                  )}
                  <span>{page.viewCount ?? 0} {(page.viewCount ?? 0) === 1 ? "view" : "views"}</span>
                  {hasPrice && priceApproved && (
                    <span className="font-semibold text-primary">
                      {(page.subscriptionCurrency || "INR") + " " + (page.subscriptionPrice ?? "")}/mo
                    </span>
                  )}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {isOwner ? (
                <>
                  <Button asChild variant="outline" size="sm">
                    <Link href={`/connect/dashboard/${page._id}`}>
                      <LayoutDashboard className="mr-2 h-4 w-4" />
                      Dashboard
                    </Link>
                  </Button>
                  {page.features?.website && (
                    <Button asChild variant="outline" size="sm">
                      <Link
                        href={`/connect/edit-content?pageId=${page._id}&section=website&category=${isCommunityPage ? "community" : "connect"}`}
                      >
                        <Pencil className="mr-2 h-4 w-4" />
                        Edit website
                      </Link>
                    </Button>
                  )}
                  {showSubTab && (
                    <Button asChild variant="outline" size="sm">
                      <Link
                        href={`/connect/edit-content?pageId=${page._id}&section=subscription&category=${isCommunityPage ? "community" : "connect"}`}
                      >
                        <Pencil className="mr-2 h-4 w-4" />
                        Edit {isCommunityPage ? "buy" : "subscription"} content
                      </Link>
                    </Button>
                  )}
                  {showSubTab && hasPrice && priceApproved && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setPayoutBreakdownOpen((v) => !v)}
                    >
                      <Info className="mr-2 h-4 w-4" />
                      {payoutBreakdownOpen ? "Hide payout breakdown" : "Payout breakdown"}
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={archiveBusy}
                    onClick={() => void handleArchive()}
                  >
                    <Archive className="mr-2 h-4 w-4" />
                    {archiveBusy ? "…" : "Archive"}
                  </Button>
                  <Button variant="destructive" size="sm" onClick={handleDelete}>
                    <Trash2 className="mr-2 h-4 w-4" />
                    Delete
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    size="sm"
                    variant={isFollowing || followRequestPending ? "outline" : "default"}
                    disabled={followBusy}
                    onClick={handleFollow}
                  >
                    {followBusy
                      ? "…"
                      : isFollowing
                        ? "Unfollow"
                        : followRequestPending
                          ? "Requested"
                          : page.type === "private"
                            ? "Request to Join"
                            : "Follow"}
                  </Button>
                  {!isPrivateLocked && showSubTab && hasPrice && priceApproved && (
                    <>
                      {subQ.data?.isSubscribed && subQ.data.subscription?.status === "active" ? (
                        <Button size="sm" variant="outline" onClick={handleCancelSub}>
                          {isCommunityPage ? "Cancel purchase" : "Cancel subscription"}
                        </Button>
                      ) : (
                        <Button size="sm" disabled={subBusy} onClick={handleSubscribe}>
                          {subBusy ? "…" : isCommunityPage ? "Buy" : "Subscribe"}
                        </Button>
                      )}
                    </>
                  )}
                </>
              )}
            </div>
          </div>

          {isOwner ? (
            <button
              type="button"
              onClick={() => {
                setBioInput(page.bio || "");
                setBioEditOpen(true);
              }}
              className="mt-6 w-full rounded-xl border border-dashed border-slate-200/80 px-4 py-3 text-left text-[15px] leading-relaxed text-slate-700 transition hover:border-primary/40 hover:bg-slate-50/80 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800/50"
            >
              {page.bio ? (
                <span className="whitespace-pre-wrap">{page.bio}</span>
              ) : (
                <span className="text-primary">Add a description…</span>
              )}
            </button>
          ) : page.bio ? (
            <p className="mt-6 whitespace-pre-wrap text-[15px] leading-relaxed text-slate-700 dark:text-zinc-300">
              {page.bio}
            </p>
          ) : null}

          {!isPrivateLocked && isCommunityPage ? (
            <CommunityHub
              pageId={page._id}
              canManage={!!isOwner}
              isMember={!!(isOwner || isFollowing || myCommunityRole)}
              enabled
              communityName={page.name}
              communityProfileImage={page.profileImage}
              initialTab={
                (() => {
                  const t = searchParams.get("tab");
                  if (t === "events" || t === "find" || t === "chats") return t;
                  return searchParams.get("eventId") ? "events" : undefined;
                })()
              }
              initialEventId={searchParams.get("eventId") || undefined}
            />
          ) : null}

          {followersOpen && (
            <Card className="mt-6 border-slate-200 dark:border-zinc-700">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <div>
                  <CardTitle className="text-base">Members</CardTitle>
                  {(isOwner ||
                    followersQ.data?.myGroupRole === "admin" ||
                    communityRolesQ.data?.myRole === "admin") && (
                    <CardDescription className="mt-0.5">
                      {isCommunityPage
                        ? "Unlimited community admins and moderators. Manage staff here or in Spaces → Find."
                        : "Owner + up to 2 co-admins. Co-admins nominate; owner approves."}
                    </CardDescription>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFollowersOpen(false);
                    setAdminActionBusyId(null);
                  }}
                  className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-600 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-300"
                >
                  <X className="h-4 w-4" />
                </button>
              </CardHeader>
              <CardContent className="space-y-2">
                {followersQ.isLoading ? (
                  <div className="flex justify-center py-6">
                    <Loader2 className="h-6 w-6 animate-spin text-primary" />
                  </div>
                ) : followersQ.isError ? (
                  <p className="text-sm text-destructive">Could not load members.</p>
                ) : (
                  (() => {
                    const members = followersQ.data?.followers ?? [];
                    if (members.length === 0) {
                      return (
                        <p className="text-sm text-slate-500 dark:text-zinc-400">No members yet.</p>
                      );
                    }
                    const myGroupRole = followersQ.data?.myGroupRole ?? (isOwner ? "owner" : "member");
                    const effectiveRole = isOwner ? "owner" : myGroupRole;
                    const chatRoomId = followersQ.data?.chatRoomId || page.chatRoomId || null;
                    const activeAdminCount = members.filter((m) => m.role === "admin").length;
                    const seatsOpen = activeAdminCount < 2;
                    const canManageAdmins = effectiveRole === "owner" || effectiveRole === "admin";
                    const isGroupOwner = effectiveRole === "owner";
                    const myCommunityRole =
                      communityRolesQ.data?.myRole || (isOwner ? "owner" : "member");
                    const canManageCommunityStaff =
                      isCommunityPage &&
                      (isOwner || myCommunityRole === "owner" || myCommunityRole === "admin");
                    const communityStaffMap: Partial<Record<string, "admin" | "moderator">> = {};
                    (communityRolesQ.data?.staff || []).forEach((s) => {
                      const rawUserId = s.userId;
                      const uid = String(
                        typeof rawUserId === "object" && rawUserId
                          ? rawUserId._id || ""
                          : rawUserId || ""
                      );
                      if (uid && (s.role === "admin" || s.role === "moderator")) {
                        communityStaffMap[uid] = s.role;
                      }
                    });
                    const roleLabel = (role: ConnectFollower["role"] | "moderator") => {
                      if (role === "owner") return "Owner";
                      if (role === "admin") return "Admin";
                      if (role === "moderator") return "Moderator";
                      if (role === "pending_admin") return "Pending admin";
                      if (role === "pending") return "Pending";
                      return null;
                    };
                    const runAdminAction = async (
                      memberId: string,
                      action: () => Promise<{ pending?: boolean; message?: string } | Record<string, unknown> | void>,
                      okMsg: string,
                      confirmOptions?: ConfirmOptions,
                    ) => {
                      if (adminActionBusyId) return;
                      if (confirmOptions) {
                        const ok = await confirm({ cancelText: "Cancel", ...confirmOptions });
                        if (!ok) return;
                      }
                      setAdminActionBusyId(memberId);
                      try {
                        const res = await action();
                        const pending =
                          !!res &&
                          typeof res === "object" &&
                          "pending" in res &&
                          !!(res as { pending?: boolean }).pending;
                        toast.success(pending ? "Sent to host — waiting for approval" : okMsg);
                        await refreshMembersAndPage();
                        await pendingAdminChangesQ.refetch();
                      } catch (e) {
                        toast.error(getFriendlyErrorMessage(e));
                      } finally {
                        setAdminActionBusyId(null);
                      }
                    };
                    const pendingChanges = pendingAdminChangesQ.data ?? [];
                    return (
                      <>
                        {!isCommunityPage && canManageAdmins && !chatRoomId && !followersQ.isFetching ? (
                          <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
                            Group chat is still setting up. Close and reopen Members, then try again.
                          </p>
                        ) : null}
                        {!isCommunityPage && canManageAdmins && pendingChanges.length > 0 ? (
                          <div className="mb-3 space-y-2 rounded-xl border border-amber-200/70 bg-amber-50/70 p-3 dark:border-amber-500/20 dark:bg-amber-950/20">
                            <p className="text-xs font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                              Pending host approvals
                            </p>
                            {pendingChanges.map((req) => {
                              const label =
                                req.type === "send_permission"
                                  ? `Who can send → ${
                                      req.payload?.sendPermission === "owner"
                                        ? "only owner"
                                        : req.payload?.sendPermission === "admins"
                                          ? "only admins"
                                          : "everyone"
                                    }`
                                  : `Remove ${req.payload?.targetName || "member"}`;
                              return (
                                <div
                                  key={req._id}
                                  className="flex items-center gap-2 rounded-lg bg-white/80 px-2.5 py-2 dark:bg-zinc-900/60"
                                >
                                  <p className="min-w-0 flex-1 text-sm font-medium text-slate-800 dark:text-zinc-100">
                                    {label}
                                  </p>
                                  {isGroupOwner && chatRoomId ? (
                                    <>
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        className="text-emerald-700"
                                        disabled={!!adminActionBusyId}
                                        onClick={() =>
                                          void runAdminAction(
                                            req._id,
                                            () => connectAcceptAdminChangeRequest(chatRoomId, req._id),
                                            "Change approved",
                                            {
                                              title: "Approve this change?",
                                              description:
                                                "This co-admin request will apply only after you confirm.",
                                              confirmText: "Approve",
                                            },
                                          )
                                        }
                                      >
                                        Approve
                                      </Button>
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        className="text-destructive"
                                        disabled={!!adminActionBusyId}
                                        onClick={() =>
                                          void runAdminAction(
                                            req._id,
                                            () => connectRejectAdminChangeRequest(chatRoomId, req._id),
                                            "Change declined",
                                            {
                                              title: "Decline change?",
                                              description: "This co-admin request will be cancelled.",
                                              confirmText: "Decline",
                                              variant: "destructive",
                                            },
                                          )
                                        }
                                      >
                                        Decline
                                      </Button>
                                    </>
                                  ) : chatRoomId &&
                                    effectiveRole === "admin" &&
                                    req.requestedBy &&
                                    myId &&
                                    req.requestedBy === myId ? (
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="text-destructive"
                                      disabled={!!adminActionBusyId}
                                      onClick={() =>
                                        void runAdminAction(
                                          req._id,
                                          () => connectRejectAdminChangeRequest(chatRoomId, req._id),
                                          "Request cancelled",
                                          {
                                            title: "Cancel request?",
                                            description: "Your pending change request will be withdrawn.",
                                            confirmText: "Cancel request",
                                            variant: "destructive",
                                          },
                                        )
                                      }
                                    >
                                      Cancel
                                    </Button>
                                  ) : null}
                                </div>
                              );
                            })}
                          </div>
                        ) : null}
                        {members.map((f: ConnectFollower) => {
                          const busy = adminActionBusyId === f._id;
                          const communityRole: "admin" | "moderator" | "member" | null = isCommunityPage
                            ? communityStaffMap[f._id] ?? "member"
                            : null;
                          const canPromote = isCommunityPage
                            ? canManageCommunityStaff &&
                              communityRole === "member" &&
                              f.role !== "pending" &&
                              f.role !== "pending_admin"
                            : !!chatRoomId && canManageAdmins && f.role === "member" && seatsOpen;
                          const canPromoteMod =
                            isCommunityPage &&
                            canManageCommunityStaff &&
                            communityRole === "member" &&
                            f.role !== "pending" &&
                            f.role !== "pending_admin";
                          const canDemote = isCommunityPage
                            ? canManageCommunityStaff &&
                              (communityRole === "admin" || communityRole === "moderator")
                            : !!chatRoomId && isGroupOwner && f.role === "admin";
                          const canDecideAdmin =
                            !isCommunityPage &&
                            !!chatRoomId &&
                            isGroupOwner &&
                            f.role === "pending_admin";
                          const canRemove =
                            !!chatRoomId &&
                            canManageAdmins &&
                            f.role !== "owner" &&
                            f.role !== "pending" &&
                            !(effectiveRole === "admin" && (f.role === "admin" || f.role === "pending_admin"));
                          const displayRole =
                            isCommunityPage && (communityRole === "admin" || communityRole === "moderator")
                              ? communityRole
                              : f.role;
                          return (
                            <div
                              key={f._id}
                              className="flex items-center gap-3 rounded-xl p-2 transition hover:bg-slate-50 dark:hover:bg-zinc-800/50"
                            >
                              <Link
                                href={`/profile/${f._id}`}
                                className="flex min-w-0 flex-1 items-center gap-3"
                              >
                                <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-slate-100 dark:bg-zinc-800">
                                  {f.profilePic ? (
                                    /* eslint-disable-next-line @next/next/no-img-element */
                                    <img src={f.profilePic} alt="" className="h-full w-full object-cover" />
                                  ) : (
                                    <div className="flex h-full w-full items-center justify-center text-slate-500 dark:text-zinc-500">
                                      <User className="h-4 w-4" />
                                    </div>
                                  )}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="flex min-w-0 items-center gap-1.5">
                                    <p className="truncate text-sm font-medium leading-5 text-slate-900 dark:text-white">
                                      {f.fullName ?? f.username ?? "User"}
                                    </p>
                                    {roleLabel(
                                      f.role === "pending" || f.role === "pending_admin"
                                        ? f.role
                                        : displayRole,
                                    ) && (
                                      <span
                                        className={cn(
                                          "shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold leading-none",
                                          f.role === "pending" ||
                                            f.role === "pending_admin" ||
                                            displayRole === "owner"
                                            ? "bg-amber-500/10 text-amber-600"
                                            : "bg-primary/10 text-primary",
                                        )}
                                      >
                                        {roleLabel(
                                          f.role === "pending" || f.role === "pending_admin"
                                            ? f.role
                                            : displayRole,
                                        )}
                                      </span>
                                    )}
                                  </div>
                                  {f.username && (
                                    <p className="truncate text-xs leading-[18px] text-slate-500 dark:text-zinc-400">
                                      @{f.username}
                                    </p>
                                  )}
                                </div>
                              </Link>
                              <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                                {f.role === "pending" && isOwner && (
                                  <>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      disabled={!!adminActionBusyId}
                                      onClick={() =>
                                        void runAdminAction(
                                          f._id,
                                          () => connectAcceptFollowRequest(page._id, f._id),
                                          "Request accepted",
                                        )
                                      }
                                    >
                                      {busy ? "…" : "Accept"}
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      disabled={!!adminActionBusyId}
                                      onClick={() =>
                                        void runAdminAction(
                                          f._id,
                                          () => connectRejectFollowRequest(page._id, f._id),
                                          "Request rejected",
                                          {
                                            title: `Reject ${f.fullName ?? f.username ?? "this user"}'s request?`,
                                            description: isCommunityPage
                                              ? "They will not be able to join this community unless they request again."
                                              : "They will not be able to follow this page unless they request again.",
                                            confirmText: "Reject",
                                            variant: "destructive",
                                          },
                                        )
                                      }
                                    >
                                      Reject
                                    </Button>
                                  </>
                                )}
                                {canDecideAdmin && (
                                  <>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      disabled={!!adminActionBusyId}
                                      onClick={() =>
                                        void runAdminAction(
                                          f._id,
                                          () => connectAcceptGroupAdmin(chatRoomId!, f._id),
                                          "Admin approved",
                                          {
                                            title: "Approve as co-admin?",
                                            description: `${f.fullName ?? f.username ?? "This member"} will become a co-admin only after you confirm.`,
                                            confirmText: "Approve",
                                          },
                                        )
                                      }
                                    >
                                      {busy ? "…" : "Approve admin"}
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      disabled={!!adminActionBusyId}
                                      onClick={() =>
                                        void runAdminAction(
                                          f._id,
                                          () => connectRejectGroupAdmin(chatRoomId!, f._id),
                                          "Nomination rejected",
                                          {
                                            title: `Reject admin nomination for ${f.fullName ?? f.username ?? "this member"}?`,
                                            description: "They will remain a regular member and will not become an admin.",
                                            confirmText: "Reject nomination",
                                            variant: "destructive",
                                          },
                                        )
                                      }
                                    >
                                      Reject
                                    </Button>
                                  </>
                                )}
                                {canPromote && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={!!adminActionBusyId}
                                    onClick={() =>
                                      void runAdminAction(
                                        f._id,
                                        async () => {
                                          if (isCommunityPage) {
                                            await assignCommunityRole(page._id, f._id, "admin");
                                          } else {
                                            await connectPromoteGroupAdmin(chatRoomId!, f._id);
                                          }
                                        },
                                        isCommunityPage
                                          ? "Promoted to admin"
                                          : isGroupOwner
                                            ? "Promoted to admin"
                                            : "Nomination sent to owner",
                                      )
                                    }
                                  >
                                    {busy
                                      ? "…"
                                      : isCommunityPage
                                        ? "Admin"
                                        : isGroupOwner
                                          ? "Make admin"
                                          : "Nominate"}
                                  </Button>
                                )}
                                {canPromoteMod && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    disabled={!!adminActionBusyId}
                                    onClick={() =>
                                      void runAdminAction(
                                        f._id,
                                        async () => {
                                          await assignCommunityRole(page._id, f._id, "moderator");
                                        },
                                        "Promoted to moderator",
                                      )
                                    }
                                  >
                                    {busy ? "…" : "Mod"}
                                  </Button>
                                )}
                                {canDemote && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    disabled={!!adminActionBusyId}
                                    onClick={() =>
                                      void runAdminAction(
                                        f._id,
                                        async () => {
                                          if (isCommunityPage) {
                                            await revokeCommunityRole(page._id, f._id);
                                          } else {
                                            await connectDemoteGroupAdmin(chatRoomId!, f._id);
                                          }
                                        },
                                        isCommunityPage ? "Role revoked" : "Admin demoted",
                                        {
                                          title: `${isCommunityPage ? "Revoke role for" : "Demote"} ${f.fullName ?? f.username ?? "this member"}?`,
                                          description: isCommunityPage
                                            ? "They will lose their admin/moderator permissions and become a regular member."
                                            : "They will lose admin permissions and become a regular member.",
                                          confirmText: isCommunityPage ? "Revoke" : "Demote",
                                          variant: "destructive",
                                        },
                                      )
                                    }
                                  >
                                    {busy ? "…" : isCommunityPage ? "Revoke" : "Demote"}
                                  </Button>
                                )}
                                {canRemove && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="text-destructive hover:text-destructive"
                                    disabled={!!adminActionBusyId}
                                    onClick={() =>
                                      void runAdminAction(
                                        f._id,
                                        () => connectRemoveGroupMember(chatRoomId!, f._id),
                                        "Member removed",
                                        {
                                          title: !isGroupOwner
                                            ? `Request removal of ${f.fullName ?? f.username ?? "this member"}?`
                                            : `Remove ${f.fullName ?? f.username ?? "this member"}?`,
                                          description: !isGroupOwner
                                            ? "They stay until the host approves your removal request."
                                            : "They will be removed from the group chat and will need to rejoin to participate.",
                                          confirmText: !isGroupOwner ? "Request" : "Remove",
                                          variant: "destructive",
                                        },
                                      )
                                    }
                                  >
                                    {busy ? "…" : !isGroupOwner ? "Request remove" : "Remove"}
                                  </Button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </>
                    );
                  })()
                )}
              </CardContent>
            </Card>
          )}

          {isPrivateLocked && !isOwner && (
            <Card className="mt-6 border-slate-200 dark:border-zinc-700">
              <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
                  <Users className="h-6 w-6 text-primary" />
                </div>
                <p className="text-base font-semibold text-slate-900 dark:text-white">
                  {page.type === "private" ? "Private community" : "Followers only"}
                </p>
                <p className="max-w-md text-sm text-slate-500 dark:text-zinc-400">
                  {followRequestPending
                    ? "Your request is pending. Content unlocks after the owner accepts."
                    : page.type === "private"
                      ? "Request to join to see website, chat, and other content."
                      : "Follow this community to see website, chat, and other content."}
                </p>
                {!followRequestPending ? (
                  <Button
                    type="button"
                    className="mt-1"
                    disabled={followBusy}
                    onClick={handleFollow}
                  >
                    {followBusy
                      ? "…"
                      : page.type === "private"
                        ? "Request to Join"
                        : "Follow"}
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          )}

          {!isPrivateLocked &&
            !isCommunityPage &&
            (page.features?.groupChat || followersQ.data?.chatRoomId) &&
            (page.chatRoomId || followersQ.data?.chatRoomId) && (
            <Link
              href={`/chat/room/${page.chatRoomId || followersQ.data?.chatRoomId}`}
              className="mt-6 flex items-center gap-4 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-4 transition hover:border-primary/30 hover:shadow-md dark:border-zinc-700 dark:bg-zinc-800/50 dark:hover:border-primary/30"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 dark:bg-primary/20">
                <MessageCircle className="h-5 w-5 text-primary" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-medium text-slate-900 dark:text-white">Group Chat</p>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  {Math.max(0, (page.followerCount ?? 0) + 1)} members active
                </p>
              </div>
              <svg className="h-4 w-4 text-slate-500 dark:text-zinc-500" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </Link>
          )}

          {isOwner && payoutBreakdownOpen && showSubTab && hasPrice && priceApproved && (
            <Card className="mt-6 border-slate-200 bg-slate-50/90 dark:border-zinc-700 dark:bg-zinc-800/50">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Estimated payout per subscriber payment</CardTitle>
                <CardDescription>
                  Illustrative breakdown before taxes or rounding — actual totals may vary slightly with gateway
                  settlement.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {payoutPreviewQ.isLoading ? (
                  <div className="flex items-center gap-2 text-slate-500">
                    <Loader2 className="h-5 w-5 animate-spin" />
                    Loading…
                  </div>
                ) : payoutPreviewQ.isError ? (
                  <p className="text-destructive">{getFriendlyErrorMessage(payoutPreviewQ.error)}</p>
                ) : !payoutPreviewQ.data?.preview ? (
                  <p className="text-muted-foreground">No preview available for this price.</p>
                ) : (
                  (() => {
                    const p = payoutPreviewQ.data.preview;
                    const sym = p.currencySymbol || "";
                    const row = (label: string, amount: number, opts?: { emphasize?: boolean; deduct?: boolean }) => (
                      <div
                        className={cn(
                          "flex justify-between gap-4 border-b border-slate-100 py-2 last:border-0 dark:border-zinc-700",
                          opts?.emphasize && "font-semibold text-slate-900 dark:text-white",
                        )}
                      >
                        <span className="text-slate-600 dark:text-zinc-400">{label}</span>
                        <span className={cn(opts?.deduct && "text-rose-600 dark:text-rose-400")}>
                          {opts?.deduct ? "-" : ""}
                          {sym}
                          {amount}
                        </span>
                      </div>
                    );
                    return (
                      <>
                        {row(`${isCommunityPage ? "Buyer" : "Subscriber"} pays (${p.currency})`, p.grossAmount)}
                        {row(`Payment gateway (${p.gatewayFeePercent}%)`, p.gatewayFee, { deduct: true })}
                        {p.fxCharge > 0
                          ? row(
                              `FX charge (${p.isInternational ? `${p.feeStructure.fxChargePercent}%` : "0%"})`,
                              p.fxCharge,
                              { deduct: true },
                            )
                          : null}
                        {row("Net after gateway", p.netAfterGateway)}
                        {row(`Taatom commission (${p.commissionPercent}%)`, p.commissionAmount, { deduct: true })}
                        {row(`GST on commission (${p.gstPercent}%)`, p.gstAmount, { deduct: true })}
                        {p.wiseFee > 0
                          ? row(`Wise transfer fee (${p.wiseFeePercent}%)`, p.wiseFee, { deduct: true })
                          : null}
                        {row("You receive (estimate)", p.creatorPayout, { emphasize: true })}
                        <p className="pt-2 text-xs text-muted-foreground">{p.note}</p>
                      </>
                    );
                  })()
                )}
              </CardContent>
            </Card>
          )}

          {!isPrivateLocked && (page.features?.website || showSubTab) && (
            <div className="mt-8 border-t border-slate-100 pt-6 dark:border-zinc-800">
              <div className="flex gap-2 border-b border-slate-100 dark:border-zinc-800">
                {page.features?.website && (
                  <button
                    type="button"
                    className={cn(
                      "-mb-px border-b-2 px-4 py-2 text-sm font-medium transition",
                      tab === "website"
                        ? "border-primary text-primary"
                        : "border-transparent text-slate-500 hover:text-slate-800 dark:text-zinc-400"
                    )}
                    onClick={() => setTab("website")}
                  >
                    Website
                  </button>
                )}
                {showSubTab && (
                  <button
                    type="button"
                    className={cn(
                      "-mb-px border-b-2 px-4 py-2 text-sm font-medium transition",
                      tab === "subscription"
                        ? "border-primary text-primary"
                        : "border-transparent text-slate-500 hover:text-slate-800 dark:text-zinc-400"
                    )}
                    onClick={() => setTab("subscription")}
                  >
                    {isCommunityPage ? (
                      <ShoppingBag className="mr-1 inline h-4 w-4" />
                    ) : (
                      <Users className="mr-1 inline h-4 w-4" />
                    )}
                    {isCommunityPage ? "Buy" : "Subscription"}
                  </button>
                )}
              </div>
              <div className="pt-5 sm:pt-6">
                {tab === "website" && page.features?.website && (
                  <div className="-mx-1 sm:mx-0">
                    <ConnectContentBlocks
                      blocks={page.websiteContent}
                      pageBackground={page.websiteBackground}
                      pageTextColor={page.websiteTextColor}
                      className="w-full"
                    />
                  </div>
                )}
                {tab === "subscription" && showSubTab && (
                  isCommunityPage ? (
                    <div className="space-y-6">
                      {page.buyItems && page.buyItems.filter(item => item.active !== false).length > 0 ? (
                        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                          {page.buyItems.filter(item => item.active !== false).map((item, index) => (
                            <Card key={item._id || index} className="overflow-hidden border border-slate-200 shadow-premium dark:border-zinc-800 dark:bg-zinc-900/50">
                              {item.imageUrl ? (
                                <div className="relative aspect-video w-full overflow-hidden bg-slate-100 dark:bg-zinc-800">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img src={item.imageUrl} alt="" className="h-full w-full object-cover" />
                                </div>
                              ) : null}
                              <CardHeader className="p-4 pb-2">
                                <CardTitle className="text-base font-bold">{item.name}</CardTitle>
                                {item.description ? (
                                  <CardDescription className="text-xs line-clamp-2">{item.description}</CardDescription>
                                ) : null}
                              </CardHeader>
                              <CardContent className="flex items-center justify-between p-4 pt-2">
                                <span className="text-lg font-bold text-primary">₹{item.price}</span>
                                {!isOwner && (
                                  <Button
                                    size="sm"
                                    onClick={() => {
                                      setSelectedItem(item);
                                      setCheckoutOpen(true);
                                    }}
                                  >
                                    Buy Now
                                  </Button>
                                )}
                              </CardContent>
                            </Card>
                          ))}
                        </div>
                      ) : (
                        <p className="text-center text-sm text-slate-500 py-12 dark:text-zinc-400">
                          No items listed for sale yet.
                        </p>
                      )}
                    </div>
                  ) : (
                    <>
                      {!canViewSubscriptionContent ? (
                        <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/80 p-8 text-center dark:border-zinc-700 dark:bg-zinc-800/40">
                          <p className="text-sm text-slate-600 dark:text-zinc-300">
                            {isCommunityPage
                              ? "Buy to unlock exclusive content from this community."
                              : "Subscribe to unlock exclusive content from this creator."}
                          </p>
                          {!isOwner && hasPrice && priceApproved && !(subQ.data?.isSubscribed && subQ.data.subscription?.status === "active") && (
                            <Button className="mt-4" disabled={subBusy} onClick={handleSubscribe}>
                              {isCommunityPage ? "Buy now" : "Subscribe now"}
                            </Button>
                          )}
                          {subQ.data?.subscription?.status === "initialized" && (
                            <p className="mt-3 text-xs text-amber-700 dark:text-amber-400">
                              Payment pending — complete checkout if a tab opened.
                            </p>
                          )}
                        </div>
                      ) : page.subscriptionContent && page.subscriptionContent.length > 0 ? (
                        <ConnectContentBlocks
                          blocks={page.subscriptionContent}
                          pageBackground={page.subscriptionBackground}
                          pageTextColor={page.subscriptionTextColor}
                        />
                      ) : (
                        <p className="text-sm text-slate-500 dark:text-zinc-400">
                          {isOwner ? "No content added yet." : "No services listed yet."}
                        </p>
                      )}
                    </>
                  )
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {checkoutOpen && selectedItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
          <div className="ui-modal w-full max-w-md rounded-2xl p-6 shadow-2xl border border-slate-100 dark:border-zinc-800">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-zinc-800">
              <h3 className="text-lg font-semibold text-slate-950 dark:text-white">Checkout</h3>
              <button
                type="button"
                onClick={() => setCheckoutOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-55 hover:text-slate-600 dark:text-zinc-550 dark:hover:bg-zinc-800 dark:hover:text-zinc-300"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleBuyItem} className="mt-4 space-y-4">
              <div className="space-y-1">
                <span className="text-sm font-medium text-slate-600 dark:text-zinc-400">Item</span>
                <p className="font-semibold text-slate-900 dark:text-white">
                  {selectedItem.name} <span className="text-primary font-bold ml-2">₹{selectedItem.price}</span>
                </p>
              </div>

              <div className="space-y-1">
                <label htmlFor="checkout-buyer-name" className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                  Full Name
                </label>
                <input
                  id="checkout-buyer-name"
                  type="text"
                  required
                  value={buyerName}
                  onChange={(e) => setBuyerName(e.target.value)}
                  placeholder="John Doe"
                  className="w-full rounded-xl border border-slate-200 bg-transparent px-3.5 py-2 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-primary dark:border-zinc-700 dark:text-white dark:placeholder-zinc-500"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="checkout-buyer-phone" className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                  Phone Number
                </label>
                <input
                  id="checkout-buyer-phone"
                  type="tel"
                  required
                  value={buyerPhone}
                  onChange={(e) => setBuyerPhone(e.target.value)}
                  placeholder="9876543210"
                  className="w-full rounded-xl border border-slate-200 bg-transparent px-3.5 py-2 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-primary dark:border-zinc-700 dark:text-white dark:placeholder-zinc-500"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="checkout-delivery-address" className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                  Delivery Address
                </label>
                <textarea
                  id="checkout-delivery-address"
                  required
                  rows={3}
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  placeholder="Enter your complete delivery address here..."
                  className="w-full rounded-xl border border-slate-200 bg-transparent px-3.5 py-2 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-primary dark:border-zinc-700 dark:text-white dark:placeholder-zinc-500 resize-none"
                />
              </div>

              <Button type="submit" className="w-full" disabled={buying}>
                {buying ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Placing Order...
                  </>
                ) : (
                  `Pay ₹${selectedItem.price}`
                )}
              </Button>
            </form>
          </div>
        </div>
      )}

      {bioEditOpen && isOwner && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
          <div className="ui-modal w-full max-w-md rounded-2xl p-6 shadow-2xl border border-slate-100 dark:border-zinc-800">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-zinc-800">
              <h3 className="text-lg font-semibold text-slate-950 dark:text-white">Edit description</h3>
              <button
                type="button"
                onClick={() => setBioEditOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <textarea
              value={bioInput}
              onChange={(e) => setBioInput(e.target.value)}
              maxLength={300}
              rows={5}
              placeholder="Tell visitors about this page…"
              className="mt-4 w-full rounded-xl border border-slate-200 bg-transparent px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-primary dark:border-zinc-700 dark:text-white"
            />
            <p className="mt-1 text-right text-xs text-slate-500">{bioInput.length}/300</p>
            <Button
              type="button"
              className="mt-4 w-full"
              disabled={bioSaving}
              onClick={() => void handleSaveBio()}
            >
              {bioSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save"}
            </Button>
          </div>
        </div>
      )}

      <p className="text-center text-xs text-slate-500">
        Payments open in a secure Cashfree window.{" "}
        <a className="text-primary underline" href="https://www.cashfree.com" target="_blank" rel="noreferrer">
          Learn more <ExternalLink className="inline h-3 w-3" />
        </a>
      </p>
    </div>
  );
}
