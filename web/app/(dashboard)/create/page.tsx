"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import posthog from "posthog-js";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "../../../components/ui/card";
import {
  createPost,
  createShort,
  searchPlaceUser,
  type SearchPlaceResult,
  type TaatomSong,
} from "../../../lib/api";
import { getFriendlyErrorMessage } from "../../../lib/auth-errors";
import { useAuth } from "../../../context/auth-context";
import { motion } from "framer-motion";
import {
  ImagePlus,
  MapPin,
  MapPinned,
  X,
  Video,
  Film,
  Search,
  ChevronDown,
  Check,
  Crop,
  Upload,
  Sparkles,
  GripVertical,
  Music,
  Sun,
  Mountain,
  Building2,
  Leaf,
  Star,
  Library,
  CircleMinus,
  Car,
  Footprints,
  Ship,
  Plane,
  TrainFront,
  Loader2,
  Ban,
  type LucideIcon,
} from "lucide-react";
import {
  getCompetitionEntryEligibility,
  type AllowedEntryMedia,
} from "../../../lib/community-api";
import { ImageCropModal } from "../../../components/create/image-crop-modal";
import { useMentionAutocomplete } from "../../../hooks/useMentionAutocomplete";
import { MentionSuggestions, mentionOptionId } from "../../../components/mention-suggestions";
import { SongPickerModal } from "../../../components/create/song-picker-modal";
import { LocationPreviewMap } from "../../../components/maps/location-preview-map";

const CAPTION_MAX = 500;
const PLACE_NAME_MAX = 100;
const MAX_IMAGES = 10;
const CREATE_DRAFT_STORAGE_KEY = "taatom:web:create-draft:v1";

const easeOut = [0.22, 1, 0.36, 1] as const;
const springSoft = { type: "spring" as const, stiffness: 320, damping: 34, mass: 0.85 };

const createHeroVariants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.08, delayChildren: 0.03 } },
};
const createHeroItem = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: { duration: 0.48, ease: easeOut } },
};

type CropSession =
  | { kind: "post"; index: number; src: string; baseName: string }
  | { kind: "thumb"; src: string; baseName: string };

type CreateDraft = {
  mode: CreateMode;
  caption: string;
  placeName: string;
  spotType: string;
  travelInfo: string;
  detectPlaceQuery: string;
  copyrightAccepted: boolean;
};

type ExifHint = { lat: number; lng: number; fileName: string };

// Must match backend Post model enum: Beach, Mountain, City, Natural spots, Religious, Cultural, General
const SPOT_TYPE_OPTIONS: { value: string; label: string; icon: LucideIcon; hint?: string }[] = [
  { value: "", label: "None", icon: CircleMinus, hint: "Skip this field" },
  { value: "Beach", label: "Beach", icon: Sun },
  { value: "Mountain", label: "Mountain", icon: Mountain },
  { value: "City", label: "City", icon: Building2 },
  { value: "Natural spots", label: "Natural Spots", icon: Leaf },
  { value: "Religious", label: "Religious", icon: Star },
  { value: "Cultural", label: "Cultural", icon: Library },
  { value: "General", label: "General", icon: MapPin },
];

// Must match backend Post model enum: Drivable, Hiking, Water Transport, Flight, Train
const TRAVEL_INFO_OPTIONS: { value: string; label: string; icon: LucideIcon; hint?: string }[] = [
  { value: "", label: "None", icon: CircleMinus, hint: "Skip this field" },
  { value: "Drivable", label: "Drivable", icon: Car },
  { value: "Hiking", label: "Hiking", icon: Footprints },
  { value: "Water Transport", label: "Water Transport", icon: Ship },
  { value: "Flight", label: "Flight", icon: Plane },
  { value: "Train", label: "Train", icon: TrainFront },
];

type CreateMode = "post" | "short";

type PhotoSlot = { id: string; file: File };

function appendDetectedPlace(fd: FormData, place: SearchPlaceResult) {
  fd.append("detectedPlaceName", place.name || "");
  fd.append("detectedPlaceCountry", place.country || "");
  fd.append("detectedPlaceCountryCode", place.countryCode || "");
  fd.append("detectedPlaceCity", place.city || "");
  fd.append("detectedPlaceStateProvince", place.stateProvince || "");
  fd.append("detectedPlaceLatitude", String(place.lat));
  fd.append("detectedPlaceLongitude", String(place.lng));
  fd.append("detectedPlacePlaceId", place.placeId || "");
  fd.append("detectedPlaceFormattedAddress", place.formattedAddress || "");
}

