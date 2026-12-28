import type { Metadata } from "next";
import { API_V1_ABS } from "../../../../lib/constants";
import { fetchWithAuth } from "../../../../lib/server-fetch";
import { Card } from "../../../../components/ui/card";
import { ProfileJourneyAccess } from "../../../../components/profile/profile-journey-access";
import { ProfileHeaderCard } from "../../../../components/profile/profile-header-card";
import { RotatingGlobe } from "../../../../components/profile/rotating-globe";
import { ProfileContentTabs, type ProfileTab } from "../../../../components/profile/profile-content-tabs";
import type { User } from "../../../../types/user";
import { breadcrumbJsonLd, createMetadata, seoUrl, serializeJsonLd } from "../../../../lib/seo";

async function getProfile(id: string) {
  const res = await fetchWithAuth(`${API_V1_ABS}/profile/${id}`);
  if (!res.ok) return null;
  return (await res.json()) as { profile: User };
}

export async function generateMetadata({ params }: { params: { id: string } }): Promise<Metadata> {
  const profileRes = await getProfile(params.id);
  const u = profileRes?.profile;
  const name = u?.fullName || u?.username || "Traveler";
  const title = u ? `${name} · Travel profile` : "Profile not found";
  const bio = u?.bio?.replace(/\s+/g, " ").trim() || "";
  const description = u
    ? bio.length >= 120
      ? bio
      : bio
        ? `${bio}${/[.!?…]$/.test(bio) ? "" : "."} Explore travel stories, photos, and destinations shared by ${name} on Taatom.`
        : `Explore travel stories, photos, and destinations shared by ${name} on Taatom. Follow ${name} to discover more trips and travel inspiration.`
    : "This traveler profile could not be found on Taatom.";
  const image = u?.profilePic;
  return createMetadata({
    title,
    description,
    image: image ?? null,
    path: `/profile/${params.id}`,
    noIndex: !u || u.profileVisibility === "private" || u.profileVisibility === "followers",
  });
}

function parseTab(raw: string | string[] | undefined): ProfileTab {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value === "shorts" || value === "videos" || value === "saved" ? value : "posts";
}

/**
 * Profile — mirrors mobile app/(tabs)/profile.tsx (own) and app/profile/[id].tsx
 * (other users): header card, rotating globe, Posts/Shorts/Saved tabs.
 */
export default async function ProfilePage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams?: { tab?: string | string[] };
}) {
  const profileRes = await getProfile(params.id);
  if (!profileRes?.profile) {
    return (
      <div className="mx-auto max-w-3xl">
        <Card className="p-10 text-center">
          <p className="text-sm text-muted-foreground">Profile not found.</p>
        </Card>
      </div>
    );
  }

  const u = profileRes.profile;
  const isOwnProfile = !!u.isOwnProfile;
  const canViewPosts = isOwnProfile || u.canViewPosts !== false;
  const canViewLocations = isOwnProfile || u.canViewLocations !== false;

  return (
    <div className="elegant-profile mx-auto w-full max-w-2xl space-y-6 pb-8">
      <ProfileHeaderCard profile={u} isOwnProfile={isOwnProfile} />

      <ProfileJourneyAccess profile={u} />

      {canViewLocations ? (
        <div className="flex justify-center">
          <RotatingGlobe href={`/profile/${params.id}/travel-map`} size={isOwnProfile ? 160 : 140} />
        </div>
      ) : null}

      <ProfileContentTabs
        userId={params.id}
        isOwnProfile={isOwnProfile}
        canViewPosts={canViewPosts}
        followRequestSent={u.followRequestSent}
        initialTab={parseTab(searchParams?.tab)}
      />
      {u.profileVisibility !== "private" && u.profileVisibility !== "followers" ? (
        <>
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: serializeJsonLd({
                "@context": "https://schema.org",
                "@type": "ProfilePage",
                url: seoUrl(`/profile/${params.id}`),
                mainEntity: {
                  "@type": "Person",
                  name: u.fullName || u.username || "Traveler",
                  url: seoUrl(`/profile/${params.id}`),
                  ...(u.username ? { alternateName: `@${u.username}` } : {}),
                  ...(u.bio?.trim() ? { description: u.bio.trim() } : {}),
                },
              }),
            }}
          />
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: serializeJsonLd(
                breadcrumbJsonLd([
                  { name: u.fullName || u.username || "Traveler", path: `/profile/${params.id}` },
                ])
              ),
            }}
          />
        </>
      ) : null}
    </div>
  );
}
