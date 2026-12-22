"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertCircle,
  Calendar,
  MessageCircle,
  Search,
  Plus,
  ChevronRight,
  Globe2,
  Lock,
  ShieldCheck,
  Home,
  Users,
  Loader2,
  Trophy,
  Settings2,
  MapPin,
  Megaphone,
  Ticket,
  Check,
  CheckCircle2,
  Clock,
  Hourglass,
  Video,
  ImagePlus,
  Film,
  Gauge,
  BarChart3,
  Archive,
  CheckCheck,
  HelpCircle,
  Info,
} from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import {
  EVENT_LIMITS,
  validateEventDescription,
  validateEventLocation,
  validateEventSteps,
  validateEventTitle,
  validateMaxParticipants,
  type EventFormStep,
  type StepCheck,
} from "../../lib/event-validation";
import { cn } from "../../lib/utils";
import { optimizeMediaUrl } from "../../lib/optimize-media-url";
import { getFriendlyErrorMessage } from "../../lib/auth-errors";
import {
  assignCommunityRole,
  createCommunityEvent,
  createEventTeam,
  cancelEventTeamInvite,
  replaceEventTeamInvites,
  withdrawEventTeam,
  leaveEventTeam,
  createGroupChat,
  getCommunityEvent,
  getQuizStatus,
  getEventReadiness,
  releaseQuiz,
  getCompetitionEntries,
  getCompetitionLeaderboard,
  getCompetitionShowcase,
  inviteToGroupChat,
  joinGroupChat,
  leaveCommunityEvent,
  listCommunityEvents,
  listCommunityRoles,
  listGroupChats,
  listGroupJoinRequests,
  openEventHostDm,
  publishCompetitionShowcase,
  registerForCommunityEvent,
  joinCompetitionForTeam,
  removeCompetitionSubmission,
  listEventJoinRequests,
  reviewEventJoinRequest,
  reviewGroupJoinRequest,
  revokeCommunityRole,
  scoreCompetitionSubmission,
  setCompetitionCreativeScore,
  setCompetitionCustomScore,
  searchCommunityMembers,
  updateCommunityEvent,
  upsertEventCompetition,
  type AllowedEntryMedia,
  type EventReadinessIssue,
  type CommunityEvent,
  type CommunityGroupChat,
  type CommunityJoinRequest,
  type CommunityMember,
  type CommunityStaffMember,
  type CompetitionCustomColumn,
  type CompetitionEntry,
  type CompetitionPointsConfig,
  type EntryEligibility,
  type EventListScope,
  getCompetitionEntryEligibility,
  type LeaderboardRow,
  type JudgeScoreMode,
} from "../../lib/community-api";
import { contentHref } from "../../lib/content-routes";
import { connectEventPath, connectEventQuizPath, connectPagePath } from "../../lib/connect-routes";
import { EventHero } from "./event/event-hero";
import {
  EventPodium,
  RowAvatar,
  competitorCrestFor,
  isQuizAttemptComplete,
  rowAvatarUri,
  rowDurationLabel,
} from "./event/event-podium";
import { PrizeRulesEditor } from "./event/prize-rules-editor";
import { EntryWindowChips, QuizScoringCard } from "./event/quiz-scoring-card";
import { EventCreateHero, EventPanelHeader, EventWizardSteps } from "./event/event-sheet-header";
import { QuizQuestionEditor } from "./event/quiz-question-editor";
import { QuizStatusBanner, type QuizStatusInfo } from "./event/quiz-status-banner";
import { EventReadinessBanner } from "./event/event-readiness-banner";
import { LivePollCard } from "./event/live-poll-card";
import { UnreadBadge } from "./event/unread-badge";
import { useRoomUnread } from "@/hooks/use-room-unread";
import { isQuizEventLike, resolvePrizePlaces } from "./event/event-ui";
import { connectUploadContentImage } from "../../lib/connect-api";
import { searchUsers } from "../../lib/api";
import { useConfirm } from "@/context/confirm-context";
import { useAuth } from "@/context/auth-context";
import { FindUsersPanel } from "./find-users-panel";
import { TimeZonePicker } from "./timezone-picker";
import {
  datetimeLocalToUtc,
  formatEventDateTime,
  formatEventTimeOnly,
  getDeviceTimeZone,
  getTimeZoneOffsetLabel,
  getTimeZoneShortName,
  normalizeTimeZone,
  timeZoneCityLabel,
  utcToDatetimeLocal,
} from "../../lib/time-zones";
type Tab = "chats" | "events" | "find";

/** Classic entry kinds (quiz is a separate, exclusive mode). */
const ALL_ENTRY_MEDIA: AllowedEntryMedia[] = ["post", "short", "long_video", "other"];
/** Live leaderboard refresh cadence while an event is running. */
const LIVE_BOARD_POLL_MS = 8000;
/** New events default to Others only — host opts into posts/shorts/videos. */
const DEFAULT_ALLOWED_ENTRY_MEDIA: AllowedEntryMedia[] = ["other"];
const MAX_CUSTOM_COLUMNS = 8;

const DEFAULT_POINTS_CONFIG: CompetitionPointsConfig = {
  places: 3,
  placePoints: [30, 20, 10],
  views: { enabled: true, method: "absolute" },
  likes: { enabled: true, method: "absolute" },
  creative: { enabled: false },
  customColumns: [],
};

function makeLocalColumnId() {
  return `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

const POINTS_PRESETS: Array<{
  label: string;
  places: number;
  placePoints: number[];
  viewsMethod?: "absolute" | "ratio";
  likesMethod?: "absolute" | "ratio";
}> = [
  { label: "Top 3 · 30/20/10", places: 3, placePoints: [30, 20, 10] },
  { label: "Top 5 · 50/30/20/10/5", places: 5, placePoints: [50, 30, 20, 10, 5] },
  {
    label: "Example · views abs + likes ratio",
    places: 3,
    placePoints: [30, 20, 10],
    viewsMethod: "absolute",
    likesMethod: "ratio",
  },
];

function padPlacePoints(places: number, pts: number[]): number[] {
  const next = pts.map((n) => Math.max(0, Number(n) || 0));
  while (next.length < places) {
    const last = next.length ? next[next.length - 1] : 0;
    next.push(Math.max(0, Math.round(last / 2)));
  }
  return next.slice(0, places);
}

function normalizePointsConfig(
  raw?: Partial<CompetitionPointsConfig> | null
): CompetitionPointsConfig {
  const places = Math.max(3, Math.min(20, Math.round(Number(raw?.places) || 3)));
  const customColumns: CompetitionCustomColumn[] = [];
  const seen = new Set<string>();
  for (const col of raw?.customColumns || []) {
    if (!col) continue;
    const label = String(col.label || "").trim().slice(0, 40);
    if (!label) continue;
    let id = String(col.id || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, "_")
      .slice(0, 40);
    if (!id || seen.has(id)) id = makeLocalColumnId();
    if (seen.has(id)) continue;
    seen.add(id);
    customColumns.push({
      id,
      label,
      enabled: col.enabled !== undefined ? !!col.enabled : true,
    });
    if (customColumns.length >= MAX_CUSTOM_COLUMNS) break;
  }
  return {
    places,
    placePoints: padPlacePoints(places, raw?.placePoints || DEFAULT_POINTS_CONFIG.placePoints),
    views: {
      enabled: raw?.views?.enabled !== undefined ? !!raw.views.enabled : true,
      method: raw?.views?.method === "ratio" ? "ratio" : "absolute",
    },
    likes: {
      enabled: raw?.likes?.enabled !== undefined ? !!raw.likes.enabled : true,
      method: raw?.likes?.method === "ratio" ? "ratio" : "absolute",
    },
    creative: {
      enabled: raw?.creative?.enabled !== undefined ? !!raw.creative.enabled : false,
    },
    customColumns,
  };
}

function isEventEnded(ev: Pick<CommunityEvent, "endsAt" | "isCompleted" | "isArchived">): boolean {
  return !!ev.isArchived || (!!ev.endsAt && !!ev.isCompleted);
}

/** Mirrors backend `isEventRegistrationClosed`: registration closes at start time. */
function isRegistrationClosed(
  ev: Pick<CommunityEvent, "startsAt" | "registrationClosed"> | null | undefined
): boolean {
  if (!ev) return false;
  if (ev.registrationClosed) return true;
  const start = ev.startsAt ? new Date(ev.startsAt).getTime() : NaN;
  return Number.isFinite(start) && Date.now() >= start;
}

function formatEventCountdown(startsAt: string | Date): string | null {
  const start = new Date(startsAt).getTime();
  if (!Number.isFinite(start)) return null;
  const diff = start - Date.now();
  if (diff <= 0) return "Started";
  const mins = Math.round(diff / 60000);
  if (mins < 60) return `Starts in ${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `Starts in ${hours}h`;
  const days = Math.round(hours / 24);
  return `Starts in ${days}d`;
}

function normalizeAllowedMedia(
  value?: string | string[] | null
): AllowedEntryMedia[] {
  if (value == null || value === "" || value === "all" || value === "both") {
    return [...ALL_ENTRY_MEDIA];
  }
  if (value === "quiz") return ["quiz"];
  if (Array.isArray(value)) {
    // Quiz is exclusive: any selection containing it collapses to quiz-only.
    if (value.includes("quiz" as AllowedEntryMedia)) return ["quiz"];
    if (
      value.length === 0 ||
      value.every((v) => v === "both" || v === "all" || v == null || v === "")
    ) {
      return [...ALL_ENTRY_MEDIA];
    }
    const set = new Set(
      value.filter(
        (v): v is AllowedEntryMedia =>
          v === "post" || v === "short" || v === "long_video" || v === "other"
      )
    );
    const resolved = ALL_ENTRY_MEDIA.filter((k) => set.has(k));
    return resolved.length ? resolved : [...ALL_ENTRY_MEDIA];
  }
  if (value === "post" || value === "short" || value === "long_video" || value === "other") {
    return [value];
  }
  return [...ALL_ENTRY_MEDIA];
}

function mediaThumbUri(media: {
  thumbnailUrl?: string;
  imageUrl?: string;
  images?: Array<{ url?: string } | string>;
  mediaUrl?: string;
  post?: { thumbnailUrl?: string; imageUrl?: string } | null;
} | null | undefined): string {
  if (!media) return "";
  const fromImages = Array.isArray(media.images)
    ? typeof media.images[0] === "string"
      ? media.images[0]
      : media.images[0]?.url || ""
    : "";
  const raw = String(
    media.thumbnailUrl ||
      media.imageUrl ||
      fromImages ||
      media.mediaUrl ||
      media.post?.thumbnailUrl ||
      media.post?.imageUrl ||
      ""
  );
  return raw ? optimizeMediaUrl(raw, { width: 480, quality: 75 }) : "";
}

function isQuizMedia(allowed: AllowedEntryMedia[]): boolean {
  return allowed.length === 1 && allowed[0] === "quiz";
}

/** Others-only events are judge-ranked with free (any number) scoring. */
function isOthersOnlyMedia(allowed: AllowedEntryMedia[]): boolean {
  return allowed.length === 1 && allowed[0] === "other";
}

function formatAllowedMediaLabel(allowed: AllowedEntryMedia[]): string {
  if (allowed.length === ALL_ENTRY_MEDIA.length) return "All";
  if (!allowed.length) return "None";
  const labels: Record<AllowedEntryMedia, string> = {
    post: "Posts",
    short: "Shorts",
    long_video: "Videos",
    other: "Others",
    quiz: "Quiz",
  };
  return allowed.map((k) => labels[k]).join(" · ");
}

function entryKindFromPostType(type?: string | null): AllowedEntryMedia {
  if (type === "short" || type === "reel") return "short";
  if (type === "long_video") return "long_video";
  return "post";
}

function entryKindOf(entry: {
  entryMediaKind?: AllowedEntryMedia | null;
  post?: { type?: string | null } | null;
}): AllowedEntryMedia {
  const k = entry.entryMediaKind;
  if (k === "post" || k === "short" || k === "long_video" || k === "other" || k === "quiz") return k;
  return entryKindFromPostType(entry.post?.type);
}

function formatEventQuotaLabel(
  ev?: Pick<
    CommunityEvent,
    "entryQuotaMode" | "maxEntriesTotal" | "maxEntriesByType" | "allowedEntryMedia" | "competition"
  > | null
): string {
  const mode =
    ev?.competition?.entryQuotaMode === "per_type" || ev?.entryQuotaMode === "per_type"
      ? "per_type"
      : "total";
  const allowed = normalizeAllowedMedia(ev?.competition?.allowedMedia || ev?.allowedEntryMedia);
  if (allowed.length === 1 && allowed[0] === "quiz") return "1 quiz attempt";
  if (mode === "per_type") {
    const byType = ev?.competition?.maxEntriesByType || ev?.maxEntriesByType || {};
    return allowed
      .map((k) => {
        const n = Math.max(1, Math.min(20, Number(byType[k]) || 1));
        const label =
          k === "long_video"
            ? "videos"
            : k === "short"
              ? "shorts"
              : k === "other"
                ? "other"
                : "posts";
        return `${n} ${label}`;
      })
      .join(", ");
  }
  const n = Math.max(
    1,
    Math.min(20, Number(ev?.competition?.maxEntriesTotal ?? ev?.maxEntriesTotal) || 1)
  );
  return `${n} entr${n === 1 ? "y" : "ies"} total`;
}

function canUploadEntryKind(
  ev: CommunityEvent | null | undefined,
  myEntries: CompetitionEntry[],
  kind: AllowedEntryMedia
): boolean {
  const mode =
    ev?.competition?.entryQuotaMode === "per_type" || ev?.entryQuotaMode === "per_type"
      ? "per_type"
      : "total";
  if (mode === "total") {
    const maxTotal = Math.max(
      1,
      Math.min(20, Number(ev?.competition?.maxEntriesTotal ?? ev?.maxEntriesTotal) || 1)
    );
    return myEntries.length < maxTotal;
  }
  const byType = ev?.competition?.maxEntriesByType || ev?.maxEntriesByType || {};
  const cap = Math.max(1, Math.min(20, Number(byType[kind]) || 1));
  const used = myEntries.filter((e) => entryKindOf(e) === kind).length;
  return used < cap;
}

function newEventIdempotencyKey(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    // fall through
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** When entry upload buttons may appear (schedule + competition window). */
function getEventSubmissionGate(
  ev: CommunityEvent | null | undefined
): "open" | "not_started" | "ended" | "closed" | "cancelled" | "unavailable" {
  if (!ev) return "unavailable";
  if (ev.status === "cancelled") return "cancelled";
  const comp = ev.competition;
  if (comp && comp.enabled === false) return "unavailable";
  if (comp && (comp.submissionsOpen === false || comp.frozen)) return "closed";
  const now = Date.now();
  const startMs = ev.startsAt ? new Date(ev.startsAt).getTime() : NaN;
  if (Number.isFinite(startMs) && now < startMs) return "not_started";
  const endMs = ev.endsAt ? new Date(ev.endsAt).getTime() : NaN;
  if (Number.isFinite(endMs) && now > endMs) return "ended";
  const cStart = comp?.startsAt ? new Date(comp.startsAt).getTime() : NaN;
  if (Number.isFinite(cStart) && now < cStart) return "not_started";
  const cEnd = comp?.endsAt ? new Date(comp.endsAt).getTime() : NaN;
  if (Number.isFinite(cEnd) && now > cEnd) return "ended";
  return "open";
}

function eventSubmissionGateMessage(
  gate: ReturnType<typeof getEventSubmissionGate>
): string | null {
  switch (gate) {
    case "not_started":
      return "Registration is open until the event starts. Uploads open at the start time for registered participants.";
    case "ended":
      return "This event has ended — uploads are closed.";
    case "closed":
      return "Submissions are closed for this event.";
    case "cancelled":
      return "This event was cancelled — uploads are closed.";
    case "unavailable":
      return "Entry uploads are not available for this event.";
    default:
      return null;
  }
}

type StandingsColumn = {
  key: string;
  label: string;
  value: (row: LeaderboardRow) => string | number;
};

function buildStandingsColumns(opts: {
  isPoints: boolean;
  isQuiz?: boolean;
  pointsConfig?: CompetitionPointsConfig | null;
  rankMode?: string | null;
}): StandingsColumn[] {
  const cols: StandingsColumn[] = [];
  if (opts.isQuiz) {
    cols.push({
      key: "correct",
      label: "Correct",
      value: (row) => {
        const correct = Number(row.correctCount) || 0;
        const total = Number(row.totalQuestions) || 0;
        return total ? `${correct}/${total}` : correct;
      },
    });
    cols.push({
      key: "time",
      label: "Time",
      value: (row) => rowDurationLabel(row) || "—",
    });
    cols.push({
      key: "pts",
      label: "Pts",
      value: (row) => Math.round(Number(row.totalPoints ?? row.metric) || 0),
    });
    return cols;
  }
  if (opts.isPoints) {
    const cfg = opts.pointsConfig;
    if (cfg?.views?.enabled) {
      cols.push({
        key: "views",
        label: "Views",
        value: (row) => Math.round(Number(row.viewPoints) || 0),
      });
    }
    if (cfg?.likes?.enabled) {
      cols.push({
        key: "likes",
        label: "Likes",
        value: (row) => Math.round(Number(row.likePoints) || 0),
      });
    }
    if (cfg?.creative?.enabled) {
      cols.push({
        key: "creative",
        label: "Creat.",
        value: (row) => Math.round(Number(row.creativePoints) || 0),
      });
    }
    for (const col of (cfg?.customColumns || []).filter((c) => c.enabled)) {
      cols.push({
        key: `custom_${col.id}`,
        label: col.label.slice(0, 8),
        value: (row) => {
          const hit = (row.customBreakdown || []).find((b) => b.columnId === col.id);
          return Math.round(Number(hit?.points) || 0);
        },
      });
    }
  } else {
    cols.push({
      key: "likes",
      label: "Likes",
      value: (row) => Math.max(0, Math.round(Number(row.likes) || 0)),
    });
    cols.push({
      key: "views",
      label: "Views",
      value: (row) => {
        const likes = Math.max(0, Math.round(Number(row.likes) || 0));
        const views = Math.max(0, Math.round(Number(row.views) || 0));
        return Math.max(views, likes);
      },
    });
    cols.push({
      key: "judge",
      label: "Judge",
      value: (row) =>
        row.judgeScore != null && Number.isFinite(Number(row.judgeScore))
          ? Math.round(Number(row.judgeScore) * 10) / 10
          : "—",
    });
  }
  cols.push({
    key: "pts",
    label: "Pts",
    value: (row) => {
      if (opts.isPoints) {
        return Math.round(Number(row.totalPoints ?? row.metric) || 0);
      }
      if (
        (opts.rankMode === "judges" || opts.rankMode === "hybrid") &&
        row.judgeScore != null &&
        Number.isFinite(Number(row.judgeScore))
      ) {
        if (opts.rankMode === "judges") {
          return Math.round(Number(row.judgeScore) * 10) / 10;
        }
      }
      return typeof row.metric === "number"
        ? Math.round(row.metric * 10) / 10
        : Number(row.metric) || 0;
    },
  });
  return cols;
}

function standingsEntryThumbs(row: LeaderboardRow) {
  if (Array.isArray(row.entries) && row.entries.length) return row.entries;
  if (Array.isArray(row.submissions) && row.submissions.length) return row.submissions;
  if (row.post || row.postId || row.submissionId) {
    return [
      {
        submissionId: row.submissionId,
        postId: row.postId || row.post?._id,
        post: row.post || null,
      },
    ];
  }
  return [];
}

const PRIVACY_LABEL: Record<string, string> = {
  public: "Open to members",
  request: "Request to join",
  invite: "Invite only",
};

const MODE_LABEL: Record<string, string> = {
  individual: "Individual",
  group: "Team",
  both: "Individual or team",
};

/** Roster progress + next step copy for the viewer's team (list + entries panel). */
function teamWaitingCopy(team: NonNullable<CommunityEvent["myTeam"]>): string {
  const members = Math.max(1, Number(team.memberCount) || 1);
  const expected = Math.max(2, Number(team.expectedSize) || 2);
  const progress = `${members}/${expected}`;
  const name = team.name ? `“${team.name}” · ` : "";
  if (team.canJoinCompetition) {
    return `${name}Everyone has joined (${progress}). Tap Join Competition to enter.`;
  }
  if (team.isComplete) {
    return team.isCaptain
      ? `${name}Everyone has joined (${progress}). Join Competition becomes available once approvals finish.`
      : `${name}Everyone has joined (${progress}). Waiting for the captain to tap Join Competition.`;
  }
  if (team.communityApprovalPending) {
    return `${name}You accepted — waiting for community approval (${progress}). The captain can Join Competition once everyone is approved.`;
  }
  const pendingInvites = Number(team.pendingCount) || 0;
  const pendingCommunity = Number(team.pendingCommunityCount) || 0;
  if (pendingInvites > 0 && pendingCommunity > 0) {
    return `${name}Waiting for ${pendingInvites} teammate${pendingInvites === 1 ? "" : "s"} to accept and ${pendingCommunity} community approval${pendingCommunity === 1 ? "" : "s"} (${progress}). Then the captain taps Join Competition.`;
  }
  if (pendingCommunity > 0) {
    return `${name}Waiting for community approval for ${pendingCommunity} teammate${pendingCommunity === 1 ? "" : "s"} (${progress}). Then the captain taps Join Competition.`;
  }
  if (pendingInvites > 0) {
    return `${name}Waiting for teammates to accept (${progress}). Then the captain taps Join Competition.`;
  }
  return `${name}Waiting for teammates (${progress}). Then the captain taps Join Competition.`;
}

function PrivacyIcon({ privacy, isDefault }: { privacy: string; isDefault?: boolean }) {
  if (isDefault) return <Home className="h-4 w-4" />;
  if (privacy === "invite") return <Lock className="h-4 w-4" />;
  if (privacy === "request") return <ShieldCheck className="h-4 w-4" />;
  return <Globe2 className="h-4 w-4" />;
}

/** Judge score input for Others-only events — accepts any non-negative number. */
function FreeScoreInput({
  initial,
  onSubmit,
}: {
  initial?: number | null;
  onSubmit: (score: number) => void | Promise<void>;
}) {
  const [text, setText] = React.useState(initial != null ? String(initial) : "");
  const [busy, setBusy] = React.useState(false);
  const submit = async () => {
    const n = Number(text.trim());
    if (!text.trim() || !Number.isFinite(n) || n < 0 || n > 1_000_000) {
      toast.error("Enter a score between 0 and 1,000,000");
      return;
    }
    setBusy(true);
    try {
      await onSubmit(Math.round(n * 100) / 100);
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="inline-flex items-center gap-1.5">
      <Input
        type="number"
        inputMode="decimal"
        min={0}
        step="any"
        value={text}
        placeholder="Score (any number)"
        aria-label="Judge score"
        className="h-7 w-36 px-1.5 text-xs"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void submit();
          }
        }}
      />
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-7 rounded-md px-2 text-xs"
        disabled={busy}
        onClick={() => void submit()}
      >
        {busy ? "Saving…" : "Set"}
      </Button>
    </span>
  );
}

