import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { API_V1_ABS } from "../../../../lib/constants";
import { Card } from "../../../../components/ui/card";
import type { Post } from "../../../../types/post";
import {
  getPostCoverUrl,
  getPostDisplayLocation,
  getPostCoordinates,
  looksLikeVideoUrl,
} from "../../../../lib/post-utils";
import { TripLocationMap } from "../../../../components/maps/trip-location-map";
import { fetchWithAuth } from "../../../../lib/server-fetch";
import { TripComments } from "../../../../components/trip/comments";
import { ExpandableText } from "../../../../components/ui/expandable-text";
import { PostDetailMenu } from "../../../../components/trip/post-detail-menu";
import { PostDetailActionBar } from "../../../../components/trip/post-detail-action-bar";
import { PostDetailMedia } from "../../../../components/trip/post-detail-media";
import { breadcrumbJsonLd, createMetadata, seoUrl, serializeJsonLd, truncateSeoText } from "../../../../lib/seo";
import { MapPin, Music } from "lucide-react";
import { ContentViewPing } from "../../../../components/content-view-ping";

async function fetchPost(id: string): Promise<Post | null> {
  const res = await fetchWithAuth(`${API_V1_ABS}/posts/${id}`);
  if (!res.ok) return null;
  const data = (await res.json()) as { post?: Post };
  return data.post ?? null;
}

