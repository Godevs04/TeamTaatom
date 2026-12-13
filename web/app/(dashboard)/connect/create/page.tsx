"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  connectCreatePage,
  connectGetMyPages,
  MAX_COMMUNITIES_PER_USER,
} from "@/lib/connect-api";
import { getFriendlyErrorMessage } from "@/lib/auth-errors";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { useAuth } from "@/context/auth-context";

export default function ConnectCreatePage() {
  const router = useRouter();
  const { user } = useAuth();
  const [name, setName] = React.useState("");
  const [type, setType] = React.useState<"public" | "private">("public");
  const [bio, setBio] = React.useState("");
  const [featWebsite, setFeatWebsite] = React.useState(true);
  const [featSubscription, setFeatSubscription] = React.useState(false);
  const [featGroupChat, setFeatGroupChat] = React.useState(true);
  const [subscriptionPrice, setSubscriptionPrice] = React.useState("");
  const [profileFile, setProfileFile] = React.useState<File | null>(null);
  const [bannerFile, setBannerFile] = React.useState<File | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);

  const limitQuery = useQuery({
    queryKey: ["connect-my-pages"],
    queryFn: () => connectGetMyPages(),
    enabled: !!user,
  });

  const canCreate = limitQuery.data?.canCreate !== false;
  const ownedCount = limitQuery.data?.ownedCount ?? 0;
  const maxCommunities = limitQuery.data?.maxCommunities ?? MAX_COMMUNITIES_PER_USER;

  React.useEffect(() => {
    if (limitQuery.isSuccess && !canCreate) {
      toast.error(
        `You can create up to ${maxCommunities} communities (${ownedCount}/${maxCommunities}). Delete one to create another.`
      );
    }
  }, [limitQuery.isSuccess, canCreate, maxCommunities, ownedCount]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      toast.error("Sign in required.");
      return;
    }
    if (!canCreate) {
      toast.error(
        `You can create up to ${maxCommunities} communities. Delete one to create another.`
      );
      return;
    }
    if (name.trim().length < 3) {
      toast.error("Name must be at least 3 characters.");
      return;
    }
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append("name", name.trim());
      fd.append("type", type);
      fd.append("category", "community");
      if (bio.trim()) fd.append("bio", bio.trim());
      fd.append(
        "features",
        JSON.stringify({
          website: featWebsite,
          groupChat: featGroupChat,
          subscription: featSubscription,
        })
      );
      if (featSubscription && subscriptionPrice.trim()) {
        fd.append("subscriptionPrice", subscriptionPrice.trim());
      }
      if (profileFile) fd.append("profileImage", profileFile);
      if (bannerFile) fd.append("bannerImage", bannerFile);

      const page = await connectCreatePage(fd);
      toast.success("Community created.");
      router.replace(`/connect/page/${page._id}`);
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg space-y-6 pb-24 lg:pb-10">
      <Link href="/connect" className="text-sm font-medium text-primary hover:underline">
        ← Back to Connect
      </Link>
      <Card>
        <CardHeader>
          <CardTitle>Create community</CardTitle>
          <CardDescription>
            Up to {maxCommunities} communities per account. Deleting a community (by you or admin) frees a slot.
            {!canCreate ? (
              <span className="mt-2 block text-destructive">
                Limit reached ({ownedCount}/{maxCommunities}). Delete one to create another.
              </span>
            ) : null}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-4">
            <div>
              <label className="mb-1 block text-sm font-medium">Name</label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Community name"
                maxLength={50}
                required
                disabled={!canCreate}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">Visibility</label>
              <select
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={type}
                onChange={(e) => setType(e.target.value as "public" | "private")}
                disabled={!canCreate}
              >
                <option value="public">Public</option>
                <option value="private">Private</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">Bio</label>
              <textarea
                className="min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Optional"
                maxLength={300}
                disabled={!canCreate}
              />
            </div>
            <div className="space-y-2 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={featWebsite}
                  onChange={(e) => setFeatWebsite(e.target.checked)}
                  disabled={!canCreate}
                />
                Website
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={featGroupChat}
                  onChange={(e) => setFeatGroupChat(e.target.checked)}
                  disabled={!canCreate}
                />
                Group chat
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={featSubscription}
                  onChange={(e) => setFeatSubscription(e.target.checked)}
                  disabled={!canCreate}
                />
                Buy / subscription
              </label>
            </div>
            {featSubscription ? (
              <div>
                <label className="mb-1 block text-sm font-medium">Price</label>
                <Input
                  value={subscriptionPrice}
                  onChange={(e) => setSubscriptionPrice(e.target.value)}
                  placeholder="e.g. 99"
                  disabled={!canCreate}
                />
              </div>
            ) : null}
            <div>
              <label className="mb-1 block text-sm font-medium">Profile image</label>
              <Input
                type="file"
                accept="image/*"
                onChange={(e) => setProfileFile(e.target.files?.[0] ?? null)}
                disabled={!canCreate}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">Banner image</label>
              <Input
                type="file"
                accept="image/*"
                onChange={(e) => setBannerFile(e.target.files?.[0] ?? null)}
                disabled={!canCreate}
              />
            </div>
            <Button type="submit" className="w-full" disabled={submitting || !canCreate || limitQuery.isLoading}>
              {submitting ? "Creating…" : "Create community"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
