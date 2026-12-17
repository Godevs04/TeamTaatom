import type { User } from "./user";

export type Comment = {
  _id: string;
  text: string;
  createdAt: string;
  user: User;
  /** Instagram-style: null/undefined = top-level; set = reply under that root. */
  parentCommentId?: string | null;
  likesCount?: number;
  isLiked?: boolean;
};

export type LibrarySong = {
  _id?: string;
  title?: string;
  artist?: string;
  duration?: number;
  s3Url?: string;
  cloudinaryUrl?: string;
  thumbnailUrl?: string;
};

export type Song = {
  songId?: string | LibrarySong;
  title?: string;
  artist?: string;
  duration?: number;
  s3Url?: string;
  cloudinaryUrl?: string;
  thumbnailUrl?: string;
  storageKey?: string;
  startTime?: number;
  endTime?: number | null;
  volume?: number;
};

export type Post = {
  _id: string;
  type?: "post" | "short" | "photo" | "long_video";
  caption?: string;
  imageUrl?: string;
  imageUrls?: string[];
  images?: string[]; // backend getPostById returns this
  videoUrl?: string;
  mediaUrl?: string;
  thumbnailUrl?: string;
  youtubeUrl?: string | null;
  youtubeVideoId?: string | null;
  youtubeChannelTitle?: string | null;
  durationSeconds?: number | null;
  source?: "upload" | "youtube" | null;
  /** Upload pipeline state for videos: pending / processing / active / failed / removed */
  status?: string;
  /** False until HLS master playlist exists (raw progressive often fails on Safari/iOS). */
  playbackReady?: boolean;
  storageKey?: string;
  storageKeys?: string[];
  thumbnailAspectRatio?: number | null;
  user: User;

  // social
  isLiked?: boolean;
  isSaved?: boolean;
  likesCount?: number;
  commentsCount?: number;
  viewsCount?: number;
  sharesCount?: number;
  /** Post owner has turned commenting off */
  commentsDisabled?: boolean;

  // location (backend stores in location + detectedPlace; some APIs may flatten to address/latitude/longitude)
  address?: string;
  latitude?: number;
  longitude?: number;
  location?: {
    address?: string;
    coordinates?: { latitude?: number; longitude?: number };
  };
  detectedPlace?: {
    name?: string;
    formattedAddress?: string;
    city?: string;
    stateProvince?: string;
    country?: string;
    countryCode?: string;
    latitude?: number;
    longitude?: number;
  };
  hasExifGps?: boolean;

  // music
  song?: Song;
  songStartTime?: number;
  songEndTime?: number;
  songVolume?: number;

  comments?: Comment[];

  /** Long-video monetization schedule from API (optional). */
  adSchedule?: {
    slots?: Array<{
      atSeconds: number | "end";
      type?: string;
      preferRewarded?: boolean;
    }>;
    /** Present when this viewer already watched within the 8h ad window. */
    adsSuppressedUntil?: string | null;
  };

  createdAt?: string;
  updatedAt?: string;

  /** Set when this media is an active community-event competition entry. */
  communityEventId?: string | null;
  connectPageId?: string | null;
  communityEventTitle?: string | null;
  communityPageName?: string | null;
  isCommunityEventEntry?: boolean;
};