export default function CreateTripPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const eventId = (searchParams.get("eventId") || "").trim();
  const entryKind = (searchParams.get("entryKind") || "").trim();
  const eventEntryMediaKind = entryKind === "other" ? "other" : undefined;
  const eventScoped = !!eventId;
  const { user, isLoading: authLoading } = useAuth();
  const [mode, setMode] = React.useState<CreateMode>("post");
  const [caption, setCaption] = React.useState("");
  const mentions = useMentionAutocomplete<HTMLTextAreaElement>();
  const [placeName, setPlaceName] = React.useState("");
  const [photoSlots, setPhotoSlots] = React.useState<PhotoSlot[]>([]);
  /** Order matches carousel / FormData upload (W-01). */
  const files = React.useMemo(() => photoSlots.map((s) => s.file), [photoSlots]);
  const [videoFile, setVideoFile] = React.useState<File | null>(null);
  const [thumbnailFile, setThumbnailFile] = React.useState<File | null>(null);
  const [copyrightAccepted, setCopyrightAccepted] = React.useState(false);
  const [songPickerOpen, setSongPickerOpen] = React.useState(false);
  const [librarySong, setLibrarySong] = React.useState<TaatomSong | null>(null);
  const [songStartSec, setSongStartSec] = React.useState("0");
  const [songEndSec, setSongEndSec] = React.useState("");
  const [progress, setProgress] = React.useState<number | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);
  const [spotType, setSpotType] = React.useState("");
  const [travelInfo, setTravelInfo] = React.useState("");
  const [detectedPlace, setDetectedPlace] = React.useState<SearchPlaceResult | null>(null);
  const [showDetectPlaceModal, setShowDetectPlaceModal] = React.useState(false);
  const [detectPlaceQuery, setDetectPlaceQuery] = React.useState("");
  const [isSearchingPlace, setIsSearchingPlace] = React.useState(false);
  const [searchResult, setSearchResult] = React.useState<SearchPlaceResult | null>(null);
  const [showSpotTypeDropdown, setShowSpotTypeDropdown] = React.useState(false);
  const [showTravelInfoDropdown, setShowTravelInfoDropdown] = React.useState(false);
  const [previewUrls, setPreviewUrls] = React.useState<string[]>([]);
  const objectUrlsRef = React.useRef<string[]>([]);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const videoInputRef = React.useRef<HTMLInputElement>(null);
  const thumbInputRef = React.useRef<HTMLInputElement>(null);
  const thumbCropObjectUrlRef = React.useRef<string | null>(null);
  const [cropSession, setCropSession] = React.useState<CropSession | null>(null);
  const [isDragOver, setIsDragOver] = React.useState(false);
  const [thumbPreviewUrl, setThumbPreviewUrl] = React.useState<string | null>(null);
  const [dragPhotoIndex, setDragPhotoIndex] = React.useState<number | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = React.useState<number | null>(null);
  const draftHydratedRef = React.useRef(false);
  const [exifHint, setExifHint] = React.useState<ExifHint | null>(null);
  const [isReadingExif, setIsReadingExif] = React.useState(false);
  /** Event entry pre-check: null = checking / not event-scoped, string = blocked reason. */
  const [entryBlockedReason, setEntryBlockedReason] = React.useState<string | null>(null);
  const [entryChecking, setEntryChecking] = React.useState(false);

  const eventEntryKind: AllowedEntryMedia =
    eventEntryMediaKind ?? (mode === "short" ? "short" : "post");
  React.useEffect(() => {
    if (!eventId) return;
    let cancelled = false;
    setEntryChecking(true);
    getCompetitionEntryEligibility(eventId, eventEntryKind)
      .then((res) => {
        if (cancelled) return;
        setEntryBlockedReason(
          res.ok ? null : res.reason || "You can’t upload another entry for this event."
        );
      })
      .catch(() => {
        if (!cancelled) setEntryBlockedReason(null);
      })
      .finally(() => {
        if (!cancelled) setEntryChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [eventId, eventEntryKind]);

  React.useEffect(() => {
    if (mode !== "short") {
      setLibrarySong(null);
      setSongStartSec("0");
      setSongEndSec("");
      setSongPickerOpen(false);
    }
  }, [mode]);

  // Create and revoke object URLs for file previews to avoid memory leaks
  React.useEffect(() => {
    objectUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    objectUrlsRef.current = [];
    if (files.length === 0) {
      setPreviewUrls([]);
      return;
    }
    const urls = files.map((f) => URL.createObjectURL(f));
    objectUrlsRef.current = urls;
    setPreviewUrls(urls);
    return () => {
      objectUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      objectUrlsRef.current = [];
    };
  }, [files]);

  React.useEffect(() => {
    if (!thumbnailFile) {
      setThumbPreviewUrl(null);
      return;
    }
    const u = URL.createObjectURL(thumbnailFile);
    setThumbPreviewUrl(u);
    return () => {
      URL.revokeObjectURL(u);
    };
  }, [thumbnailFile]);

  // W-17: detect GPS from the first JPEG and offer "Use photo location".
  React.useEffect(() => {
    if (mode !== "post" || files.length === 0) {
      setExifHint(null);
      setIsReadingExif(false);
      return;
    }

    const first = files[0];
    const isJpeg = /image\/jpe?g/i.test(first.type) || /\.jpe?g$/i.test(first.name);
    if (!isJpeg) {
      setExifHint(null);
      setIsReadingExif(false);
      return;
    }

    let cancelled = false;
    setIsReadingExif(true);
    (async () => {
      try {
        const exifr = await import("exifr");
        const gps = (await exifr.gps(first)) as
          | { latitude?: number; longitude?: number; lat?: number; lng?: number; lon?: number }
          | undefined;
        if (cancelled) return;
        const lat = Number(gps?.latitude ?? gps?.lat);
        const lng = Number(gps?.longitude ?? gps?.lng ?? gps?.lon);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          setExifHint({ lat, lng, fileName: first.name });
        } else {
          setExifHint(null);
        }
      } catch {
        if (!cancelled) setExifHint(null);
      } finally {
        if (!cancelled) setIsReadingExif(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [files, mode]);

  React.useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace("/auth/login?next=/create");
      return;
    }
  }, [user, authLoading, router]);

  // W-16: restore text-based draft fields on mount. Media files are intentionally not persisted.
  React.useEffect(() => {
    if (draftHydratedRef.current) return;
    draftHydratedRef.current = true;
    try {
      const raw = localStorage.getItem(CREATE_DRAFT_STORAGE_KEY);
      if (!raw) return;
      const draft = JSON.parse(raw) as Partial<CreateDraft>;
      if (draft.mode === "post" || draft.mode === "short") setMode(draft.mode);
      if (typeof draft.caption === "string") setCaption(draft.caption.slice(0, CAPTION_MAX));
      if (typeof draft.placeName === "string") setPlaceName(draft.placeName.slice(0, PLACE_NAME_MAX));
      if (typeof draft.spotType === "string") setSpotType(draft.spotType);
      if (typeof draft.travelInfo === "string") setTravelInfo(draft.travelInfo);
      if (typeof draft.detectPlaceQuery === "string") setDetectPlaceQuery(draft.detectPlaceQuery);
      if (typeof draft.copyrightAccepted === "boolean") setCopyrightAccepted(draft.copyrightAccepted);
    } catch {
      // Ignore corrupted local draft and continue.
    } finally {
      // ?mode=short|post (e.g. Photo / Video buttons on an active journey) wins over the draft.
      const requestedMode = new URLSearchParams(window.location.search).get("mode");
      if (requestedMode === "post" || requestedMode === "short") setMode(requestedMode);
      // Event entry uploads stay locked to the requested mode.
      const eventMode = new URLSearchParams(window.location.search).get("eventId");
      if (eventMode && (requestedMode === "post" || requestedMode === "short")) {
        setMode(requestedMode);
      }
    }
  }, []);

  React.useEffect(() => {
    const draft: CreateDraft = {
      mode,
      caption,
      placeName,
      spotType,
      travelInfo,
      detectPlaceQuery,
      copyrightAccepted,
    };
    try {
      localStorage.setItem(CREATE_DRAFT_STORAGE_KEY, JSON.stringify(draft));
    } catch {
      // Ignore storage errors (private mode / quota).
    }
  }, [mode, caption, placeName, spotType, travelInfo, detectPlaceQuery, copyrightAccepted]);

  const captionError =
    caption.length > CAPTION_MAX ? `Caption must be less than ${CAPTION_MAX} characters` : null;
  const placeNameError =
    placeName.length > PLACE_NAME_MAX ? `Place name must be less than ${PLACE_NAME_MAX} characters` : null;
  const canSubmitPost =
    files.length > 0 &&
    files.length <= MAX_IMAGES &&
    !captionError &&
    !placeNameError &&
    !submitting;
  const usingLibrarySong = !!librarySong;
  const canSubmitShort =
    !!videoFile &&
    !captionError &&
    !placeNameError &&
    (usingLibrarySong || copyrightAccepted) &&
    !submitting;

  const onSubmitPost = async () => {
    if (submittingRef.current) return;
    if (!user) {
      toast.error("You must be signed in to post.");
      return;
    }
    if (files.length === 0) {
      toast.error("Please select at least one image first.");
      return;
    }
    if (files.length > MAX_IMAGES) {
      toast.error("Maximum 10 images are allowed");
      return;
    }
    if (captionError || placeNameError) {
      toast.error("Please fix the errors above");
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setProgress(0);
    try {
      const fd = new FormData();
      fd.append("caption", caption);
      const usingExifGps = detectedPlace?.placeId === "exif";
      const address = placeName.trim() || (detectedPlace?.formattedAddress ?? "");
      if (address) fd.append("address", address);
      if (detectedPlace) {
        appendDetectedPlace(fd, detectedPlace);
        fd.append("latitude", String(detectedPlace.lat));
        fd.append("longitude", String(detectedPlace.lng));
      }
      if (spotType) fd.append("spotType", spotType);
      if (travelInfo) fd.append("travelInfo", travelInfo);
      fd.append("source", usingExifGps ? "exif_only" : "manual_only");
      fd.append("fromCamera", "false");
      fd.append("hasExifGps", usingExifGps ? "true" : "false");
      files.forEach((f) => fd.append("images", f));
      if (eventId) fd.append("eventId", eventId);
      if (eventEntryMediaKind) fd.append("entryMediaKind", eventEntryMediaKind);

      const res = await createPost(fd, setProgress);
      const entered = !!res?.eventEntry || eventScoped;
      posthog.capture("post_created", {
        post_id: res?.post?._id,
        image_count: files.length,
        has_location: !!detectedPlace,
        is_event_entry: entered,
      });
      toast.success(
        entered
          ? "Entered — your post is now your event entry. Likes start fresh."
          : res?.message || "Your post has been shared."
      );
      localStorage.removeItem(CREATE_DRAFT_STORAGE_KEY);
      const id = res?.post?._id;
      if (entered) {
        router.back();
      } else {
        router.replace(id ? `/trip/${id}` : "/feed");
      }
    } catch (e: unknown) {
      toast.error(getFriendlyErrorMessage(e));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
      setTimeout(() => setProgress(null), 800);
    }
  };

  const onSubmitShort = async () => {
    if (submittingRef.current) return;
    if (!user) {
      toast.error("You must be signed in to post.");
      return;
    }
    if (!videoFile) {
      toast.error("Please select a video first.");
      return;
    }
    if (!usingLibrarySong && !copyrightAccepted) {
      toast.error("Please accept the copyright to use audio in your short.");
      return;
    }
    if (captionError || placeNameError) {
      toast.error("Please fix the errors above");
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setProgress(0);
    try {
      const fd = new FormData();
      fd.append("video", videoFile);
      if (thumbnailFile) fd.append("image", thumbnailFile);
      fd.append("caption", caption);
      if (usingLibrarySong && librarySong) {
        fd.append("audioSource", "taatom_library");
        fd.append("songId", librarySong._id);
        fd.append("songStartTime", String(parseFloat(songStartSec) || 0));
        const endParsed = parseFloat(songEndSec);
        if (!Number.isNaN(endParsed) && endParsed > (parseFloat(songStartSec) || 0)) {
          fd.append("songEndTime", String(endParsed));
        }
        fd.append("songVolume", "1");
        fd.append("copyrightAccepted", "true");
        fd.append("copyrightAcceptedAt", new Date().toISOString());
      } else {
        fd.append("audioSource", "user_original");
        fd.append("copyrightAccepted", "true");
        fd.append("copyrightAcceptedAt", new Date().toISOString());
      }
      const usingExifGps = detectedPlace?.placeId === "exif";
      const address = placeName.trim() || (detectedPlace?.formattedAddress ?? "");
      if (address) fd.append("address", address);
      if (detectedPlace) {
        appendDetectedPlace(fd, detectedPlace);
        fd.append("latitude", String(detectedPlace.lat));
        fd.append("longitude", String(detectedPlace.lng));
      }
      if (spotType) fd.append("spotType", spotType);
      if (travelInfo) fd.append("travelInfo", travelInfo);
      fd.append("source", usingExifGps ? "exif_only" : "manual_only");
      fd.append("fromCamera", "false");
      fd.append("hasExifGps", usingExifGps ? "true" : "false");
      if (eventId) fd.append("eventId", eventId);

      const res = await createShort(fd, setProgress);
      const entered = !!res?.eventEntry || eventScoped;
      posthog.capture("short_created", {
        short_id: res?.short?._id,
        has_location: !!detectedPlace,
        uses_library_song: usingLibrarySong,
        is_event_entry: entered,
      });
      toast.success(
        entered
          ? "Entered — your short is now your event entry. Views start fresh."
          : res?.message || "Your short has been uploaded."
      );
      localStorage.removeItem(CREATE_DRAFT_STORAGE_KEY);
      const id = res?.short?._id;
      if (entered) {
        router.back();
      } else {
        router.replace(id ? `/trip/${id}` : "/shorts");
      }
    } catch (e: unknown) {
      toast.error(getFriendlyErrorMessage(e));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
      setTimeout(() => setProgress(null), 800);
    }
  };

  const addFiles = (newFiles: FileList | null) => {
    if (!newFiles?.length) return;
    const list = Array.from(newFiles).filter((f) => f.type.startsWith("image/"));
    setPhotoSlots((prev) =>
      [...prev, ...list.map((file) => ({ id: crypto.randomUUID(), file }))].slice(0, MAX_IMAGES)
    );
  };

  const removeFile = (index: number) => {
    setPhotoSlots((prev) => prev.filter((_, i) => i !== index));
  };

  const reorderPhotos = (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) return;
    setPhotoSlots((prev) => {
      if (fromIndex >= prev.length || toIndex >= prev.length) return prev;
      const next = [...prev];
      const [removed] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, removed);
      return next;
    });
  };

  const openPostCrop = (index: number) => {
    const f = files[index];
    const src = previewUrls[index];
    if (!f || !src) return;
    setCropSession({ kind: "post", index, src, baseName: f.name });
  };

  const openThumbCrop = () => {
    if (!thumbnailFile) {
      toast.error("Choose a thumbnail image first.");
      return;
    }
    if (thumbCropObjectUrlRef.current) {
      URL.revokeObjectURL(thumbCropObjectUrlRef.current);
      thumbCropObjectUrlRef.current = null;
    }
    const url = URL.createObjectURL(thumbnailFile);
    thumbCropObjectUrlRef.current = url;
    setCropSession({ kind: "thumb", src: url, baseName: thumbnailFile.name });
  };

  const closeCropModal = () => {
    if (cropSession?.kind === "thumb" && thumbCropObjectUrlRef.current) {
      URL.revokeObjectURL(thumbCropObjectUrlRef.current);
      thumbCropObjectUrlRef.current = null;
    }
    setCropSession(null);
  };

  const onCroppedFile = (file: File) => {
    if (!cropSession) return;
    if (cropSession.kind === "post") {
      const i = cropSession.index;
      setPhotoSlots((prev) => prev.map((slot, idx) => (idx === i ? { ...slot, file } : slot)));
      toast.success("Photo cropped");
    } else {
      setThumbnailFile(file);
      toast.success("Thumbnail cropped");
    }
  };

  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (mode !== "post") return;
    setIsDragOver(true);
  };

  const onDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    if (mode !== "post") return;
    addFiles(e.dataTransfer.files);
  };

  const handleUseExifLocation = () => {
    if (!exifHint) return;
    const pretty = `GPS ${exifHint.lat.toFixed(5)}, ${exifHint.lng.toFixed(5)}`;
    setDetectedPlace({
      lat: exifHint.lat,
      lng: exifHint.lng,
      name: "Photo location",
      formattedAddress: pretty,
      city: "",
      country: "",
      countryCode: "",
      stateProvince: "",
      placeId: "exif",
    });
    setPlaceName(pretty);
    toast.success("Using photo GPS location");
  };

  const handleSearchPlace = React.useCallback(async () => {
    const q = detectPlaceQuery.trim();
    if (!q) return;
    setIsSearchingPlace(true);
    setSearchResult(null);
    try {
      const result = await searchPlaceUser(q);
      setSearchResult(result ?? null);
      if (!result) toast.error("Place not found. Try a different name.");
    } catch (e: unknown) {
      toast.error(getFriendlyErrorMessage(e));
      setSearchResult(null);
    } finally {
      setIsSearchingPlace(false);
    }
  }, [detectPlaceQuery]);

  if (authLoading || !user) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-12 text-center shadow-premium dark:border-zinc-800/80 dark:bg-zinc-900/90">
          <p className="text-slate-600 dark:text-zinc-400">Loading…</p>
        </div>
      </div>
    );
  }

  if (eventScoped && (entryChecking || entryBlockedReason)) {
    return (
      <div className="mx-auto max-w-xl space-y-6 pt-6">
        <div className="rounded-3xl border border-slate-200/80 bg-white p-8 text-center shadow-premium dark:border-zinc-800/80 dark:bg-zinc-900/90">
          {entryChecking ? (
            <div className="flex items-center justify-center gap-2 text-sm text-slate-600 dark:text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin" />
              Checking your entry limit…
            </div>
          ) : (
            <>
              <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-700 dark:text-amber-300">
                <Ban className="h-6 w-6" />
              </div>
              <h1 className="text-lg font-semibold text-slate-900 dark:text-zinc-50">
                Entry limit reached
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-zinc-400">
                {entryBlockedReason}
              </p>
              <Button
                className="mt-6 rounded-xl"
                onClick={() => {
                  if (window.history.length > 1) router.back();
                  else router.replace("/connect");
                }}
              >
                Back to event
              </Button>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="relative mx-auto w-full max-w-4xl space-y-6 sm:space-y-8">
      <div className="pointer-events-none fixed inset-0 -z-10 bg-gradient-to-br from-[#F5F8FA] via-[#F0F7F6] to-[#F8FAFC] dark:from-[#141718] dark:via-[#0F1E22] dark:to-[#121415]" aria-hidden />

      <motion.header
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: easeOut }}
        className="relative z-10"
      >
        <motion.div variants={createHeroVariants} initial="hidden" animate="show" className="space-y-3">
          <motion.p
            variants={createHeroItem}
            className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-500 dark:text-zinc-500"
          >
            <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden />
            New story
          </motion.p>
          <motion.h1
            variants={createHeroItem}
            className="font-display text-[1.85rem] font-semibold leading-tight tracking-[-0.02em] sm:text-[2.125rem] dark:text-zinc-50"
          >
            <span className="bg-gradient-to-br from-slate-900 via-slate-800 to-slate-600 bg-clip-text text-transparent dark:from-zinc-100 dark:via-zinc-200 dark:to-zinc-400">
              {eventScoped ? "Event entry" : "Create"}
            </span>
          </motion.h1>
          <motion.p variants={createHeroItem} className="max-w-xl text-sm leading-[1.65] text-slate-600 dark:text-zinc-400 sm:text-[15px]">
            {eventScoped
              ? "Upload a brand-new post or short for this event. Existing media can’t be reused — likes and views start at zero."
              : "Compose a photo trip with framing and crop, or upload a short. Add a place and details when you&apos;re ready."}
          </motion.p>
        </motion.div>
      </motion.header>

      {/* Mode tabs */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.44, ease: easeOut, delay: 0.05 }}
        className="relative z-10 inline-flex flex-wrap gap-1 rounded-2xl bg-slate-100/85 p-1.5 shadow-inner shadow-slate-200/50 ring-1 ring-slate-200/60 dark:bg-zinc-800/90 dark:shadow-black/40 dark:ring-zinc-700/80"
      >
        <button
          type="button"
          onClick={() => !eventScoped && setMode("post")}
          disabled={eventScoped && mode !== "post"}
          className={`relative flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold transition-colors duration-300 ${
            mode === "post" ? "text-slate-900 dark:text-zinc-50" : "text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200"
          } ${eventScoped && mode !== "post" ? "opacity-40" : ""}`}
        >
          {mode === "post" && (
            <motion.span
              layoutId="create-mode-pill"
              className="absolute inset-0 -z-10 rounded-xl bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.12)] ring-1 ring-slate-200/70 dark:bg-zinc-800 dark:shadow-black/30 dark:ring-zinc-600/80"
              transition={springSoft}
            />
          )}
          <ImagePlus className="h-4 w-4 shrink-0" aria-hidden />
          Photo post
        </button>
        <button
          type="button"
          onClick={() => !eventScoped && setMode("short")}
          disabled={eventScoped && mode !== "short"}
          className={`relative flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold transition-colors duration-300 ${
            mode === "short" ? "text-slate-900 dark:text-zinc-50" : "text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200"
          } ${eventScoped && mode !== "short" ? "opacity-40" : ""}`}
        >
          {mode === "short" && (
            <motion.span
              layoutId="create-mode-pill"
              className="absolute inset-0 -z-10 rounded-xl bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.12)] ring-1 ring-slate-200/70 dark:bg-zinc-800 dark:shadow-black/30 dark:ring-zinc-600/80"
              transition={springSoft}
            />
          )}
          <Film className="h-4 w-4 shrink-0" aria-hidden />
          Short
        </button>
      </motion.div>

      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: easeOut, delay: 0.06 }}
        className="relative z-10 rounded-[1.75rem] border border-white/45 bg-white/35 p-[1px] shadow-[0_8px_32px_rgba(26,54,93,0.06)] backdrop-blur-xl dark:border-white/12 dark:bg-zinc-950/45 dark:shadow-[0_8px_32px_rgba(0,0,0,0.22)] sm:rounded-[1.85rem]"
      >
        <Card className="overflow-visible rounded-[1.7rem] border-0 bg-transparent shadow-none sm:rounded-[1.8rem]">
          <CardHeader className="space-y-1 border-b border-slate-200/20 dark:border-zinc-800/40 px-5 pb-5 pt-6 sm:px-8 sm:pb-6 sm:pt-8">
            <CardTitle className="flex items-center gap-2.5 text-lg font-semibold text-slate-900 dark:text-zinc-50 sm:text-xl">
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary/10 text-primary ring-1 ring-primary/15">
                {mode === "post" ? <ImagePlus className="h-5 w-5" aria-hidden /> : <Video className="h-5 w-5" aria-hidden />}
              </span>
              {mode === "post" ? "Trip details" : "Short video"}
            </CardTitle>
            <CardDescription className="text-[15px] leading-relaxed text-slate-600 dark:text-zinc-400">
              {mode === "post"
                ? "At least one photo is required. Caption and location are optional."
                : "One video is required. Caption and location are optional. You must have rights to any audio."}
            </CardDescription>
          </CardHeader>
        <CardContent className="space-y-0 overflow-visible px-5 pb-6 sm:px-8 sm:pb-8">
          {mode === "post" ? (
            <section className="space-y-4 border-b border-slate-200/20 dark:border-zinc-800/40 pb-8">
              <div className="grid gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <ImagePlus className="h-4 w-4 text-primary shrink-0" aria-hidden />
                  <span className="text-sm font-semibold text-slate-900 dark:text-zinc-50">Photos</span>
                  <span className="rounded-full bg-slate-100/90 px-2.5 py-1 text-xs font-medium text-slate-600 ring-1 ring-slate-200/60 dark:bg-zinc-800/80 dark:text-zinc-300 dark:ring-zinc-700/70">
                    Up to {MAX_IMAGES} · drag to reorder · crop optional
                  </span>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => addFiles(e.target.files)}
                />
                <motion.div
                  onDragOver={onDragOver}
                  onDragLeave={onDragLeave}
                  onDrop={onDrop}
                  animate={{ scale: isDragOver ? 1.01 : 1 }}
                  transition={springSoft}
                  className={`rounded-2xl border-2 border-dashed transition-colors duration-300 ${
                    isDragOver
                      ? "border-primary/60 bg-primary/[0.05] ring-2 ring-primary/15"
                      : "border-slate-200/80 bg-white/40 hover:border-slate-300/90 dark:border-zinc-700 dark:bg-zinc-900/30 dark:hover:border-zinc-600"
                  } p-5 sm:p-6`}
                >
                  <div className="flex flex-col items-center justify-center gap-3 text-center sm:gap-4">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white shadow-sm ring-1 ring-slate-200 dark:bg-zinc-800 dark:ring-zinc-700 sm:h-14 sm:w-14">
                      <Upload className="h-6 w-6 text-primary sm:h-7 sm:w-7" aria-hidden />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-800 dark:text-zinc-100">Drop images here</p>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400 sm:text-[13px]">or browse — JPG, PNG, WebP</p>
                    </div>
                    {files.length < MAX_IMAGES && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => fileInputRef.current?.click()}
                        className="gap-2 rounded-full border-slate-200/40 bg-white/50 backdrop-blur-sm shadow-sm transition-shadow hover:shadow-md dark:border-zinc-700/40 dark:bg-zinc-800/30"
                      >
                        <ImagePlus className="h-4 w-4" aria-hidden />
                        {files.length === 0 ? "Choose photos" : "Add more"}
                      </Button>
                    )}
                  </div>
                </motion.div>
                {isReadingExif && (
                  <p className="text-xs text-slate-500">Reading GPS metadata from first photo…</p>
                )}
                {!isReadingExif && exifHint && (
                  <div className="rounded-xl border border-primary/30 bg-primary/[0.06] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium text-slate-800">
                        GPS found in <span className="font-semibold">{exifHint.fileName}</span>
                      </p>
                      <Button type="button" variant="outline" size="sm" onClick={handleUseExifLocation} className="rounded-xl gap-1.5">
                        <MapPinned className="h-4 w-4" />
                        Use photo location
                      </Button>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {exifHint.lat.toFixed(5)}, {exifHint.lng.toFixed(5)}
                    </p>
                  </div>
                )}
                {files.length > 0 && (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {photoSlots.map((slot, i) => (
                      <motion.div
                        key={slot.id}
                        layout
                        initial={{ opacity: 0, scale: 0.96 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ duration: 0.25, ease: easeOut }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = "move";
                          setDropTargetIndex(i);
                        }}
                        onDragLeave={() => {
                          setDropTargetIndex((t) => (t === i ? null : t));
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const raw = e.dataTransfer.getData("text/plain");
                          const from = dragPhotoIndex ?? parseInt(raw, 10);
                          setDragPhotoIndex(null);
                          setDropTargetIndex(null);
                          if (!Number.isFinite(from)) return;
                          reorderPhotos(from, i);
                        }}
                        className={`group relative overflow-hidden rounded-2xl border bg-slate-100 shadow-sm ring-1 ring-black/[0.03] ${
                          dropTargetIndex === i ? "border-primary ring-2 ring-primary/30" : "border-slate-200/80"
                        }`}
                      >
                        <div
                          className="absolute left-2 top-2 z-20 flex cursor-grab touch-none items-center justify-center rounded-lg bg-black/55 p-1.5 text-white shadow-md backdrop-blur-sm active:cursor-grabbing"
                          draggable
                          title="Drag to reorder"
                          aria-label={`Reorder image ${i + 1}`}
                          onDragStart={(e) => {
                            e.stopPropagation();
                            setDragPhotoIndex(i);
                            e.dataTransfer.setData("text/plain", String(i));
                            e.dataTransfer.effectAllowed = "move";
                          }}
                          onDragEnd={() => {
                            setDragPhotoIndex(null);
                            setDropTargetIndex(null);
                          }}
                        >
                          <GripVertical className="h-4 w-4" aria-hidden />
                        </div>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={previewUrls[i] ?? ""} alt="" className="aspect-square w-full object-cover" />
                        <div className="absolute inset-x-0 bottom-0 flex gap-1.5 bg-gradient-to-t from-black/70 via-black/40 to-transparent p-2 pt-8 opacity-0 transition-opacity group-hover:opacity-100 sm:opacity-100">
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            className="h-8 flex-1 rounded-full text-xs font-semibold shadow-sm"
                            onClick={() => openPostCrop(i)}
                          >
                            <Crop className="mr-1 h-3.5 w-3.5" />
                            Crop
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="secondary"
                            className="h-8 w-8 shrink-0 rounded-full shadow-sm"
                            onClick={() => removeFile(i)}
                            aria-label="Remove photo"
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        </div>
                      </motion.div>
                    ))}
                  </div>
                )}
                {files.length > 0 && (
                  <p className="text-xs leading-relaxed text-slate-500">
                    <span className="font-semibold text-slate-700">{files.length}</span> photo{files.length !== 1 ? "s" : ""}{" "}
                    · Drag the grip to reorder · Crop is optional.
                  </p>
                )}
              </div>
            </section>
          ) : (
            <section className="space-y-5 border-b border-slate-200/20 dark:border-zinc-800/40 pb-8">
              <div className="grid gap-3">
                <label className="text-sm font-semibold text-slate-900">Video (required)</label>
                <input
                  ref={videoInputRef}
                  type="file"
                  accept="video/*"
                  className="hidden"
                  onChange={(e) => setVideoFile(e.target.files?.[0] ?? null)}
                />
                <Button type="button" variant="outline" onClick={() => videoInputRef.current?.click()} className="gap-2 rounded-full border-slate-200/40 bg-white/30 backdrop-blur-sm shadow-sm transition-shadow hover:shadow-md dark:border-zinc-700/40 dark:bg-zinc-800/30">
                  <Video className="h-4 w-4" />
                  {videoFile ? videoFile.name : "Choose video"}
                </Button>
                <input
                  ref={thumbInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => setThumbnailFile(e.target.files?.[0] ?? null)}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => thumbInputRef.current?.click()} className="rounded-full gap-1.5 border-slate-200/40 bg-white/30 backdrop-blur-sm">
                    <ImagePlus className="h-4 w-4" />
                    Thumbnail (optional)
                  </Button>
                  {thumbnailFile && (
                    <>
                      <Button type="button" variant="secondary" size="sm" onClick={openThumbCrop} className="rounded-full gap-1.5">
                        <Crop className="h-4 w-4" />
                        Crop cover
                      </Button>
                      <span className="text-xs text-muted-foreground">{thumbnailFile.name}</span>
                    </>
                  )}
                </div>
                {thumbnailFile && thumbPreviewUrl && (
                  <div className="mt-2 overflow-hidden rounded-2xl border border-slate-200/80 bg-muted">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={thumbPreviewUrl} alt="Thumbnail preview" className="aspect-video max-h-48 w-full object-cover" />
                  </div>
                )}
              </div>
              <div className="space-y-3 rounded-xl border border-slate-200/70 bg-slate-50/60 p-4 ring-1 ring-slate-100/80 dark:border-zinc-700 dark:bg-zinc-900/40">
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" size="sm" className="gap-2 rounded-full border-slate-200/40 bg-white/30 backdrop-blur-sm" onClick={() => setSongPickerOpen(true)}>
                    <Music className="h-4 w-4" />
                    {librarySong ? "Change Taatom song" : "Use Taatom music"}
                  </Button>
                  {librarySong && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-destructive"
                      onClick={() => {
                        setLibrarySong(null);
                        setSongStartSec("0");
                        setSongEndSec("");
                      }}
                    >
                      Clear song
                    </Button>
                  )}
                </div>
                {librarySong && (
                  <div className="space-y-2 text-sm">
                    <p className="font-medium text-slate-900 dark:text-zinc-100">
                      {librarySong.title}
                      {librarySong.artist ? ` · ${librarySong.artist}` : ""}
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-xs font-semibold text-slate-600 dark:text-zinc-400">Start (sec)</label>
                        <Input
                          inputMode="decimal"
                          value={songStartSec}
                          onChange={(e) => setSongStartSec(e.target.value)}
                          className="mt-1"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-slate-600 dark:text-zinc-400">
                          End (sec, optional)
                        </label>
                        <Input
                          inputMode="decimal"
                          placeholder={typeof librarySong.duration === "number" ? String(librarySong.duration) : ""}
                          value={songEndSec}
                          onChange={(e) => setSongEndSec(e.target.value)}
                          className="mt-1"
                        />
                      </div>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-zinc-400">
                      Taatom library tracks include licensing handled by the platform.
                    </p>
                  </div>
                )}
              </div>

              {!librarySong && (
                <div className="flex items-start gap-3 rounded-xl border border-slate-200/70 bg-slate-50/60 p-4 ring-1 ring-slate-100/80 transition-colors hover:bg-slate-50/90 dark:border-zinc-700 dark:bg-zinc-900/40">
                  <input
                    type="checkbox"
                    id="copyright"
                    checked={copyrightAccepted}
                    onChange={(e) => setCopyrightAccepted(e.target.checked)}
                    className="mt-1 h-4 w-4 rounded border-slate-300"
                  />
                  <label htmlFor="copyright" className="text-sm leading-relaxed text-slate-700 dark:text-zinc-300">
                    I have the rights to the audio in this short (or it is original / no music).
                  </label>
                </div>
              )}
            </section>
          )}

          {/* Caption */}
          <section className="space-y-3 border-b border-slate-200/20 dark:border-zinc-800/40 py-8">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <label className="text-sm font-semibold text-slate-900 dark:text-zinc-50">Caption</label>
              <span className="text-xs font-medium text-muted-foreground tabular-nums">Optional · max {CAPTION_MAX}</span>
            </div>
            <div className="relative">
              <textarea
                ref={mentions.fieldRef}
                value={caption}
                onChange={(e) => {
                  setCaption(e.target.value);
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
                      if (next !== null) setCaption(next);
                      return;
                    }
                  }
                  if (e.key === "Escape") mentions.dismiss();
                }}
                onBlur={() => mentions.dismiss()}
                placeholder="What's happening? Use @ to mention someone or # for hashtags"
                aria-activedescendant={
                  mentions.highlightedIndex >= 0
                    ? mentionOptionId(mentions.listboxId, mentions.suggestions[mentions.highlightedIndex]?._id ?? "")
                    : undefined
                }
                className="min-h-[108px] w-full resize-y rounded-2xl border border-slate-200/50 bg-white/45 backdrop-blur-sm px-4 py-3.5 text-sm leading-relaxed shadow-sm transition-[border-color,box-shadow,background-color] ring-offset-background placeholder:text-slate-500 focus-visible:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 focus-visible:ring-offset-2 dark:border-zinc-700/50 dark:bg-zinc-900/35 dark:text-zinc-100 dark:placeholder:text-zinc-500"
                maxLength={CAPTION_MAX}
              />
              <MentionSuggestions
                listboxId={mentions.listboxId}
                users={mentions.suggestions}
                highlightedIndex={mentions.highlightedIndex}
                onHighlight={mentions.highlight}
                onSelect={(u) => {
                  const next = mentions.select(u);
                  if (next !== null) setCaption(next);
                }}
              />
            </div>
            {caption.length > 0 && (
              <p className={`text-xs ${caption.length > CAPTION_MAX ? "text-destructive" : "text-muted-foreground"}`}>
                {caption.length} / {CAPTION_MAX}
              </p>
            )}
            {captionError && <p className="text-xs text-destructive">{captionError}</p>}
          </section>

          {/* Place name / Location + Detect place */}
          <section className="space-y-3 border-b border-slate-200/20 dark:border-zinc-800/40 py-8">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/10">
                  <MapPin className="h-4 w-4" aria-hidden />
                </span>
                <label className="text-sm font-semibold text-slate-900 dark:text-zinc-50">Place name / Location</label>
              </div>
              <span className="text-xs font-medium text-muted-foreground tabular-nums">Optional · max {PLACE_NAME_MAX}</span>
            </div>
            <div
              className={`flex overflow-hidden rounded-2xl border bg-white/45 backdrop-blur-sm shadow-sm transition-[box-shadow,border-color] focus-within:border-primary/35 focus-within:shadow-md focus-within:ring-2 focus-within:ring-primary/15 dark:bg-zinc-900/35 ${
                placeNameError
                  ? "border-destructive ring-2 ring-destructive/20"
                  : "border-slate-200/50 dark:border-zinc-700/50 dark:bg-zinc-900/35"
              }`}
            >
              <Input
                value={placeName}
                onChange={(e) => setPlaceName(e.target.value)}
                placeholder="Add a place name or address"
                maxLength={PLACE_NAME_MAX}
                className="min-w-0 flex-1 border-0 bg-transparent shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 rounded-none px-4 py-3.5 h-11 sm:h-12 placeholder:text-slate-500 dark:placeholder:text-zinc-500"
              />
              <span className="hidden w-px shrink-0 self-stretch bg-slate-200/90 dark:bg-zinc-600/60 sm:block" aria-hidden />
              <Button
                type="button"
                variant="ghost"
                onClick={() => setShowDetectPlaceModal(true)}
                className="h-auto shrink-0 gap-1.5 rounded-none px-4 py-3 text-primary hover:bg-primary/[0.06] hover:text-primary sm:px-5"
              >
                <Search className="h-4 w-4 shrink-0" aria-hidden />
                <span className="whitespace-nowrap text-sm font-semibold">Detect place</span>
              </Button>
            </div>
            {detectedPlace && (
              <div className="rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm">
                <p className="font-medium text-slate-900 dark:text-white">{detectedPlace.name}</p>
                <p className="text-slate-600 dark:text-slate-400">{detectedPlace.formattedAddress}</p>
                <button
                  type="button"
                  onClick={() => {
                    setDetectedPlace(null);
                    setPlaceName("");
                  }}
                  className="mt-2 text-xs font-medium text-primary hover:underline"
                >
                  Clear detected place
                </button>
              </div>
            )}
            {placeNameError && <p className="text-xs text-destructive">{placeNameError}</p>}

            {/* Map preview when we have coordinates */}
            {detectedPlace && typeof detectedPlace.lat === "number" && typeof detectedPlace.lng === "number" && (
              <div className="grid gap-2 pt-2">
                <label className="text-sm font-semibold text-slate-900 dark:text-zinc-50">Map</label>
                <LocationPreviewMap latitude={detectedPlace.lat} longitude={detectedPlace.lng} className="h-48 w-full" />
              </div>
            )}
          </section>

          {/* Spot type + travel */}
          <section className="grid gap-6 py-8 md:grid-cols-2 md:gap-8">
            <div className="grid gap-2">
              <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-zinc-50">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <Leaf className="h-3.5 w-3.5" aria-hidden />
                </span>
                Spot type
                <span className="font-normal text-muted-foreground">(optional)</span>
              </label>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setShowSpotTypeDropdown((v) => !v);
                    setShowTravelInfoDropdown(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-xl border bg-white/60 px-3.5 py-3 text-sm backdrop-blur-sm transition-[border-color,background-color] dark:bg-zinc-900/40 ${
                    spotType
                      ? "border-primary/40 hover:border-primary/60"
                      : "border-slate-200/60 hover:border-slate-300 dark:border-zinc-700/50 dark:hover:border-zinc-600"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    {(() => {
                      const selected = SPOT_TYPE_OPTIONS.find((o) => o.value === spotType);
                      const Icon = selected?.icon ?? MapPin;
                      return (
                        <span
                          className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                            spotType ? "bg-primary/15 text-primary" : "bg-slate-100 text-muted-foreground dark:bg-zinc-800"
                          }`}
                        >
                          <Icon className="h-4 w-4" aria-hidden />
                        </span>
                      );
                    })()}
                    <span className={spotType ? "truncate font-medium text-foreground" : "truncate text-muted-foreground"}>
                      {SPOT_TYPE_OPTIONS.find((o) => o.value === spotType)?.label ?? "Select spot type"}
                    </span>
                  </span>
                  <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${showSpotTypeDropdown ? "rotate-180" : ""} ${spotType ? "text-primary" : "text-muted-foreground"}`} aria-hidden />
                </button>
                {showSpotTypeDropdown && (
                  <>
                    <div
                      className="absolute z-30 mt-1.5 w-full max-h-64 overflow-y-auto rounded-xl border border-slate-200/80 bg-white p-1 shadow-[0_12px_40px_rgba(15,23,42,0.12)] dark:border-zinc-700 dark:bg-zinc-900"
                      role="listbox"
                    >
                      {SPOT_TYPE_OPTIONS.map((opt) => {
                        const selected = spotType === opt.value;
                        const Icon = opt.icon;
                        return (
                          <button
                            key={opt.value || "none"}
                            type="button"
                            role="option"
                            aria-selected={selected}
                            onClick={() => {
                              setSpotType(opt.value);
                              setShowSpotTypeDropdown(false);
                            }}
                            className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2.5 text-left text-sm transition-colors ${
                              selected
                                ? "bg-primary/10 text-primary"
                                : "text-foreground hover:bg-slate-50 dark:hover:bg-zinc-800/80"
                            }`}
                          >
                            <span
                              className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                                selected ? "bg-primary/15 text-primary" : "bg-slate-100 text-muted-foreground dark:bg-zinc-800"
                              }`}
                            >
                              <Icon className="h-4 w-4" aria-hidden />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className={`block truncate ${selected ? "font-semibold" : "font-medium"}`}>{opt.label}</span>
                              {opt.hint ? <span className="block truncate text-[11px] text-muted-foreground">{opt.hint}</span> : null}
                            </span>
                            <span
                              className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                                selected ? "border-primary bg-primary text-white" : "border-slate-200 dark:border-zinc-600"
                              }`}
                            >
                              {selected ? <Check className="h-3 w-3" aria-hidden /> : null}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <div className="fixed inset-0 z-20" aria-hidden onClick={() => setShowSpotTypeDropdown(false)} />
                  </>
                )}
              </div>
            </div>

            <div className="grid gap-2">
              <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-zinc-50">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <Car className="h-3.5 w-3.5" aria-hidden />
                </span>
                Travel method
                <span className="font-normal text-muted-foreground">(optional)</span>
              </label>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setShowTravelInfoDropdown((v) => !v);
                    setShowSpotTypeDropdown(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-xl border bg-white/60 px-3.5 py-3 text-sm backdrop-blur-sm transition-[border-color,background-color] dark:bg-zinc-900/40 ${
                    travelInfo
                      ? "border-primary/40 hover:border-primary/60"
                      : "border-slate-200/60 hover:border-slate-300 dark:border-zinc-700/50 dark:hover:border-zinc-600"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    {(() => {
                      const selected = TRAVEL_INFO_OPTIONS.find((o) => o.value === travelInfo);
                      const Icon = selected?.icon ?? Car;
                      return (
                        <span
                          className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                            travelInfo ? "bg-primary/15 text-primary" : "bg-slate-100 text-muted-foreground dark:bg-zinc-800"
                          }`}
                        >
                          <Icon className="h-4 w-4" aria-hidden />
                        </span>
                      );
                    })()}
                    <span className={travelInfo ? "truncate font-medium text-foreground" : "truncate text-muted-foreground"}>
                      {TRAVEL_INFO_OPTIONS.find((o) => o.value === travelInfo)?.label ?? "Select travel method"}
                    </span>
                  </span>
                  <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${showTravelInfoDropdown ? "rotate-180" : ""} ${travelInfo ? "text-primary" : "text-muted-foreground"}`} aria-hidden />
                </button>
                {showTravelInfoDropdown && (
                  <>
                    <div
                      className="absolute z-30 mt-1.5 w-full max-h-64 overflow-y-auto rounded-xl border border-slate-200/80 bg-white p-1 shadow-[0_12px_40px_rgba(15,23,42,0.12)] dark:border-zinc-700 dark:bg-zinc-900"
                      role="listbox"
                    >
                      {TRAVEL_INFO_OPTIONS.map((opt) => {
                        const selected = travelInfo === opt.value;
                        const Icon = opt.icon;
                        return (
                          <button
                            key={opt.value || "none"}
                            type="button"
                            role="option"
                            aria-selected={selected}
                            onClick={() => {
                              setTravelInfo(opt.value);
                              setShowTravelInfoDropdown(false);
                            }}
                            className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2.5 text-left text-sm transition-colors ${
                              selected
                                ? "bg-primary/10 text-primary"
                                : "text-foreground hover:bg-slate-50 dark:hover:bg-zinc-800/80"
                            }`}
                          >
                            <span
                              className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                                selected ? "bg-primary/15 text-primary" : "bg-slate-100 text-muted-foreground dark:bg-zinc-800"
                              }`}
                            >
                              <Icon className="h-4 w-4" aria-hidden />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className={`block truncate ${selected ? "font-semibold" : "font-medium"}`}>{opt.label}</span>
                              {opt.hint ? <span className="block truncate text-[11px] text-muted-foreground">{opt.hint}</span> : null}
                            </span>
                            <span
                              className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                                selected ? "border-primary bg-primary text-white" : "border-slate-200 dark:border-zinc-600"
                              }`}
                            >
                              {selected ? <Check className="h-3 w-3" aria-hidden /> : null}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <div className="fixed inset-0 z-20" aria-hidden onClick={() => setShowTravelInfoDropdown(false)} />
                  </>
                )}
              </div>
            </div>
          </section>

          {progress !== null && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Uploading</span>
                <span>{progress}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div className="h-full bg-primary transition-all duration-300" style={{ width: `${progress}%` }} />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-end justify-end gap-2 border-t border-slate-200/20 pt-6 dark:border-zinc-800/40 sm:gap-3 sm:pt-8">
            <Button variant="outline" onClick={() => router.back()} disabled={submitting} className="rounded-full border-slate-200/40 bg-white/30 backdrop-blur-sm">
              Cancel
            </Button>
            {mode === "post" ? (
              <Button
                onClick={onSubmitPost}
                disabled={!canSubmitPost}
                className="rounded-full bg-gradient-to-r from-[#38BDF8] via-[#14B8A6] to-[#34D399] text-white font-bold border border-white/20 shadow-[0_6px_20px_rgba(20,184,166,0.25)] hover:shadow-[0_8px_24px_rgba(20,184,166,0.4)] transition-all duration-300 hover:opacity-95 active:scale-[0.98] h-11 px-6 py-2"
              >
                {submitting ? "Publishing…" : "Publish"}
              </Button>
            ) : (
              <Button
                onClick={onSubmitShort}
                disabled={!canSubmitShort}
                className="rounded-full bg-gradient-to-r from-[#38BDF8] via-[#14B8A6] to-[#34D399] text-white font-bold border border-white/20 shadow-[0_6px_20px_rgba(20,184,166,0.25)] hover:shadow-[0_8px_24px_rgba(20,184,166,0.4)] transition-all duration-300 hover:opacity-95 active:scale-[0.98] h-11 px-6 py-2"
              >
                {submitting ? "Uploading…" : "Upload short"}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
      </motion.div>

      <ImageCropModal
        open={!!cropSession}
        imageSrc={cropSession?.src ?? null}
        baseFileName={cropSession?.baseName ?? "photo"}
        title={cropSession?.kind === "thumb" ? "Crop thumbnail" : "Crop photo"}
        onClose={closeCropModal}
        onApply={onCroppedFile}
      />

      <SongPickerModal
        open={songPickerOpen}
        onClose={() => setSongPickerOpen(false)}
        onSelect={(s) => {
          setLibrarySong(s);
          setSongStartSec("0");
          setSongEndSec(typeof s.duration === "number" ? String(s.duration) : "");
          setCopyrightAccepted(false);
        }}
      />

      {/* Detect place modal (matches Admin: Place Found! section, details, map, Cancel / Use This Place) */}
      {showDetectPlaceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50" role="dialog" aria-modal="true" aria-labelledby="detect-place-title">
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-zinc-700 dark:bg-zinc-900" onClick={(e) => e.stopPropagation()}>
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-zinc-700 sm:px-5 sm:py-4">
              <h2 id="detect-place-title" className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white sm:text-lg">
                <MapPin className="h-5 w-5 shrink-0 text-primary" />
                <span className="truncate">Detect Place</span>
              </h2>
              <button
                type="button"
                onClick={() => {
                  setShowDetectPlaceModal(false);
                  setDetectPlaceQuery("");
                  setSearchResult(null);
                }}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-zinc-800 dark:hover:text-white"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-4 sm:p-5">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <div className="min-w-0 flex-1 grid gap-1.5">
                  <label htmlFor="detect-place-input" className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    Enter Place Name
                  </label>
                  <Input
                    id="detect-place-input"
                    value={detectPlaceQuery}
                    onChange={(e) => setDetectPlaceQuery(e.target.value)}
                    placeholder="e.g. Taj Mahal"
                    className="rounded-xl"
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleSearchPlace(); } }}
                  />
                </div>
                <Button
                  type="button"
                  onClick={handleSearchPlace}
                  disabled={!detectPlaceQuery.trim() || isSearchingPlace}
                  className="shrink-0 rounded-xl gap-1.5"
                >
                  <Search className="h-4 w-4" />
                  {isSearchingPlace ? "Searching…" : "Search"}
                </Button>
              </div>
              {searchResult && (
                <>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 dark:border-emerald-800 dark:bg-emerald-950/40">
                    <p className="flex items-center gap-2 font-medium text-emerald-800 dark:text-emerald-200">
                      <Check className="h-5 w-5 shrink-0" />
                      Place Found!
                    </p>
                    <dl className="mt-3 grid gap-1.5 text-sm">
                      <div>
                        <dt className="font-medium text-slate-700 dark:text-slate-300">Name</dt>
                        <dd className="text-slate-600 dark:text-slate-400">{searchResult.name}</dd>
                      </div>
                      <div>
                        <dt className="font-medium text-slate-700 dark:text-slate-300">Address</dt>
                        <dd className="text-slate-600 dark:text-slate-400">{searchResult.formattedAddress}</dd>
                      </div>
                      {searchResult.city && (
                        <div>
                          <dt className="font-medium text-slate-700 dark:text-slate-300">City</dt>
                          <dd className="text-slate-600 dark:text-slate-400">{searchResult.city}</dd>
                        </div>
                      )}
                      {searchResult.stateProvince && (
                        <div>
                          <dt className="font-medium text-slate-700 dark:text-slate-300">State/Province</dt>
                          <dd className="text-slate-600 dark:text-slate-400">{searchResult.stateProvince}</dd>
                        </div>
                      )}
                      <div>
                        <dt className="font-medium text-slate-700 dark:text-slate-300">Country</dt>
                        <dd className="text-slate-600 dark:text-slate-400">{searchResult.country}{searchResult.countryCode ? ` (${searchResult.countryCode})` : ""}</dd>
                      </div>
                      <div>
                        <dt className="font-medium text-slate-700 dark:text-slate-300">Coordinates</dt>
                        <dd className="text-slate-600 dark:text-slate-400">{searchResult.lat}, {searchResult.lng}</dd>
                      </div>
                    </dl>
                  </div>
                  {typeof searchResult.lat === "number" && typeof searchResult.lng === "number" && (
                    <LocationPreviewMap
                      latitude={searchResult.lat}
                      longitude={searchResult.lng}
                      className="h-52 w-full"
                    />
                  )}
                  <div className="flex items-center justify-end gap-3 pt-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setShowDetectPlaceModal(false);
                        setDetectPlaceQuery("");
                        setSearchResult(null);
                      }}
                      className="rounded-xl"
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      className="rounded-xl gap-1.5 bg-emerald-600 hover:bg-emerald-700"
                      onClick={() => {
                        setDetectedPlace(searchResult);
                        setPlaceName(searchResult.name || searchResult.formattedAddress);
                        setShowDetectPlaceModal(false);
                        setDetectPlaceQuery("");
                        setSearchResult(null);
                        toast.success("Place set");
                      }}
                    >
                      <Check className="h-4 w-4" />
                      Use This Place
                    </Button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