function getSeoLocation(post: Post): string {
  const clean = (value?: string | null): string => {
    if (!value) return "";
    let parts = value
      .split(",")
      .map((part) =>
        part
          .replace(/\b[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,3}\b/gi, "")
          .replace(/\b\d{5,6}\b/g, "")
          .replace(/\s+/g, " ")
          .trim()
      )
      .filter((part) => {
        if (!part) return false;
        if (/^(unknown location|event entry|unnamed road)$/i.test(part)) return false;
        // Street numbers, building numbers, and raw coordinates.
        if (/^[\d\s/#.\-]+$/.test(part)) return false;
        if (value.includes(",") && /^\d+[a-z]?(?:[/-]\d+[a-z]?)?\s/i.test(part)) return false;
        return true;
      });
    const seen = new Set<string>();
    parts = parts.filter((part) => {
      const key = part.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (parts.length > 3) parts = parts.slice(-3);
    return parts.join(", ");
  };

  return clean(getPostDisplayLocation(post));
}

export async function generateMetadata({ params }: { params: { id?: string } }): Promise<Metadata> {
  const id = typeof params?.id === "string" ? params.id : "";
  if (!id) return createMetadata({ title: "Trip", path: "/trip", noIndex: true });
  const post = await fetchPost(id);
  if (!post) return createMetadata({ title: "Trip not found", path: `/trip/${id}`, noIndex: true });

  const location = getSeoLocation(post);
  const hasLocation = location.length > 0;
  const caption = post.caption?.replace(/\s+/g, " ").trim() || "";
  const author = post.user?.fullName || post.user?.username || "A traveler";
  const fallbackTitle =
    post.type === "long_video"
      ? "Travel video"
      : post.type === "short"
        ? "Travel short"
        : hasLocation
          ? `Travel story from ${location}`
          : "Travel story";
  const title = caption || fallbackTitle;
  const intro =
    post.type === "long_video" || post.type === "short"
      ? `Watch ${author}'s travel video${hasLocation ? ` from ${location}` : ""} on Taatom.`
      : `Read ${author}'s travel story${hasLocation ? ` from ${location}` : ""} on Taatom.`;
  let description = caption ? `${caption}${/[.!?…]$/.test(caption) ? "" : "."} ${intro}` : intro;
  if (description.length < 120) {
    description += " Discover more travel photos, destinations, and memories shared by travelers around the world.";
  }
  const image = getPostCoverUrl(post);
  const visibility = post.user?.profileVisibility;
  const noIndex = visibility === "private" || visibility === "followers";

  return createMetadata({
    title,
    description,
    image: image || null,
    path: post.type === "long_video" ? `/watch/${id}` : `/trip/${id}`,
    openGraphType: "article",
    ogImageAlt: title,
    publishedTime: post.createdAt,
    modifiedTime: post.updatedAt,
    noIndex,
  });
}

export default async function TripDetailPage({ params }: { params: { id: string } }) {
  const id = typeof params.id === "string" ? params.id : "";
  if (!id) {
    return (
      <div className="mx-auto max-w-3xl">
        <Card className="p-10 text-center">
          <p className="text-sm text-muted-foreground">Invalid trip.</p>
        </Card>
      </div>
    );
  }
  const post = await fetchPost(id);
  if (!post) {
    return (
      <div className="mx-auto max-w-3xl">
        <Card className="p-10 text-center">
          <p className="text-sm text-muted-foreground">Trip not found.</p>
        </Card>
      </div>
    );
  }

  if (post.type === "long_video") {
    redirect(`/watch/${id}`);
  }

  const isShort = post.type === "short";
  const videoUrl = post.videoUrl || post.mediaUrl || "";
  const coverUrl = getPostCoverUrl(post);
  const posterUrl = coverUrl || undefined;
  const user = post.user;
  const imagesArray = post.images ?? post.imageUrls;
  const images: string[] = (imagesArray?.length ? imagesArray : coverUrl ? [coverUrl] : [])
    .filter((src): src is string => typeof src === "string" && src.length > 0 && !looksLikeVideoUrl(src));
  const coords = getPostCoordinates(post);
  const hasCoords = coords !== null;
  const audioUrl = post.song?.s3Url;
  const locationText = getPostDisplayLocation(post);

  return (
    <div className="elegant-trip mx-auto grid w-full max-w-4xl gap-6 pb-16">
      {user?.profileVisibility !== "private" && user?.profileVisibility !== "followers" ? (
        <>
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: serializeJsonLd({
                "@context": "https://schema.org",
                "@type": "SocialMediaPosting",
                headline: truncateSeoText(post.caption?.trim() || (getSeoLocation(post) ? `Travel story from ${getSeoLocation(post)}` : "Travel story"), 110),
                ...(post.caption?.trim() ? { articleBody: post.caption.trim() } : {}),
                url: seoUrl(`/trip/${id}`),
                mainEntityOfPage: seoUrl(`/trip/${id}`),
                ...(post.createdAt ? { datePublished: post.createdAt } : {}),
                ...(post.updatedAt ? { dateModified: post.updatedAt } : {}),
                ...(images.length ? { image: images } : {}),
                ...(user?._id
                  ? {
                      author: {
                        "@type": "Person",
                        name: user.fullName || user.username || "Traveler",
                        url: seoUrl(`/profile/${user._id}`),
                      },
                    }
                  : {}),
                ...(getSeoLocation(post)
                  ? { contentLocation: { "@type": "Place", name: getSeoLocation(post) } }
                  : {}),
              }),
            }}
          />
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: serializeJsonLd(
                breadcrumbJsonLd([
                  ...(user?._id
                    ? [{ name: user.fullName || user.username || "Traveler", path: `/profile/${user._id}` }]
                    : []),
                  { name: truncateSeoText(post.caption?.trim() || "Travel story", 100), path: `/trip/${id}` },
                ])
              ),
            }}
          />
        </>
      ) : null}
      <h1 className="sr-only">
        {post.caption?.trim()
          ? truncateSeoText(post.caption, 100)
          : getSeoLocation(post)
            ? `Travel story from ${getSeoLocation(post)}`
            : "Travel story"}
      </h1>
      {isShort ? <ContentViewPing postId={post._id} delayMs={1000} watchMs={1000} /> : null}
      {/* Top Header Card */}
      <div className="flex flex-col gap-4 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-premium dark:border-zinc-800/80 dark:bg-zinc-900/90 sm:p-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link href={`/profile/${user?._id}`} className="group relative block h-12 w-12 shrink-0 overflow-hidden rounded-full bg-slate-100 ring-1 ring-slate-200/80 dark:bg-zinc-800 dark:ring-zinc-700/80">
              {user?.profilePic ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={user.profilePic}
                  alt={user.fullName || "User"}
                  width={48}
                  height={48}
                  className="h-full w-full object-cover transition group-hover:scale-105"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center font-semibold text-primary">
                  {(user?.fullName || user?.username || "T").charAt(0).toUpperCase()}
                </div>
              )}
            </Link>
            <div className="min-w-0">
              <Link href={`/profile/${user?._id}`} className="truncate block font-semibold text-slate-900 hover:underline dark:text-zinc-50">
                {user?.fullName || user?.username || "Traveler"}
              </Link>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
                <span>@{user?.username || "user"}</span>
                {locationText && locationText !== "Unknown location" && (
                  <>
                    <span>·</span>
                    <span className="inline-flex items-center gap-0.5 truncate text-primary font-medium">
                      <MapPin className="h-3 w-3" />
                      {locationText}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <PostDetailMenu post={post} />
        </div>

        <PostDetailMedia
          images={images}
          caption={post.caption}
          isShort={isShort}
          videoUrl={videoUrl}
          posterUrl={posterUrl}
          isLongVideo={false}
          postId={post._id}
          playbackReady={post.playbackReady}
          storageKey={post.storageKey}
        />

        <PostDetailActionBar post={post} />

        {post.caption ? (
          <ExpandableText
            text={post.caption}
            maxLines={4}
            charLimit={220}
            className="text-base text-slate-800 dark:text-zinc-200"
            linkClassName="text-primary font-medium"
          />
        ) : null}
      </div>

      {/* Audio / Location Details */}
      {(audioUrl || hasCoords) && (
        <div className="grid gap-4 md:grid-cols-2">
          {audioUrl ? (
            <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-premium dark:border-zinc-800/80 dark:bg-zinc-900/90">
              <div className="flex items-center gap-2 text-primary font-medium text-sm">
                <Music className="h-4 w-4" />
                Attached Soundtrack
              </div>
              <h2 className="mt-1 font-semibold text-slate-900 dark:text-zinc-50">
                {post.song?.title || "Track"}
              </h2>
              {post.song?.artist && (
                <p className="text-xs text-slate-500 dark:text-zinc-400">{post.song.artist}</p>
              )}
              <audio className="mt-4 w-full" controls preload="none" src={audioUrl} />
            </div>
          ) : null}

          {coords ? (
            <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-premium dark:border-zinc-800/80 dark:bg-zinc-900/90">
              <div className="flex items-center gap-2 text-primary font-medium text-sm">
                <MapPin className="h-4 w-4" />
                Location
              </div>
              <h2 className="mt-1 font-semibold text-slate-900 dark:text-zinc-50 truncate">
                {locationText}
              </h2>
              <div className="mt-4 overflow-hidden rounded-2xl border border-slate-100 dark:border-zinc-800">
                <TripLocationMap
                  latitude={coords.lat}
                  longitude={coords.lng}
                  label={locationText}
                />
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* Comments Section */}
      <section id="comments" className="space-y-4">
        <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-premium dark:border-zinc-800/80 dark:bg-zinc-900/90 sm:p-6">
          <h2 className="mb-4 text-lg font-semibold text-slate-900 dark:text-zinc-50">
            Comments
          </h2>
          <TripComments postId={id} />
        </div>
      </section>
    </div>
  );
}