export function CommunityHub({
  pageId,
  canManage,
  isMember,
  enabled,
  communityName,
  communityProfileImage,
  initialTab,
  initialEventId,
  eventsFocus = false,
  entriesScreen = false,
}: {
  pageId: string;
  canManage: boolean;
  isMember: boolean;
  enabled: boolean;
  communityName?: string;
  communityProfileImage?: string;
  initialTab?: Tab;
  initialEventId?: string;
  /** Feed overlay: lock to Events (hide Chats/Find tabs). */
  eventsFocus?: boolean;
  /** Dedicated /connect/event/:id page — show this event's entries alone. */
  entriesScreen?: boolean;
}) {
  const confirm = useConfirm();
  const router = useRouter();
  const [tab, setTab] = React.useState<Tab>(
    eventsFocus || entriesScreen || initialEventId
      ? "events"
      : initialTab === "events" || initialTab === "find" || initialTab === "chats"
        ? initialTab
        : "chats"
  );
  const [loading, setLoading] = React.useState(false);
  const deepLinkEventHandled = React.useRef(false);
  const [manageEventId, setManageEventId] = React.useState<string | null>(null);
  const [groupChats, setGroupChats] = React.useState<CommunityGroupChat[]>([]);
  const [events, setEvents] = React.useState<CommunityEvent[]>([]);
  const roomUnread = useRoomUnread(
    events.flatMap((e) => [e.chatId, e.announcementChatId, e.myTeam?.chatId].filter(Boolean) as string[])
  );
  const [eventScope, setEventScope] = React.useState<EventListScope>("active");
  const [members, setMembers] = React.useState<CommunityMember[]>([]);
  const [q, setQ] = React.useState("");
  const [chatName, setChatName] = React.useState("");
  const [chatPrivacy, setChatPrivacy] = React.useState<"public" | "request" | "invite">("public");
  const [showCreateChat, setShowCreateChat] = React.useState(false);
  const [eventTitle, setEventTitle] = React.useState("");
  const [eventDescription, setEventDescription] = React.useState("");
  const [eventStarts, setEventStarts] = React.useState("");
  const [eventEnds, setEventEnds] = React.useState("");
  const [eventTimeZone, setEventTimeZone] = React.useState(getDeviceTimeZone());
  const [eventLocation, setEventLocation] = React.useState("");
  const [eventCoverStorageKey, setEventCoverStorageKey] = React.useState<string | null>(null);
  const [eventCoverPreviewUri, setEventCoverPreviewUri] = React.useState("");
  const [eventCoverUploading, setEventCoverUploading] = React.useState(false);
  const [eventCoverCleared, setEventCoverCleared] = React.useState(false);
  const [eventMax, setEventMax] = React.useState("");
  const [eventTeamSize, setEventTeamSize] = React.useState("2");
  const [eventVisibility, setEventVisibility] = React.useState<"public" | "members" | "private">("members");
  const [eventMode, setEventMode] = React.useState<"individual" | "group" | "both">("individual");
  const [eventAllowedMedia, setEventAllowedMedia] = React.useState<AllowedEntryMedia[]>([
    ...DEFAULT_ALLOWED_ENTRY_MEDIA,
  ]);
  const [eventQuotaMode, setEventQuotaMode] = React.useState<"total" | "per_type">("per_type");
  const [eventMaxEntriesByType, setEventMaxEntriesByType] = React.useState<
    Record<AllowedEntryMedia, string>
  >({ post: "1", short: "1", long_video: "1", other: "1", quiz: "1" });
  const [eventRulesEnabled, setEventRulesEnabled] = React.useState(false);
  const [eventRulesText, setEventRulesText] = React.useState("");
  const [eventPrizesEnabled, setEventPrizesEnabled] = React.useState(false);
  const [eventPrizeCurrency, setEventPrizeCurrency] = React.useState("INR");
  const [eventPrizeAmounts, setEventPrizeAmounts] = React.useState<string[]>(["", "", ""]);
  /** Amounts saved on the server — places/amounts may only increase after create. */
  const [prizeLockedAmounts, setPrizeLockedAmounts] = React.useState<number[]>([]);
  const [quizEditorEvent, setQuizEditorEvent] = React.useState<{ id: string; title: string } | null>(
    null
  );
  const [boardJudgeScoreMode, setBoardJudgeScoreMode] = React.useState<JudgeScoreMode>("scale_1_10");
  const resetPrizeRulesState = () => {
    setEventRulesEnabled(false);
    setEventRulesText("");
    setEventPrizesEnabled(false);
    setEventPrizeCurrency("INR");
    setEventPrizeAmounts(["", "", ""]);
    setPrizeLockedAmounts([]);
  };
  const [eventRegistrationOpen, setEventRegistrationOpen] = React.useState(true);
  const [eventCompetitionEnabled, setEventCompetitionEnabled] = React.useState(true);
  const [eventLegacyRankBy, setEventLegacyRankBy] = React.useState<"likes" | "views" | "judges">("judges");
  const [eventSubmissionsOpen, setEventSubmissionsOpen] = React.useState(true);
  const [showCreateEvent, setShowCreateEvent] = React.useState(false);
  const [createEventStep, setCreateEventStep] = React.useState<0 | 1 | 2>(0);
  /** Inline field errors appear after a failed Next / Create attempt. */
  const [eventShowErrors, setEventShowErrors] = React.useState(false);
  const [eventFormError, setEventFormError] = React.useState<string | null>(null);
  const [editingEventId, setEditingEventId] = React.useState<string | null>(null);
  const [savingEvent, setSavingEvent] = React.useState(false);
  const savingEventRef = React.useRef(false);
  const eventIdempotencyKeyRef = React.useRef(newEventIdempotencyKey());
  const [showcaseByEvent, setShowcaseByEvent] = React.useState<
    Record<string, NonNullable<NonNullable<CommunityEvent["competition"]>["showcase"]>>
  >({});
  const showcaseByEventRef = React.useRef(showcaseByEvent);
  showcaseByEventRef.current = showcaseByEvent;
  const [teamEventId, setTeamEventId] = React.useState<string | null>(null);
  const [teamInviteMode, setTeamInviteMode] = React.useState<"create" | "replace">("create");
  const [teamName, setTeamName] = React.useState("");
  const [teamSize, setTeamSize] = React.useState("2");
  const [teamMemberIds, setTeamMemberIds] = React.useState<string[]>([]);
  const [teamQ, setTeamQ] = React.useState("");
  const [teamCandidates, setTeamCandidates] = React.useState<CommunityMember[]>([]);
  const [teamInviteBusy, setTeamInviteBusy] = React.useState(false);
  const [teamLogoStorageKey, setTeamLogoStorageKey] = React.useState<string | null>(null);
  const [teamLogoPreviewUri, setTeamLogoPreviewUri] = React.useState("");
  const [teamLogoUploading, setTeamLogoUploading] = React.useState(false);
  const [joiningCompetitionTeamId, setJoiningCompetitionTeamId] = React.useState<string | null>(
    null
  );
  const joiningCompetitionTeamRef = React.useRef(false);
  const [joiningChatId, setJoiningChatId] = React.useState<string | null>(null);
  const [reviewingRequestId, setReviewingRequestId] = React.useState<string | null>(null);
  const { user: authUser } = useAuth();
  const myUsername = authUser?.username || "";
  const [regWizardEventId, setRegWizardEventId] = React.useState<string | null>(null);
  const [regWizardStep, setRegWizardStep] = React.useState<"choose" | "individual" | "group">(
    "choose"
  );
  const [regAgree, setRegAgree] = React.useState(false);
  const [leaderboard, setLeaderboard] = React.useState<LeaderboardRow[]>([]);
  /** Nearby toggle: media grid vs points/standings (no long scroll). */
  const [entriesBoardTab, setEntriesBoardTab] = React.useState<"entries" | "standings">("entries");
  const [eventEntries, setEventEntries] = React.useState<CompetitionEntry[]>([]);
  /** Server quota snapshot (team-aware, not limited to the loaded entries page). */
  const [myEntryEligibility, setMyEntryEligibility] = React.useState<EntryEligibility | null>(
    null
  );
  const [entryCheckKind, setEntryCheckKind] = React.useState<AllowedEntryMedia | null>(null);
  const [eventEntriesLoading, setEventEntriesLoading] = React.useState(false);
  const [eventEntriesHasMore, setEventEntriesHasMore] = React.useState(false);
  const [eventEntriesPage, setEventEntriesPage] = React.useState(1);
  const [boardLoading, setBoardLoading] = React.useState(false);
  const [registeringEventId, setRegisteringEventId] = React.useState<string | null>(null);
  const competitionLoadGen = React.useRef(0);
  const [boardScoringSystem, setBoardScoringSystem] = React.useState<
    "legacy" | "points_table" | "quiz"
  >("legacy");
  const [boardRankMode, setBoardRankMode] = React.useState<"engagement" | "judges" | "hybrid">(
    "engagement"
  );
  const [boardPointsConfig, setBoardPointsConfig] =
    React.useState<CompetitionPointsConfig | null>(null);
  const [scoringSystemDraft, setScoringSystemDraft] = React.useState<"legacy" | "points_table">(
    "legacy"
  );
  const [pointsConfigDraft, setPointsConfigDraft] =
    React.useState<CompetitionPointsConfig>(DEFAULT_POINTS_CONFIG);
  const [pointsSaving, setPointsSaving] = React.useState(false);
  const [publishingShowcase, setPublishingShowcase] = React.useState(false);
  const publishingShowcaseRef = React.useRef(false);
  const [newColumnLabel, setNewColumnLabel] = React.useState("");
  const [activeEventId, setActiveEventId] = React.useState<string | null>(null);
  const [requests, setRequests] = React.useState<CommunityJoinRequest[]>([]);
  const [myRole, setMyRole] = React.useState<string | null>(canManage ? "owner" : null);
  const [staff, setStaff] = React.useState<CommunityStaffMember[]>([]);
  const [inviteGroupId, setInviteGroupId] = React.useState<string | null>(null);
  const [inviteQ, setInviteQ] = React.useState("");
  const [inviteCandidates, setInviteCandidates] = React.useState<CommunityMember[]>([]);
  const canManageStaff = canManage || myRole === "owner" || myRole === "admin";
  const canModerate = canManageStaff || myRole === "moderator";

  // Sync drafts only when opening Manage — not on every events refresh (avoids
  // scoring menu options flipping/looping mid-edit).
  React.useEffect(() => {
    if (!manageEventId) return;
    const ev = events.find((e) => e._id === manageEventId);
    if (!ev) return;
    // NEXT RELEASE: restore Points table draft from event
    // setScoringSystemDraft(
    //   ev.competition?.scoringSystem === "points_table" ? "points_table" : "legacy"
    // );
    setScoringSystemDraft("legacy");
    setPointsConfigDraft(normalizePointsConfig(ev.competition?.pointsConfig));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally manageEventId only
  }, [manageEventId]);

  const refreshRoles = React.useCallback(async () => {
    if (!enabled) return;
    try {
      const res = await listCommunityRoles(pageId);
      setMyRole(res.myRole || (canManage ? "owner" : null));
      setStaff(res.staff || []);
    } catch {
      /* keep prior */
    }
  }, [enabled, pageId, canManage]);

  React.useEffect(() => {
    void refreshRoles();
  }, [refreshRoles]);

  const groupChatsRef = React.useRef(groupChats);
  const eventsRef = React.useRef(events);
  const membersRef = React.useRef(members);
  groupChatsRef.current = groupChats;
  eventsRef.current = events;
  membersRef.current = members;

  const load = React.useCallback(async (opts?: { forceSpinner?: boolean }) => {
    if (!enabled) return;
    const hasCached =
      (tab === "chats" && groupChatsRef.current.length > 0) ||
      (tab === "events" && eventsRef.current.length > 0) ||
      (tab === "find" && membersRef.current.length > 0);
    // Keep Spaces list visible on soft refresh (e.g. after leaving a chat).
    if (opts?.forceSpinner || !hasCached) setLoading(true);
    try {
      if (tab === "chats") {
        const res = await listGroupChats(pageId);
        setGroupChats(res.groupChats || []);
      } else if (tab === "events") {
        if (entriesScreen && initialEventId) {
          const res = await getCommunityEvent(String(initialEventId));
          setEvents(res?.event ? [res.event] : []);
        } else {
          const res = await listCommunityEvents(pageId, 1, 30, eventScope);
          setEvents(res.events || []);
        }
      } else {
        const res = await searchCommunityMembers(pageId, q.trim());
        setMembers(res.members || []);
      }
    } catch (e) {
      toast.error(getFriendlyErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [enabled, pageId, tab, q, entriesScreen, initialEventId, eventScope]);

  React.useEffect(() => {
    void load();
  }, [load]);

  /** Reload events and, when this event's entries panel is open, quota + points table too. */
  const refreshAfterEventChange = async (eventId: string) => {
    await load();
    if (activeEventId === eventId) {
      const [entriesRes, boardRes] = await Promise.all([
        getCompetitionEntries(eventId, 1, 40).catch(() => null),
        getCompetitionLeaderboard(eventId).catch(() => null),
      ]);
      if (entriesRes) {
        setEventEntries(entriesRes.entries || []);
        setMyEntryEligibility(entriesRes.myEligibility ?? null);
      }
      if (boardRes) {
        setLeaderboard(boardRes.leaderboard || []);
        setBoardScoringSystem(
          boardRes.scoringSystem === "points_table"
            ? "points_table"
            : boardRes.scoringSystem === "quiz"
              ? "quiz"
              : "legacy"
        );
        setBoardJudgeScoreMode(
          boardRes.competition?.judgeScoreMode === "free" ? "free" : "scale_1_10"
        );
        setBoardRankMode(
          boardRes.rankMode === "judges" || boardRes.rankMode === "hybrid"
            ? boardRes.rankMode
            : "engagement"
        );
        setBoardPointsConfig(
          boardRes.pointsConfig ? normalizePointsConfig(boardRes.pointsConfig) : null
        );
      }
    }
  };

  const closeRegWizard = () => {
    setRegWizardEventId(null);
    setRegWizardStep("choose");
    setRegAgree(false);
  };

  React.useEffect(() => {
    if (!regWizardEventId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setRegWizardEventId(null);
        setRegWizardStep("choose");
        setRegAgree(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [regWizardEventId]);

  const openCreateTeamPanel = (ev: CommunityEvent) => {
    setTeamInviteMode("create");
    setTeamEventId(ev._id);
    setTeamName("");
    setTeamSize(ev.teamSize != null ? String(ev.teamSize) : "2");
    setTeamMemberIds([]);
    setTeamQ("");
    setTeamCandidates([]);
    setTeamLogoStorageKey(null);
    setTeamLogoPreviewUri("");
    setTeamLogoUploading(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const openFreshInvitesPanel = (ev: CommunityEvent) => {
    if (isRegistrationClosed(ev) || ev.status === "cancelled") {
      toast.error("Team invitations can’t be changed after the competition has started.");
      return;
    }
    if (!ev.myTeam?.isCaptain) {
      toast.error("Only the team creator can invite replacements.");
      return;
    }
    setTeamInviteMode("replace");
    setTeamEventId(ev._id);
    setTeamName(ev.myTeam?.name || "");
    setTeamSize(String(ev.myTeam?.expectedSize || ev.teamSize || 2));
    setTeamMemberIds([]);
    setTeamQ("");
    setTeamCandidates([]);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  /** Register CTA → wizard (individual-only goes straight to details; both asks first). */
  const openRegWizard = (ev: CommunityEvent) => {
    setRegAgree(false);
    if (ev.participationMode === "group") {
      closeRegWizard();
      openCreateTeamPanel(ev);
      return;
    }
    setRegWizardEventId(ev._id);
    setRegWizardStep(ev.participationMode === "both" ? "choose" : "individual");
  };

  const chooseRegGroup = (ev: CommunityEvent) => {
    // "group" step = reuse the existing Create team panel (no extra wizard screen).
    closeRegWizard();
    openCreateTeamPanel(ev);
  };

  const submitIndividualRegistration = async (ev: CommunityEvent) => {
    if (registeringEventId === ev._id) return;
    setRegisteringEventId(ev._id);
    try {
      const res = await registerForCommunityEvent(ev._id);
      toast.success(
        res?.joinRequestPending
          ? "Join request sent — waiting for host"
          : res?.isWaitlisted || ev.isFull
            ? "Joined waitlist"
            : "Registered"
      );
      closeRegWizard();
      await refreshAfterEventChange(ev._id);
    } catch (e) {
      toast.error(getFriendlyErrorMessage(e));
    } finally {
      setRegisteringEventId((id) => (id === ev._id ? null : id));
    }
  };

  const handleJoinCompetition = async (ev: CommunityEvent) => {
    const teamId = ev.myTeam?._id;
    if (!teamId || joiningCompetitionTeamRef.current || joiningCompetitionTeamId === teamId) return;
    joiningCompetitionTeamRef.current = true;
    setJoiningCompetitionTeamId(teamId);
    try {
      const res = await joinCompetitionForTeam(teamId);
      toast.success(
        res?.joinRequestPending
          ? "Join request sent — waiting for host approval"
          : "Your team joined the competition"
      );
      await refreshAfterEventChange(ev._id);
    } catch (e) {
      toast.error(getFriendlyErrorMessage(e));
      await refreshAfterEventChange(ev._id).catch(() => undefined);
    } finally {
      joiningCompetitionTeamRef.current = false;
      setJoiningCompetitionTeamId((id) => (id === teamId ? null : id));
    }
  };

  const handleCancelTeamInvites = async (ev: CommunityEvent, userId?: string) => {
    const teamId = ev.myTeam?._id;
    if (!teamId) return;
    if (isRegistrationClosed(ev) || ev.status === "cancelled") {
      toast.error("Team invitations can’t be changed after the competition has started.");
      return;
    }
    const person = userId
      ? ev.myTeam?.pendingInvites?.find((p) => p._id === userId) ||
        ev.myTeam?.pendingCommunityApprovals?.find((p) => p._id === userId)
      : null;
    const label = person
      ? person.fullName || person.username || "this invite"
      : "all pending invites";
    const ok = await confirm({
      title: userId ? "Cancel this invitation?" : "Cancel pending invites?",
      description: userId
        ? `${label} will be notified and can no longer accept. You can invite a replacement right away.`
        : "Invitees will be notified and can no longer accept. You can send fresh invites after.",
      confirmText: userId ? "Cancel invitation" : "Cancel invites",
      cancelText: "Keep",
      variant: "destructive",
    });
    if (!ok) return;
    setTeamInviteBusy(true);
    try {
      await cancelEventTeamInvite(teamId, userId ? { userId } : {});
      toast.success(userId ? "Invitation cancelled" : "Invites cancelled");
      await refreshAfterEventChange(ev._id);
    } catch (e) {
      toast.error(getFriendlyErrorMessage(e));
    } finally {
      setTeamInviteBusy(false);
    }
  };

  const handleWithdrawTeam = async (ev: CommunityEvent) => {
    const teamId = ev.myTeam?._id;
    if (!teamId) return;
    const switchSolo = ev.participationMode === "both";
    const ok = await confirm({
      title: switchSolo ? "Switch to individual?" : "Withdraw team?",
      description: switchSolo
        ? "This withdraws the team and expires pending invites so you can Register solo."
        : "This withdraws the team and expires pending invites.",
      confirmText: switchSolo ? "Switch to individual" : "Withdraw",
      cancelText: "Keep team",
      variant: "destructive",
    });
    if (!ok) return;
    setTeamInviteBusy(true);
    try {
      await withdrawEventTeam(teamId);
      toast.success(
        switchSolo ? "Team withdrawn — you can register as an individual" : "Team withdrawn"
      );
      await refreshAfterEventChange(ev._id);
    } catch (e) {
      toast.error(getFriendlyErrorMessage(e));
    } finally {
      setTeamInviteBusy(false);
    }
  };

  const handleLeaveTeam = async (ev: CommunityEvent) => {
    const teamId = ev.myTeam?._id;
    if (!teamId) return;
    const ok = await confirm({
      title: "Leave this team?",
      description:
        ev.participationMode === "both"
          ? "You can register as an individual after leaving."
          : "You will leave this forming team.",
      confirmText: "Leave team",
      cancelText: "Stay",
      variant: "destructive",
    });
    if (!ok) return;
    setTeamInviteBusy(true);
    try {
      await leaveEventTeam(teamId);
      toast.success("Left team");
      await refreshAfterEventChange(ev._id);
    } catch (e) {
      toast.error(getFriendlyErrorMessage(e));
    } finally {
      setTeamInviteBusy(false);
    }
  };

  /** Global Taatom user search (invitees must already have a Taatom account). */
  const runTeamUserSearch = async () => {
    const query = teamQ.trim();
    if (!query) {
      setTeamCandidates([]);
      toast.error("Enter a name or username to search Taatom users");
      return;
    }
    try {
      const res = await searchUsers(query, 20);
      const myId = authUser?._id;
      setTeamCandidates(
        (res.users || [])
          .filter((u) => u._id !== myId)
          .map((u) => ({
            _id: u._id,
            fullName: u.fullName,
            username: u.username,
            profilePic: u.profilePic,
          }))
      );
    } catch (e) {
      toast.error(getFriendlyErrorMessage(e));
    }
  };

  /**
   * Team CTAs shared by the event list and the entries/detail panel.
   * Captain: Join Competition, cancel/fresh invites, withdraw. Members: leave.
   */
  const renderTeamActions = (ev: CommunityEvent) => {
    const team = ev.myTeam;
    if (!team?._id || team.invitePending) return null;
    const regClosed = isRegistrationClosed(ev) || ev.status === "cancelled";
    if (!team.isCaptain) {
      if (team.joinedCompetition || ev.isRegistered) return null;
      return (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={teamInviteBusy}
            onClick={() => void handleLeaveTeam(ev)}
          >
            {ev.participationMode === "both" ? "Leave team · go solo" : "Leave team"}
          </Button>
        </div>
      );
    }
    const joining = joiningCompetitionTeamId === team._id;
    const openSlots = Math.max(0, Number(team.openInviteSlots) || 0);
    const pendingInvites = team.pendingInvites || [];
    const pendingCommunity = team.pendingCommunityApprovals || [];
    const canManageInvites = !regClosed && !team.joinedCompetition && !ev.isRegistered;
    return (
      <div className="flex w-full flex-col gap-2">
        {canManageInvites && (pendingInvites.length > 0 || pendingCommunity.length > 0) ? (
          <ul className="space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50/80 p-2 dark:border-zinc-700 dark:bg-zinc-900/60">
            {pendingInvites.map((p) => (
              <li
                key={`inv-${p._id}`}
                className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs"
              >
                <span className="min-w-0 truncate font-semibold text-slate-700 dark:text-zinc-200">
                  {p.fullName || p.username || "Invitee"}
                  <span className="ml-1.5 font-medium text-amber-700 dark:text-amber-300">
                    · invite pending
                  </span>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 shrink-0 px-2 text-rose-600 hover:text-rose-700"
                  disabled={teamInviteBusy}
                  onClick={() => void handleCancelTeamInvites(ev, p._id)}
                >
                  Cancel
                </Button>
              </li>
            ))}
            {pendingCommunity.map((p) => (
              <li
                key={`com-${p._id}`}
                className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs"
              >
                <span className="min-w-0 truncate font-semibold text-slate-700 dark:text-zinc-200">
                  {p.fullName || p.username || "Invitee"}
                  <span className="ml-1.5 font-medium text-amber-700 dark:text-amber-300">
                    · community approval
                  </span>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 shrink-0 px-2 text-rose-600 hover:text-rose-700"
                  disabled={teamInviteBusy}
                  onClick={() => void handleCancelTeamInvites(ev, p._id)}
                >
                  Cancel
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {team.isCaptain && !team.joinedCompetition && !ev.isRegistered ? (
            <>
              <Button
                type="button"
                size="sm"
                className="h-10 rounded-xl bg-gradient-to-r from-teal-600 to-sky-600 px-4 text-sm font-bold text-white shadow-sm disabled:opacity-55"
                disabled={
                  !team.canJoinCompetition || joining || teamInviteBusy || regClosed
                }
                onClick={() => void handleJoinCompetition(ev)}
              >
                {joining ? (
                  <>
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                    Joining…
                  </>
                ) : (
                  <>
                    <Trophy className="mr-1.5 h-4 w-4" />
                    Join Competition
                  </>
                )}
              </Button>
              {!team.canJoinCompetition ? (
                <p className="w-full text-[11px] leading-snug text-slate-500 dark:text-zinc-400">
                  {regClosed
                    ? "Competition started — invitations and replacements are closed."
                    : "Join Competition stays disabled until every teammate accepts and any community approvals land."}
                </p>
              ) : null}
            </>
          ) : null}
          {canManageInvites &&
          (pendingInvites.length > 0 || pendingCommunity.length > 0) ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={teamInviteBusy}
              onClick={() => void handleCancelTeamInvites(ev)}
            >
              Cancel all invites
            </Button>
          ) : null}
          {canManageInvites && openSlots > 0 ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={teamInviteBusy}
              onClick={() => openFreshInvitesPanel(ev)}
            >
              Invite replacement
            </Button>
          ) : null}
          {!regClosed &&
          !team.joinedCompetition &&
          !ev.isRegistered &&
          (ev.participationMode === "both" || ev.participationMode === "group") ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={teamInviteBusy || joining}
              onClick={() => void handleWithdrawTeam(ev)}
            >
              {ev.participationMode === "both" ? "Switch to individual" : "Withdraw team"}
            </Button>
          ) : null}
        </div>
      </div>
    );
  };

  /** Sync the leaderboard + scoring metadata from one API response. */
  const applyBoardResponse = React.useCallback(
    (res: Awaited<ReturnType<typeof getCompetitionLeaderboard>>) => {
      setLeaderboard(res.leaderboard || []);
      setBoardScoringSystem(
        res.scoringSystem === "points_table"
          ? "points_table"
          : res.scoringSystem === "quiz"
            ? "quiz"
            : "legacy"
      );
      setBoardJudgeScoreMode(res.competition?.judgeScoreMode === "free" ? "free" : "scale_1_10");
      setBoardRankMode(
        res.rankMode === "judges" || res.rankMode === "hybrid" ? res.rankMode : "engagement"
      );
      setBoardPointsConfig(res.pointsConfig ? normalizePointsConfig(res.pointsConfig) : null);
    },
    []
  );

  const openEventCompetition = React.useCallback(async (eventId: string) => {
    if (!entriesScreen) {
      const ev = eventsRef.current.find((e) => String(e._id) === String(eventId));
      const imageHint = String(
        ev?.coverImage || ev?.page?.profileImage || communityProfileImage || ""
      ).trim();
      router.push(
        connectEventPath(eventId, {
          pageId,
          image: /^https?:\/\//i.test(imageHint) ? imageHint : null,
        })
      );
      return;
    }
    const gen = ++competitionLoadGen.current;
    const isCurrent = () => gen === competitionLoadGen.current;
    try {
      setTab("events");
      setActiveEventId(eventId);
      setEntriesBoardTab("entries");
      setManageEventId(null);
      setBoardLoading(true);
      setEventEntries([]);
      setMyEntryEligibility(null);
      setLeaderboard([]);
      setEventEntriesPage(1);
      setEventEntriesHasMore(false);
      setEventEntriesLoading(true);
      const [res, entriesRes] = await Promise.all([
        getCompetitionLeaderboard(eventId),
        getCompetitionEntries(eventId, 1, 40).catch(() => null),
      ]);
      if (!isCurrent()) return;
      applyBoardResponse(res);
      setEventEntries(entriesRes?.entries || []);
      setMyEntryEligibility(entriesRes?.myEligibility ?? null);
      setEventEntriesPage(entriesRes?.pageNumber ?? 1);
      setEventEntriesHasMore(!!(entriesRes?.hasMore ?? entriesRes?.pagination?.hasMore));
      setEventEntriesLoading(false);
      setBoardLoading(false);
      const ev = eventsRef.current.find((e) => e._id === eventId);
      // The event list embeds a bare showcase (rank/ids only). Only skip the fetch when we
      // already hold a hydrated one (with user/post), otherwise winners render blank.
      const isHydrated = (sc?: { entries?: Array<{ user?: unknown; post?: unknown }> } | null) =>
        !!sc?.entries?.length && sc.entries.some((e) => !!e.user || !!e.post);
      const alreadyHaveShowcase =
        isHydrated(ev?.competition?.showcase) ||
        isHydrated(showcaseByEventRef.current[eventId]);
      if (!alreadyHaveShowcase) {
        try {
          const sc = await getCompetitionShowcase(eventId);
          if (isCurrent() && sc?.showcase) {
            setShowcaseByEvent((prev) => ({ ...prev, [eventId]: sc.showcase }));
          }
        } catch {
          /* no showcase yet */
        }
      }
    } catch (e) {
      if (!isCurrent()) return;
      // Events without a competition (meetups, treks) answer 404 here — that is expected, not an error.
      const status = (e as { response?: { status?: number } })?.response?.status;
      if (status !== 404) toast.error(getFriendlyErrorMessage(e));
      setLeaderboard([]);
      setEventEntries([]);
      setEventEntriesHasMore(false);
    } finally {
      if (isCurrent()) {
        setBoardLoading(false);
        setEventEntriesLoading(false);
      }
    }
  }, [entriesScreen, pageId, router, communityProfileImage, applyBoardResponse]);

  // Live board: refresh every ~8s while the event window is running (tab visible).
  React.useEffect(() => {
    if (!entriesScreen || !activeEventId) return undefined;
    const ev = events.find((e) => e._id === activeEventId);
    if (!ev || ev.status === "cancelled") return undefined;
    const startMs = ev.startsAt ? new Date(ev.startsAt).getTime() : NaN;
    const endMs = ev.endsAt ? new Date(ev.endsAt).getTime() : NaN;
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const now = Date.now();
      const running =
        (!Number.isFinite(startMs) || now >= startMs) && (!Number.isFinite(endMs) || now <= endMs);
      if (!running) return;
      void getCompetitionLeaderboard(activeEventId)
        .then((res) => applyBoardResponse(res))
        .catch(() => {
          /* keep the last good board */
        });
    }, LIVE_BOARD_POLL_MS);
    return () => clearInterval(id);
  }, [entriesScreen, activeEventId, events, applyBoardResponse]);

  const activeIsQuiz = React.useMemo(() => {
    const ev = activeEventId ? events.find((e) => e._id === activeEventId) : undefined;
    return boardScoringSystem === "quiz" || isQuizEventLike(ev);
  }, [activeEventId, events, boardScoringSystem]);

  // Quiz events have no media entries — land on the points table.
  React.useEffect(() => {
    if (activeIsQuiz && entriesBoardTab !== "standings") setEntriesBoardTab("standings");
  }, [activeIsQuiz, entriesBoardTab]);

  const startEntryUpload = React.useCallback(
    async (eventId: string, kind: AllowedEntryMedia, href: string) => {
      if (entryCheckKind) return;
      setEntryCheckKind(kind);
      try {
        const res = await getCompetitionEntryEligibility(eventId, kind);
        if (!res.ok) {
          toast.error(res.reason || "You can’t upload another entry for this event.");
          const entriesRes = await getCompetitionEntries(eventId, 1, 40).catch(() => null);
          if (entriesRes) {
            setEventEntries(entriesRes.entries || []);
            setMyEntryEligibility(entriesRes.myEligibility ?? null);
          }
          return;
        }
      } catch {
        // Network hiccup: the upload endpoint still enforces the quota.
      } finally {
        setEntryCheckKind(null);
      }
      router.push(href);
    },
    [entryCheckKind, router]
  );

  React.useEffect(() => {
    deepLinkEventHandled.current = false;
  }, [initialEventId]);

  // Dedicated entries page OR legacy deep link → standalone event screen.
  React.useEffect(() => {
    if (!enabled || !initialEventId || deepLinkEventHandled.current) return;
    if (!entriesScreen) {
      deepLinkEventHandled.current = true;
      router.replace(connectEventPath(String(initialEventId), { pageId }));
      return;
    }
    if (tab !== "events") {
      setTab("events");
      return;
    }
    if (loading) return;

    let cancelled = false;
    (async () => {
      const eid = String(initialEventId);
      try {
        const res = await getCommunityEvent(eid);
        if (cancelled) return;
        if (res?.event) {
          setEvents((prev) =>
            prev.some((e) => String(e._id) === String(res.event._id))
              ? prev
              : [res.event, ...prev]
          );
        }
      } catch {
        /* still open — board/entries may load by id */
      }
      if (cancelled) return;
      deepLinkEventHandled.current = true;
      await openEventCompetition(eid);
    })();

    return () => {
      cancelled = true;
    };
    // one-shot deep link
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, initialEventId, tab, loading, entriesScreen, pageId]);

  // --- Quiz readiness (starting soon / on hold / live) for the open detail or manage screen ---
  const [quizStatus, setQuizStatus] = React.useState<(QuizStatusInfo & { eventId: string }) | null>(null);
  const [releasingQuiz, setReleasingQuiz] = React.useState(false);
  const quizAlertedRef = React.useRef<Set<string>>(new Set());
  const detailQuizEventId = React.useMemo(() => {
    if (!entriesScreen || !activeEventId) return null;
    const ev = events.find((e) => e._id === activeEventId);
    if (!ev) return null;
    return isQuizMedia(normalizeAllowedMedia(ev.allowedEntryMedia || ev.competition?.allowedMedia))
      ? activeEventId
      : null;
  }, [entriesScreen, activeEventId, events]);
  const manageQuizEventId = React.useMemo(() => {
    if (!manageEventId) return null;
    const ev = events.find((e) => e._id === manageEventId);
    if (!ev) return null;
    return isQuizMedia(normalizeAllowedMedia(ev.allowedEntryMedia || ev.competition?.allowedMedia))
      ? manageEventId
      : null;
  }, [manageEventId, events]);
  const quizTargetId: string | null = manageQuizEventId || detailQuizEventId;

  const refreshQuizStatus = React.useCallback(async (id: string) => {
    try {
      const r = await getQuizStatus(id);
      const next = { eventId: id, availability: r.availability, isHost: r.isHost, hostAction: r.hostAction };
      setQuizStatus(next);
      return next;
    } catch {
      return null;
    }
  }, []);

  // --- Host-only setup gaps (scoring off, nobody joined) for the open detail / manage screen ---
  const [readiness, setReadiness] = React.useState<{ eventId: string; issues: EventReadinessIssue[] } | null>(null);
  const [readinessBusy, setReadinessBusy] = React.useState<string | null>(null);
  const readinessTargetId: string | null = manageEventId || (entriesScreen ? activeEventId : null);
  const refreshReadiness = React.useCallback(async (id: string) => {
    try {
      const r = await getEventReadiness(id);
      setReadiness({ eventId: id, issues: r.isHost ? r.issues || [] : [] });
    } catch {
      setReadiness(null);
    }
  }, []);
  React.useEffect(() => {
    if (!readinessTargetId) {
      setReadiness(null);
      return undefined;
    }
    void refreshReadiness(readinessTargetId);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshReadiness(readinessTargetId);
    }, 60000);
    return () => window.clearInterval(timer);
  }, [readinessTargetId, refreshReadiness]);

  const handleReadinessAction = async (eventId: string, issue: EventReadinessIssue) => {
    if (issue.action !== "start_competition" || readinessBusy) return;
    const ev = eventsRef.current.find((e) => e._id === eventId);
    const media = normalizeAllowedMedia(ev?.allowedEntryMedia || ev?.competition?.allowedMedia);
    const quizOnly = isQuizMedia(media);
    // Non-quiz events with no scoring yet: the host must choose how entries are ranked.
    if (!ev?.competition && !quizOnly) {
      setManageEventId(eventId);
      return;
    }
    setReadinessBusy(issue.code);
    try {
      await upsertEventCompetition(
        eventId,
        ev?.competition
          ? { enabled: true, submissionsOpen: true }
          : {
              enabled: true,
              scoringSystem: "quiz",
              rankBy: "likes",
              rankMode: "engagement",
              judgeScoreMode: "scale_1_10",
              judgeWeight: 50,
              allowedMedia: media,
              submissionsOpen: true,
              rulesText: "Quiz · each correct answer = 1 point. Ties broken by fastest completion time.",
            }
      );
      toast.success("Scoring is on — members can take part now.");
      await load();
      await refreshReadiness(eventId);
    } catch (e) {
      toast.error(getFriendlyErrorMessage(e));
    } finally {
      setReadinessBusy(null);
    }
  };

  const handleReleaseQuiz = async (id: string) => {
    if (releasingQuiz) return;
    setReleasingQuiz(true);
    try {
      const res = await releaseQuiz(id);
      const mins = res?.extendedMs ? Math.max(1, Math.round(res.extendedMs / 60000)) : 0;
      toast.success(
        mins
          ? `Quiz released — participants were notified. The end time moved out by ${mins} min.`
          : "Quiz released — participants were notified."
      );
      await refreshQuizStatus(id);
      void load();
    } catch (e) {
      toast.error(getFriendlyErrorMessage(e));
    } finally {
      setReleasingQuiz(false);
    }
  };

  const confirmReleaseQuiz = async (id: string) => {
    const ok = await confirm({
      title: "Release the quiz?",
      description:
        "Everyone registered is notified right away and can start. The end time moves out by the time the quiz was on hold, so nobody loses time.",
      confirmText: "Release quiz",
      cancelText: "Not yet",
    });
    if (ok) await handleReleaseQuiz(id);
  };

  const openQuizEditorFor = (id: string) => {
    const ev = eventsRef.current.find((e) => e._id === id);
    setQuizEditorEvent({ id, title: ev?.title || "Quiz" });
  };

  // Keep the status fresh while a quiz event is open, and nudge the host ONCE per state.
  React.useEffect(() => {
    if (!quizTargetId) {
      setQuizStatus(null);
      return undefined;
    }
    let alive = true;
    const check = async (announce: boolean) => {
      const r = await refreshQuizStatus(quizTargetId);
      if (!alive || !r || !announce || !r.isHost || !r.hostAction) return;
      const key = `${quizTargetId}:${r.hostAction}:${r.availability.state}`;
      if (quizAlertedRef.current.has(key)) return;
      quizAlertedRef.current.add(key);
      const releaseNow = r.hostAction === "release";
      const ok = await confirm({
        title: releaseNow ? "Quiz is waiting for you" : "Quiz questions missing",
        description: releaseNow
          ? "Your questions are saved, but participants are waiting. Release the quiz to open it for everyone."
          : r.availability.state === "scheduled"
            ? "This quiz has no questions yet. Add them before the start time so participants can begin on time."
            : "This quiz has started without questions, so participants are waiting. Add them now — the end time moves out by the delay so nobody loses time.",
        confirmText: releaseNow ? "Release quiz" : "Add questions",
        cancelText: "Later",
      });
      if (!ok || !alive) return;
      if (releaseNow) void handleReleaseQuiz(quizTargetId);
      else openQuizEditorFor(quizTargetId);
    };
    void check(true);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void check(false);
    }, 30000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quizTargetId, refreshQuizStatus]);

  if (!enabled) return null;

  const manageEvent = manageEventId ? events.find((e) => e._id === manageEventId) : undefined;
  const editingEvent = editingEventId
    ? events.find((e) => e._id === editingEventId)
    : undefined;
  /** After start: schedule + participation shape are frozen (matches backend). */
  const editAfterStartLocked = !!(
    editingEvent?.startsAt && new Date(editingEvent.startsAt).getTime() <= Date.now()
  );
  /** Snapshot of the form in the shape the pure validators expect. */
  const buildEventValidationInput = () => {
    const tz = normalizeTimeZone(eventTimeZone);
    const toMs = (v: string) => {
      if (!v.trim()) return null;
      const d = datetimeLocalToUtc(v.trim(), tz);
      return d && !Number.isNaN(d.getTime()) ? d.getTime() : null;
    };
    const quiz = isQuizMedia(eventAllowedMedia);
    return {
      basics: {
        title: eventTitle,
        description: eventDescription,
        location: eventLocation,
        maxParticipants: eventMax,
        startsMs: toMs(eventStarts),
        endsMs: toMs(eventEnds),
        requireFuture: !editingEventId,
        scheduleLocked: editAfterStartLocked,
      },
      join: {
        allowedMedia: eventAllowedMedia as string[],
        mode: quiz || editAfterStartLocked ? ("individual" as const) : eventMode,
        teamSize: eventTeamSize,
        maxParticipants: eventMax,
      },
      competition: {
        rulesEnabled: eventRulesEnabled,
        rulesText: eventRulesText,
        prizesEnabled: eventPrizesEnabled,
        prizeAmounts: eventPrizeAmounts,
        lockedAmounts: prizeLockedAmounts,
      },
    };
  };

  /** Show a validation failure in the card and jump to the step that owns it. */
  const failEventStep = (result: StepCheck) => {
    if (result.ok) return;
    setEventShowErrors(true);
    setEventFormError(result.message);
    setCreateEventStep(result.step);
    toast.error(result.message);
  };

  /** Move to `target`; going forward requires every step before it to be valid. */
  const goToEventStep = (target: EventFormStep) => {
    if (target > createEventStep) {
      const result = validateEventSteps((target - 1) as EventFormStep, buildEventValidationInput());
      if (!result.ok) {
        failEventStep(result);
        return;
      }
    }
    setEventFormError(null);
    setCreateEventStep(target);
  };

  const manageAllowedMedia = normalizeAllowedMedia(
    manageEvent?.allowedEntryMedia || manageEvent?.competition?.allowedMedia
  );
  const manageQuiz = isQuizMedia(manageAllowedMedia);

  const manageOthersOnly = isOthersOnlyMedia(manageAllowedMedia);

  const tabs: { key: Tab; label: string; icon: React.ReactNode }[] = eventsFocus
    ? [{ key: "events", label: "Events", icon: <Calendar className="h-3.5 w-3.5" /> }]
    : [
        { key: "chats", label: "Chats", icon: <MessageCircle className="h-3.5 w-3.5" /> },
        { key: "events", label: "Events", icon: <Calendar className="h-3.5 w-3.5" /> },
        { key: "find", label: "Find", icon: <Users className="h-3.5 w-3.5" /> },
      ];

  return (
    <section
      className={cn(
        "relative overflow-hidden",
        entriesScreen
          ? "mt-0 rounded-none border-0 bg-transparent shadow-none"
          : "mt-6 rounded-3xl border border-white/80 bg-gradient-to-br from-white via-slate-50/80 to-sky-50/40 shadow-[0_12px_40px_rgba(28,115,180,0.08)] dark:border-zinc-800 dark:from-zinc-900 dark:via-zinc-900 dark:to-zinc-900/90 dark:shadow-none"
      )}
    >
      {!entriesScreen ? (
      <div className="flex items-start justify-between gap-3 border-b border-slate-100/80 px-4 py-4 dark:border-zinc-800/80 sm:px-5">
        <div className="min-w-0 pr-2">
          <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-primary">Community</p>
          <h2 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-zinc-50">
            Spaces
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
            Chats, events, and people — all in one place
          </p>
        </div>
        {canManageStaff && tab === "chats" ? (
          <Button
            size="sm"
            className="h-9 shrink-0 rounded-full bg-gradient-to-r from-emerald-500 to-sky-600 px-3.5 text-xs font-semibold text-white shadow-sm"
            onClick={() => setShowCreateChat((v) => !v)}
          >
            <Plus className="mr-1 h-3.5 w-3.5" />
            New chat
          </Button>
        ) : null}
        {canManageStaff && tab === "events" ? (
          <Button
            size="sm"
            className="h-9 shrink-0 rounded-full bg-gradient-to-r from-emerald-500 to-teal-700 px-3.5 text-xs font-semibold text-white shadow-sm"
            onClick={() => {
              setShowCreateEvent((v) => {
                const next = !v;
                setCreateEventStep(0);
                        setEventShowErrors(false);
                        setEventFormError(null);
                if (next) {
                  setEditingEventId(null);
                  setEventTimeZone(getDeviceTimeZone());
                  setEventStarts("");
                  setEventEnds("");
                  setEventCoverStorageKey(null);
                  setEventCoverPreviewUri("");
                  setEventCoverUploading(false);
                  setEventCoverCleared(false);
                  setEventAllowedMedia([...DEFAULT_ALLOWED_ENTRY_MEDIA]);
                  setEventQuotaMode("per_type");
                  setEventMaxEntriesByType({ post: "1", short: "1", long_video: "1", other: "1", quiz: "1" });
                  resetPrizeRulesState();
                  setEventCompetitionEnabled(true);
                  setEventLegacyRankBy("judges");
                  setEventSubmissionsOpen(true);
                  setScoringSystemDraft("legacy");
                  setPointsConfigDraft(DEFAULT_POINTS_CONFIG);
                  setNewColumnLabel("");
                }
                return next;
              });
            }}
          >
            <Plus className="mr-1 h-3.5 w-3.5" />
            New event
          </Button>
        ) : null}
      </div>
      ) : null}

      {!entriesScreen && !eventsFocus ? (
        <div className="px-3 pt-3 sm:px-4">
          <div className="flex gap-1 rounded-xl bg-slate-100/90 p-1 dark:bg-zinc-800/70">
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={cn(
                  "flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition",
                  tab === t.key
                    ? "bg-white text-primary shadow-sm dark:bg-zinc-900 dark:text-primary"
                    : "text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                )}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className={cn(entriesScreen ? "p-0" : "p-3 sm:p-4")}>
        {loading &&
        ((tab === "chats" && groupChats.length === 0) ||
          (tab === "events" && events.length === 0) ||
          (tab === "find" && members.length === 0)) ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading…
          </div>
        ) : null}

        {!(loading && groupChats.length === 0) && tab === "chats" ? (
          <div className="space-y-3">
            {showCreateChat && canManageStaff ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-3 dark:border-zinc-700 dark:bg-zinc-800/40">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Create a chat space
                </p>
                <div className="flex flex-wrap items-end gap-2">
                  <Input
                    value={chatName}
                    onChange={(e) => setChatName(e.target.value)}
                    placeholder="Chat name"
                    className="max-w-xs bg-white dark:bg-zinc-900"
                  />
                  <select
                    className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-zinc-700 dark:bg-zinc-900"
                    value={chatPrivacy}
                    onChange={(e) => setChatPrivacy(e.target.value as "public" | "request" | "invite")}
                  >
                    <option value="public">Open to members</option>
                    <option value="request">Request to join</option>
                    <option value="invite">Invite only</option>
                  </select>
                  <Button
                    size="sm"
                    className="h-10"
                    onClick={async () => {
                      try {
                        await createGroupChat(pageId, {
                          name: chatName.trim(),
                          privacy: chatPrivacy,
                          requireJoinProof: chatPrivacy === "request",
                          proofPrompt:
                            chatPrivacy === "request" ? "Please provide membership proof" : "",
                        });
                        setChatName("");
                        setShowCreateChat(false);
                        toast.success("Group chat created");
                        await load();
                      } catch (e) {
                        toast.error(getFriendlyErrorMessage(e));
                      }
                    }}
                  >
                    Create
                  </Button>
                </div>
              </div>
            ) : null}

            {groupChats.length === 0 ? (
              <div className="rounded-xl border border-slate-100 bg-slate-50/60 px-4 py-10 text-center dark:border-zinc-800 dark:bg-zinc-800/30">
                <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <MessageCircle className="h-5 w-5" />
                </div>
                <p className="font-semibold text-slate-900 dark:text-zinc-50">No chats yet</p>
                <p className="mt-1 text-sm text-slate-500">
                  {canManageStaff
                    ? "Create a space for planning, updates, or hangouts."
                    : "Chats will appear here when the host opens them."}
                </p>
              </div>
            ) : (
              <ul className="max-h-[560px] divide-y divide-slate-100 overflow-y-auto overflow-x-hidden rounded-xl border border-slate-100 dark:divide-zinc-800 dark:border-zinc-800">
                {groupChats.map((g) => (
                  <li
                    key={g._id}
                    className="flex flex-wrap items-center gap-3 px-3 py-3.5 transition [content-visibility:auto] [contain-intrinsic-size:72px] hover:bg-slate-50/80 dark:hover:bg-zinc-800/40 sm:px-4"
                  >
                    <div
                      className={cn(
                        "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
                        g.isDefault
                          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                          : "bg-primary/10 text-primary"
                      )}
                    >
                      <PrivacyIcon privacy={g.privacy} isDefault={g.isDefault} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate font-semibold text-slate-900 dark:text-zinc-50">
                          {g.name}
                        </p>
                        {g.isDefault ? (
                          <span className="rounded-md bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                            Main
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
                        {PRIVACY_LABEL[g.privacy] || g.privacy}
                        {g.requireJoinProof ? " · proof" : ""} · {g.memberCount || 0} {(g.memberCount || 0) === 1 ? "member" : "members"}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {canModerate && g.privacy === "request" ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-8 text-xs"
                          onClick={async () => {
                            try {
                              const res = await listGroupJoinRequests(g._id);
                              setRequests(res.requests || []);
                            } catch (e) {
                              toast.error(getFriendlyErrorMessage(e));
                            }
                          }}
                        >
                          Requests
                        </Button>
                      ) : null}
                      {canModerate && g.privacy === "invite" ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-8 text-xs font-semibold text-primary"
                          onClick={() => {
                            setInviteGroupId(g._id);
                            setInviteQ("");
                            setInviteCandidates([]);
                          }}
                        >
                          Invite
                        </Button>
                      ) : null}
                      {g.isMember ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 rounded-full border-primary/20 bg-primary/5 px-3 text-xs font-semibold text-primary hover:bg-primary/10"
                          asChild
                        >
                          <Link href={`/chat/room/${g.chatId}`}>
                            Open
                            <ChevronRight className="ml-0.5 h-3.5 w-3.5" />
                          </Link>
                        </Button>
                      ) : isMember ? (
                        <Button
                          size="sm"
                          className="h-8 rounded-full px-3 text-xs"
                          disabled={
                            g.privacy === "invite" ||
                            !!g.joinRequestPending ||
                            joiningChatId === g._id
                          }
                          onClick={async () => {
                            if (joiningChatId) return;
                            setJoiningChatId(g._id);
                            try {
                              await joinGroupChat(g._id, {
                                proofText: g.requireJoinProof ? "Membership proof" : "",
                              });
                              toast.success(g.privacy === "request" ? "Request sent" : "Joined");
                              await load();
                            } catch (e) {
                              toast.error(getFriendlyErrorMessage(e));
                            } finally {
                              setJoiningChatId(null);
                            }
                          }}
                        >
                          {g.joinRequestPending
                            ? "Pending"
                            : g.privacy === "invite"
                              ? "Invite only"
                              : "Join"}
                        </Button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {requests.length > 0 ? (
              <div className="rounded-xl border border-slate-200 p-3 dark:border-zinc-700">
                <p className="mb-2 text-sm font-semibold">Pending join requests</p>
                {requests.map((r) => (
                  <div key={r._id} className="mb-2 flex items-center justify-between gap-2 text-sm">
                    <span>{r.userId?.fullName || r.userId?.username || "User"}</span>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        disabled={reviewingRequestId === r._id}
                        onClick={async () => {
                          if (reviewingRequestId) return;
                          setReviewingRequestId(r._id);
                          try {
                            await reviewGroupJoinRequest(r._id, "accept");
                            setRequests((prev) => prev.filter((x) => x._id !== r._id));
                            await load();
                          } finally {
                            setReviewingRequestId(null);
                          }
                        }}
                      >
                        Accept
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          const requesterName =
                            r.userId?.fullName || r.userId?.username || "this user";
                          const ok = await confirm({
                            title: "Reject join request?",
                            description: `${requesterName} will not be added to this group chat. They can request to join again later.`,
                            confirmText: "Reject request",
                            cancelText: "Go back",
                            variant: "destructive",
                          });
                          if (!ok) return;
                          if (reviewingRequestId) return;
                          setReviewingRequestId(r._id);
                          try {
                            await reviewGroupJoinRequest(r._id, "reject");
                            setRequests((prev) => prev.filter((x) => x._id !== r._id));
                          } finally {
                            setReviewingRequestId(null);
                          }
                        }}
                      >
                        Reject
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            {inviteGroupId ? (
              <div className="rounded-xl border border-slate-200 p-3 dark:border-zinc-700">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold">Invite to chat</p>
                  <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setInviteGroupId(null)}>
                    Close
                  </Button>
                </div>
                <div className="mb-2 flex gap-2">
                  <Input
                    value={inviteQ}
                    onChange={(e) => setInviteQ(e.target.value)}
                    placeholder="Search members"
                    className="max-w-sm"
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        void searchCommunityMembers(pageId, inviteQ.trim())
                          .then((res) => setInviteCandidates(res.members || []))
                          .catch((err) => toast.error(getFriendlyErrorMessage(err)));
                      }
                    }}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      try {
                        const res = await searchCommunityMembers(pageId, inviteQ.trim());
                        setInviteCandidates(res.members || []);
                      } catch (e) {
                        toast.error(getFriendlyErrorMessage(e));
                      }
                    }}
                  >
                    Search
                  </Button>
                </div>
                {inviteCandidates.map((m) => (
                  <div key={m._id} className="mb-2 flex items-center justify-between gap-2 text-sm">
                    <span>{m.fullName || m.username}</span>
                    <Button
                      size="sm"
                      onClick={async () => {
                        try {
                          await inviteToGroupChat(inviteGroupId, m._id);
                          toast.success("Invited");
                          setInviteGroupId(null);
                          await load();
                        } catch (e) {
                          toast.error(getFriendlyErrorMessage(e));
                        }
                      }}
                    >
                      Invite
                    </Button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {!(loading && events.length === 0) && tab === "events" ? (
          <div className="space-y-3">
            {showCreateEvent && canManageStaff && !entriesScreen ? (
              <div className="overflow-hidden rounded-3xl border border-emerald-200/70 bg-gradient-to-br from-emerald-50/60 to-white p-4 shadow-[0_8px_30px_rgba(22,163,74,0.10)] dark:border-emerald-900/40 dark:from-emerald-950/20 dark:to-zinc-900/40 dark:shadow-none sm:p-5">
                <EventCreateHero editing={!!editingEventId} step={createEventStep} />
                <EventWizardSteps
                  steps={["Basics", "Join", "Compete"]}
                  current={createEventStep}
                  onPressStep={(idx) => goToEventStep(idx as EventFormStep)}
                />
                {editingEventId ? (
                  <p className="mb-3 text-[11px] leading-relaxed text-slate-500 dark:text-zinc-400">
                    {editAfterStartLocked
                      ? "The event has started. Changes you save are announced in the event chat so everyone stays informed."
                      : "When you save, everyone in the event chat gets a message listing what changed (time, venue, rules…)."}
                  </p>
                ) : null}
                {eventFormError ? (
                  <div
                    role="alert"
                    className="mb-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs leading-relaxed text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{eventFormError}</span>
                  </div>
                ) : null}
                <div className="max-h-[min(62vh,560px)] overflow-y-auto overscroll-contain pr-1 [-webkit-overflow-scrolling:touch]">
                <div className="grid gap-3 sm:grid-cols-2">
                  {createEventStep === 0 ? (
                  <>
                  <div className="sm:col-span-2 flex items-center gap-3 rounded-2xl border border-slate-100 bg-slate-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-900/50">
                    <label className="relative h-[4.5rem] w-[4.5rem] shrink-0 cursor-pointer overflow-hidden rounded-2xl border border-slate-200 bg-emerald-500/10 dark:border-zinc-700 dark:bg-emerald-500/15">
                      {eventCoverPreviewUri ||
                      (!eventCoverCleared &&
                        communityProfileImage &&
                        /^https?:\/\//i.test(communityProfileImage)) ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={eventCoverPreviewUri || communityProfileImage || ""}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center text-slate-400">
                          <ImagePlus className="h-6 w-6" />
                        </span>
                      )}
                      <input
                        type="file"
                        accept="image/*"
                        className="absolute inset-0 cursor-pointer opacity-0"
                        disabled={eventCoverUploading || loading}
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (!file) return;
                          setEventCoverUploading(true);
                          try {
                            const preview = URL.createObjectURL(file);
                            setEventCoverPreviewUri(preview);
                            const up = await connectUploadContentImage(pageId, file);
                            if (!up.storageKey) throw new Error("Upload did not return a storage key");
                            setEventCoverStorageKey(up.storageKey);
                            setEventCoverCleared(false);
                            if (up.signedUrl) setEventCoverPreviewUri(up.signedUrl);
                          } catch (err) {
                            setEventCoverPreviewUri("");
                            setEventCoverStorageKey(null);
                            toast.error(getFriendlyErrorMessage(err));
                          } finally {
                            setEventCoverUploading(false);
                          }
                        }}
                      />
                      {eventCoverUploading ? (
                        <span className="absolute inset-0 flex items-center justify-center bg-slate-900/45">
                          <Loader2 className="h-5 w-5 animate-spin text-white" />
                        </span>
                      ) : null}
                    </label>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-900 dark:text-zinc-50">
                        Event image
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500 dark:text-zinc-400">
                        Optional. Defaults to the community profile photo if you skip this.
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <label className="cursor-pointer rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                          {eventCoverPreviewUri ? "Change" : "Upload"}
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            disabled={eventCoverUploading || loading}
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              e.target.value = "";
                              if (!file) return;
                              setEventCoverUploading(true);
                              try {
                                const preview = URL.createObjectURL(file);
                                setEventCoverPreviewUri(preview);
                                const up = await connectUploadContentImage(pageId, file);
                                if (!up.storageKey) throw new Error("Upload did not return a storage key");
                                setEventCoverStorageKey(up.storageKey);
                                setEventCoverCleared(false);
                                if (up.signedUrl) setEventCoverPreviewUri(up.signedUrl);
                              } catch (err) {
                                setEventCoverPreviewUri("");
                                setEventCoverStorageKey(null);
                                toast.error(getFriendlyErrorMessage(err));
                              } finally {
                                setEventCoverUploading(false);
                              }
                            }}
                          />
                        </label>
                        {eventCoverPreviewUri || eventCoverStorageKey ? (
                          <button
                            type="button"
                            className="rounded-full bg-slate-200/70 px-2.5 py-1 text-[11px] font-bold text-slate-600 dark:bg-zinc-800 dark:text-zinc-300"
                            onClick={() => {
                              setEventCoverStorageKey(null);
                              setEventCoverPreviewUri("");
                              setEventCoverCleared(true);
                            }}
                          >
                            Use community photo
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                  <label className="block sm:col-span-2">
                    <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Title
                    </span>
                    {(() => {
                      const titleCheck = validateEventTitle(eventTitle);
                      const showErr = !titleCheck.ok && (eventShowErrors || eventTitle.trim().length > 0);
                      return (
                        <>
                          <Input
                            value={eventTitle}
                            onChange={(e) => {
                              setEventTitle(e.target.value);
                              setEventFormError(null);
                            }}
                            placeholder="Event title"
                            maxLength={EVENT_LIMITS.TITLE_MAX}
                            aria-invalid={showErr}
                            className={`bg-white dark:bg-zinc-900 ${showErr ? "border-rose-400 focus-visible:ring-rose-300" : ""}`}
                          />
                          <span className="mt-1 flex justify-between gap-2 text-[11px]">
                            <span className={showErr ? "text-rose-600 dark:text-rose-400" : "text-slate-500"}>
                              {showErr && !titleCheck.ok
                                ? titleCheck.error
                                : "Required · at least 3 characters"}
                            </span>
                            <span className="text-slate-400">
                              {eventTitle.length}/{EVENT_LIMITS.TITLE_MAX}
                            </span>
                          </span>
                        </>
                      );
                    })()}
                  </label>
                  <label className="block sm:col-span-2">
                    <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Description
                    </span>
                    {(() => {
                      const descCheck = validateEventDescription(eventDescription);
                      const showErr = !descCheck.ok && eventDescription.trim().length > 0;
                      return (
                        <>
                          <Input
                            value={eventDescription}
                            onChange={(e) => {
                              setEventDescription(e.target.value);
                              setEventFormError(null);
                            }}
                            placeholder="Optional details for members"
                            maxLength={EVENT_LIMITS.DESCRIPTION_MAX}
                            aria-invalid={showErr}
                            className={`bg-white dark:bg-zinc-900 ${showErr ? "border-rose-400 focus-visible:ring-rose-300" : ""}`}
                          />
                          <span className="mt-1 flex justify-between gap-2 text-[11px]">
                            <span className="text-rose-600 dark:text-rose-400">
                              {showErr && !descCheck.ok ? descCheck.error : ""}
                            </span>
                            <span className="text-slate-400">
                              {eventDescription.length}/{EVENT_LIMITS.DESCRIPTION_MAX}
                            </span>
                          </span>
                        </>
                      );
                    })()}
                  </label>
                  {editAfterStartLocked ? (
                    <p className="sm:col-span-2 text-[11px] leading-relaxed text-amber-700 dark:text-amber-400">
                      Start and end times are locked — the event has already started.
                    </p>
                  ) : null}
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Starts
                    </span>
                    <Input
                      type="datetime-local"
                      value={eventStarts}
                      onChange={(e) => {
                        const next = e.target.value;
                        setEventFormError(null);
                        // Keep the event length when the start moves; never leave end <= start.
                        const tz = normalizeTimeZone(eventTimeZone);
                        const nextMs = next ? datetimeLocalToUtc(next, tz).getTime() : NaN;
                        const endMs = eventEnds ? datetimeLocalToUtc(eventEnds, tz).getTime() : NaN;
                        const prevMs = eventStarts ? datetimeLocalToUtc(eventStarts, tz).getTime() : NaN;
                        if (Number.isFinite(nextMs) && (!Number.isFinite(endMs) || endMs <= nextMs)) {
                          const span =
                            Number.isFinite(endMs) && Number.isFinite(prevMs) && endMs > prevMs
                              ? endMs - prevMs
                              : 2 * 60 * 60 * 1000;
                          setEventEnds(utcToDatetimeLocal(new Date(nextMs + span).toISOString(), tz));
                        }
                        setEventStarts(next);
                      }}
                      disabled={editAfterStartLocked}
                      className="bg-white disabled:opacity-60 dark:bg-zinc-900"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Ends
                    </span>
                    <Input
                      type="datetime-local"
                      value={eventEnds}
                      onChange={(e) => {
                        setEventFormError(null);
                        setEventEnds(e.target.value);
                      }}
                      disabled={editAfterStartLocked}
                      className="bg-white disabled:opacity-60 dark:bg-zinc-900"
                    />
                  </label>
                  <div className="block sm:col-span-2">
                    <TimeZonePicker value={eventTimeZone} onChange={setEventTimeZone} />
                    {eventStarts ? (
                      <p className="mt-2 text-[11px] text-slate-500 dark:text-zinc-400">
                        Preview:{" "}
                        <span className="font-semibold text-slate-800 dark:text-zinc-100">
                          {formatEventDateTime(
                            datetimeLocalToUtc(eventStarts, eventTimeZone),
                            eventTimeZone
                          )}
                        </span>
                      </p>
                    ) : null}
                    <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500 dark:text-zinc-400">
                      {editAfterStartLocked
                        ? "Schedule is fixed after the event starts. Timezone label still shows on the card."
                        : "Search any city or country (Lisbon, Romania, IST…). You can reschedule until the event starts."}
                    </p>
                  </div>
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Location
                    </span>
                    {(() => {
                      const locCheck = validateEventLocation(eventLocation);
                      const showErr = !locCheck.ok && eventLocation.trim().length > 0;
                      return (
                        <>
                          <Input
                            value={eventLocation}
                            onChange={(e) => {
                              setEventLocation(e.target.value);
                              setEventFormError(null);
                            }}
                            placeholder="Venue or address (optional)"
                            maxLength={EVENT_LIMITS.LOCATION_MAX}
                            aria-invalid={showErr}
                            className={`bg-white dark:bg-zinc-900 ${showErr ? "border-rose-400 focus-visible:ring-rose-300" : ""}`}
                          />
                          {showErr && !locCheck.ok ? (
                            <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">
                              {locCheck.error}
                            </p>
                          ) : null}
                        </>
                      );
                    })()}
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Max participants
                    </span>
                    <Input
                      type="text"
                      inputMode="numeric"
                      value={eventMax}
                      onChange={(e) => {
                        setEventMax(e.target.value.replace(/[^\d]/g, "").replace(/^0+/, "").slice(0, 6));
                        setEventFormError(null);
                      }}
                      placeholder="Unlimited if empty"
                      maxLength={6}
                      className="bg-white dark:bg-zinc-900"
                    />
                    {(() => {
                      const maxCheck = validateMaxParticipants(eventMax);
                      return !maxCheck.ok ? (
                        <p className="mt-1 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                          {maxCheck.error}
                        </p>
                      ) : null;
                    })()}
                    <p className="mt-1 text-[11px] text-slate-500">
                      Total people who can register. For teams, must equal members per team × teams.
                    </p>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Who can see it
                    </span>
                    <select
                      className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-zinc-700 dark:bg-zinc-900"
                      value={eventVisibility}
                      onChange={(e) =>
                        setEventVisibility(e.target.value as "public" | "members" | "private")
                      }
                    >
                      <option value="members">Members only</option>
                      <option value="public">Public (anyone can view)</option>
                      <option value="private">Invite / request to see</option>
                    </select>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Joining still requires being a community member with registration open.
                    </p>
                  </label>
                  </>
                  ) : null}

                  {createEventStep === 1 ? (
                  <>
                  <label className="block sm:col-span-2">
                    <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Who can join
                    </span>
                    <select
                      className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900"
                      value={isQuizMedia(eventAllowedMedia) ? "individual" : eventMode}
                      disabled={editAfterStartLocked || isQuizMedia(eventAllowedMedia)}
                      onChange={(e) =>
                        setEventMode(e.target.value as "individual" | "group" | "both")
                      }
                    >
                      <option value="individual">Individual — community members, solo</option>
                      <option value="group" disabled={isQuizMedia(eventAllowedMedia)}>
                        Team — community members in teams only
                      </option>
                      <option value="both" disabled={isQuizMedia(eventAllowedMedia)}>
                        Both — solo or team
                      </option>
                    </select>
                    {editAfterStartLocked ? (
                      <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                        Who can join is locked after the event starts.
                      </p>
                    ) : isQuizMedia(eventAllowedMedia) ? (
                      <p className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-400">
                        Quiz events are individual only. Participants can start and finish the quiz
                        anytime between the event start and end.
                      </p>
                    ) : null}
                  </label>
                  {!isQuizMedia(eventAllowedMedia) && (eventMode === "group" || eventMode === "both") ? (
                    <label className="block sm:col-span-2">
                      <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Members per team
                      </span>
                      <Input
                        type="number"
                        min={2}
                        max={50}
                        value={eventTeamSize}
                        onChange={(e) => {
                          setEventTeamSize(e.target.value.replace(/[^\d]/g, "").slice(0, 2));
                          setEventFormError(null);
                        }}
                        disabled={editAfterStartLocked}
                        className="bg-white disabled:opacity-60 dark:bg-zinc-900"
                      />
                      {(() => {
                        const size = Math.max(2, Number(eventTeamSize) || 2);
                        const max = eventMax.trim() ? Number(eventMax.trim()) : null;
                        if (max != null && Number.isFinite(max) && max >= size && max % size === 0) {
                          return (
                            <p className="mt-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                              Fits {max / size} team{max / size === 1 ? "" : "s"} ({size} ×{" "}
                              {max / size} = {max})
                            </p>
                          );
                        }
                        if (max != null && Number.isFinite(max)) {
                          return (
                            <p className="mt-1 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                              Max participants must be a multiple of {size} (e.g. {size * 2},{" "}
                              {size * 3}, {size * 4})
                            </p>
                          );
                        }
                        return (
                          <p className="mt-1 text-[11px] text-slate-500">
                            Every team needs exactly this many people. Set max participants to a
                            multiple of {size}.
                          </p>
                        );
                      })()}
                    </label>
                  ) : null}
                  <div className="sm:col-span-2">
                    <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Allowed entries
                    </span>
                    <p className="mb-2 text-xs text-slate-500">
                      {editAfterStartLocked
                        ? "Entry types are locked after the event starts."
                        : "Defaults to Others. Select types, then set how many of each a member can upload. Quiz replaces all other types."}
                    </p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                      {(
                        [
                          { key: "post" as const, label: "Posts", hint: "Feed photos" },
                          { key: "short" as const, label: "Shorts", hint: "Short videos" },
                          { key: "long_video" as const, label: "Videos", hint: "Long videos" },
                          { key: "other" as const, label: "Others", hint: "Score cards, etc." },
                          { key: "quiz" as const, label: "Quiz", hint: "Timed MCQ — exclusive" },
                        ] as const
                      ).map((opt) => {
                        const active = eventAllowedMedia.includes(opt.key);
                        const limit = Math.max(
                          1,
                          Math.min(20, Number(eventMaxEntriesByType[opt.key]) || 1)
                        );
                        return (
                          <div
                            key={opt.key}
                            className={cn(
                              "relative rounded-2xl border px-3 py-3 text-left transition",
                              editAfterStartLocked && "opacity-60",
                              active
                                ? "border-emerald-400/70 bg-emerald-50 text-emerald-900 dark:border-emerald-500/50 dark:bg-emerald-950/30 dark:text-emerald-100"
                                : "border-slate-200 bg-white text-slate-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                            )}
                          >
                            <button
                              type="button"
                              className="w-full text-left"
                              disabled={editAfterStartLocked}
                              onClick={() => {
                                if (editAfterStartLocked) return;
                                if (opt.key === "quiz") {
                                  // Quiz is exclusive: clears the others and forces Individual.
                                  if (isQuizMedia(eventAllowedMedia)) {
                                    setEventAllowedMedia([...DEFAULT_ALLOWED_ENTRY_MEDIA]);
                                  } else {
                                    setEventAllowedMedia(["quiz"]);
                                    setEventMode("individual");
                                  }
                                  return;
                                }
                                setEventAllowedMedia((prev) => {
                                  const classic: AllowedEntryMedia[] = prev.filter((k) => k !== "quiz");
                                  if (classic.includes(opt.key)) {
                                    return classic.filter((k) => k !== opt.key);
                                  }
                                  return ALL_ENTRY_MEDIA.filter(
                                    (k) => k === opt.key || classic.includes(k)
                                  );
                                });
                              }}
                            >
                              {active ? (
                                <span className="absolute right-2 top-2 inline-flex h-4 w-4 items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm shadow-emerald-600/30">
                                  <Check className="h-2.5 w-2.5 stroke-[3]" />
                                </span>
                              ) : null}
                              <span className="block text-sm font-semibold">{opt.label}</span>
                              <span
                                className={cn(
                                  "mt-0.5 block text-[11px]",
                                  active
                                    ? "text-emerald-700/80 dark:text-emerald-300/80"
                                    : "text-slate-500 dark:text-zinc-400"
                                )}
                              >
                                {opt.hint}
                              </span>
                            </button>
                            {active && opt.key !== "quiz" && !editAfterStartLocked ? (
                              <div className="mt-2 flex items-center justify-center gap-2">
                                <button
                                  type="button"
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-emerald-300/70 text-sm font-bold dark:border-emerald-700"
                                  onClick={() =>
                                    setEventMaxEntriesByType((prev) => ({
                                      ...prev,
                                      [opt.key]: String(Math.max(1, limit - 1)),
                                    }))
                                  }
                                >
                                  −
                                </button>
                                <span className="min-w-[1.25rem] text-center text-sm font-extrabold">
                                  {limit}
                                </span>
                                <button
                                  type="button"
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-emerald-300/70 text-sm font-bold dark:border-emerald-700"
                                  onClick={() =>
                                    setEventMaxEntriesByType((prev) => ({
                                      ...prev,
                                      [opt.key]: String(Math.min(20, limit + 1)),
                                    }))
                                  }
                                >
                                  +
                                </button>
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  <p className="sm:col-span-2 text-[11px] text-slate-500 dark:text-zinc-400">
                    Registration stays open after create. Close it anytime from Manage event.
                  </p>
                  </>
                  ) : null}

                  {createEventStep === 2 ? (
                  <div className="space-y-3 rounded-2xl border border-slate-200/70 bg-white/80 p-4 shadow-sm sm:col-span-2 dark:border-zinc-700 dark:bg-zinc-900/50">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Competition
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
                        Same options as Manage event — configure ranking when you create or edit.
                      </p>
                    </div>
                    <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-zinc-300">
                      <input
                        type="checkbox"
                        checked={eventCompetitionEnabled}
                        onChange={(e) => setEventCompetitionEnabled(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300"
                      />
                      Enable scoring system
                    </label>
                    {eventCompetitionEnabled ? (
                      <div className="space-y-3">
                        {/* NEXT RELEASE: uncomment Scoring system tabs (Ranking | Points table). */}
                        {false && (
                        <div className="flex flex-wrap gap-2">
                          {(
                            [
                              { key: "legacy" as const, label: "Ranking" },
                              { key: "points_table" as const, label: "Points table" },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.key}
                              type="button"
                              onClick={() => setScoringSystemDraft(opt.key)}
                              className={cn(
                                "rounded-full border px-3 py-1.5 text-xs font-semibold transition",
                                scoringSystemDraft === opt.key
                                  ? "border-emerald-500 bg-emerald-50 text-emerald-700 dark:border-emerald-400 dark:bg-emerald-950/40 dark:text-emerald-300"
                                  : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300"
                              )}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                        )}
                        {isQuizMedia(eventAllowedMedia) ? (
                          <QuizScoringCard note="Add questions after creating, or anytime before the start." />
                        ) : scoringSystemDraft === "legacy" ? (
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap gap-2">
                              {(
                                [
                                  { key: "judges" as const, label: "Rank by judge scores" },
                                  { key: "likes" as const, label: "Rank by likes" },
                                  { key: "views" as const, label: "Rank by views" },
                                ] as const
                              ).map((opt) => {
                                const onlyOthers = isOthersOnlyMedia(eventAllowedMedia);
                                const disabled = onlyOthers && opt.key !== "judges";
                                const selected = onlyOthers
                                  ? opt.key === "judges"
                                  : eventLegacyRankBy === opt.key;
                                return (
                                  <button
                                    key={opt.key}
                                    type="button"
                                    disabled={disabled}
                                    onClick={() => setEventLegacyRankBy(opt.key)}
                                    className={cn(
                                      "rounded-full border px-3 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40",
                                      selected
                                        ? "border-emerald-500 bg-emerald-50 text-emerald-800 dark:border-emerald-400 dark:bg-emerald-950/30 dark:text-emerald-300"
                                        : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300"
                                    )}
                                  >
                                    {opt.label}
                                  </button>
                                );
                              })}
                            </div>
                            {isOthersOnlyMedia(eventAllowedMedia) ? (
                              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                                Others-only events are ranked by judge scores. Judges can enter any
                                number as a score (not limited to 1–10).
                              </p>
                            ) : null}
                          </div>
                        ) : (
                          <div className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-zinc-700">
                            <p className="text-sm font-semibold text-slate-800 dark:text-zinc-100">
                              Build your awards table
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {POINTS_PRESETS.map((preset) => (
                                <button
                                  key={preset.label}
                                  type="button"
                                  onClick={() =>
                                    setPointsConfigDraft(
                                      normalizePointsConfig({
                                        ...pointsConfigDraft,
                                        places: preset.places,
                                        placePoints: preset.placePoints,
                                        views: {
                                          ...pointsConfigDraft.views,
                                          enabled: true,
                                          method:
                                            preset.viewsMethod || pointsConfigDraft.views.method,
                                        },
                                        likes: {
                                          ...pointsConfigDraft.likes,
                                          enabled: true,
                                          method:
                                            preset.likesMethod || pointsConfigDraft.likes.method,
                                        },
                                      })
                                    )
                                  }
                                  className="rounded-full border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:border-zinc-700 dark:text-zinc-300"
                                >
                                  {preset.label}
                                </button>
                              ))}
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-semibold text-slate-800 dark:text-zinc-100">
                                Award places ({pointsConfigDraft.places})
                              </span>
                              <div className="flex gap-1">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-7 w-7 p-0"
                                  onClick={() =>
                                    setPointsConfigDraft((prev) =>
                                      normalizePointsConfig({
                                        ...prev,
                                        places: Math.max(3, prev.places - 1),
                                      })
                                    )
                                  }
                                >
                                  −
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-7 w-7 p-0"
                                  onClick={() =>
                                    setPointsConfigDraft((prev) =>
                                      normalizePointsConfig({
                                        ...prev,
                                        places: Math.min(20, prev.places + 1),
                                      })
                                    )
                                  }
                                >
                                  +
                                </Button>
                              </div>
                            </div>
                            <div className="space-y-1.5">
                              {pointsConfigDraft.placePoints.map((pts, idx) => (
                                <div
                                  key={`web-create-place-${idx}`}
                                  className="flex items-center gap-2"
                                >
                                  <span className="w-10 text-xs font-semibold text-slate-500">
                                    {idx === 0
                                      ? "1st"
                                      : idx === 1
                                        ? "2nd"
                                        : idx === 2
                                          ? "3rd"
                                          : `${idx + 1}th`}
                                  </span>
                                  <Input
                                    type="number"
                                    min={0}
                                    value={pts}
                                    onChange={(e) => {
                                      const n = Math.max(
                                        0,
                                        Math.round(Number(e.target.value) || 0)
                                      );
                                      setPointsConfigDraft((prev) => {
                                        const placePoints = [...prev.placePoints];
                                        placePoints[idx] = n;
                                        return { ...prev, placePoints };
                                      });
                                    }}
                                    className="h-8 w-24 bg-white dark:bg-zinc-900"
                                  />
                                </div>
                              ))}
                            </div>
                            <div className="space-y-2">
                              {(
                                [
                                  { key: "views" as const, label: "Views" },
                                  { key: "likes" as const, label: "Likes" },
                                ] as const
                              ).map((axis) => {
                                const cfg = pointsConfigDraft[axis.key];
                                return (
                                  <div key={`web-create-${axis.key}`} className="space-y-1">
                                    <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-zinc-300">
                                      <input
                                        type="checkbox"
                                        checked={cfg.enabled}
                                        onChange={() =>
                                          setPointsConfigDraft((prev) => ({
                                            ...prev,
                                            [axis.key]: {
                                              ...prev[axis.key],
                                              enabled: !prev[axis.key].enabled,
                                            },
                                          }))
                                        }
                                        className="h-4 w-4 rounded border-slate-300"
                                      />
                                      {axis.label} axis
                                    </label>
                                    {cfg.enabled ? (
                                      <div className="ml-6 flex gap-2">
                                        {(["absolute", "ratio"] as const).map((method) => (
                                          <button
                                            key={method}
                                            type="button"
                                            onClick={() =>
                                              setPointsConfigDraft((prev) => ({
                                                ...prev,
                                                [axis.key]: { ...prev[axis.key], method },
                                              }))
                                            }
                                            className={cn(
                                              "rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize",
                                              cfg.method === method
                                                ? "border-emerald-500 text-emerald-700 dark:border-emerald-400 dark:text-emerald-300"
                                                : "border-slate-200 text-slate-500 dark:border-zinc-700"
                                            )}
                                          >
                                            {method}
                                          </button>
                                        ))}
                                      </div>
                                    ) : null}
                                  </div>
                                );
                              })}
                              <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-zinc-300">
                                <input
                                  type="checkbox"
                                  checked={pointsConfigDraft.creative.enabled}
                                  onChange={() =>
                                    setPointsConfigDraft((prev) => ({
                                      ...prev,
                                      creative: { enabled: !prev.creative.enabled },
                                    }))
                                  }
                                  className="h-4 w-4 rounded border-slate-300"
                                />
                                Creative axis (score entries later)
                              </label>
                            </div>
                            <div className="space-y-2">
                              <p className="text-xs font-semibold text-slate-500">
                                Custom columns (
                                {(pointsConfigDraft.customColumns || []).length}/
                                {MAX_CUSTOM_COLUMNS})
                              </p>
                              {(pointsConfigDraft.customColumns || []).map((col) => (
                                <div key={col.id} className="flex items-center gap-2">
                                  <input
                                    type="checkbox"
                                    checked={col.enabled}
                                    onChange={() =>
                                      setPointsConfigDraft((prev) => ({
                                        ...prev,
                                        customColumns: (prev.customColumns || []).map((c) =>
                                          c.id === col.id ? { ...c, enabled: !c.enabled } : c
                                        ),
                                      }))
                                    }
                                    className="h-4 w-4 rounded border-slate-300"
                                  />
                                  <Input
                                    value={col.label}
                                    onChange={(e) =>
                                      setPointsConfigDraft((prev) => ({
                                        ...prev,
                                        customColumns: (prev.customColumns || []).map((c) =>
                                          c.id === col.id
                                            ? { ...c, label: e.target.value.slice(0, 40) }
                                            : c
                                        ),
                                      }))
                                    }
                                    className="h-8 flex-1 bg-white dark:bg-zinc-900"
                                  />
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    className="h-8 px-2 text-xs text-red-600"
                                    onClick={async () => {
                                      const ok = await confirm({
                                        title: "Remove this column?",
                                        description: `"${col.label || "Untitled"}" will be removed from your draft points table.`,
                                        confirmText: "Remove column",
                                        cancelText: "Keep column",
                                        variant: "destructive",
                                      });
                                      if (!ok) return;
                                      setPointsConfigDraft((prev) => ({
                                        ...prev,
                                        customColumns: (prev.customColumns || []).filter(
                                          (c) => c.id !== col.id
                                        ),
                                      }));
                                    }}
                                  >
                                    Remove
                                  </Button>
                                </div>
                              ))}
                              {(pointsConfigDraft.customColumns || []).length <
                              MAX_CUSTOM_COLUMNS ? (
                                <div className="flex gap-2">
                                  <Input
                                    value={newColumnLabel}
                                    onChange={(e) => setNewColumnLabel(e.target.value)}
                                    placeholder="New column e.g. Wins"
                                    className="h-8 flex-1 bg-white dark:bg-zinc-900"
                                  />
                                  <Button
                                    type="button"
                                    size="sm"
                                    className="h-8"
                                    onClick={() => {
                                      const label = newColumnLabel.trim().slice(0, 40);
                                      if (!label) {
                                        toast.error("Type a column name first");
                                        return;
                                      }
                                      setPointsConfigDraft((prev) => {
                                        const cols = [...(prev.customColumns || [])];
                                        if (cols.length >= MAX_CUSTOM_COLUMNS) return prev;
                                        cols.push({
                                          id: makeLocalColumnId(),
                                          label,
                                          enabled: true,
                                        });
                                        return { ...prev, customColumns: cols };
                                      });
                                      setNewColumnLabel("");
                                    }}
                                  >
                                    Add
                                  </Button>
                                </div>
                              ) : null}
                            </div>
                          </div>
                        )}
                        <EntryWindowChips />
                      </div>
                    ) : null}
                  </div>
                  ) : null}
                  {createEventStep === 2 ? (
                    <div className="space-y-3 rounded-2xl border border-slate-200/70 bg-white/80 p-4 shadow-sm sm:col-span-2 dark:border-zinc-700 dark:bg-zinc-900/50">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Rules &amp; prizes
                        </p>
                        <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
                          Shown on the event page under the Prizes | Rules tabs.
                        </p>
                      </div>
                      <PrizeRulesEditor
                        rulesEnabled={eventRulesEnabled}
                        onRulesEnabled={setEventRulesEnabled}
                        rulesText={eventRulesText}
                        onRulesText={setEventRulesText}
                        prizesEnabled={eventPrizesEnabled}
                        onPrizesEnabled={setEventPrizesEnabled}
                        prizeCurrency={eventPrizeCurrency}
                        onPrizeCurrency={setEventPrizeCurrency}
                        prizeAmounts={eventPrizeAmounts}
                        onPrizeAmounts={setEventPrizeAmounts}
                        lockedAmounts={prizeLockedAmounts}
                      />
                    </div>
                  ) : null}
                  </div>
                </div>

                  <div className="mt-1 flex flex-wrap items-center gap-2 border-t border-emerald-200/70 pt-4 dark:border-emerald-900/30">
                    {createEventStep > 0 ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-10 rounded-full px-4"
                        disabled={savingEvent}
                        onClick={() => goToEventStep(Math.max(0, createEventStep - 1) as EventFormStep)}
                      >
                        Back
                      </Button>
                    ) : null}
                    {createEventStep < 2 ? (
                      <Button
                        type="button"
                        size="sm"
                        className="h-10 rounded-full bg-gradient-to-r from-emerald-500 to-teal-700 px-5 text-white"
                        onClick={() => goToEventStep(Math.min(2, createEventStep + 1) as EventFormStep)}
                      >
                        Next
                      </Button>
                    ) : null}
                    {createEventStep === 2 ? (
                    <Button
                      size="sm"
                      className="h-10 rounded-full bg-gradient-to-r from-emerald-500 to-teal-700 px-5 text-white"
                      disabled={savingEvent}
                      onClick={async () => {
                        if (savingEventRef.current) return;
                        savingEventRef.current = true;
                        setSavingEvent(true);
                        try {
                          const validation = validateEventSteps(2, buildEventValidationInput());
                          if (!validation.ok) {
                            failEventStep(validation);
                            return;
                          }
                          setEventFormError(null);
                          const tz = normalizeTimeZone(eventTimeZone);
                          const startsAt = datetimeLocalToUtc(eventStarts, tz);
                          const endsAt = datetimeLocalToUtc(eventEnds.trim(), tz);
                          const editingStarted =
                            !!editingEventId &&
                            !!editingEvent?.startsAt &&
                            new Date(editingEvent.startsAt).getTime() <= Date.now();
                          const quizEvent = isQuizMedia(eventAllowedMedia);
                          const othersOnly = isOthersOnlyMedia(eventAllowedMedia);
                          // Quiz is individual-only.
                          const effectiveMode: "individual" | "group" | "both" = quizEvent
                            ? "individual"
                            : eventMode;
                          const prizeAmountsNum = eventPrizeAmounts.map((v) => Number(v));
                          const prizeRules = {
                            prizesEnabled: eventPrizesEnabled,
                            prizeCurrency: eventPrizeCurrency || "INR",
                            prizePlaces: eventPrizesEnabled
                              ? prizeAmountsNum.map((amount, i) => ({
                                  place: i + 1,
                                  amount: Number.isFinite(amount) ? amount : 0,
                                }))
                              : [],
                            rulesEnabled: eventRulesEnabled,
                            rulesText: eventRulesEnabled ? eventRulesText.trim() : "",
                          };
                          const needsTeam = effectiveMode === "group" || effectiveMode === "both";
                          const teamSizeNum = Math.max(2, Math.min(50, Number(eventTeamSize) || 2));
                          const maxCheck = validateMaxParticipants(eventMax);
                          const maxNum = maxCheck.ok ? maxCheck.value : null;
                          const cleanTitle = validateEventTitle(eventTitle);
                          const cleanTitleValue = cleanTitle.ok ? cleanTitle.value : eventTitle.trim();
                          const cleanDescription = validateEventDescription(eventDescription);
                          const cleanLocation = validateEventLocation(eventLocation);
                          const maxEntriesByType = {
                            post: Math.max(
                              1,
                              Math.min(20, Number(eventMaxEntriesByType.post) || 1)
                            ),
                            short: Math.max(
                              1,
                              Math.min(20, Number(eventMaxEntriesByType.short) || 1)
                            ),
                            long_video: Math.max(
                              1,
                              Math.min(20, Number(eventMaxEntriesByType.long_video) || 1)
                            ),
                            other: Math.max(
                              1,
                              Math.min(20, Number(eventMaxEntriesByType.other) || 1)
                            ),
                            quiz: 1,
                          };
                          const quota = {
                            entryQuotaMode: "per_type" as const,
                            maxEntriesTotal: Math.max(
                              1,
                              eventAllowedMedia.reduce(
                                (sum, k) => sum + (maxEntriesByType[k] || 1),
                                0
                              )
                            ),
                            maxEntriesByType,
                          };
                          const payload: Record<string, unknown> = {
                            title: cleanTitleValue,
                            description: cleanDescription.ok ? cleanDescription.value : "",
                            timezone: tz,
                            location: { address: cleanLocation.ok ? cleanLocation.value : "" },
                            maxParticipants: maxNum,
                            visibility: eventVisibility,
                            ...prizeRules,
                            registrationOpen: eventRegistrationOpen,
                          };
                          if (editingStarted) {
                            // Schedule + participation shape locked after start — omit so we don't trip the API.
                          } else {
                            payload.startsAt = startsAt.toISOString();
                            payload.endsAt = endsAt.toISOString();
                            payload.teamSize = needsTeam ? teamSizeNum : null;
                            payload.participationMode = effectiveMode;
                            payload.allowedEntryMedia = eventAllowedMedia;
                            Object.assign(payload, quota);
                          }
                          if (!editingEventId) {
                            payload.idempotencyKey = eventIdempotencyKeyRef.current;
                          }
                          if (eventCoverStorageKey) {
                            payload.coverImage = eventCoverStorageKey;
                          } else if (eventCoverCleared) {
                            payload.coverImage = "";
                          }
                          let savedEventId = editingEventId;
                          let reconcileNote: string | null = null;
                          let createdQuizEventId: string | null = null;
                          const createdQuizTitle = cleanTitleValue;
                          if (editingEventId) {
                            const updated = await updateCommunityEvent(editingEventId, payload);
                            savedEventId = updated?.event?._id || editingEventId;
                            const r = updated?.participationReconcile;
                            if (r?.eventCancelled) {
                              reconcileNote =
                                "Event cancelled. Teams and open registrations were cleared and participants were notified.";
                            } else if (r?.registrationClosed) {
                              reconcileNote =
                                "Registration closed. Pending team invites were cleared and engaged members were notified.";
                            } else if (
                              r?.modeChanged &&
                              effectiveMode === "individual" &&
                              (r.teamsWithdrawn || 0) > 0
                            ) {
                              reconcileNote =
                                "Event is now individual only. Existing teams were cleared and teammates were notified.";
                            } else if (
                              r?.modeChanged &&
                              effectiveMode === "group" &&
                              (r.individualRegsCleared || 0) > 0
                            ) {
                              reconcileNote =
                                "Event is now team only. Individual registrations were cleared and members were notified.";
                            } else if (r?.teamSizeChanged) {
                              reconcileNote =
                                "Team size updated. Forming teams were adjusted and members were notified.";
                            } else if (r?.modeChanged || r?.visibilityChanged) {
                              reconcileNote =
                                "Event settings updated — affected members were notified.";
                            }
                          } else {
                            const created = await createCommunityEvent(pageId, payload);
                            savedEventId = created?.event?._id || null;
                            if (quizEvent && savedEventId) createdQuizEventId = savedEventId;
                          }
                          if (savedEventId) {
                            const eventId = savedEventId;
                            const allowedMedia = normalizeAllowedMedia(eventAllowedMedia);
                            const quotaHint =
                              eventQuotaMode === "per_type"
                                ? eventAllowedMedia
                                    .map((k) => {
                                      const n = quota.maxEntriesByType[k];
                                      const label =
                                        k === "long_video"
                                          ? "videos"
                                          : k === "short"
                                            ? "shorts"
                                            : k === "quiz"
                                              ? "quiz attempt"
                                              : "posts";
                                      return `${n} ${label}`;
                                    })
                                    .join(", ")
                                : `${quota.maxEntriesTotal} entr${
                                    quota.maxEntriesTotal === 1 ? "y" : "ies"
                                  } total`;
                            if (!eventCompetitionEnabled) {
                              await upsertEventCompetition(eventId, {
                                enabled: false,
                                allowedMedia,
                                ...quota,
                                ...prizeRules,
                                submissionsOpen: false,
                              });
                            } else if (quizEvent) {
                              await upsertEventCompetition(eventId, {
                                enabled: true,
                                scoringSystem: "quiz",
                                rankBy: "likes",
                                rankMode: "engagement",
                                judgeScoreMode: "scale_1_10",
                                allowedMedia,
                                ...quota,
                                ...prizeRules,
                                submissionsOpen: eventSubmissionsOpen,
                                rulesText: prizeRules.rulesEnabled
                                  ? prizeRules.rulesText
                                  : "Quiz · each correct answer = 1 point. Ties broken by fastest completion time.",
                              });
                            } else if (false && scoringSystemDraft === "points_table") {
                              // NEXT RELEASE: restore Points table save path (remove `false &&`).
                              const cfg = normalizePointsConfig(pointsConfigDraft);
                              const anyCustom = (cfg.customColumns || []).some((c) => c.enabled);
                              if (
                                !cfg.views.enabled &&
                                !cfg.likes.enabled &&
                                !cfg.creative.enabled &&
                                !anyCustom
                              ) {
                                throw new Error(
                                  "Enable at least one scoring axis — views, likes, creative, or a custom column."
                                );
                              }
                              await upsertEventCompetition(eventId, {
                                enabled: true,
                                scoringSystem: "points_table",
                                pointsConfig: cfg,
                                rankBy: "likes",
                                rankMode: "engagement",
                                judgeWeight: 50,
                                allowedMedia,
                                ...quota,
                                submissionsOpen: eventSubmissionsOpen,
                                rulesText: `Points table · ${cfg.places} places. Allowed: ${formatAllowedMediaLabel(allowedMedia)}. Quota: ${quotaHint}.`,
                              });
                            } else {
                              // Others-only events are judge-ranked with free (any number) scoring.
                              const rankByJudges = othersOnly || eventLegacyRankBy === "judges";
                              const rankBy = eventLegacyRankBy === "views" ? "views" : "likes";
                              await upsertEventCompetition(eventId, {
                                enabled: true,
                                scoringSystem: "legacy",
                                rankBy,
                                rankMode: rankByJudges ? "judges" : "engagement",
                                judgeScoreMode: othersOnly ? "free" : "scale_1_10",
                                judgeWeight: 50,
                                allowedMedia,
                                ...quota,
                                ...prizeRules,
                                submissionsOpen: eventSubmissionsOpen,
                                rulesText: prizeRules.rulesEnabled
                                  ? prizeRules.rulesText
                                  : othersOnly
                                    ? `Ranked by judge scores (any number). Allowed: ${formatAllowedMediaLabel(allowedMedia)}.`
                                    : rankByJudges
                                      ? `Ranked by judge scores (1–10). Allowed: ${formatAllowedMediaLabel(allowedMedia)}. Quota: ${quotaHint}.`
                                      : `Ranked by ${rankBy}. Allowed: ${formatAllowedMediaLabel(allowedMedia)}. Quota: ${quotaHint}.`,
                              });
                            }
                          }
                          toast.success(editingEventId ? "Event updated" : "Event created");
                          if (reconcileNote) toast.message(reconcileNote);
                          setEventTitle("");
                          setEventDescription("");
                          setEventStarts("");
                          setEventEnds("");
                          setEventTimeZone(getDeviceTimeZone());
                          setEventLocation("");
                          setEventCoverStorageKey(null);
                          setEventCoverPreviewUri("");
                          setEventCoverUploading(false);
                          setEventCoverCleared(false);
                          setEventMax("");
                          setEventTeamSize("2");
                          setEventVisibility("members");
                          setEventMode("individual");
                          setEventAllowedMedia([...DEFAULT_ALLOWED_ENTRY_MEDIA]);
                          setEventQuotaMode("per_type");
                          setEventMaxEntriesByType({ post: "1", short: "1", long_video: "1", other: "1", quiz: "1" });
                          resetPrizeRulesState();
                          setEventRegistrationOpen(true);
                          setEventCompetitionEnabled(true);
                          setEventLegacyRankBy("judges");
                          setEventSubmissionsOpen(true);
                          setScoringSystemDraft("legacy");
                          setPointsConfigDraft(DEFAULT_POINTS_CONFIG);
                          setNewColumnLabel("");
                          setEditingEventId(null);
                          setCreateEventStep(0);
                        setEventShowErrors(false);
                        setEventFormError(null);
                          setShowCreateEvent(false);
                          eventIdempotencyKeyRef.current = newEventIdempotencyKey();
                          await load();
                          if (createdQuizEventId) {
                            const addNow = await confirm({
                              title: "Quiz created",
                              description:
                                "Add your questions now, or add them any time before the event starts from Manage event.",
                              confirmText: "Add questions now",
                              cancelText: "Add later",
                            });
                            if (addNow) {
                              setQuizEditorEvent({ id: createdQuizEventId, title: createdQuizTitle });
                            }
                          }
                        } catch (e) {
                          const msg = getFriendlyErrorMessage(e);
                          setEventFormError(msg);
                          toast.error(msg);
                        } finally {
                          savingEventRef.current = false;
                          setSavingEvent(false);
                        }
                      }}
                    >
                      {savingEvent ? (
                        <>
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                          {editingEventId ? "Saving…" : "Creating…"}
                        </>
                      ) : editingEventId ? (
                        "Save changes"
                      ) : (
                        "Create event"
                      )}
                    </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ml-auto h-10 rounded-full text-slate-500"
                      disabled={savingEvent}
                      onClick={() => {
                        if (savingEventRef.current) return;
                        setShowCreateEvent(false);
                        setEditingEventId(null);
                        setCreateEventStep(0);
                        setEventShowErrors(false);
                        setEventFormError(null);
                        setEventAllowedMedia([...DEFAULT_ALLOWED_ENTRY_MEDIA]);
                        setEventQuotaMode("per_type");
                        setEventMaxEntriesByType({ post: "1", short: "1", long_video: "1", other: "1", quiz: "1" });
                        resetPrizeRulesState();
                        setEventCompetitionEnabled(true);
                        setEventLegacyRankBy("judges");
                        setEventSubmissionsOpen(true);
                        setScoringSystemDraft("legacy");
                        setPointsConfigDraft(DEFAULT_POINTS_CONFIG);
                        setNewColumnLabel("");
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
              </div>
            ) : null}

            {entriesScreen && !activeEventId ? (
              <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading event…
              </div>
            ) : null}

            {entriesScreen &&
            activeEventId &&
            (() => {
              const gated = events.find((e) => e._id === activeEventId);
              return !!(gated?.requiresMembership && !gated?.isCommunityMember);
            })() ? (
              <div className="mx-auto max-w-md rounded-3xl border border-slate-200/80 bg-white px-6 py-10 text-center shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
                <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-sky-500/10 text-primary dark:bg-sky-500/15">
                  {events.find((e) => e._id === activeEventId)?.visibility === "private" ? (
                    <Lock className="h-7 w-7" />
                  ) : (
                    <ShieldCheck className="h-7 w-7" />
                  )}
                </div>
                <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-primary">
                  {events.find((e) => e._id === activeEventId)?.visibility === "private"
                    ? "Invite only"
                    : "Members only"}
                </p>
                <h2 className="mt-2 text-xl font-extrabold tracking-tight text-slate-900 dark:text-zinc-50">
                  {events.find((e) => e._id === activeEventId)?.visibility === "private"
                    ? "This event is private"
                    : `Join ${communityName || "this community"} to continue`}
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-slate-500 dark:text-zinc-400">
                  {events.find((e) => e._id === activeEventId)?.visibility === "private"
                    ? "Only approved community members can open this event. Request to join, then come back to register."
                    : "Follow the community to unlock event details, registration, and entries."}
                </p>
                <Button
                  asChild
                  className="mt-6 h-11 w-full rounded-xl bg-gradient-to-r from-teal-600 to-sky-600 font-bold text-white"
                >
                  <Link href={connectPagePath(pageId)}>Open community to join</Link>
                </Button>
              </div>
            ) : null}

            {!entriesScreen ? (
              <div
                role="tablist"
                aria-label="Event list"
                className="mb-3 flex gap-1 rounded-xl bg-slate-100/80 p-1 dark:bg-zinc-800/60"
              >
                {(
                  [
                    { key: "active", label: "Upcoming", Icon: Calendar },
                    { key: "completed", label: "Completed", Icon: Archive },
                  ] as const
                ).map(({ key, label, Icon }) => {
                  const selected = eventScope === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => {
                        if (selected) return;
                        setEvents([]);
                        setEventScope(key);
                      }}
                      className={cn(
                        "flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-[13px] transition",
                        selected
                          ? "bg-white font-bold text-slate-900 shadow-sm dark:bg-zinc-700 dark:text-zinc-50"
                          : "font-semibold text-slate-500 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-zinc-200"
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {label}
                    </button>
                  );
                })}
              </div>
            ) : null}

            {!entriesScreen && events.length === 0 && loading ? (
              <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading events…
              </div>
            ) : !entriesScreen && events.length === 0 ? (
              <div className="rounded-xl border border-slate-100 bg-slate-50/60 px-4 py-10 text-center dark:border-zinc-800 dark:bg-zinc-800/30">
                <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-400">
                  {eventScope === "completed" ? (
                    <Archive className="h-5 w-5" />
                  ) : (
                    <Calendar className="h-5 w-5" />
                  )}
                </div>
                <p className="font-semibold text-slate-900 dark:text-zinc-50">
                  {eventScope === "completed" ? "No completed events" : "No events yet"}
                </p>
                <p className="mt-1 text-sm text-slate-500">
                  {eventScope === "completed"
                    ? "Events move here 48 hours after they end, with their details and results."
                    : canManageStaff
                      ? "Schedule a meet-up, trip, or competition for members."
                      : "Upcoming community events will show up here."}
                </p>
              </div>
            ) : !entriesScreen ? (
              <ul className="max-h-[640px] space-y-3 overflow-y-auto pr-0.5">
                {events.map((item) => {
                  // Drop stale team UI if host switched to individual-only or cancelled.
                  const ev: CommunityEvent = {
                    ...item,
                    myTeam:
                      item.participationMode === "individual" || item.status === "cancelled"
                        ? null
                        : item.myTeam || null,
                  };
                  const evTz = normalizeTimeZone(ev.timezone || getDeviceTimeZone());
                  const starts = new Date(ev.startsAt);
                  const dayNum = starts.toLocaleDateString(undefined, {
                    timeZone: evTz,
                    day: "numeric",
                  });
                  const monthShort = starts
                    .toLocaleDateString(undefined, { timeZone: evTz, month: "short" })
                    .toUpperCase();
                  const timeLabel = formatEventTimeOnly(ev.startsAt, evTz);
                  const competitionOn = !!ev.competition?.enabled;
                  const evEnded = isEventEnded(ev);
                  const regClosedByStart = isRegistrationClosed(ev);
                  const regOpen =
                    ev.registrationOpen !== false &&
                    ev.status !== "cancelled" &&
                    !evEnded &&
                    !regClosedByStart;
                  const isWaitlisted = !!ev.isWaitlisted;
                  const joinRequestPending = !!ev.joinRequestPending;
                  const countdown = evEnded ? "Ended" : formatEventCountdown(ev.startsAt);
                  const showcase =
                    showcaseByEvent[ev._id] || ev.competition?.showcase || null;
                  const invitePending = !!ev.myTeam?.invitePending;
                  const teamForming = !!(
                    ev.myTeam &&
                    ev.myTeam.isComplete === false &&
                    !invitePending
                  );
                  /** Roster complete (everyone accepted + approved). */
                  const teamRosterReady = !!(ev.myTeam && ev.myTeam.isComplete);
                  /** Captain tapped Join Competition (team registration exists). */
                  const teamReady = !!(
                    teamRosterReady &&
                    (ev.myTeam?.joinedCompetition || ev.isRegistered)
                  );
                  /** Roster done but captain has not tapped Join Competition yet. */
                  const teamAwaitingJoin = !!(
                    teamRosterReady &&
                    !teamReady &&
                    !invitePending &&
                    !joinRequestPending &&
                    !isWaitlisted
                  );
                  const memberForEvent =
                    isMember ||
                    !!ev.isCommunityMember ||
                    !!ev.canManage ||
                    !!myRole ||
                    ev.visibility === "public";
                  const canRegisterSolo =
                    !ev.isRegistered &&
                    !isWaitlisted &&
                    !joinRequestPending &&
                    !ev.myTeam &&
                    memberForEvent &&
                    regOpen &&
                    ev.participationMode !== "group";
                  const canCreateTeam =
                    !ev.isRegistered &&
                    !isWaitlisted &&
                    !joinRequestPending &&
                    !ev.myTeam &&
                    memberForEvent &&
                    regOpen &&
                    ev.participationMode !== "individual";
                  const bothPathsOpen = canRegisterSolo && canCreateTeam;

                  const openCompetition = () => void openEventCompetition(ev._id);

                  return (
                    <li
                      key={ev._id}
                      className="overflow-hidden rounded-3xl border border-slate-100 bg-white p-4 shadow-[0_6px_28px_rgba(15,23,42,0.06)] dark:border-zinc-800 dark:bg-zinc-900/70 dark:shadow-none sm:p-5"
                    >
                      <div className="flex gap-3">
                        {(() => {
                          const rawUri = ev.coverImage || communityProfileImage || "";
                          const profileUri = /^https?:\/\//i.test(rawUri) ? rawUri : "";
                          const initial = (communityName || ev.title || "?")
                            .trim()
                            .charAt(0)
                            .toUpperCase();
                          return (
                            <div className="flex w-14 shrink-0 flex-col items-center">
                              <div className="h-14 w-14 overflow-hidden rounded-2xl border border-slate-200/80 bg-sky-500/10 dark:border-zinc-700 dark:bg-sky-500/15">
                                {profileUri ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    src={profileUri}
                                    alt=""
                                    className="h-full w-full object-cover"
                                  />
                                ) : (
                                  <div className="flex h-full w-full items-center justify-center text-xl font-extrabold text-sky-700 dark:text-sky-300">
                                    {initial}
                                  </div>
                                )}
                              </div>
                              <div className="-mt-2 inline-flex items-baseline gap-1 rounded-lg border border-amber-300/40 bg-white px-1.5 py-0.5 shadow-sm dark:border-amber-400/30 dark:bg-zinc-950">
                                <span className="text-xs font-extrabold leading-none text-amber-800 dark:text-amber-300">
                                  {dayNum}
                                </span>
                                <span className="text-[9px] font-bold tracking-wide text-amber-700 dark:text-amber-400">
                                  {monthShort}
                                </span>
                              </div>
                            </div>
                          );
                        })()}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start gap-2">
                            <p className="min-w-0 flex-1 text-[15px] font-extrabold tracking-tight text-slate-900 dark:text-zinc-50">
                              {ev.title}
                            </p>
                            {ev.canManage ? (
                              <button
                                type="button"
                                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-50 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:bg-zinc-800/70 dark:text-zinc-400 dark:hover:bg-zinc-700"
                                onClick={() =>
                                  setManageEventId((id) => (id === ev._id ? null : ev._id))
                                }
                                aria-label="Manage event"
                              >
                                <Settings2 className="h-4 w-4" />
                              </button>
                            ) : null}
                          </div>
                          <p className="mt-1 text-xs text-slate-500">
                            {timeLabel}
                            {"  ·  "}
                            {MODE_LABEL[ev.participationMode] || ev.participationMode}
                            {ev.participationMode !== "individual" && ev.teamSize
                              ? ` · ${ev.teamSize}/team`
                              : ""}
                            {ev.maxParticipants ? ` · max ${ev.maxParticipants}` : ""}
                            {countdown ? `  ·  ${countdown}` : ""}
                            {ev.waitlistCount
                              ? `  ·  ${ev.waitlistCount} waitlisted`
                              : ""}
                          </p>
                          {ev.createdAt ? (
                            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-zinc-400">
                              Created{" "}
                              {new Date(ev.createdAt).toLocaleDateString(undefined, {
                                weekday: "short",
                                month: "short",
                                day: "numeric",
                                year: "numeric",
                              })}
                            </p>
                          ) : null}
                          {ev.page?.name || communityName ? (
                            <p className="mt-0.5 truncate text-xs font-semibold text-primary">
                              {ev.page?.name || communityName}
                            </p>
                          ) : null}
                          <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                            <Globe2 className="h-3 w-3 shrink-0" />
                            Event timezone: {timeZoneCityLabel(evTz)} ·{" "}
                            {getTimeZoneShortName(evTz)} ({getTimeZoneOffsetLabel(evTz)})
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-400 dark:text-zinc-500">
                            Members can join
                            {ev.visibility === "public"
                              ? " · public"
                              : ev.visibility === "private"
                                ? " · invite only"
                                : ""}
                          </p>
                          {ev.location?.address ? (
                            <p className="mt-1 flex items-center gap-1 text-xs text-slate-500 dark:text-zinc-400">
                              <MapPin className="h-3 w-3 shrink-0" />
                              <span className="truncate">{ev.location.address}</span>
                            </p>
                          ) : null}
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {teamForming ? (
                              <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                                <Users className="h-3 w-3 shrink-0" />
                                <span className="truncate">
                                  {ev.myTeam?.name
                                    ? `${ev.myTeam.name} · forming `
                                    : "Team forming "}
                                  {Math.max(1, Number(ev.myTeam?.memberCount) || 1)}/
                                  {Math.max(2, Number(ev.myTeam?.expectedSize) || 2)}
                                </span>
                              </span>
                            ) : null}
                            {ev.isRegistered || teamReady ? (
                              <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                                <CheckCircle2 className="h-3 w-3 shrink-0" />
                                <span className="truncate">
                                  {teamReady
                                    ? ev.myTeam?.name
                                      ? `${ev.myTeam.name} · ready`
                                      : "Team ready"
                                    : ev.myTeam?.name
                                      ? `On ${ev.myTeam.name}`
                                      : "You’re in"}
                                </span>
                              </span>
                            ) : null}
                            {isWaitlisted ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                                <Hourglass className="h-3 w-3" />
                                Waitlisted
                              </span>
                            ) : null}
                            {countdown && countdown !== "Started" && !evEnded ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                                <Clock className="h-3 w-3" />
                                {countdown}
                              </span>
                            ) : null}
                            {competitionOn ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                                <Trophy className="h-3 w-3" />
                                {ev.competition?.scoringSystem === "points_table"
                                  ? "Points table"
                                  : ev.competition?.rankBy === "views"
                                    ? "By views"
                                    : "By likes"}
                              </span>
                            ) : null}
                            {evEnded && ev.status !== "cancelled" ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-slate-500/10 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-zinc-300">
                                <CheckCheck className="h-3 w-3" />
                                Completed
                              </span>
                            ) : !regOpen ? (
                              <span className="rounded-full bg-slate-500/10 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                                {ev.status === "cancelled"
                                  ? "Cancelled"
                                  : regClosedByStart
                                    ? "Registration closed"
                                    : "Closed"}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      {(canRegisterSolo ||
                        canCreateTeam ||
                        ev.isRegistered ||
                        teamForming ||
                        teamReady ||
                        isWaitlisted ||
                        joinRequestPending ||
                        (ev.canManage && (ev.pendingJoinRequestCount || 0) > 0)) && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {ev.canManage && (ev.pendingJoinRequestCount || 0) > 0 ? (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-10 rounded-xl text-sm font-semibold"
                              onClick={async () => {
                                try {
                                  const res = await listEventJoinRequests(ev._id);
                                  const requests = res.requests || [];
                                  if (!requests.length) {
                                    toast.message("No pending requests");
                                    await load();
                                    return;
                                  }
                                  let accepted = 0;
                                  let denied = 0;
                                  for (let i = 0; i < requests.length; i++) {
                                    const req = requests[i];
                                    const label = req.teamId
                                      ? `Team ${req.teamId?.name || "Team"}`
                                      : req.userId?.fullName ||
                                        req.userId?.username ||
                                        "Member";
                                    const ok = await confirm({
                                      title: `Join request ${i + 1} of ${requests.length}`,
                                      description: `${label} wants to join. Accept this request?`,
                                      confirmText: "Accept",
                                      cancelText: "Deny",
                                    });
                                    try {
                                      await reviewEventJoinRequest(
                                        req._id,
                                        ok ? "accept" : "reject",
                                      );
                                      if (ok) accepted += 1;
                                      else denied += 1;
                                    } catch (e) {
                                      toast.error(getFriendlyErrorMessage(e));
                                    }
                                  }
                                  if (accepted || denied) {
                                    toast.success(
                                      [
                                        accepted ? `${accepted} accepted` : null,
                                        denied ? `${denied} denied` : null,
                                      ]
                                        .filter(Boolean)
                                        .join(" · "),
                                    );
                                  }
                                  await load();
                                } catch (e) {
                                  toast.error(getFriendlyErrorMessage(e));
                                }
                              }}
                            >
                              Requests ({ev.pendingJoinRequestCount})
                            </Button>
                          ) : null}
                          {bothPathsOpen ? (
                            <p className="w-full text-xs font-medium text-slate-500 dark:text-zinc-400">
                              Register to choose individual or group participation.
                            </p>
                          ) : null}
                          {invitePending ? (
                            <div className="flex flex-1 items-center gap-2 rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2.5 text-sm font-semibold text-amber-800 dark:text-amber-300">
                              Team invite pending
                              {ev.myTeam?.name ? ` for “${ev.myTeam.name}”` : ""}. Accept or
                              decline in Notifications — you can’t register solo until then.
                            </div>
                          ) : null}
                          {canRegisterSolo || canCreateTeam ? (
                            <Button
                              size="sm"
                              className="h-10 flex-1 rounded-xl bg-gradient-to-r from-teal-600 to-sky-600 text-sm font-bold text-white shadow-sm"
                              disabled={registeringEventId === ev._id}
                              onClick={() => openRegWizard(ev)}
                            >
                              {registeringEventId === ev._id ? (
                                <>
                                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                                  Please wait…
                                </>
                              ) : (
                                <>
                                  <Ticket className="mr-1.5 h-4 w-4" />
                                  {ev.visibility === "private"
                                    ? "Request to join"
                                    : ev.isFull
                                      ? "Join waitlist"
                                      : "Register"}
                                </>
                              )}
                            </Button>
                          ) : null}
                          {(teamForming || teamAwaitingJoin) &&
                          ev.myTeam &&
                          !canRegisterSolo &&
                          !canCreateTeam ? (
                            <div className="flex flex-1 flex-col gap-2">
                              <div className="flex items-start gap-2 rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2.5 text-sm font-semibold text-amber-800 dark:text-amber-300">
                                <Hourglass className="mt-0.5 h-4 w-4 shrink-0" />
                                <span>{teamWaitingCopy(ev.myTeam)}</span>
                              </div>
                              {renderTeamActions(ev)}
                            </div>
                          ) : null}
                          {(ev.isRegistered ||
                            (teamReady && !joinRequestPending) ||
                            isWaitlisted ||
                            joinRequestPending) &&
                          !canRegisterSolo &&
                          !canCreateTeam &&
                          !teamForming ? (
                            <div
                              className={cn(
                                "flex h-11 flex-1 items-center justify-between gap-2 rounded-xl border px-2.5 text-sm font-bold",
                                isWaitlisted || joinRequestPending
                                  ? "border-amber-500/20 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                                  : "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                              )}
                            >
                              <div className="flex min-w-0 items-center gap-2">
                                {isWaitlisted || joinRequestPending ? (
                                  <Hourglass className="h-4 w-4 shrink-0" />
                                ) : (
                                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                                )}
                                <span className="truncate">
                                  {joinRequestPending
                                    ? "Pending host approval"
                                    : isWaitlisted
                                      ? "On waitlist"
                                      : teamReady
                                        ? "Team ready"
                                        : "You’re registered"}
                                </span>
                              </div>
                              <button
                                type="button"
                                className="inline-flex h-7 shrink-0 items-center justify-center rounded-full bg-slate-900/5 px-3 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-900/10 hover:text-slate-900 dark:bg-white/10 dark:text-zinc-300 dark:hover:bg-white/15 dark:hover:text-zinc-100"
                                onClick={async () => {
                                  const ok = await confirm({
                                    title: joinRequestPending
                                      ? "Cancel join request?"
                                      : isWaitlisted
                                        ? "Leave waitlist?"
                                        : ev.participationMode === "both" && !ev.myTeam
                                          ? "Leave individual registration?"
                                          : "Leave this event?",
                                    description: joinRequestPending
                                      ? "Your request to join will be withdrawn."
                                      : isWaitlisted
                                        ? "You will lose your spot on the waitlist. You can join again later if the event still has room."
                                        : ev.participationMode === "both" && !ev.myTeam
                                          ? "You can create a team afterward. Pick one path: individual or team."
                                          : "Your registration will be cancelled and your spot may be given to someone else.",
                                    confirmText: joinRequestPending
                                      ? "Cancel request"
                                      : isWaitlisted
                                        ? "Leave waitlist"
                                        : "Leave",
                                    cancelText: "Keep my spot",
                                    variant: "destructive",
                                  });
                                  if (!ok) return;
                                  try {
                                    await leaveCommunityEvent(ev._id);
                                    toast.success(
                                      joinRequestPending
                                        ? "Request cancelled"
                                        : isWaitlisted
                                          ? "Left waitlist"
                                          : "Left event"
                                    );
                                    await load();
                                  } catch (e) {
                                    toast.error(getFriendlyErrorMessage(e));
                                  }
                                }}
                              >
                                {ev.participationMode === "both" &&
                                !ev.myTeam &&
                                !isWaitlisted &&
                                !joinRequestPending
                                  ? "Leave · team"
                                  : "Leave"}
                              </button>
                            </div>
                          ) : null}
                        </div>
                      )}

                      {showcase?.entries && showcase.entries.length > 0 ? (
                        <div className="mt-3 rounded-2xl bg-amber-50/60 p-3 dark:bg-amber-950/20">
                          <p className="mb-2 text-[10px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                            Winners
                          </p>
                          <div className="flex gap-2 overflow-x-auto pb-0.5">
                            {showcase.entries.slice(0, 5).map((entry, idx) => {
                              const thumb =
                                entry.post?.thumbnailUrl || entry.post?.imageUrl || "";
                              const name =
                                entry.user?.fullName ||
                                entry.user?.username ||
                                `Rank ${entry.rank ?? idx + 1}`;
                              return (
                                <div
                                  key={entry.submissionId || entry.postId || `${idx}`}
                                  className="flex w-20 shrink-0 flex-col items-center gap-1"
                                >
                                  <div className="relative">
                                    {thumb ? (
                                      // eslint-disable-next-line @next/next/no-img-element
                                      <img
                                        src={thumb}
                                        alt=""
                                        className="h-14 w-14 rounded-2xl object-cover"
                                      />
                                    ) : (
                                      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/15 text-xs font-bold text-amber-800 dark:text-amber-300">
                                        #{entry.rank ?? idx + 1}
                                      </div>
                                    )}
                                    {thumb ? (
                                      <span className="absolute -left-1 -top-1 flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-extrabold text-white shadow">
                                        {entry.rank ?? idx + 1}
                                      </span>
                                    ) : null}
                                  </div>
                                  <span className="w-full truncate text-center text-[10px] font-medium text-slate-600 dark:text-zinc-300">
                                    {name}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ) : null}

                      {(teamForming || teamAwaitingJoin) && competitionOn && !ev.canManage ? (
                        <p className="mt-3 rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                          {ev.myTeam?.canJoinCompetition
                            ? "Competition entry unlocks when you tap Join Competition."
                            : teamAwaitingJoin
                              ? "Competition entry unlocks when the captain taps Join Competition."
                              : `Competition entry unlocks after your full team has joined (${Math.max(1, Number(ev.myTeam?.memberCount) || 1)}/${Math.max(2, Number(ev.myTeam?.expectedSize) || 2)}), community approvals finish, and the captain taps Join Competition.`}
                        </p>
                      ) : null}
                      {(competitionOn || ev.canManage) &&
                      !teamForming &&
                      (ev.isRegistered || teamReady || ev.canManage || isWaitlisted) ? (
                        <Button
                          size="sm"
                          className="mt-3 h-11 w-full rounded-2xl bg-amber-500 text-sm font-bold text-white shadow-sm hover:bg-amber-600"
                          onClick={() => void openCompetition()}
                        >
                          <Trophy className="mr-1.5 h-4 w-4" />
                          {competitionOn ? "Open entries" : "Set up competition"}
                        </Button>
                      ) : null}

                      <div className="mt-3 grid grid-cols-2 gap-1 rounded-2xl bg-slate-50/80 p-1 dark:bg-zinc-800/40 sm:grid-cols-4">
                        {ev.chatId && (ev.isRegistered || teamReady || ev.canManage) ? (
                          <Link
                            href={`/chat/room/${ev.chatId}`}
                            onClick={() => roomUnread.clear(String(ev.chatId))}
                            aria-label={roomUnread.counts[String(ev.chatId)] ? `Chat, ${roomUnread.counts[String(ev.chatId)]} unread` : undefined}
                            className={cn(
                              "flex flex-col items-center gap-1 rounded-xl px-2 py-2 text-xs transition hover:bg-white dark:hover:bg-zinc-900",
                              roomUnread.counts[String(ev.chatId)]
                                ? "font-bold text-slate-900 dark:text-white"
                                : "font-medium text-slate-500 dark:text-zinc-300"
                            )}
                          >
                            <span className="relative">
                              <MessageCircle className="h-4 w-4 text-slate-400 dark:text-zinc-500" />
                              <UnreadBadge count={roomUnread.counts[String(ev.chatId)]} />
                            </span>
                            Chat
                          </Link>
                        ) : null}
                        {ev.myTeam?.chatId ? (
                          <Link
                            href={`/chat/room/${ev.myTeam.chatId}`}
                            onClick={() => roomUnread.clear(String(ev.myTeam?.chatId))}
                            aria-label={roomUnread.counts[String(ev.myTeam?.chatId)] ? `Team, ${roomUnread.counts[String(ev.myTeam?.chatId)]} unread` : undefined}
                            className={cn(
                              "flex flex-col items-center gap-1 rounded-xl px-2 py-2 text-xs transition hover:bg-white dark:hover:bg-zinc-900",
                              roomUnread.counts[String(ev.myTeam?.chatId)]
                                ? "font-bold text-slate-900 dark:text-white"
                                : "font-medium text-slate-500 dark:text-zinc-300"
                            )}
                          >
                            <span className="relative">
                              <Users className="h-4 w-4 text-slate-400 dark:text-zinc-500" />
                              <UnreadBadge count={roomUnread.counts[String(ev.myTeam?.chatId)]} />
                            </span>
                            Team
                          </Link>
                        ) : null}
                        {ev.announcementChatId &&
                        (ev.isRegistered || teamReady || ev.canManage) ? (
                          <Link
                            href={`/chat/room/${ev.announcementChatId}`}
                            onClick={() => roomUnread.clear(String(ev.announcementChatId))}
                            aria-label={roomUnread.counts[String(ev.announcementChatId)] ? `Announce, ${roomUnread.counts[String(ev.announcementChatId)]} unread` : undefined}
                            className={cn(
                              "flex flex-col items-center gap-1 rounded-xl px-2 py-2 text-xs transition hover:bg-white dark:hover:bg-zinc-900",
                              roomUnread.counts[String(ev.announcementChatId)]
                                ? "font-bold text-slate-900 dark:text-white"
                                : "font-medium text-slate-500 dark:text-zinc-300"
                            )}
                          >
                            <span className="relative">
                              <Megaphone className="h-4 w-4 text-slate-400 dark:text-zinc-500" />
                              <UnreadBadge count={roomUnread.counts[String(ev.announcementChatId)]} />
                            </span>
                            Announce
                          </Link>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => void openCompetition()}
                          className="flex flex-col items-center gap-1 rounded-xl px-2 py-2 text-xs font-medium text-slate-500 transition hover:bg-white dark:text-zinc-300 dark:hover:bg-zinc-900"
                        >
                          <Trophy className="h-4 w-4 text-slate-400 dark:text-zinc-500" />
                          {competitionOn ? "Entries" : "Compete"}
                        </button>
                        {ev.isRegistered && Array.isArray(ev.hostIds) && ev.hostIds.length > 0 ? (
                          <button
                            type="button"
                            className="flex flex-col items-center gap-1 rounded-xl px-2 py-2 text-xs font-medium text-slate-500 transition hover:bg-white dark:text-zinc-300 dark:hover:bg-zinc-900"
                            onClick={async () => {
                              try {
                                const res = await openEventHostDm(ev._id, String(ev.hostIds![0]));
                                if (res?.chatId) {
                                  window.location.href = `/chat/room/${res.chatId}`;
                                }
                              } catch (e) {
                                toast.error(getFriendlyErrorMessage(e));
                              }
                            }}
                          >
                            <MessageCircle className="h-4 w-4 text-slate-400 dark:text-zinc-500" />
                            Host DM
                          </button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : null}

            {regWizardEventId
              ? (() => {
                  const wizEv = events.find((e) => e._id === regWizardEventId);
                  if (!wizEv) return null;
                  const wizTz = normalizeTimeZone(wizEv.timezone || getDeviceTimeZone());
                  const wizStart = wizEv.startsAt
                    ? formatEventDateTime(wizEv.startsAt, wizTz)
                    : null;
                  const wizEnd = wizEv.endsAt ? formatEventDateTime(wizEv.endsAt, wizTz) : null;
                  const wizAllowed = normalizeAllowedMedia(
                    wizEv.competition?.allowedMedia || wizEv.allowedEntryMedia
                  );
                  const wizBusy = registeringEventId === wizEv._id;
                  const wizCompetitionOn = !!wizEv.competition?.enabled;
                  const wizRows: Array<{ label: string; value: string }> = [
                    ...(wizStart
                      ? [
                          {
                            label: "Schedule",
                            value: `${wizStart}${wizEnd ? ` → ${wizEnd}` : ""} · ${timeZoneCityLabel(wizTz)} (${getTimeZoneShortName(wizTz)})`,
                          },
                        ]
                      : []),
                    {
                      label: "Mode",
                      value: `${MODE_LABEL[wizEv.participationMode] || wizEv.participationMode}${
                        wizEv.participationMode !== "individual" && wizEv.teamSize
                          ? ` · ${wizEv.teamSize}/team`
                          : ""
                      }`,
                    },
                    ...(wizAllowed.length
                      ? [{ label: "Allowed media", value: formatAllowedMediaLabel(wizAllowed) }]
                      : []),
                    { label: "Entry quota", value: formatEventQuotaLabel(wizEv) },
                    ...((wizEv.competition?.rulesText || "").trim()
                      ? [
                          {
                            label: "Rules",
                            value: String(wizEv.competition?.rulesText || "").trim(),
                          },
                        ]
                      : wizCompetitionOn
                        ? [
                            {
                              label: "Scoring",
                              value:
                                isQuizEventLike(wizEv)
                                  ? "Quiz — correct answers, fastest time breaks ties"
                                  : wizEv.competition?.scoringSystem === "points_table"
                                  ? "Points table"
                                  : wizEv.competition?.rankMode === "judges"
                                    ? "Judges"
                                    : "Engagement",
                            },
                          ]
                        : []),
                  ];
                  const wizCta = wizBusy
                    ? "Please wait…"
                    : wizEv.visibility === "private"
                      ? "Request to join"
                      : wizEv.isFull
                        ? "Join waitlist"
                        : "Join Competition";
                  return (
                    <div
                      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
                      role="dialog"
                      aria-modal="true"
                      aria-label="Event registration"
                      onClick={(e) => {
                        if (e.target === e.currentTarget && !wizBusy) closeRegWizard();
                      }}
                    >
                      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-slate-100 bg-white p-4 shadow-[0_8px_30px_rgba(15,23,42,0.18)] dark:border-zinc-800 dark:bg-zinc-900 sm:rounded-3xl sm:p-5">
                        <div className="mb-3 flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-sky-600 dark:text-sky-400">
                              Registration
                            </p>
                            <p className="text-base font-extrabold tracking-tight text-slate-900 dark:text-zinc-50">
                              {wizEv.title}
                            </p>
                          </div>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-8 rounded-full text-xs"
                            disabled={wizBusy}
                            onClick={closeRegWizard}
                          >
                            Close
                          </Button>
                        </div>

                        {regWizardStep === "choose" ? (
                          <div className="space-y-2.5">
                            <p className="text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
                              This event allows individuals and teams. Pick one path — you can’t do
                              both.
                            </p>
                            <button
                              type="button"
                              className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white px-3.5 py-3 text-left transition hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800"
                              onClick={() => setRegWizardStep("individual")}
                            >
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/10 text-sky-700 dark:text-sky-300">
                                <Ticket className="h-4 w-4" />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-extrabold text-slate-900 dark:text-zinc-50">
                                  Individual
                                </span>
                                <span className="block text-[11px] text-slate-500 dark:text-zinc-400">
                                  Compete on your own
                                </span>
                              </span>
                              <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                            </button>
                            <button
                              type="button"
                              className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white px-3.5 py-3 text-left transition hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800"
                              onClick={() => chooseRegGroup(wizEv)}
                            >
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-300">
                                <Users className="h-4 w-4" />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-extrabold text-slate-900 dark:text-zinc-50">
                                  Group
                                </span>
                                <span className="block text-[11px] text-slate-500 dark:text-zinc-400">
                                  Create a team and invite Taatom users
                                </span>
                              </span>
                              <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            <div className="rounded-2xl bg-slate-50 px-3.5 py-2.5 dark:bg-zinc-800/60">
                              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400 dark:text-zinc-500">
                                Registering as
                              </p>
                              <p className="text-sm font-extrabold text-slate-900 dark:text-zinc-50">
                                {myUsername ? `@${myUsername}` : "Your Taatom account"}
                              </p>
                            </div>
                            {wizEv.description ? (
                              <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-600 dark:text-zinc-300">
                                {wizEv.description}
                              </p>
                            ) : null}
                            <div className="divide-y divide-slate-100 rounded-2xl border border-slate-100 px-3.5 dark:divide-zinc-800 dark:border-zinc-800">
                              {wizRows.map((row) => (
                                <div key={row.label} className="py-2.5">
                                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400 dark:text-zinc-500">
                                    {row.label}
                                  </p>
                                  <p className="mt-0.5 text-sm font-semibold text-slate-800 dark:text-zinc-100">
                                    {row.value}
                                  </p>
                                </div>
                              ))}
                            </div>
                            <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-slate-600 dark:text-zinc-300">
                              <input
                                type="checkbox"
                                className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300"
                                checked={regAgree}
                                onChange={(e) => setRegAgree(e.target.checked)}
                              />
                              <span>
                                I agree to the competition rules and understand only new uploads
                                made for this event count toward my entry.
                              </span>
                            </label>
                            <div className="flex gap-2">
                              {wizEv.participationMode === "both" ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-10 rounded-xl px-4 text-sm font-semibold"
                                  disabled={wizBusy}
                                  onClick={() => {
                                    setRegWizardStep("choose");
                                    setRegAgree(false);
                                  }}
                                >
                                  Back
                                </Button>
                              ) : null}
                              <Button
                                type="button"
                                size="sm"
                                className="h-10 flex-1 rounded-xl bg-gradient-to-r from-teal-600 to-sky-600 text-sm font-bold text-white shadow-sm"
                                disabled={!regAgree || wizBusy}
                                onClick={() => void submitIndividualRegistration(wizEv)}
                              >
                                {wizBusy ? (
                                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                                ) : (
                                  <Trophy className="mr-1.5 h-4 w-4" />
                                )}
                                {wizCta}
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()
              : null}

            {teamEventId ? (
              <div className="rounded-xl border border-slate-200 p-3 dark:border-zinc-700">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold">
                    {teamInviteMode === "replace" ? "Invite replacement" : "Register as a group"}
                  </p>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 text-xs"
                    onClick={() => {
                      setTeamEventId(null);
                      setTeamInviteMode("create");
                    }}
                  >
                    Close
                  </Button>
                </div>
                {(() => {
                  const teamEv = events.find((e) => e._id === teamEventId);
                  const invitesNeeded =
                    teamInviteMode === "replace"
                      ? Math.max(
                          1,
                          Number(teamEv?.myTeam?.openInviteSlots) ||
                            Math.max(2, Number(teamEv?.myTeam?.expectedSize) || 2) -
                              Math.max(1, Number(teamEv?.myTeam?.memberCount) || 1)
                        )
                      : Math.max(2, Number(teamEv?.teamSize || teamSize) || 2) - 1;
                  return (
                    <p className="mb-2 text-xs text-slate-500">
                      {teamInviteMode === "replace"
                        ? `Previous pending invites expire when you send these. Invite exactly ${invitesNeeded} teammate${
                            invitesNeeded === 1 ? "" : "s"
                          }. Once everyone has joined, tap Join Competition to enter.`
                        : `Enter Group Name (shown on invites, chat, and the points table), then Invite Team Members — exactly ${invitesNeeded} teammate${
                            invitesNeeded === 1 ? "" : "s"
                          }. Once everyone has joined, tap Join Competition to enter.`}
                    </p>
                  );
                })()}
                {teamInviteMode === "create" ? (
                  <div className="mb-2 space-y-2">
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input
                        value={teamName}
                        onChange={(e) => setTeamName(e.target.value)}
                        placeholder="Enter Group Name"
                        autoFocus
                      />
                      {(() => {
                        const teamEv = events.find((e) => e._id === teamEventId);
                        const locked = teamEv?.teamSize != null;
                        return (
                          <Input
                            value={locked ? String(teamEv!.teamSize) : teamSize}
                            onChange={(e) => !locked && setTeamSize(e.target.value)}
                            readOnly={locked}
                            placeholder="Members per team"
                          />
                        );
                      })()}
                    </div>
                    <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-2.5 dark:border-zinc-700 dark:bg-zinc-800/50">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-emerald-500/15 ring-1 ring-emerald-500/25">
                        {teamLogoPreviewUri ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={optimizeMediaUrl(teamLogoPreviewUri, { width: 96, quality: 75 })}
                            alt=""
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span className="text-lg" aria-hidden>
                            🛡️
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
                          Team profile (optional)
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                          Shown on the points table. Skip for a random crest.
                        </p>
                      </div>
                      <label className="cursor-pointer">
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          disabled={teamLogoUploading || teamInviteBusy}
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = "";
                            if (!file || !pageId) return;
                            setTeamLogoUploading(true);
                            setTeamLogoPreviewUri(URL.createObjectURL(file));
                            try {
                              const up = await connectUploadContentImage(pageId, file);
                              if (!up.storageKey) throw new Error("Upload failed");
                              setTeamLogoStorageKey(up.storageKey);
                              if (up.signedUrl) setTeamLogoPreviewUri(up.signedUrl);
                            } catch (err) {
                              setTeamLogoStorageKey(null);
                              setTeamLogoPreviewUri("");
                              toast.error(getFriendlyErrorMessage(err));
                            } finally {
                              setTeamLogoUploading(false);
                            }
                          }}
                        />
                        <span className="inline-flex h-8 items-center rounded-full bg-[#50C878] px-3 text-xs font-bold text-white">
                          {teamLogoUploading ? "Uploading…" : teamLogoPreviewUri ? "Change" : "Upload"}
                        </span>
                      </label>
                      {teamLogoPreviewUri || teamLogoStorageKey ? (
                        <button
                          type="button"
                          className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                          onClick={() => {
                            setTeamLogoStorageKey(null);
                            setTeamLogoPreviewUri("");
                          }}
                        >
                          Remove
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <p className="mb-2 text-xs font-medium text-slate-600 dark:text-zinc-300">
                    Team “{teamName || "Team"}” — Invite Team Members for open slots.
                  </p>
                )}
                <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-400 dark:text-zinc-500">
                  Invite Team Members
                </p>
                <div className="mb-2 flex gap-2">
                  <Input
                    value={teamQ}
                    onChange={(e) => setTeamQ(e.target.value)}
                    placeholder="Search existing Taatom users"
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void runTeamUserSearch();
                    }}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void runTeamUserSearch()}
                  >
                    Search
                  </Button>
                </div>
                <p className="mb-2 text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                  Only existing Taatom users can be invited. Invitees outside this community may need community approval after they accept.
                </p>
                <div className="mb-3 space-y-1">
                  {teamCandidates.map((m) => {
                    const selected = teamMemberIds.includes(m._id);
                    return (
                      <button
                        key={m._id}
                        type="button"
                        className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-sm hover:bg-slate-50 dark:hover:bg-zinc-800"
                        onClick={() =>
                          setTeamMemberIds((prev) =>
                            selected ? prev.filter((id) => id !== m._id) : [...prev, m._id]
                          )
                        }
                      >
                        <span>
                          {m.fullName || m.username}
                          {m.fullName && m.username ? (
                            <span className="ml-1 text-xs text-slate-500">@{m.username}</span>
                          ) : null}
                        </span>
                        <span className="text-xs text-slate-500">{selected ? "Selected" : "Add"}</span>
                      </button>
                    );
                  })}
                </div>
                {(() => {
                  const teamEv = events.find((e) => e._id === teamEventId);
                  const invitesNeeded =
                    teamInviteMode === "replace"
                      ? Math.max(
                          1,
                          Number(teamEv?.myTeam?.openInviteSlots) ||
                            Math.max(2, Number(teamEv?.myTeam?.expectedSize) || 2) -
                              Math.max(1, Number(teamEv?.myTeam?.memberCount) || 1)
                        )
                      : Math.max(0, Math.max(2, Number(teamEv?.teamSize || teamSize) || 2) - 1);
                  return (
                    <p className="mb-2 text-xs text-slate-500">
                      {teamMemberIds.length}/{invitesNeeded} invite
                      {invitesNeeded === 1 ? "" : "s"} selected
                    </p>
                  );
                })()}
                <Button
                  size="sm"
                  disabled={teamInviteBusy}
                  onClick={async () => {
                    try {
                      setTeamInviteBusy(true);
                      const teamEv = events.find((e) => e._id === teamEventId);
                      if (teamInviteMode === "replace") {
                        const teamId = teamEv?.myTeam?._id;
                        if (!teamId) throw new Error("Team not found");
                        const slots = Math.max(
                          1,
                          Number(teamEv?.myTeam?.openInviteSlots) ||
                            Math.max(2, Number(teamEv?.myTeam?.expectedSize) || 2) -
                              Math.max(1, Number(teamEv?.myTeam?.memberCount) || 1)
                        );
                        if (teamMemberIds.length !== slots) {
                          throw new Error(
                            `Invite exactly ${slots} teammate${slots === 1 ? "" : "s"}. Old pending invites expire when you send these.`
                          );
                        }
                        await replaceEventTeamInvites(teamId, { memberIds: teamMemberIds });
                        toast.success("Fresh invites sent — previous pending invites expired.");
                      } else {
                        const trimmedName = teamName.trim().replace(/\s+/g, " ");
                        if (!trimmedName) {
                          throw new Error("Enter a team name before inviting teammates.");
                        }
                        const size = Math.max(2, Number(teamEv?.teamSize || teamSize) || 2);
                        if (teamMemberIds.length !== size - 1) {
                          throw new Error(
                            `Invite exactly ${size - 1} teammate${
                              size - 1 === 1 ? "" : "s"
                            }. The team can enter the competition only after everyone accepts.`
                          );
                        }
                        await createEventTeam(teamEventId, {
                          name: trimmedName,
                          expectedSize: size,
                          memberIds: teamMemberIds,
                          ...(teamLogoStorageKey ? { logo: teamLogoStorageKey } : {}),
                        });
                        toast.success(
                          `Team “${trimmedName}” created — invites sent. Tap Join Competition once everyone has joined.`
                        );
                      }
                      setTeamEventId(null);
                      setTeamInviteMode("create");
                      setTeamName("");
                      setTeamLogoStorageKey(null);
                      setTeamLogoPreviewUri("");
                      await load();
                    } catch (e) {
                      toast.error(getFriendlyErrorMessage(e));
                    } finally {
                      setTeamInviteBusy(false);
                    }
                  }}
                >
                  {teamInviteMode === "replace" ? "Send invites" : "Send invitations"}
                </Button>
              </div>
            ) : null}

            {manageEventId ? (
              <div className="max-h-[min(80vh,720px)] overflow-y-auto rounded-3xl border border-emerald-200/70 bg-white p-4 shadow-[0_8px_30px_rgba(22,163,74,0.10)] dark:border-emerald-900/40 dark:bg-zinc-900 sm:p-5">
                <EventPanelHeader
                  eyebrow="Host console"
                  title="Manage event"
                  subtitle={manageEvent?.title || undefined}
                  onClose={() => setManageEventId(null)}
                />
                <div className="space-y-4">
                  {manageEventId && readiness?.eventId === manageEventId ? (
                    <EventReadinessBanner
                      issues={readiness.issues}
                      busyCode={readinessBusy}
                      onAction={(issue) => void handleReadinessAction(manageEventId, issue)}
                    />
                  ) : null}
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-11 rounded-2xl border-slate-200 text-xs font-semibold dark:border-zinc-700"
                      onClick={() => {
                        const ev = events.find((e) => e._id === manageEventId);
                        if (!ev) return;
                        setCreateEventStep(0);
                        setEventShowErrors(false);
                        setEventFormError(null);
                        setEditingEventId(ev._id);
                        setEventTitle(ev.title || "");
                        setEventDescription(ev.description || "");
                        const tz = normalizeTimeZone(ev.timezone || getDeviceTimeZone());
                        setEventTimeZone(tz);
                        setEventStarts(ev.startsAt ? utcToDatetimeLocal(ev.startsAt, tz) : "");
                        setEventEnds(ev.endsAt ? utcToDatetimeLocal(ev.endsAt, tz) : "");
                        setEventLocation(ev.location?.address || "");
                        setEventCoverStorageKey(null);
                        setEventCoverCleared(false);
                        setEventCoverUploading(false);
                        setEventCoverPreviewUri(
                          ev.coverImage && /^https?:\/\//i.test(ev.coverImage) ? ev.coverImage : ""
                        );
                        setEventMax(ev.maxParticipants != null ? String(ev.maxParticipants) : "");
                        setEventTeamSize(ev.teamSize != null ? String(ev.teamSize) : "2");
                        setEventVisibility(
                          (ev.visibility as "public" | "members" | "private") || "members"
                        );
                        setEventMode(ev.participationMode || "individual");
                        setEventAllowedMedia(
                          normalizeAllowedMedia(
                            ev.allowedEntryMedia || ev.competition?.allowedMedia
                          )
                        );
                        setEventQuotaMode("per_type");
                        {
                          const byType =
                            ev.competition?.maxEntriesByType || ev.maxEntriesByType || {};
                          setEventMaxEntriesByType({
                            post: String(Math.max(1, Math.min(20, Number(byType.post) || 1))),
                            short: String(Math.max(1, Math.min(20, Number(byType.short) || 1))),
                            long_video: String(
                              Math.max(1, Math.min(20, Number(byType.long_video) || 1))
                            ),
                            other: String(Math.max(1, Math.min(20, Number(byType.other) || 1))),
                            quiz: "1",
                          });
                        }
                        {
                          const rulesText = String(ev.rulesText || ev.competition?.rulesText || "");
                          const rulesOn = !!(ev.rulesEnabled ?? ev.competition?.rulesEnabled);
                          setEventRulesEnabled(rulesOn);
                          setEventRulesText(rulesOn ? rulesText : "");
                          const savedPrizes = resolvePrizePlaces(ev);
                          const prizesOn = !!(ev.prizesEnabled ?? ev.competition?.prizesEnabled);
                          setEventPrizesEnabled(prizesOn);
                          setEventPrizeCurrency(
                            ev.prizeCurrency || ev.competition?.prizeCurrency || "INR"
                          );
                          const amounts = savedPrizes.map((p) => Number(p.amount) || 0);
                          setEventPrizeAmounts(
                            amounts.length ? amounts.map((n) => String(n)) : ["", "", ""]
                          );
                          setPrizeLockedAmounts(prizesOn ? amounts : []);
                        }
                        setEventRegistrationOpen(ev.registrationOpen !== false);
                        setEventCompetitionEnabled(!!ev.competition?.enabled);
                        setEventSubmissionsOpen(ev.competition?.submissionsOpen !== false);
                        // NEXT RELEASE: restore Points table draft from event
                        // setScoringSystemDraft(
                        //   ev.competition?.scoringSystem === "points_table"
                        //     ? "points_table"
                        //     : "legacy"
                        // );
                        setScoringSystemDraft("legacy");
                        setPointsConfigDraft(
                          normalizePointsConfig(ev.competition?.pointsConfig)
                        );
                        setEventLegacyRankBy(
                          ev.competition?.rankMode === "judges" ||
                            ev.competition?.rankMode === "hybrid"
                            ? "judges"
                            : ev.competition?.rankBy === "views"
                              ? "views"
                              : "likes"
                        );
                        setNewColumnLabel("");
                        setManageEventId(null);
                        setShowCreateEvent(true);
                      }}
                    >
                      Edit details
                    </Button>
                    {manageEvent?.announcementChatId ? (
                      <Link
                        href={`/chat/room/${manageEvent.announcementChatId}`}
                        className="inline-flex h-11 items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-900 transition hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
                      >
                        <Megaphone className="h-4 w-4 text-slate-400 dark:text-zinc-500" />
                        Announcement chat
                      </Link>
                    ) : (
                      <span className="inline-flex h-11 items-center justify-center gap-1.5 rounded-2xl border border-dashed border-slate-200 px-3 text-xs font-medium text-slate-400 dark:border-zinc-700 dark:text-zinc-500">
                        <Megaphone className="h-4 w-4" />
                        No announcement chat
                      </span>
                    )}
                  </div>

                  <div className="space-y-3 rounded-2xl border border-slate-100 bg-slate-50/60 p-3.5 dark:border-zinc-800 dark:bg-zinc-800/30">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                        Scoring
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
                        Choose how entries are ranked on this event.
                      </p>
                    </div>
                    {/* NEXT RELEASE: uncomment Scoring mode tabs (Ranking | Points table). */}
                    {false && (
                    <div className="flex rounded-full bg-slate-200/60 p-1 dark:bg-zinc-800">
                          {(
                            [
                              { key: "legacy" as const, label: "Ranking" },
                              { key: "points_table" as const, label: "Points table" },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.key}
                              type="button"
                              onClick={() => setScoringSystemDraft(opt.key)}
                              className={cn(
                                "flex-1 rounded-full px-3 py-1.5 text-xs font-semibold transition",
                                scoringSystemDraft === opt.key
                                  ? "bg-white text-slate-900 shadow-sm dark:bg-zinc-700 dark:text-zinc-50"
                                  : "text-slate-500 hover:text-slate-700 dark:text-zinc-400"
                              )}
                            >
                              {opt.label}
                            </button>
                          ))}
                    </div>
                    )}

                    {manageQuiz ? (
                      <div className="space-y-2.5 rounded-xl border border-emerald-300/60 bg-emerald-50 p-3 dark:border-emerald-700/50 dark:bg-emerald-950/30">
                        {manageEventId && quizStatus?.eventId === manageEventId ? (
                          <QuizStatusBanner
                            status={quizStatus}
                            onAddQuestions={() => openQuizEditorFor(manageEventId)}
                            onRelease={() => void confirmReleaseQuiz(manageEventId)}
                            releasing={releasingQuiz}
                          />
                        ) : null}
                        <QuizScoringCard note="Players can start any time between the event start and end." />
                        {manageEvent?.competition?.enabled ? null : (
                          <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400">
                            <Info className="h-3.5 w-3.5" />
                            Turn scoring on to open the quiz.
                          </p>
                        )}
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            className="rounded-full bg-emerald-600 text-xs text-white hover:bg-emerald-700"
                            onClick={() =>
                              manageEventId &&
                              setQuizEditorEvent({
                                id: manageEventId,
                                title: manageEvent?.title || "Quiz",
                              })
                            }
                          >
                            <HelpCircle className="mr-1 h-3.5 w-3.5" />
                            {(
                              quizStatus?.eventId === manageEventId
                                ? quizStatus.availability.state !== "live"
                                : new Date(manageEvent?.startsAt || 0).getTime() > Date.now()
                            )
                              ? "Add / edit quiz questions"
                              : "View quiz questions"}
                          </Button>
                          {manageEvent?.competition?.enabled ? null : (
                            <Button
                              size="sm"
                              variant="outline"
                              className="rounded-full text-xs"
                              onClick={async () => {
                                try {
                                  await upsertEventCompetition(manageEventId, {
                                    enabled: true,
                                    scoringSystem: "quiz",
                                    rankBy: "likes",
                                    rankMode: "engagement",
                                    judgeScoreMode: "scale_1_10",
                                    allowedMedia: ["quiz"],
                                    submissionsOpen: true,
                                  });
                                  toast.success("Quiz scoring on");
                                  await load();
                                } catch (e) {
                                  toast.error(getFriendlyErrorMessage(e));
                                }
                              }}
                            >
                              Turn on quiz scoring
                            </Button>
                          )}
                        </div>
                      </div>
                    ) : scoringSystemDraft === "legacy" ? (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          className="rounded-full text-xs"
                          onClick={async () => {
                            try {
                              const ev = events.find((e) => e._id === manageEventId);
                              const allowedMedia = normalizeAllowedMedia(
                                ev?.allowedEntryMedia || ev?.competition?.allowedMedia
                              );
                              await upsertEventCompetition(manageEventId, {
                                enabled: true,
                                scoringSystem: "legacy",
                                rankBy: "likes",
                                rankMode: "judges",
                                judgeScoreMode: manageOthersOnly ? "free" : "scale_1_10",
                                judgeWeight: 50,
                                allowedMedia,
                                submissionsOpen: true,
                              });
                              toast.success("Scoring on — ranked by judge scores");
                              await load();
                            } catch (e) {
                              toast.error(getFriendlyErrorMessage(e));
                            }
                          }}
                        >
                          Rank by judges
                        </Button>
                        {manageOthersOnly ? (
                          <p className="w-full text-[11px] text-slate-500 dark:text-zinc-400">
                            Others-only events are ranked by judge scores — judges can enter any
                            number.
                          </p>
                        ) : null}
                        {manageOthersOnly ? null : (
                        <>
                        <Button
                          size="sm"
                          variant="outline"
                          className="rounded-full text-xs"
                          onClick={async () => {
                            try {
                              const ev = events.find((e) => e._id === manageEventId);
                              const allowedMedia = normalizeAllowedMedia(
                                ev?.allowedEntryMedia || ev?.competition?.allowedMedia
                              );
                              await upsertEventCompetition(manageEventId, {
                                enabled: true,
                                scoringSystem: "legacy",
                                rankBy: "likes",
                                rankMode: "engagement",
                                judgeWeight: 50,
                                allowedMedia,
                                submissionsOpen: true,
                              });
                              toast.success("Scoring on — ranked by likes");
                              await load();
                            } catch (e) {
                              toast.error(getFriendlyErrorMessage(e));
                            }
                          }}
                        >
                          Rank by likes
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="rounded-full text-xs"
                          onClick={async () => {
                            try {
                              const ev = events.find((e) => e._id === manageEventId);
                              const allowedMedia = normalizeAllowedMedia(
                                ev?.allowedEntryMedia || ev?.competition?.allowedMedia
                              );
                              await upsertEventCompetition(manageEventId, {
                                enabled: true,
                                scoringSystem: "legacy",
                                rankBy: "views",
                                rankMode: "engagement",
                                judgeWeight: 50,
                                allowedMedia,
                                submissionsOpen: true,
                              });
                              toast.success("Scoring on — ranked by views");
                              await load();
                            } catch (e) {
                              toast.error(getFriendlyErrorMessage(e));
                            }
                          }}
                        >
                          Rank by views
                        </Button>
                        </>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-zinc-700">
                        <p className="text-sm font-bold text-slate-900 dark:text-zinc-50">
                          Build your awards table
                        </p>
                        <p className="text-xs text-slate-500">
                          This is your custom table — set places, type any point values, pick axes.
                          Final rank = sum of place points (e.g. 1st views 30 + 3rd likes-ratio 10 =
                          40).
                        </p>
                        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                          Quick start (then edit freely)
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {POINTS_PRESETS.map((preset) => (
                            <button
                              key={preset.label}
                              type="button"
                              className="rounded-full border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:border-zinc-700 dark:text-zinc-200"
                              onClick={() =>
                                setPointsConfigDraft(
                                  normalizePointsConfig({
                                    ...pointsConfigDraft,
                                    places: preset.places,
                                    placePoints: preset.placePoints,
                                    views: {
                                      ...pointsConfigDraft.views,
                                      enabled: true,
                                      method:
                                        preset.viewsMethod || pointsConfigDraft.views.method,
                                    },
                                    likes: {
                                      ...pointsConfigDraft.likes,
                                      enabled: true,
                                      method:
                                        preset.likesMethod || pointsConfigDraft.likes.method,
                                    },
                                  })
                                )
                              }
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold">
                            Award places ({pointsConfigDraft.places})
                          </span>
                          <div className="flex gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 w-7 p-0"
                              onClick={() =>
                                setPointsConfigDraft((prev) =>
                                  normalizePointsConfig({
                                    ...prev,
                                    places: Math.max(3, prev.places - 1),
                                  })
                                )
                              }
                            >
                              −
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 w-7 p-0"
                              onClick={() =>
                                setPointsConfigDraft((prev) =>
                                  normalizePointsConfig({
                                    ...prev,
                                    places: Math.min(20, prev.places + 1),
                                  })
                                )
                              }
                            >
                              +
                            </Button>
                          </div>
                        </div>
                        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-zinc-700">
                          <div className="flex bg-slate-50 px-3 py-2 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:bg-zinc-800/60 dark:text-zinc-400">
                            <span className="flex-1">Place</span>
                            <span className="w-24 text-right">Points</span>
                          </div>
                          {pointsConfigDraft.placePoints.map((pts, idx) => (
                            <label
                              key={`place-${idx}`}
                              className="flex items-center gap-2 border-t border-slate-100 px-3 py-2 text-xs dark:border-zinc-800"
                            >
                              <span className="flex-1 font-semibold text-slate-800 dark:text-zinc-100">
                                {idx === 0
                                  ? "1st"
                                  : idx === 1
                                    ? "2nd"
                                    : idx === 2
                                      ? "3rd"
                                      : `${idx + 1}th`}
                              </span>
                              <Input
                                type="number"
                                min={0}
                                value={pts}
                                className="h-8 w-24 text-right font-semibold"
                                onChange={(e) => {
                                  const n = Math.max(0, Math.round(Number(e.target.value) || 0));
                                  setPointsConfigDraft((prev) => {
                                    const placePoints = [...prev.placePoints];
                                    placePoints[idx] = n;
                                    return { ...prev, placePoints };
                                  });
                                }}
                              />
                            </label>
                          ))}
                        </div>
                        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                          Which axes earn place points?
                        </p>
                        {(
                          [
                            { key: "views" as const, label: "Views" },
                            { key: "likes" as const, label: "Likes" },
                          ] as const
                        ).map((axis) => {
                          const cfg = pointsConfigDraft[axis.key];
                          return (
                            <div key={axis.key} className="space-y-1.5">
                              <label className="flex items-center gap-2 text-xs font-semibold">
                                <input
                                  type="checkbox"
                                  checked={cfg.enabled}
                                  onChange={() =>
                                    setPointsConfigDraft((prev) => ({
                                      ...prev,
                                      [axis.key]: {
                                        ...prev[axis.key],
                                        enabled: !prev[axis.key].enabled,
                                      },
                                    }))
                                  }
                                />
                                {axis.label} axis
                              </label>
                              {cfg.enabled ? (
                                <div className="ml-5 flex gap-2">
                                  {(["absolute", "ratio"] as const).map((method) => (
                                    <button
                                      key={method}
                                      type="button"
                                      onClick={() =>
                                        setPointsConfigDraft((prev) => ({
                                          ...prev,
                                          [axis.key]: { ...prev[axis.key], method },
                                        }))
                                      }
                                      className={cn(
                                        "rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize",
                                        cfg.method === method
                                          ? "border-emerald-500 bg-emerald-500/10 text-emerald-700"
                                          : "border-slate-200 text-slate-500 dark:border-zinc-700"
                                      )}
                                    >
                                      {method}
                                    </button>
                                  ))}
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                        <label className="flex items-center gap-2 text-xs font-semibold">
                          <input
                            type="checkbox"
                            checked={pointsConfigDraft.creative.enabled}
                            onChange={() =>
                              setPointsConfigDraft((prev) => ({
                                ...prev,
                                creative: { enabled: !prev.creative.enabled },
                              }))
                            }
                          />
                          Creative axis (you score each entry 0–100 later)
                        </label>

                        <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-zinc-800">
                          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                            Your columns ({(pointsConfigDraft.customColumns || []).length}/
                            {MAX_CUSTOM_COLUMNS})
                          </p>
                          <p className="text-xs text-slate-500">
                            Add any column — Wins, Style, Goals — then score entries on the
                            leaderboard. Same place points apply.
                          </p>
                          {(pointsConfigDraft.customColumns || []).map((col) => (
                            <div
                              key={col.id}
                              className="flex items-center gap-2 rounded-lg border border-slate-200 p-2 dark:border-zinc-700"
                            >
                              <input
                                type="checkbox"
                                checked={col.enabled}
                                onChange={() =>
                                  setPointsConfigDraft((prev) => ({
                                    ...prev,
                                    customColumns: (prev.customColumns || []).map((c) =>
                                      c.id === col.id ? { ...c, enabled: !c.enabled } : c
                                    ),
                                  }))
                                }
                              />
                              <Input
                                value={col.label}
                                className="h-8 flex-1"
                                onChange={(e) =>
                                  setPointsConfigDraft((prev) => ({
                                    ...prev,
                                    customColumns: (prev.customColumns || []).map((c) =>
                                      c.id === col.id
                                        ? { ...c, label: e.target.value.slice(0, 40) }
                                        : c
                                    ),
                                  }))
                                }
                              />
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-8 text-xs text-red-600"
                                onClick={async () => {
                                  const ok = await confirm({
                                    title: "Remove this column?",
                                    description: `"${col.label || "Untitled"}" will be removed from your draft points table.`,
                                    confirmText: "Remove column",
                                    cancelText: "Keep column",
                                    variant: "destructive",
                                  });
                                  if (!ok) return;
                                  setPointsConfigDraft((prev) => ({
                                    ...prev,
                                    customColumns: (prev.customColumns || []).filter(
                                      (c) => c.id !== col.id
                                    ),
                                  }));
                                }}
                              >
                                Remove
                              </Button>
                            </div>
                          ))}
                          {(pointsConfigDraft.customColumns || []).length < MAX_CUSTOM_COLUMNS ? (
                            <div className="flex gap-2">
                              <Input
                                value={newColumnLabel}
                                placeholder="New column e.g. Wins"
                                className="h-8"
                                onChange={(e) => setNewColumnLabel(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    const label = newColumnLabel.trim().slice(0, 40);
                                    if (!label) {
                                      toast.error("Type a column name first");
                                      return;
                                    }
                                    setPointsConfigDraft((prev) => {
                                      const cols = [...(prev.customColumns || [])];
                                      if (cols.length >= MAX_CUSTOM_COLUMNS) return prev;
                                      cols.push({
                                        id: makeLocalColumnId(),
                                        label,
                                        enabled: true,
                                      });
                                      return { ...prev, customColumns: cols };
                                    });
                                    setNewColumnLabel("");
                                  }
                                }}
                              />
                              <Button
                                size="sm"
                                className="h-8"
                                onClick={() => {
                                  const label = newColumnLabel.trim().slice(0, 40);
                                  if (!label) {
                                    toast.error("Type a column name first");
                                    return;
                                  }
                                  setPointsConfigDraft((prev) => {
                                    const cols = [...(prev.customColumns || [])];
                                    if (cols.length >= MAX_CUSTOM_COLUMNS) return prev;
                                    cols.push({
                                      id: makeLocalColumnId(),
                                      label,
                                      enabled: true,
                                    });
                                    return { ...prev, customColumns: cols };
                                  });
                                  setNewColumnLabel("");
                                }}
                              >
                                Add
                              </Button>
                            </div>
                          ) : (
                            <p className="text-[11px] text-slate-500">
                              Max {MAX_CUSTOM_COLUMNS} custom columns.
                            </p>
                          )}
                        </div>

                        <Button
                          size="sm"
                          disabled={pointsSaving}
                          onClick={async () => {
                            const cfg = normalizePointsConfig(pointsConfigDraft);
                            const anyCustom = (cfg.customColumns || []).some((c) => c.enabled);
                            if (
                              !cfg.views.enabled &&
                              !cfg.likes.enabled &&
                              !cfg.creative.enabled &&
                              !anyCustom
                            ) {
                              toast.error(
                                "Enable at least one axis — views, likes, creative, or a custom column"
                              );
                              return;
                            }
                            setPointsSaving(true);
                            try {
                              const ev = events.find((e) => e._id === manageEventId);
                              const allowedMedia = normalizeAllowedMedia(
                                ev?.allowedEntryMedia || ev?.competition?.allowedMedia
                              );
                              await upsertEventCompetition(manageEventId, {
                                enabled: true,
                                scoringSystem: "points_table",
                                pointsConfig: cfg,
                                rankBy: "likes",
                                rankMode: "engagement",
                                judgeWeight: 50,
                                allowedMedia,
                                submissionsOpen: true,
                                rulesText: `Points table · ${cfg.places} places`,
                              });
                              toast.success("Points table competition saved");
                              await load();
                            } catch (e) {
                              toast.error(getFriendlyErrorMessage(e));
                            } finally {
                              setPointsSaving(false);
                            }
                          }}
                        >
                          {pointsSaving ? "Saving…" : "Save my points table"}
                        </Button>
                      </div>
                    )}
                  </div>

                  {manageEvent?.competition?.enabled ? (
                    <Button
                      size="sm"
                      className="h-12 w-full rounded-2xl bg-gradient-to-r from-amber-500 to-orange-600 text-sm font-bold text-white shadow-sm hover:opacity-95"
                      disabled={publishingShowcase}
                        onClick={async () => {
                          if (publishingShowcaseRef.current) return;
                          const ok = await confirm({
                            title: "Publish winner showcase?",
                            description:
                              "The top entries will be published publicly for everyone to see. Make sure standings are final before publishing.",
                            confirmText: "Publish winners",
                            cancelText: "Go back",
                            variant: "warning",
                          });
                          if (!ok) return;
                          if (publishingShowcaseRef.current) return;
                          publishingShowcaseRef.current = true;
                          setPublishingShowcase(true);
                          try {
                            const manageEv = events.find((e) => e._id === manageEventId);
                            const prizeN = resolvePrizePlaces(manageEv).length;
                            const res = await publishCompetitionShowcase(
                              manageEventId,
                              prizeN > 0 ? prizeN : 5
                            );
                          if (res?.showcase) {
                            setShowcaseByEvent((prev) => ({
                              ...prev,
                              [manageEventId]: res.showcase!,
                            }));
                          }
                          toast.success("Winners published");
                          await load();
                        } catch (e) {
                          toast.error(getFriendlyErrorMessage(e));
                        } finally {
                          publishingShowcaseRef.current = false;
                          setPublishingShowcase(false);
                        }
                      }}
                    >
                      {publishingShowcase ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <Trophy className="mr-2 h-4 w-4" />
                      )}
                      {publishingShowcase ? "Publishing…" : "Publish winner showcase"}
                    </Button>
                  ) : null}

                  <div className="space-y-2 rounded-2xl border border-red-200/70 bg-red-50/40 p-3.5 dark:border-red-900/40 dark:bg-red-950/10">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-red-600 dark:text-red-400">
                      Danger zone
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {manageEvent?.registrationOpen !== false ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="rounded-full border-red-200 text-xs text-slate-700 dark:border-red-900/40 dark:text-zinc-200"
                          onClick={async () => {
                            const ok = await confirm({
                              title: "Close registration?",
                              description:
                                "No new people will be able to register or join the waitlist. Existing registrations stay as they are.",
                              confirmText: "Close registration",
                              cancelText: "Keep open",
                              variant: "warning",
                            });
                            if (!ok) return;
                            try {
                              const updated = await updateCommunityEvent(manageEventId, {
                                registrationOpen: false,
                              });
                              toast.success(
                                updated?.participationReconcile?.registrationClosed
                                  ? "Registration closed — members notified"
                                  : "Registration closed"
                              );
                              await load();
                            } catch (e) {
                              toast.error(getFriendlyErrorMessage(e));
                            }
                          }}
                        >
                          Close registration
                        </Button>
                      ) : null}
                      {manageEvent?.competition?.enabled &&
                      manageEvent?.competition?.submissionsOpen !== false ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="rounded-full border-red-200 text-xs text-slate-700 dark:border-red-900/40 dark:text-zinc-200"
                          onClick={async () => {
                            const ok = await confirm({
                              title: "Close competition entries?",
                              description:
                                "Participants will no longer be able to submit or change entries for this competition.",
                              confirmText: "Close entries",
                              cancelText: "Keep open",
                              variant: "warning",
                            });
                            if (!ok) return;
                            try {
                              const saved = await upsertEventCompetition(manageEventId, {
                                submissionsOpen: false,
                              });
                              toast.success(
                                saved?.competitionReconcile?.submissionsClosed
                                  ? "Entries closed — participants notified"
                                  : "Competition entries closed"
                              );
                              await load();
                            } catch (e) {
                              toast.error(getFriendlyErrorMessage(e));
                            }
                          }}
                        >
                          Close entries
                        </Button>
                      ) : null}
                      {manageEvent?.status !== "cancelled" ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="rounded-full text-xs font-semibold text-red-600 hover:bg-red-100/60 dark:text-red-400"
                          onClick={async () => {
                            const ok = await confirm({
                              title: "Cancel this event?",
                              description:
                                "The event will be marked as cancelled and registered participants will be notified. This can't be easily undone.",
                              confirmText: "Cancel event",
                              cancelText: "Keep event",
                              variant: "destructive",
                            });
                            if (!ok) return;
                            try {
                              const updated = await updateCommunityEvent(manageEventId, {
                                status: "cancelled",
                              });
                              toast.success(
                                updated?.participationReconcile?.eventCancelled
                                  ? "Event cancelled — participants notified"
                                  : "Event cancelled"
                              );
                              setManageEventId(null);
                              await load();
                            } catch (e) {
                              toast.error(getFriendlyErrorMessage(e));
                            }
                          }}
                        >
                          Cancel event
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </div>
                {(() => {
                  const manageEv = events.find((e) => e._id === manageEventId);
                  const showcase =
                    showcaseByEvent[manageEventId] ||
                    manageEv?.competition?.showcase ||
                    null;
                  if (!showcase?.entries?.length) return null;
                  return (
                    <div className="mt-3 rounded-2xl bg-amber-50/60 p-3 dark:bg-amber-950/20">
                      <p className="mb-2 text-[10px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                        Showcase
                      </p>
                      <div className="flex gap-2 overflow-x-auto">
                        {showcase.entries.slice(0, 5).map((entry, idx) => {
                          const thumb =
                            entry.post?.thumbnailUrl || entry.post?.imageUrl || "";
                          const name =
                            entry.user?.fullName ||
                            entry.user?.username ||
                            `Rank ${entry.rank ?? idx + 1}`;
                          return (
                            <div
                              key={entry.submissionId || entry.postId || `${idx}`}
                              className="flex w-20 shrink-0 flex-col items-center gap-1"
                            >
                              {thumb ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={thumb}
                                  alt=""
                                  className="h-14 w-14 rounded-lg object-cover"
                                />
                              ) : (
                                <div className="flex h-14 w-14 items-center justify-center rounded-lg bg-amber-500/15 text-xs font-bold text-amber-800">
                                  #{entry.rank ?? idx + 1}
                                </div>
                              )}
                              <span className="w-full truncate text-center text-[10px] font-medium text-slate-600 dark:text-zinc-300">
                                {name}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}
              </div>
            ) : null}

            {activeEventId &&
            !(
              events.find((e) => e._id === activeEventId)?.requiresMembership &&
              !events.find((e) => e._id === activeEventId)?.isCommunityMember
            ) ? (
              <div
                className={cn(
                  entriesScreen
                    ? "overflow-hidden rounded-[1.35rem] border border-emerald-500/20 bg-white text-slate-900 shadow-none dark:border-white/10 dark:bg-zinc-950 dark:text-zinc-100"
                    : "rounded-3xl border border-slate-100 bg-white p-4 shadow-[0_8px_30px_rgba(15,23,42,0.07)] dark:border-zinc-800 dark:bg-zinc-900 sm:p-5"
                )}
              >
                {!entriesScreen ? (
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="text-base font-extrabold tracking-tight">Event entries</p>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs"
                      onClick={() => {
                        setActiveEventId(null);
                      }}
                    >
                      Close
                    </Button>
                  </div>
                ) : null}
                {(() => {
                  const rawActive = events.find((e) => e._id === activeEventId);
                  const activeEv = rawActive
                    ? {
                        ...rawActive,
                        myTeam:
                          rawActive.participationMode === "individual" ||
                          rawActive.status === "cancelled"
                            ? null
                            : rawActive.myTeam || null,
                      }
                    : undefined;
                  const allowed = normalizeAllowedMedia(
                    activeEv?.competition?.allowedMedia || activeEv?.allowedEntryMedia
                  );
                  const activeTz = normalizeTimeZone(
                    activeEv?.timezone || getDeviceTimeZone()
                  );
                  const scheduleLabel = activeEv?.startsAt
                    ? formatEventDateTime(activeEv.startsAt, activeTz)
                    : null;
                  const tzShort = `${timeZoneCityLabel(activeTz)} · ${getTimeZoneShortName(activeTz)}`;
                  const detailIsQuiz = isQuizMedia(allowed) || isQuizEventLike(activeEv);
                  const detailOthersOnly = isOthersOnlyMedia(allowed);
                  const rankingLabel = detailIsQuiz
                    ? "Quiz · correct answers, then fastest time"
                    : boardScoringSystem === "points_table" ||
                        activeEv?.competition?.scoringSystem === "points_table"
                      ? "Points table"
                      : detailOthersOnly
                        ? "Judge scores"
                        : String(activeEv?.competition?.rankMode || "engagement").replace(/_/g, " ");
                  const showcase =
                    (activeEventId && showcaseByEvent[activeEventId]) ||
                    activeEv?.competition?.showcase ||
                    null;
                  const myEntries = eventEntries.filter((e) => e.isMine);
                  const submissionGate = getEventSubmissionGate(activeEv);
                  const uploadsOpen = submissionGate === "open";
                  const gateMessage = eventSubmissionGateMessage(submissionGate);
                  const canUpload = (kind: AllowedEntryMedia) => {
                    const serverKind = myEntryEligibility?.kinds?.[kind];
                    return serverKind
                      ? serverKind.ok
                      : canUploadEntryKind(activeEv, myEntries, kind);
                  };
                  // Team counts as entered only after the captain taps Join Competition.
                  const detailTeamReady = !!(
                    activeEv?.myTeam?.isComplete &&
                    (activeEv.myTeam.joinedCompetition || activeEv.isRegistered)
                  );
                  const detailTeamForming = !!(
                    activeEv?.myTeam &&
                    activeEv.myTeam.isComplete === false &&
                    !activeEv.myTeam.invitePending
                  );
                  const detailTeamAwaitingJoin = !!(
                    activeEv?.myTeam?.isComplete &&
                    !detailTeamReady &&
                    !activeEv.myTeam.invitePending &&
                    !activeEv.joinRequestPending &&
                    !activeEv.isWaitlisted
                  );
                  const isParticipant = !!(
                    (activeEv?.isRegistered &&
                      !activeEv?.isWaitlisted &&
                      !activeEv?.joinRequestPending) ||
                    detailTeamReady
                  );
                  const regWindowOpen =
                    !!activeEv &&
                    activeEv.status !== "cancelled" &&
                    !isRegistrationClosed(activeEv);
                  const detailMemberForEvent =
                    isMember ||
                    !!activeEv?.isCommunityMember ||
                    !!activeEv?.canManage ||
                    !!myRole ||
                    activeEv?.visibility === "public";
                  const canJoinNow =
                    regWindowOpen &&
                    detailMemberForEvent &&
                    activeEv?.registrationOpen !== false &&
                    !activeEv?.isRegistered &&
                    !activeEv?.isWaitlisted &&
                    !activeEv?.joinRequestPending &&
                    !activeEv?.myTeam;
                  const detailCanRegisterSolo =
                    canJoinNow && activeEv?.participationMode !== "group";
                  const detailCanCreateTeam =
                    canJoinNow && activeEv?.participationMode !== "individual";
                  const uploadsForMe = uploadsOpen && isParticipant && !!activeEventId;
                  const showPost = uploadsForMe && allowed.includes("post") && canUpload("post");
                  const showShort = uploadsForMe && allowed.includes("short") && canUpload("short");
                  const showLong =
                    uploadsForMe && allowed.includes("long_video") && canUpload("long_video");
                  const showOther = uploadsForMe && allowed.includes("other") && canUpload("other");
                  const noUploadActions =
                    uploadsOpen && !showPost && !showShort && !showLong && !showOther;
                  const atQuota =
                    noUploadActions &&
                    isParticipant &&
                    (myEntryEligibility
                      ? (myEntryEligibility.used ?? 0) > 0
                      : myEntries.length > 0);
                  const blockedReason =
                    uploadsOpen && !isParticipant
                      ? "Registration closed when the event started — only registered participants can upload entries."
                      : noUploadActions && myEntryEligibility && !myEntryEligibility.ok
                        ? myEntryEligibility.reason
                        : null;
                  const uploadBtnClass =
                    "flex w-full items-center gap-3 rounded-2xl bg-gradient-to-r from-sky-600 to-sky-800 px-3.5 py-3.5 text-left text-white shadow-sm transition hover:from-sky-500 hover:to-sky-700 disabled:opacity-70";
                  const uploadTrail = (kind: AllowedEntryMedia) =>
                    entryCheckKind === kind ? (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                    ) : (
                      <ChevronRight className="h-4 w-4 shrink-0" />
                    );
                  const metaRows = [
                    ...(scheduleLabel
                      ? [{ icon: Clock, label: "When", value: scheduleLabel }]
                      : []),
                    { icon: Globe2, label: "Timezone", value: tzShort },
                    {
                      icon: ImagePlus,
                      label: "Allowed",
                      value: formatAllowedMediaLabel(allowed),
                    },
                    {
                      icon: Gauge,
                      label: "Limit",
                      value: formatEventQuotaLabel(activeEv),
                    },
                    { icon: BarChart3, label: "Ranking", value: rankingLabel },
                  ] as const;
                  const myQuizRow =
                    detailIsQuiz && authUser?._id
                      ? leaderboard.find(
                          (r) => String(r.userId || r.user?._id || "") === String(authUser._id)
                        )
                      : undefined;
                  const myQuizDone = isQuizAttemptComplete(myQuizRow);
                  const heroNone = () => {};
                  const heroCta: {
                    label: string;
                    disabled: boolean;
                    hint: string | null;
                    onCta: () => void;
                  } = ((): {
                    label: string;
                    disabled: boolean;
                    hint: string | null;
                    onCta: () => void;
                  } => {
                    if (!activeEv) {
                      return { label: "Loading…", disabled: true, hint: null, onCta: heroNone };
                    }
                    if (activeEv.status === "cancelled") {
                      return { label: "Event cancelled", disabled: true, hint: null, onCta: heroNone };
                    }
                    if (isParticipant) {
                      if (detailIsQuiz) {
                        if (myQuizDone && myQuizRow) {
                          const dur = rowDurationLabel(myQuizRow);
                          return {
                            label: "Quiz completed",
                            disabled: true,
                            hint: `You scored ${Number(myQuizRow.correctCount) || 0}/${Number(myQuizRow.totalQuestions) || 0}${dur ? ` in ${dur}` : ""}.`,
                            onCta: heroNone,
                          };
                        }
                        const quizWaiting =
                          quizStatus?.eventId === activeEv._id &&
                          (quizStatus.availability.state === "on_hold" ||
                            quizStatus.availability.state === "preparing")
                            ? quizStatus.availability
                            : null;
                        if (submissionGate === "open" && quizWaiting) {
                          return {
                            label: quizWaiting.state === "on_hold" ? "Quiz on hold" : "Starting soon",
                            disabled: true,
                            hint: quizWaiting.message,
                            onCta: heroNone,
                          };
                        }
                        if (submissionGate === "open") {
                          return {
                            label: "Start Quiz",
                            disabled: false,
                            hint: "Start and finish any time before the event ends — the timer decides tie-breaks.",
                            onCta: () =>
                              router.push(connectEventQuizPath(activeEv._id, { pageId })),
                          };
                        }
                        return {
                          label:
                            submissionGate === "not_started"
                              ? "Registered"
                              : submissionGate === "unavailable"
                                ? "Waiting for host"
                                : "Quiz closed",
                          disabled: true,
                          hint:
                            submissionGate === "not_started"
                              ? "You’re in. The quiz opens at the start time."
                              : submissionGate === "unavailable"
                                ? "The host hasn’t opened this quiz yet. We’ll let you know the moment it opens."
                                : eventSubmissionGateMessage(submissionGate),
                          onCta: heroNone,
                        };
                      }
                      return {
                        label: "Registered",
                        disabled: true,
                        hint: uploadsOpen
                          ? "Upload your entry below."
                          : "You’re registered. Uploads unlock at the start time.",
                        onCta: heroNone,
                      };
                    }
                    if (activeEv.isWaitlisted) {
                      return { label: "On waitlist", disabled: true, hint: null, onCta: heroNone };
                    }
                    if (activeEv.joinRequestPending) {
                      return {
                        label: "Request pending",
                        disabled: true,
                        hint: "Waiting for host approval.",
                        onCta: heroNone,
                      };
                    }
                    if (regWindowOpen && (detailTeamForming || activeEv.myTeam)) {
                      return {
                        label: "Team in progress",
                        disabled: true,
                        hint: "Finish your team roster in the registration card below.",
                        onCta: heroNone,
                      };
                    }
                    if (!regWindowOpen) {
                      return {
                        label: "Registration closed",
                        disabled: true,
                        hint:
                          activeEv.myTeam || detailTeamForming
                            ? "Your team was not complete before the event started, so it can’t join now."
                            : "Registration closes when the event starts.",
                        onCta: heroNone,
                      };
                    }
                    if (!detailMemberForEvent) {
                      return {
                        label: "Join community to register",
                        disabled: false,
                        hint: null,
                        onCta: () => router.push(connectPagePath(pageId)),
                      };
                    }
                    if (activeEv.registrationOpen === false) {
                      return { label: "Registration paused", disabled: true, hint: null, onCta: heroNone };
                    }
                    if (detailCanRegisterSolo || detailCanCreateTeam) {
                      return {
                        label: activeEv.visibility === "private"
                          ? "Request to join"
                          : activeEv.isFull
                            ? "Join waitlist"
                            : "Join Event",
                        disabled: false,
                        hint: "Registration closes at the start time.",
                        onCta: () => openRegWizard(activeEv),
                      };
                    }
                    return { label: "Not available", disabled: true, hint: null, onCta: heroNone };
                  })();
                  return (
                    <>
                      {entriesScreen && activeEv ? (
                        <div className="px-3 pt-3 sm:px-4">
                          <EventHero
                            event={activeEv}
                            communityName={communityName}
                            scheduleLabel={scheduleLabel}
                            tzLabel={tzShort}
                            allowedLabel={detailIsQuiz ? "Quiz" : formatAllowedMediaLabel(allowed)}
                            rankingLabel={rankingLabel}
                            ctaLabel={heroCta.label}
                            ctaDisabled={heroCta.disabled}
                            ctaBusy={registeringEventId === activeEv._id}
                            onCta={heroCta.onCta}
                            ctaHint={heroCta.hint}
                          />
                          {readiness?.eventId === activeEv._id ? (
                            <EventReadinessBanner
                              className="mt-3"
                              issues={readiness.issues}
                              busyCode={readinessBusy}
                              onAction={(issue) => void handleReadinessAction(activeEv._id, issue)}
                            />
                          ) : null}
                          {activeEv.status !== "cancelled" ? (
                            <LivePollCard className="mt-3" eventId={activeEv._id} eventTitle={activeEv.title} />
                          ) : null}
                          {detailIsQuiz && quizStatus?.eventId === activeEv._id ? (
                            <QuizStatusBanner
                              className="mt-3"
                              status={quizStatus}
                              onAddQuestions={() => openQuizEditorFor(activeEv._id)}
                              onRelease={() => void confirmReleaseQuiz(activeEv._id)}
                              releasing={releasingQuiz}
                            />
                          ) : null}
                        </div>
                      ) : null}

                      <div className={cn(entriesScreen ? "px-4 pb-4 sm:px-5" : "")}>
                        {entriesScreen ? (
                          <div className="mb-4 divide-y divide-slate-100 dark:divide-white/10">
                            <p className="pb-1 pt-1 text-[11px] font-extrabold uppercase tracking-[0.12em] text-slate-400 dark:text-zinc-500">
                              Event details
                            </p>
                            {metaRows.map((row) => {
                              const Icon = row.icon;
                              return (
                                <div key={row.label} className="flex items-start gap-3 py-3 first:pt-1">
                                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-500/10 text-primary dark:bg-sky-400/10">
                                    <Icon className="h-3.5 w-3.5" />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400 dark:text-zinc-500">
                                      {row.label}
                                    </p>
                                    <p
                                      className={cn(
                                        "mt-0.5 text-sm font-semibold text-slate-800 dark:text-zinc-100",
                                        row.label === "Ranking" && "capitalize"
                                      )}
                                    >
                                      {row.value}
                                    </p>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <>
                            {scheduleLabel ? (
                              <div className="mb-2 space-y-1.5">
                                <p className="inline-flex w-full items-start gap-1.5 rounded-2xl bg-slate-100 px-3 py-2 text-[11px] font-semibold text-slate-700 dark:bg-zinc-800 dark:text-zinc-200">
                                  <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
                                  <span>{scheduleLabel}</span>
                                </p>
                                <p className="inline-flex w-full items-start gap-1.5 rounded-2xl bg-sky-50 px-3 py-2 text-[11px] font-semibold text-slate-700 dark:bg-sky-950/30 dark:text-zinc-200">
                                  <Globe2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                                  <span>
                                    Event timezone: {tzShort} (
                                    {getTimeZoneOffsetLabel(activeTz)})
                                  </span>
                                </p>
                              </div>
                            ) : null}
                            <div className="mb-3 flex flex-wrap gap-1.5">
                              {[
                                { label: "Allowed", value: formatAllowedMediaLabel(allowed) },
                                { label: "Limit", value: formatEventQuotaLabel(activeEv) },
                                { label: "Ranking", value: rankingLabel },
                              ].map((chip) => (
                                <span
                                  key={chip.label}
                                  className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:bg-zinc-800 dark:text-zinc-300"
                                >
                                  <span className="font-bold text-slate-500 dark:text-zinc-400">
                                    {chip.label}
                                  </span>
                                  <span className="capitalize">{chip.value}</span>
                                </span>
                              ))}
                            </div>
                          </>
                        )}

                      {detailIsQuiz ? null : (
                      <p className="mb-3 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
                        Only a{" "}
                        <span className="font-semibold text-slate-700 dark:text-zinc-200">
                          new upload
                        </span>{" "}
                        for this event counts — likes/views start fresh.
                      </p>
                      )}
                      {regWindowOpen && activeEv ? (
                        <div
                          className={cn(
                            "mb-3 space-y-2.5 rounded-2xl border p-3.5",
                            isParticipant
                              ? "border-emerald-500/20 bg-emerald-500/5"
                              : "border-slate-200/80 bg-white dark:border-zinc-800 dark:bg-zinc-900/60"
                          )}
                        >
                          <p className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-zinc-50">
                            {isParticipant ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <Ticket className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                            )}
                            {isParticipant ? "You’re registered" : "Registration open"}
                          </p>
                          <p className="text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
                            {isParticipant
                              ? `Uploads unlock at the start time${scheduleLabel ? ` (${scheduleLabel})` : ""}.`
                              : (detailTeamForming || detailTeamAwaitingJoin) && activeEv.myTeam
                                ? `${teamWaitingCopy(activeEv.myTeam)} Do this before the event starts.`
                                : activeEv.myTeam?.invitePending
                                  ? "You have a team invite — accept or decline it in Notifications before the event starts."
                                  : activeEv.isWaitlisted
                                    ? "You’re on the waitlist. You’ll be moved in if a spot opens before the start."
                                    : activeEv.joinRequestPending
                                      ? "Your join request is waiting for host approval."
                                      : !isMember
                                        ? "Join this community to register for the event."
                                        : activeEv.registrationOpen === false
                                          ? "The host has paused registration."
                                          : `Register before the event starts${scheduleLabel ? ` (${scheduleLabel})` : ""}. Registration closes at the start time and only registered participants can upload.`}
                          </p>
                          {detailCanRegisterSolo || detailCanCreateTeam ? (
                            <Button
                              size="sm"
                              className="h-10 w-full rounded-xl bg-gradient-to-r from-teal-600 to-sky-600 text-sm font-bold text-white shadow-sm"
                              disabled={registeringEventId === activeEv._id}
                              onClick={() => openRegWizard(activeEv)}
                            >
                              {registeringEventId === activeEv._id ? (
                                <>
                                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                                  Please wait…
                                </>
                              ) : (
                                <>
                                  <Ticket className="mr-1.5 h-4 w-4" />
                                  {activeEv.visibility === "private"
                                    ? "Request to join"
                                    : activeEv.isFull
                                      ? "Join waitlist"
                                      : "Register"}
                                </>
                              )}
                            </Button>
                          ) : null}
                          {(detailTeamForming || detailTeamAwaitingJoin) &&
                          !detailCanRegisterSolo &&
                          !detailCanCreateTeam
                            ? renderTeamActions(activeEv)
                            : null}
                        </div>
                      ) : null}
                      {detailIsQuiz ? (
                        <div className="mb-3 flex items-start gap-2.5 rounded-2xl border border-emerald-400/30 bg-emerald-400/10 px-3.5 py-3 text-sm font-medium text-emerald-100">
                          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-400/20 text-emerald-300">
                            <HelpCircle className="h-3.5 w-3.5" />
                          </span>
                          <span>
                            This is a quiz — one attempt per person. Start and finish any time
                            between the event start and end; correct answers decide the rank and
                            the fastest time breaks ties.
                          </span>
                        </div>
                      ) : gateMessage ? (
                        <div className="mb-3 flex items-start gap-2.5 rounded-2xl border border-sky-100 bg-sky-50 px-3.5 py-3 text-sm font-medium text-sky-950 dark:border-sky-900/40 dark:bg-sky-950/30 dark:text-sky-100">
                          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-700 dark:text-sky-300">
                            <Clock className="h-3.5 w-3.5" />
                          </span>
                          <span>{gateMessage}</span>
                        </div>
                      ) : atQuota || blockedReason ? (
                        <div className="mb-3 rounded-2xl bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                          {atQuota
                            ? `${
                                myEntryEligibility?.mode === "team"
                                  ? "Your team has"
                                  : "You’ve"
                              } hit the entry limit (${formatEventQuotaLabel(activeEv)}). Ask the host to remove one before uploading again.`
                            : blockedReason}
                        </div>
                      ) : activeEventId ? (
                        <div className="mb-3 space-y-2">
                          {showPost ? (
                            <button
                              type="button"
                              disabled={!!entryCheckKind}
                              onClick={() =>
                                void startEntryUpload(
                                  activeEventId,
                                  "post",
                                  `/create?mode=post&eventId=${encodeURIComponent(activeEventId)}`
                                )
                              }
                              className={uploadBtnClass}
                            >
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15">
                                <ImagePlus className="h-4 w-4 opacity-95" />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-extrabold">Upload post</span>
                                <span className="block text-[11px] text-white/85">
                                  New photos · likes start at 0
                                </span>
                              </span>
                              {uploadTrail("post")}
                            </button>
                          ) : null}
                          {showShort ? (
                            <button
                              type="button"
                              disabled={!!entryCheckKind}
                              onClick={() =>
                                void startEntryUpload(
                                  activeEventId,
                                  "short",
                                  `/create?mode=short&eventId=${encodeURIComponent(activeEventId)}`
                                )
                              }
                              className={uploadBtnClass}
                            >
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15">
                                <Film className="h-4 w-4 opacity-95" />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-extrabold">Upload short</span>
                                <span className="block text-[11px] text-white/85">
                                  New short · views start at 0
                                </span>
                              </span>
                              {uploadTrail("short")}
                            </button>
                          ) : null}
                          {showLong ? (
                            <button
                              type="button"
                              disabled={!!entryCheckKind}
                              onClick={() =>
                                void startEntryUpload(
                                  activeEventId,
                                  "long_video",
                                  `/upload-long-video?eventId=${encodeURIComponent(activeEventId)}`
                                )
                              }
                              className={uploadBtnClass}
                            >
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15">
                                <Video className="h-4 w-4 opacity-95" />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-extrabold">Upload video</span>
                                <span className="block text-[11px] text-white/85">
                                  One long video · no creator approval
                                </span>
                              </span>
                              {uploadTrail("long_video")}
                            </button>
                          ) : null}
                          {showOther ? (
                            <button
                              type="button"
                              disabled={!!entryCheckKind}
                              onClick={() =>
                                void startEntryUpload(
                                  activeEventId,
                                  "other",
                                  `/create?mode=post&eventId=${encodeURIComponent(activeEventId)}&entryKind=other`
                                )
                              }
                              className={uploadBtnClass}
                            >
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15">
                                <ImagePlus className="h-4 w-4 opacity-95" />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-extrabold">Upload other</span>
                                <span className="block text-[11px] text-white/85">
                                  Score cards, sheets, etc.
                                </span>
                              </span>
                              {uploadTrail("other")}
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                      {showcase?.entries && showcase.entries.length > 0 ? (
                        <div className="mb-3 rounded-3xl bg-amber-50/60 p-3 dark:bg-amber-950/20">
                          <p className="mb-2 text-[10px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                            Winners
                          </p>
                          <div className="flex gap-3 overflow-x-auto pb-1">
                            {showcase.entries.slice(0, 8).map((entry, idx) => {
                              const thumb = mediaThumbUri(entry.post || entry);
                              const kind =
                                entry.post?.type === "short"
                                  ? "Short"
                                  : entry.post?.type === "long_video"
                                    ? "Video"
                                    : "Post";
                              const name =
                                entry.user?.fullName ||
                                entry.user?.username ||
                                `Rank ${entry.rank ?? idx + 1}`;
                              return (
                                <div
                                  key={entry.submissionId || entry.postId || `${idx}`}
                                  className="w-36 shrink-0 overflow-hidden rounded-2xl bg-white shadow-[0_4px_16px_rgba(15,23,42,0.07)] dark:bg-zinc-900 dark:shadow-none"
                                >
                                  <div className="relative h-40 bg-slate-100 dark:bg-zinc-800">
                                    <span className="absolute left-2 top-2 z-10 flex h-6 min-w-[1.5rem] items-center justify-center rounded-full bg-amber-500 px-1.5 text-[11px] font-extrabold text-white shadow">
                                      {entry.rank ?? idx + 1}
                                    </span>
                                    {thumb ? (
                                      // eslint-disable-next-line @next/next/no-img-element
                                      <img
                                        src={thumb}
                                        alt=""
                                        className="h-full w-full object-cover"
                                      />
                                    ) : (
                                      <div className="flex h-full items-center justify-center text-2xl text-slate-400">
                                        {kind === "Short" ? "▶" : kind === "Video" ? "🎬" : "▣"}
                                      </div>
                                    )}
                                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/80 to-transparent px-2.5 pb-2.5 pt-8">
                                      <p className="text-[10px] font-bold text-amber-300">
                                        #{entry.rank ?? idx + 1} · {kind}
                                        {Number(entry.totalPoints) > 0
                                          ? ` · ${Math.round(Number(entry.totalPoints))} pts`
                                          : entry.metric != null && Number.isFinite(Number(entry.metric))
                                            ? ` · Score ${Number.isInteger(Number(entry.metric)) ? Number(entry.metric) : Number(entry.metric).toFixed(1)}`
                                            : ""}
                                      </p>
                                      <p className="truncate text-xs font-semibold text-white">
                                        {name}
                                      </p>
                                    </div>
                                  </div>
                                  {entry.post?.caption ? (
                                    <p className="line-clamp-2 px-2.5 py-2 text-[10px] text-slate-500 dark:text-zinc-400">
                                      {entry.post.caption}
                                    </p>
                                  ) : null}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ) : null}
                      </div>
                    </>
                  );
                })()}

                <div className={cn("mb-3", entriesScreen && "px-4 sm:px-5")}>
                  <div className="mb-3 flex gap-1 rounded-xl bg-slate-100/90 p-1 dark:bg-zinc-800/70">
                    {(
                      [
                        {
                          key: "entries" as const,
                          label:
                            eventEntries.length > 0
                              ? `Entries · ${eventEntries.length}`
                              : "Entries",
                        },
                        {
                          key: "standings" as const,
                          label: "Points table",
                        },
                      ] as const
                    )
                      .filter((t) => !(activeIsQuiz && t.key === "entries"))
                      .map((t) => {
                      const active = entriesBoardTab === t.key;
                      return (
                        <button
                          key={t.key}
                          type="button"
                          onClick={() => setEntriesBoardTab(t.key)}
                          className={cn(
                            "flex-1 rounded-lg px-3 py-2 text-sm font-semibold transition",
                            active
                              ? "bg-white text-primary shadow-sm dark:bg-zinc-900 dark:text-primary"
                              : "text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                          )}
                        >
                          {t.label}
                        </button>
                      );
                    })}
                  </div>

                  {entriesBoardTab === "entries" ? (
                  <>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Event entries
                      {eventEntries.length > 0 ? ` · ${eventEntries.length}` : ""}
                    </p>
                    {activeEventId ? (
                      <button
                        type="button"
                        className="text-xs font-semibold text-sky-700 disabled:opacity-50 dark:text-sky-300"
                        disabled={eventEntriesLoading}
                        onClick={async () => {
                          if (!activeEventId || eventEntriesLoading) return;
                          setEventEntriesLoading(true);
                          try {
                            const res = await getCompetitionEntries(activeEventId, 1, 40);
                            setEventEntries(res.entries || []);
                            setMyEntryEligibility(res.myEligibility ?? null);
                            setEventEntriesPage(res.pageNumber ?? 1);
                            setEventEntriesHasMore(
                              !!(res.hasMore ?? res.pagination?.hasMore)
                            );
                          } catch (e) {
                            toast.error(getFriendlyErrorMessage(e));
                          } finally {
                            setEventEntriesLoading(false);
                          }
                        }}
                      >
                        Refresh
                      </button>
                    ) : null}
                  </div>
                  <p className="mb-2 text-xs text-slate-500">
                    Everyone who joined can browse participants’ posts, shorts, and videos. Tap to
                    open.
                  </p>
                  {eventEntriesLoading && eventEntries.length === 0 ? (
                    <div className="flex items-center gap-2 text-sm text-slate-500">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Loading entries…
                    </div>
                  ) : eventEntries.length === 0 ? (
                    <p className="text-sm text-slate-500">
                      No entries yet. Be the first to submit your content below.
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {eventEntries.map((entry) => {
                        const thumb = mediaThumbUri(entry.post);
                        const kind =
                          entry.entryMediaKind === "other"
                            ? "Other"
                            : entry.post?.type === "short"
                              ? "Short"
                              : entry.post?.type === "long_video"
                                ? "Video"
                                : "Post";
                        const name =
                          entry.mode === "team"
                            ? entry.team?.name || "Team"
                            : entry.user?.fullName || entry.user?.username || "Entrant";
                        const postId = entry.post?._id || entry.postId;
                        const href = postId
                          ? contentHref(String(postId), entry.post?.type)
                          : null;
                        const activeEv = events.find((e) => e._id === activeEventId);
                        const eventLabel =
                          entry.eventTitle ||
                          entry.post?.communityEventTitle ||
                          activeEv?.title ||
                          "Event";
                        const pageLabel =
                          entry.pageName || entry.post?.communityPageName || "Community";
                        const card = (
                          <div
                            className={cn(
                              "overflow-hidden rounded-2xl border bg-white shadow-sm transition dark:bg-zinc-900/70",
                              entry.isMine
                                ? "border-sky-300 ring-1 ring-sky-300/30 dark:border-sky-500/70"
                                : "border-slate-200/80 dark:border-zinc-700/80"
                            )}
                          >
                            <div className="relative h-36 bg-slate-100 dark:bg-zinc-800">
                              {thumb ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={thumb} alt="" className="h-full w-full object-cover" />
                              ) : (
                                <div className="flex h-full items-center justify-center text-xl text-slate-400">
                                  {kind === "Short" ? "▶" : kind === "Video" ? "🎬" : "▣"}
                                </div>
                              )}
                              <span className="absolute left-2 top-2 rounded-full bg-slate-900/70 px-2 py-0.5 text-[10px] font-bold text-white">
                                {kind}
                                {entry.isMine ? " · You" : ""}
                              </span>
                              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/70 to-transparent px-2 pb-1.5 pt-6">
                                <p className="truncate text-[9px] font-extrabold text-white/90">
                                  {eventLabel}
                                </p>
                              </div>
                            </div>
                            <div className="px-2.5 py-2">
                              <p className="truncate text-xs font-semibold text-slate-900 dark:text-zinc-50">
                                {name}
                              </p>
                              <p className="truncate text-[10px] font-medium text-slate-500 dark:text-zinc-400">
                                {pageLabel} · Event entry
                              </p>
                              {entry.post?.caption ? (
                                <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-500 dark:text-zinc-400">
                                  {entry.post.caption}
                                </p>
                              ) : null}
                            </div>
                          </div>
                        );
                        return href ? (
                          <Link key={entry.submissionId} href={href} className="block">
                            {card}
                          </Link>
                        ) : (
                          <div key={entry.submissionId}>{card}</div>
                        );
                      })}
                    </div>
                  )}
                  {eventEntriesHasMore && eventEntries.length > 0 ? (
                    <div className="mt-3 flex justify-center">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-9 rounded-full px-4 text-xs font-semibold dark:border-zinc-700 dark:text-zinc-200"
                        disabled={eventEntriesLoading || !activeEventId}
                        onClick={async () => {
                          if (!activeEventId || eventEntriesLoading) return;
                          const evId = activeEventId;
                          const gen = competitionLoadGen.current;
                          setEventEntriesLoading(true);
                          try {
                            const nextPage = eventEntriesPage + 1;
                            const res = await getCompetitionEntries(evId, nextPage, 40);
                            if (gen !== competitionLoadGen.current) return;
                            const incoming = res.entries || [];
                            setEventEntries((prev) => {
                              const seen = new Set(prev.map((e) => e.submissionId));
                              return [...prev, ...incoming.filter((e) => !seen.has(e.submissionId))];
                            });
                            setEventEntriesPage(res.pageNumber ?? nextPage);
                            setEventEntriesHasMore(
                              !!(res.hasMore ?? res.pagination?.hasMore)
                            );
                          } catch (e) {
                            if (gen === competitionLoadGen.current) {
                              toast.error(getFriendlyErrorMessage(e));
                            }
                          } finally {
                            if (gen === competitionLoadGen.current) {
                              setEventEntriesLoading(false);
                            }
                          }
                        }}
                      >
                        {eventEntriesLoading ? (
                          <>
                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                            Loading…
                          </>
                        ) : (
                          "Load more"
                        )}
                      </Button>
                    </div>
                  ) : null}
                  </>
                  ) : (
                  <>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-extrabold tracking-tight text-slate-900 dark:text-zinc-50">
                      Points table
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                      Live ranks and scores — toggle nearby, no scroll past entries.
                    </p>
                  </div>
                  {activeEventId ? (
                    <button
                      type="button"
                      className="text-xs font-semibold text-sky-700 disabled:opacity-50 dark:text-sky-300"
                      disabled={boardLoading}
                      onClick={async () => {
                        if (!activeEventId || boardLoading) return;
                        try {
                          const res = await getCompetitionLeaderboard(activeEventId);
                          applyBoardResponse(res);
                        } catch (e) {
                          toast.error(getFriendlyErrorMessage(e));
                        }
                      }}
                    >
                      Refresh
                    </button>
                  ) : null}
                </div>
                {boardLoading && leaderboard.length === 0 ? (
                  <div className="flex items-center gap-2 py-3 text-sm text-slate-500 dark:text-zinc-400">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading points table…
                  </div>
                ) : leaderboard.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-zinc-400">
                    No competitors on the points table yet — register or complete a team to appear
                    here
                  </p>
                ) : (
                  (() => {
                    const activeEv = events.find((e) => e._id === activeEventId);
                    const isPoints = boardScoringSystem === "points_table";
                    const pointsCfg =
                      boardPointsConfig ||
                      (activeEv?.competition?.pointsConfig
                        ? normalizePointsConfig(activeEv.competition.pointsConfig)
                        : null);
                    const isQuizBoard =
                      boardScoringSystem === "quiz" || isQuizEventLike(activeEv);
                    const freeScore = boardJudgeScoreMode === "free";
                    const prizeList = resolvePrizePlaces(activeEv);
                    const prizeCurrency =
                      activeEv?.prizeCurrency || activeEv?.competition?.prizeCurrency || "INR";
                    const prizeByPlace: Record<number, number | undefined> = {};
                    for (const pz of prizeList) prizeByPlace[Number(pz.place)] = Number(pz.amount);
                    const columns = buildStandingsColumns({
                      isPoints,
                      isQuiz: isQuizBoard,
                      pointsConfig: pointsCfg,
                      rankMode: boardRankMode || activeEv?.competition?.rankMode,
                    });
                    const creativeEnabled = !!(
                      pointsCfg?.creative?.enabled ||
                      activeEv?.competition?.pointsConfig?.creative?.enabled
                    );
                    const enabledCustomCols = (
                      pointsCfg?.customColumns ||
                      activeEv?.competition?.pointsConfig?.customColumns ||
                      []
                    ).filter((c) => c.enabled);
                    const refreshBoard = async () => {
                      if (!activeEventId) return;
                      const res = await getCompetitionLeaderboard(activeEventId);
                      applyBoardResponse(res);
                    };
                    return (
                      <>
                      <EventPodium
                        rows={leaderboard}
                        isQuiz={isQuizBoard}
                        prizeByPlace={prizeByPlace}
                        currency={prizeCurrency}
                        myUserId={authUser?._id ? String(authUser._id) : null}
                        placeCount={
                          resolvePrizePlaces(activeEv).length ||
                          Object.keys(prizeByPlace || {}).length ||
                          3
                        }
                      />
                      <div className="overflow-x-auto rounded-2xl border border-slate-100 dark:border-white/10">
                        <table className="min-w-full border-collapse text-sm">
                          <thead>
                            <tr className="border-b border-slate-100 bg-slate-50 text-left text-[11px] font-extrabold uppercase tracking-wide text-slate-600 dark:border-zinc-800 dark:bg-zinc-800/60 dark:text-zinc-300">
                              <th className="px-3 py-2.5">#</th>
                              <th className="px-3 py-2.5">Competitors</th>
                              {columns.map((col) => (
                                <th key={col.key} className="px-2 py-2.5 text-center">
                                  {col.label}
                                </th>
                              ))}
                              {isQuizBoard ? null : <th className="px-3 py-2.5">Entries</th>}
                            </tr>
                          </thead>
                          <tbody>
                            {leaderboard.map((row) => {
                              const canScore =
                                !!(canManage || activeEv?.canManage || canManageStaff) &&
                                !!row.submissionId;
                              const crest = competitorCrestFor(row);
                              const name =
                                row.mode === "team"
                                  ? row.team?.name || "Team"
                                  : row.user?.fullName || row.user?.username || "Entrant";
                              const thumbs = standingsEntryThumbs(row);
                              return (
                                <React.Fragment
                                  key={`${row.rank ?? "a"}-${row.submissionId || row.team?._id || row.userId}`}
                                >
                                  <tr className="border-b border-slate-100 last:border-0 dark:border-zinc-800">
                                    <td className="px-3 py-2.5 font-extrabold tabular-nums text-slate-800 dark:text-zinc-100">
                                      {row.rank != null ? row.rank : "—"}
                                    </td>
                                    <td className="px-3 py-2.5">
                                      <div className="flex min-w-[11rem] items-center gap-2.5">
                                        {rowAvatarUri(row) ? (
                                          <RowAvatar
                                            row={row}
                                            size={32}
                                            ringClass={
                                              authUser?._id &&
                                              String(row.userId || row.user?._id || "") ===
                                                String(authUser._id)
                                                ? "ring-[#50C878]"
                                                : "ring-transparent"
                                            }
                                          />
                                        ) : (
                                          <span
                                            className={cn(
                                              "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm",
                                              crest.bg,
                                              crest.text
                                            )}
                                            aria-hidden
                                          >
                                            {crest.emoji}
                                          </span>
                                        )}
                                        <span className="min-w-0 flex-1">
                                          <span className="flex items-center gap-2">
                                            <span className="min-w-0 truncate font-semibold text-slate-900 dark:text-zinc-50">
                                              {name}
                                              {authUser?._id &&
                                              String(row.userId || row.user?._id || "") ===
                                                String(authUser._id)
                                                ? " (Me)"
                                                : ""}
                                            </span>
                                            {canScore && canModerate && row.submissionId && activeEventId ? (
                                              <button
                                                type="button"
                                                className="shrink-0 text-[11px] font-semibold text-red-600 hover:underline dark:text-red-400"
                                                onClick={async () => {
                                                  const ok = await confirm({
                                                    title: "Remove this entry?",
                                                    description: `${name}'s submission will be removed from the competition and standings.`,
                                                    confirmText: "Remove entry",
                                                    cancelText: "Keep entry",
                                                    variant: "destructive",
                                                  });
                                                  if (!ok) return;
                                                  try {
                                                    await removeCompetitionSubmission(
                                                      activeEventId,
                                                      row.submissionId!,
                                                      "Removed by host"
                                                    );
                                                    await refreshBoard();
                                                    try {
                                                      const entriesRes =
                                                        await getCompetitionEntries(
                                                          activeEventId,
                                                          1,
                                                          40
                                                        );
                                                      setEventEntries(entriesRes.entries || []);
                                                      setMyEntryEligibility(
                                                        entriesRes.myEligibility ?? null
                                                      );
                                                      setEventEntriesPage(
                                                        entriesRes.pageNumber ?? 1
                                                      );
                                                      setEventEntriesHasMore(
                                                        !!(
                                                          entriesRes.hasMore ??
                                                          entriesRes.pagination?.hasMore
                                                        )
                                                      );
                                                    } catch {
                                                      /* keep prior gallery */
                                                    }
                                                    toast.success(
                                                      "Submission removed — entrant may resubmit"
                                                    );
                                                  } catch (e) {
                                                    toast.error(getFriendlyErrorMessage(e));
                                                  }
                                                }}
                                              >
                                                Remove
                                              </button>
                                            ) : null}
                                          </span>
                                          <span className="block text-[10px] text-slate-500">
                                            {row.awaitingEntry || row.rank == null
                                              ? "Awaiting"
                                              : isQuizBoard && rowDurationLabel(row)
                                                ? `Finished in ${rowDurationLabel(row)}`
                                                : row.mode === "team"
                                                  ? "Team"
                                                  : row.boardRole === "host"
                                                    ? "Host"
                                                    : row.boardRole === "owner"
                                                      ? "Owner"
                                                      : row.boardRole === "admin"
                                                        ? "Admin"
                                                        : row.boardRole === "moderator"
                                                          ? "Moderator"
                                                          : "Individual"}
                                          </span>
                                        </span>
                                      </div>
                                    </td>
                                    {columns.map((col) => (
                                      <td
                                        key={col.key}
                                        className={cn(
                                          "px-2 py-2.5 text-center tabular-nums",
                                          col.key === "pts"
                                            ? "font-extrabold text-slate-900 dark:text-zinc-50"
                                            : "font-semibold text-slate-600 dark:text-zinc-300"
                                        )}
                                      >
                                        {col.value(row)}
                                      </td>
                                    ))}
                                    {isQuizBoard ? null : (
                                    <td className="px-3 py-2.5">
                                      <div className="flex items-center gap-1.5">
                                        {thumbs.length === 0 || row.awaitingEntry ? (
                                          <span className="text-[11px] font-semibold text-slate-400">
                                            Awaiting entry
                                          </span>
                                        ) : (
                                          thumbs.slice(0, 5).map((entry, tIdx) => {
                                            const thumb = mediaThumbUri(entry.post || entry);
                                            const postId = String(
                                              entry.postId || entry.post?._id || ""
                                            );
                                            const href = postId
                                              ? contentHref(postId, entry.post?.type)
                                              : null;
                                            const chip = (
                                              <span className="block h-7 w-7 overflow-hidden rounded-md border border-slate-200 bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800">
                                                {thumb ? (
                                                  // eslint-disable-next-line @next/next/no-img-element
                                                  <img
                                                    src={thumb}
                                                    alt=""
                                                    className="h-full w-full object-cover"
                                                  />
                                                ) : (
                                                  <span className="flex h-full items-center justify-center text-[10px] text-slate-400">
                                                    {entry.post?.type === "short"
                                                      ? "▶"
                                                      : entry.post?.type === "long_video"
                                                        ? "🎬"
                                                        : "▣"}
                                                  </span>
                                                )}
                                              </span>
                                            );
                                            return href ? (
                                              <Link
                                                key={`${entry.submissionId || postId || tIdx}`}
                                                href={href}
                                                className="transition hover:opacity-90"
                                                title="Open entry"
                                              >
                                                {chip}
                                              </Link>
                                            ) : (
                                              <span key={`entry-${tIdx}`}>{chip}</span>
                                            );
                                          })
                                        )}
                                      </div>
                                    </td>
                                    )}
                                  </tr>
                                  {canScore && !isQuizBoard ? (
                                    <tr className="border-b border-slate-100 last:border-0 dark:border-zinc-800">
                                      <td />
                                      <td
                                        colSpan={columns.length + 2}
                                        className="px-3 pb-3 pt-0"
                                      >
                                        <div className="flex flex-wrap items-center gap-2">
                                          {isPoints &&
                                          (creativeEnabled || enabledCustomCols.length > 0) ? (
                                            <>
                                              {creativeEnabled ? (
                                                <Input
                                                  type="number"
                                                  min={0}
                                                  max={100}
                                                  placeholder="Creative"
                                                  className="h-7 w-[5.5rem] px-1.5 text-xs"
                                                  defaultValue={
                                                    row.creativeScore != null
                                                      ? String(row.creativeScore)
                                                      : ""
                                                  }
                                                  onBlur={async (e) => {
                                                    const score = Math.round(
                                                      Number(e.target.value)
                                                    );
                                                    if (
                                                      !Number.isFinite(score) ||
                                                      score < 0 ||
                                                      score > 100 ||
                                                      !activeEventId ||
                                                      !row.submissionId
                                                    ) {
                                                      return;
                                                    }
                                                    try {
                                                      await setCompetitionCreativeScore(
                                                        activeEventId,
                                                        row.submissionId,
                                                        score
                                                      );
                                                      await refreshBoard();
                                                      toast.success(
                                                        `Creative score ${score}/100`
                                                      );
                                                    } catch (err) {
                                                      toast.error(getFriendlyErrorMessage(err));
                                                    }
                                                  }}
                                                />
                                              ) : null}
                                              {enabledCustomCols.map((col) => {
                                                const current =
                                                  row.customScores?.[col.id] ??
                                                  row.customBreakdown?.find(
                                                    (b) => b.columnId === col.id
                                                  )?.score ??
                                                  null;
                                                return (
                                                  <Input
                                                    key={col.id}
                                                    type="number"
                                                    min={0}
                                                    max={99999}
                                                    placeholder={col.label}
                                                    title={col.label}
                                                    className="h-7 w-[5.5rem] px-1.5 text-xs"
                                                    defaultValue={
                                                      current != null ? String(current) : ""
                                                    }
                                                    onBlur={async (e) => {
                                                      const score =
                                                        Math.round(Number(e.target.value) * 100) /
                                                        100;
                                                      if (
                                                        !Number.isFinite(score) ||
                                                        score < 0 ||
                                                        score > 99999 ||
                                                        !activeEventId ||
                                                        !row.submissionId
                                                      ) {
                                                        return;
                                                      }
                                                      try {
                                                        await setCompetitionCustomScore(
                                                          activeEventId,
                                                          row.submissionId,
                                                          col.id,
                                                          score
                                                        );
                                                        await refreshBoard();
                                                        toast.success(`${col.label} · ${score}`);
                                                      } catch (err) {
                                                        toast.error(getFriendlyErrorMessage(err));
                                                      }
                                                    }}
                                                  />
                                                );
                                              })}
                                            </>
                                          ) : null}
                                          {!isPoints && freeScore ? (
                                            <FreeScoreInput
                                              key={`${row.submissionId}-${row.judgeScore ?? ""}`}
                                              initial={row.judgeScore}
                                              onSubmit={async (score) => {
                                                const sid = row.submissionId;
                                                if (!activeEventId || !sid) return;
                                                try {
                                                  setLeaderboard((prev) =>
                                                    prev.map((r) =>
                                                      r.submissionId === sid
                                                        ? { ...r, judgeScore: score, metric: score }
                                                        : r
                                                    )
                                                  );
                                                  setBoardRankMode("judges");
                                                  await scoreCompetitionSubmission(
                                                    activeEventId,
                                                    sid,
                                                    score
                                                  );
                                                  await refreshBoard();
                                                  toast.success(`Scored ${score}`);
                                                } catch (err) {
                                                  await refreshBoard();
                                                  toast.error(getFriendlyErrorMessage(err));
                                                }
                                              }}
                                            />
                                          ) : !isPoints ? (
                                            <select
                                              className="h-7 rounded-md border border-slate-200 bg-white px-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                                              defaultValue=""
                                              aria-label="Score submission"
                                              onChange={async (e) => {
                                                const score = Number(e.target.value);
                                                const sid = row.submissionId;
                                                if (!score || !activeEventId || !sid) return;
                                                try {
                                                  setLeaderboard((prev) =>
                                                    prev.map((r) =>
                                                      r.submissionId === sid
                                                        ? { ...r, judgeScore: score, metric: score }
                                                        : r
                                                    )
                                                  );
                                                  setBoardRankMode("judges");
                                                  await scoreCompetitionSubmission(
                                                    activeEventId,
                                                    sid,
                                                    score
                                                  );
                                                  await refreshBoard();
                                                  toast.success(`Scored ${score}/10`);
                                                } catch (err) {
                                                  await refreshBoard();
                                                  toast.error(getFriendlyErrorMessage(err));
                                                } finally {
                                                  e.target.value = "";
                                                }
                                              }}
                                            >
                                              <option value="" disabled>
                                                Score
                                              </option>
                                              {Array.from({ length: 10 }, (_, i) => i + 1).map(
                                                (n) => (
                                                  <option key={n} value={n}>
                                                    {n}
                                                  </option>
                                                )
                                              )}
                                            </select>
                                          ) : null}
                                        </div>
                                      </td>
                                    </tr>
                                  ) : null}
                                </React.Fragment>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      </>
                    );
                  })()
                )}
                  </>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {!(loading && members.length === 0) && tab === "find" ? (
          <div className="space-y-3">
            <FindUsersPanel pageId={pageId} />

            {canManageStaff && staff.length > 0 ? (
              <div className="rounded-xl border border-slate-100 p-3 dark:border-zinc-800">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Staff · unlimited admins & moderators
                </p>
                <ul className="space-y-2">
                  {staff.map((s) => {
                    const rawUserId = s.userId;
                    const uid = String(
                      typeof rawUserId === "object" && rawUserId
                        ? rawUserId._id || ""
                        : rawUserId || ""
                    );
                    const name = s.user?.fullName || s.user?.username || "Staff";
                    return (
                      <li key={uid} className="flex items-center justify-between gap-2 text-sm">
                        <span>
                          {name} · {s.role}
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs text-red-600"
                          onClick={async () => {
                            const ok = await confirm({
                              title: "Revoke staff role?",
                              description: `${name} will lose their ${s.role} permissions for this community.`,
                              confirmText: "Revoke role",
                              cancelText: "Keep role",
                              variant: "destructive",
                            });
                            if (!ok) return;
                            try {
                              await revokeCommunityRole(pageId, uid);
                              toast.success("Role revoked");
                              await refreshRoles();
                              await load();
                            } catch (e) {
                              toast.error(getFriendlyErrorMessage(e));
                            }
                          }}
                        >
                          Revoke
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}

            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Quick search by name (staff tools)"
                  className="pl-9"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void load();
                  }}
                />
              </div>
              <Button type="button" variant="outline" onClick={() => void load()}>
                Search
              </Button>
            </div>

            {members.length === 0 ? (
              <div className="rounded-xl border border-slate-100 bg-slate-50/60 px-4 py-6 text-center dark:border-zinc-800 dark:bg-zinc-800/30">
                <p className="text-sm text-slate-500">
                  Use the filters above to discover community members, or search by name for staff actions.
                </p>
              </div>
            ) : (
              <ul className="max-h-[560px] divide-y divide-slate-100 overflow-y-auto overflow-x-hidden rounded-xl border border-slate-100 dark:divide-zinc-800 dark:border-zinc-800">
                {members.map((m) => {
                  const role = m.communityRole || "member";
                  const isStaff = role === "admin" || role === "moderator";
                  return (
                    <li
                      key={m._id}
                      className="flex items-center justify-between gap-3 px-3 py-3 [content-visibility:auto] [contain-intrinsic-size:72px] sm:px-4"
                    >
                      <Link
                        href={`/profile/${m._id}`}
                        className="flex min-w-0 items-center gap-3 hover:opacity-90"
                      >
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary">
                          {(m.fullName || m.username || "?").charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-900 dark:text-zinc-50">
                            {m.fullName || m.username}
                          </p>
                          <p className="truncate text-xs text-slate-500">
                            @{m.username} · {role}
                          </p>
                        </div>
                      </Link>
                      {canManageStaff && role === "member" ? (
                        <div className="flex shrink-0 gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 rounded-full text-xs"
                            onClick={async () => {
                              try {
                                await assignCommunityRole(pageId, m._id, "admin");
                                toast.success("Admin assigned");
                                await refreshRoles();
                                await load();
                              } catch (e) {
                                toast.error(getFriendlyErrorMessage(e));
                              }
                            }}
                          >
                            Admin
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-8 rounded-full text-xs"
                            onClick={async () => {
                              try {
                                await assignCommunityRole(pageId, m._id, "moderator");
                                toast.success("Moderator assigned");
                                await refreshRoles();
                                await load();
                              } catch (e) {
                                toast.error(getFriendlyErrorMessage(e));
                              }
                            }}
                          >
                            Mod
                          </Button>
                        </div>
                      ) : canManageStaff && isStaff ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-8 shrink-0 rounded-full text-xs text-red-600"
                          onClick={async () => {
                            const ok = await confirm({
                              title: "Revoke staff role?",
                              description: `${m.fullName || m.username || "This member"} will lose their staff permissions for this community.`,
                              confirmText: "Revoke role",
                              cancelText: "Keep role",
                              variant: "destructive",
                            });
                            if (!ok) return;
                            try {
                              await revokeCommunityRole(pageId, m._id);
                              toast.success("Role revoked");
                              await refreshRoles();
                              await load();
                            } catch (e) {
                              toast.error(getFriendlyErrorMessage(e));
                            }
                          }}
                        >
                          Revoke
                        </Button>
                      ) : (
                        <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : null}
      </div>
      <QuizQuestionEditor
        open={!!quizEditorEvent}
        eventId={quizEditorEvent?.id ?? null}
        eventTitle={quizEditorEvent?.title}
        onClose={() => setQuizEditorEvent(null)}
        onSaved={(_count, availability) => {
          void load();
          const id = quizEditorEvent?.id;
          if (!id) return;
          void refreshQuizStatus(id);
          if (availability?.readyToRelease) {
            // Late upload: the quiz stays on hold until the host explicitly releases it.
            window.setTimeout(() => void confirmReleaseQuiz(id), 400);
          }
        }}
      />
    </section>
  );
}
