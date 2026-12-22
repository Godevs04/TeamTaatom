import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  Platform,
  Image,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  AppState,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useRouter } from 'expo-router';
import { confirmDestructive } from '../../utils/confirmDestructive';
import { useTheme } from '../../context/ThemeContext';
import {
  EVENT_LIMITS,
  validateEventDescription,
  validateEventLocation,
  validateEventSteps,
  validateEventTitle,
  validateMaxParticipants,
  type EventFormStep,
  type StepCheck,
} from '../../utils/eventValidation';
import DateTimeField from '../ui/DateTimeField';
import TimeZoneInlinePicker from '../ui/TimeZoneInlinePicker';
import {
  formatEventDateTime,
  formatEventTimeOnly,
  getDeviceTimeZone,
  getTimeZoneOffsetLabel,
  getTimeZoneShortName,
  normalizeTimeZone,
  pickerDateToUtc,
  timeZoneCityLabel,
  utcToPickerDate,
} from '../../utils/timeZones';
import {
  AllowedEntryMedia,
  CommunityEvent,
  CommunityGroupChat,
  CommunityRole,
  createCommunityEvent,
  createEventTeam,
  cancelEventTeamInvite,
  replaceEventTeamInvites,
  withdrawEventTeam,
  leaveEventTeam,
  createGroupChat,
  getCompetitionEntries,
  getCompetitionLeaderboard,
  inviteToGroupChat,
  joinGroupChat,
  getCommunityEvent,
  getQuizStatus,
  getEventReadiness,
  releaseQuiz,
  listCommunityEvents,
  listGroupChats,
  listGroupJoinRequests,
  openEventHostDm,
  registerForCommunityEvent,
  leaveCommunityEvent,
  joinCompetitionForTeam,
  listEventJoinRequests,
  reviewEventJoinRequest,
  reviewGroupJoinRequest,
  revokeCommunityRole,
  searchCommunityMembers,
  upsertEventCompetition,
  updateCommunityEvent,
  assignCommunityRole,
  listCommunityRoles,
  removeCompetitionSubmission,
  scoreCompetitionSubmission,
  setCompetitionCreativeScore,
  setCompetitionCustomScore,
  publishCompetitionShowcase,
  getCompetitionShowcase,
  CompetitionCustomColumn,
  CompetitionEntry,
  CompetitionPointsConfig,
  EventReadinessIssue,
  EntryEligibility,
  EventListScope,
  LeaderboardRow,
  getCompetitionEntryEligibility,
  JudgeScoreMode,
} from '../../services/community';
import { contentRoute } from '../../utils/contentRoutes';
import { connectEventPath, connectEventQuizPath, connectPagePath } from '../../utils/connectRoutes';
import { optimizeMediaUrl } from '../../utils/optimizeMediaUrl';
import { uploadContentImage } from '../../services/connect';
import { searchUsers } from '../../services/profile';
import { getCurrentUser } from '../../services/auth';
import FindTravelersPanel from './FindTravelersPanel';
import * as ImagePicker from 'expo-image-picker';
import EventHero from './event/EventHero';
import EventPodium, {
  competitorCrestFor,
  isQuizAttemptComplete,
  rowAvatarUri,
  rowDisplayName,
  rowDurationLabel,
} from './event/EventPodium';
import { pickCroppedImage } from '../../utils/pickCroppedImage';
import PrizeRulesEditor from './event/PrizeRulesEditor';
import QuizScoringCard, { EntryWindowChips } from './event/QuizScoringCard';
import EventSheetHeader, {
  EventCreateHero,
  EventWizardSteps,
  eventSheetPalette,
} from './event/EventSheetHeader';
import QuizQuestionEditorModal from './event/QuizQuestionEditorModal';
import QuizStatusBanner, { type QuizStatusInfo } from './event/QuizStatusBanner';
import EventReadinessBanner from './event/EventReadinessBanner';
import LivePollCard from './event/LivePollCard';
import UnreadBadge from './event/UnreadBadge';
import { useRoomUnread } from '../../hooks/useRoomUnread';
import {
  EVENT_DARK,
  formatDurationMs,
  formatMoney,
  isQuizEventLike,
  prizeTotalOf,
  resolvePrizePlaces,
} from './event/eventUi';

const ALL_ENTRY_MEDIA: AllowedEntryMedia[] = ['post', 'short', 'long_video', 'other'];
/** Entry kinds that can be combined; `quiz` is exclusive and handled separately. */
const CLASSIC_ENTRY_MEDIA = ALL_ENTRY_MEDIA;
/** Live poll cadence for standings while an event is running. */
const LIVE_BOARD_POLL_MS = 8000;
/** New events default to Others only — host opts into posts/shorts/videos. */
const DEFAULT_ALLOWED_ENTRY_MEDIA: AllowedEntryMedia[] = ['other'];
const MAX_CUSTOM_COLUMNS = 8;

const DEFAULT_POINTS_CONFIG: CompetitionPointsConfig = {
  places: 3,
  placePoints: [30, 20, 10],
  views: { enabled: true, method: 'absolute' },
  likes: { enabled: true, method: 'absolute' },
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
  viewsMethod?: 'absolute' | 'ratio';
  likesMethod?: 'absolute' | 'ratio';
}> = [
  { label: 'Top 3 · 30/20/10', places: 3, placePoints: [30, 20, 10] },
  { label: 'Top 5 · 50/30/20/10/5', places: 5, placePoints: [50, 30, 20, 10, 5] },
  {
    label: 'Example · views abs + likes ratio',
    places: 3,
    placePoints: [30, 20, 10],
    viewsMethod: 'absolute',
    likesMethod: 'ratio',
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
    const label = String(col.label || '').trim().slice(0, 40);
    if (!label) continue;
    let id = String(col.id || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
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
      method: raw?.views?.method === 'ratio' ? 'ratio' : 'absolute',
    },
    likes: {
      enabled: raw?.likes?.enabled !== undefined ? !!raw.likes.enabled : true,
      method: raw?.likes?.method === 'ratio' ? 'ratio' : 'absolute',
    },
    creative: {
      enabled: raw?.creative?.enabled !== undefined ? !!raw.creative.enabled : false,
    },
    customColumns,
  };
}

function isEventEnded(ev: Pick<CommunityEvent, 'endsAt' | 'isCompleted' | 'isArchived'>): boolean {
  return !!ev.isArchived || (!!ev.endsAt && !!ev.isCompleted);
}

/** Mirrors backend `isEventRegistrationClosed`: registration closes at start time. */
function isRegistrationClosed(
  ev: Pick<CommunityEvent, 'startsAt' | 'registrationClosed'> | null | undefined
): boolean {
  if (!ev) return false;
  if (ev.registrationClosed) return true;
  const start = ev.startsAt ? new Date(ev.startsAt).getTime() : NaN;
  return Number.isFinite(start) && Date.now() >= start;
}

function newEventIdempotencyKey(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // fall through
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function formatEventCountdown(startsAt: string | Date): string | null {
  const start = new Date(startsAt).getTime();
  if (!Number.isFinite(start)) return null;
  const diff = start - Date.now();
  if (diff <= 0) return 'Started';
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
  if (value == null || value === '' || value === 'all' || value === 'both') {
    return [...ALL_ENTRY_MEDIA];
  }
  if (value === 'quiz') return ['quiz'];
  if (Array.isArray(value)) {
    // Quiz is exclusive — it never mixes with other entry kinds.
    if (value.includes('quiz')) return ['quiz'];
    if (
      value.length === 0 ||
      value.every((v) => v === 'both' || v === 'all' || v == null || v === '')
    ) {
      return [...ALL_ENTRY_MEDIA];
    }
    const set = new Set(
      value.filter((v): v is AllowedEntryMedia =>
        v === 'post' || v === 'short' || v === 'long_video' || v === 'other'
      )
    );
    const resolved = ALL_ENTRY_MEDIA.filter((k) => set.has(k));
    return resolved.length ? resolved : [...ALL_ENTRY_MEDIA];
  }
  if (value === 'post' || value === 'short' || value === 'long_video' || value === 'other') {
    return [value];
  }
  return [...ALL_ENTRY_MEDIA];
}

function isQuizMedia(allowed: AllowedEntryMedia[]): boolean {
  return allowed.length === 1 && allowed[0] === 'quiz';
}

function isOthersOnlyMedia(allowed: AllowedEntryMedia[]): boolean {
  return allowed.length === 1 && allowed[0] === 'other';
}

function mediaThumbUri(media: {
  thumbnailUrl?: string;
  imageUrl?: string;
  mediaUrl?: string;
  images?: Array<{ url?: string } | string>;
  post?: {
    thumbnailUrl?: string;
    imageUrl?: string;
    images?: Array<{ url?: string } | string>;
  } | null;
} | null | undefined): string {
  if (!media) return '';
  const nested = media.post;
  const pickImages = (images?: Array<{ url?: string } | string>) =>
    Array.isArray(images)
      ? typeof images[0] === 'string'
        ? images[0]
        : images[0]?.url || ''
      : '';
  return String(
    media.thumbnailUrl ||
      media.imageUrl ||
      pickImages(media.images) ||
      media.mediaUrl ||
      nested?.thumbnailUrl ||
      nested?.imageUrl ||
      pickImages(nested?.images) ||
      ''
  );
}

function friendlyCompetitionError(raw?: string): string {
  const msg = (raw || '').trim();
  const lower = msg.toLowerCase();
  if (!msg || lower === 'this action is not allowed' || lower === 'invalid operation') {
    return 'This competition is locked for new scores or entries. Open Manage event → turn submissions back on, or score before publishing winners.';
  }
  if (lower.includes('frozen') || lower.includes('showcase')) {
    return 'Winners were already published. You can still update judge scores — then publish the showcase again if ranks change.';
  }
  if (lower.includes('submissions are closed')) {
    return 'Submissions are closed. Hosts can reopen them under Manage event → Competition.';
  }
  if (lower.includes('not allowed for this event') || lower.includes('media type')) {
    return 'That content type isn’t allowed for this challenge. Pick a matching post, short, or video — or ask the host to update allowed media.';
  }
  if (lower.includes('already') && (lower.includes('submit') || lower.includes('entr') || lower.includes('active'))) {
    return 'You’ve hit the entry limit for this event. Ask a host to remove one before uploading again.';
  }
  if (lower.includes('permission') || lower.includes("don't have permission")) {
    return 'Only event hosts or assigned judges can score entries.';
  }
  return msg;
}

const MEDIA_KIND_LABEL: Record<AllowedEntryMedia, string> = {
  post: 'Posts',
  short: 'Shorts',
  long_video: 'Videos',
  other: 'Others',
  quiz: 'Quiz',
};

function formatAllowedMediaLabel(allowed: AllowedEntryMedia[]): string {
  if (allowed.length === ALL_ENTRY_MEDIA.length) return 'All';
  if (!allowed.length) return 'None';
  return allowed.map((k) => MEDIA_KIND_LABEL[k]).join(' · ');
}

type StandingsColumn = {
  key: string;
  label: string;
  width: number;
  value: (row: LeaderboardRow) => string | number;
};

function buildStandingsColumns(opts: {
  isPoints: boolean;
  isQuiz?: boolean;
  pointsConfig?: CompetitionPointsConfig | null;
  rankBy?: string | null;
  rankMode?: string | null;
}): StandingsColumn[] {
  const cols: StandingsColumn[] = [];
  if (opts.isQuiz) {
    cols.push({
      key: 'correct',
      label: 'Correct',
      width: 58,
      value: (row) => {
        const correct = Number(row.correctCount) || 0;
        const total = Number(row.totalQuestions) || 0;
        return total ? `${correct}/${total}` : correct;
      },
    });
    cols.push({
      key: 'time',
      label: 'Time',
      width: 60,
      value: (row) => rowDurationLabel(row) || '—',
    });
    cols.push({
      key: 'pts',
      label: 'Pts',
      width: 44,
      value: (row) => Math.round(Number(row.correctCount ?? row.metric) || 0),
    });
    return cols;
  }
  if (opts.isPoints) {
    const cfg = opts.pointsConfig;
    if (cfg?.views?.enabled) {
      cols.push({
        key: 'views',
        label: 'Views',
        width: 52,
        value: (row) => Math.round(Number(row.viewPoints) || 0),
      });
    }
    if (cfg?.likes?.enabled) {
      cols.push({
        key: 'likes',
        label: 'Likes',
        width: 52,
        value: (row) => Math.round(Number(row.likePoints) || 0),
      });
    }
    if (cfg?.creative?.enabled) {
      cols.push({
        key: 'creative',
        label: 'Creat.',
        width: 52,
        value: (row) => Math.round(Number(row.creativePoints) || 0),
      });
    }
    for (const col of (cfg?.customColumns || []).filter((c) => c.enabled)) {
      cols.push({
        key: `custom_${col.id}`,
        label: col.label.slice(0, 6),
        width: 56,
        value: (row) => {
          const hit = (row.customBreakdown || []).find((b) => b.columnId === col.id);
          return Math.round(Number(hit?.points) || 0);
        },
      });
    }
  } else {
    cols.push({
      key: 'likes',
      label: 'Likes',
      width: 52,
      value: (row) => Math.max(0, Math.round(Number(row.likes) || 0)),
    });
    cols.push({
      key: 'views',
      label: 'Views',
      width: 52,
      value: (row) => {
        const likes = Math.max(0, Math.round(Number(row.likes) || 0));
        const views = Math.max(0, Math.round(Number(row.views) || 0));
        return Math.max(views, likes);
      },
    });
    cols.push({
      key: 'judge',
      label: 'Judge',
      width: 52,
      value: (row) =>
        row.judgeScore != null && Number.isFinite(Number(row.judgeScore))
          ? Math.round(Number(row.judgeScore) * 10) / 10
          : '—',
    });
  }
  cols.push({
    key: 'pts',
    label: 'Pts',
    width: 44,
    value: (row) => {
      if (opts.isPoints) {
        return Math.round(Number(row.totalPoints ?? row.metric) || 0);
      }
      // Prefer judge score for Classic when ranking by judges (or score exists and metric is still engagement-zero).
      if (
        (opts.rankMode === 'judges' || opts.rankMode === 'hybrid') &&
        row.judgeScore != null &&
        Number.isFinite(Number(row.judgeScore))
      ) {
        const metric = typeof row.metric === 'number' ? row.metric : Number(row.metric);
        if (opts.rankMode === 'judges' || !Number.isFinite(metric)) {
          return Math.round(Number(row.judgeScore) * 10) / 10;
        }
      }
      return typeof row.metric === 'number'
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

function entryKindFromPostType(type?: string | null): AllowedEntryMedia {
  if (type === 'short' || type === 'reel') return 'short';
  if (type === 'long_video') return 'long_video';
  return 'post';
}

function entryKindOf(entry: Pick<CompetitionEntry, 'entryMediaKind' | 'post'>): AllowedEntryMedia {
  const k = entry.entryMediaKind;
  if (k === 'post' || k === 'short' || k === 'long_video' || k === 'other' || k === 'quiz') return k;
  return entryKindFromPostType(entry.post?.type);
}

function formatEventQuotaLabel(
  ev?: Pick<
    CommunityEvent,
    'entryQuotaMode' | 'maxEntriesTotal' | 'maxEntriesByType' | 'allowedEntryMedia' | 'competition'
  > | null
): string {
  const mode =
    ev?.competition?.entryQuotaMode === 'per_type' || ev?.entryQuotaMode === 'per_type'
      ? 'per_type'
      : 'total';
  const allowed = normalizeAllowedMedia(
    ev?.competition?.allowedMedia || ev?.allowedEntryMedia
  );
  if (isQuizMedia(allowed)) return '1 quiz attempt';
  if (mode === 'per_type') {
    const byType = ev?.competition?.maxEntriesByType || ev?.maxEntriesByType || {};
    return allowed
      .map((k) => {
        const n = Math.max(1, Math.min(20, Number(byType[k]) || 1));
        const label =
          k === 'long_video'
            ? 'videos'
            : k === 'short'
              ? 'shorts'
              : k === 'other'
                ? 'other'
                : 'posts';
        return `${n} ${label}`;
      })
      .join(', ');
  }
  const n = Math.max(
    1,
    Math.min(20, Number(ev?.competition?.maxEntriesTotal ?? ev?.maxEntriesTotal) || 1)
  );
  return `${n} entr${n === 1 ? 'y' : 'ies'} total`;
}

function canUploadEntryKind(
  ev: CommunityEvent | null | undefined,
  myEntries: CompetitionEntry[],
  kind: AllowedEntryMedia
): boolean {
  const mode =
    ev?.competition?.entryQuotaMode === 'per_type' || ev?.entryQuotaMode === 'per_type'
      ? 'per_type'
      : 'total';
  if (mode === 'total') {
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

/** When entry upload buttons may appear (schedule + competition window). */
function getEventSubmissionGate(
  ev: CommunityEvent | null | undefined
): 'open' | 'not_started' | 'ended' | 'closed' | 'cancelled' | 'unavailable' {
  if (!ev) return 'unavailable';
  if (ev.status === 'cancelled') return 'cancelled';
  const comp = ev.competition;
  if (comp && comp.enabled === false) return 'unavailable';
  if (comp && (comp.submissionsOpen === false || comp.frozen)) return 'closed';
  const now = Date.now();
  const startMs = ev.startsAt ? new Date(ev.startsAt).getTime() : NaN;
  if (Number.isFinite(startMs) && now < startMs) return 'not_started';
  const endMs = ev.endsAt ? new Date(ev.endsAt).getTime() : NaN;
  if (Number.isFinite(endMs) && now > endMs) return 'ended';
  const cStart = comp?.startsAt ? new Date(comp.startsAt).getTime() : NaN;
  if (Number.isFinite(cStart) && now < cStart) return 'not_started';
  const cEnd = comp?.endsAt ? new Date(comp.endsAt).getTime() : NaN;
  if (Number.isFinite(cEnd) && now > cEnd) return 'ended';
  return 'open';
}

function eventSubmissionGateMessage(
  gate: ReturnType<typeof getEventSubmissionGate>
): string | null {
  switch (gate) {
    case 'not_started':
      return 'Registration is open until the event starts. Uploads open at the start time for registered participants.';
    case 'ended':
      return 'This event has ended — uploads are closed.';
    case 'closed':
      return 'Submissions are closed for this event.';
    case 'cancelled':
      return 'This event was cancelled — uploads are closed.';
    case 'unavailable':
      return 'Entry uploads are not available for this event.';
    default:
      return null;
  }
}

function defaultEventStart(): Date {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(18, 0, 0, 0);
  d.setSeconds(0, 0);
  return d;
}

function defaultEventEnd(from: Date = defaultEventStart()): Date {
  const d = new Date(from.getTime());
  d.setHours(d.getHours() + 2);
  return d;
}

type TabKey = 'chats' | 'events' | 'find';

type Props = {
  pageId: string;
  canManage: boolean;
  isMember: boolean;
  isCommunity: boolean;
  communityName?: string;
  communityProfileImage?: string;
  /** Open Events tab immediately (deep link). */
  initialTab?: TabKey;
  /** Open this event's detail/competition modal after events load. */
  initialEventId?: string;
  /** Feed overlay: lock to Events (hide Chats/Find tabs). */
  eventsFocus?: boolean;
  /** Dedicated /connect/event/:id screen — show this event's entries alone (no popup). */
  entriesScreen?: boolean;
};

type StaffRow = {
  userId: string;
  role: 'admin' | 'moderator';
  user?: { _id?: string; fullName?: string; username?: string } | null;
};

const PRIVACY_LABEL: Record<string, string> = {
  public: 'Open to members',
  request: 'Request to join',
  invite: 'Invite only',
};

const MODE_LABEL: Record<string, string> = {
  individual: 'Individual',
  group: 'Team',
  both: 'Individual or team',
};

function privacyIcon(privacy: string): keyof typeof Ionicons.glyphMap {
  if (privacy === 'invite') return 'lock-closed-outline';
  if (privacy === 'request') return 'shield-checkmark-outline';
  return 'globe-outline';
}

export default function CommunityHub({
  pageId,
  canManage,
  isMember,
  isCommunity,
  communityName,
  communityProfileImage,
  initialTab,
  initialEventId,
  eventsFocus = false,
  entriesScreen = false,
}: Props) {
  const { theme, isDark } = useTheme();
  const router = useRouter();
  const [tab, setTab] = useState<TabKey>(
    eventsFocus || entriesScreen || initialEventId
      ? 'events'
      : initialTab === 'events' || initialTab === 'find'
        ? initialTab
        : 'chats'
  );
  const deepLinkEventHandled = useRef(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [myRole, setMyRole] = useState<CommunityRole>(canManage ? 'owner' : null);
  const canManageStaff = canManage || myRole === 'owner' || myRole === 'admin';
  const canModerate = canManageStaff || myRole === 'moderator';

  const [groupChats, setGroupChats] = useState<CommunityGroupChat[]>([]);
  const [events, setEvents] = useState<CommunityEvent[]>([]);
  const roomUnread = useRoomUnread(
    events.flatMap((e) => [e.chatId, e.announcementChatId, e.myTeam?.chatId].filter(Boolean) as string[])
  );
  const [eventScope, setEventScope] = useState<EventListScope>('active');
  const [members, setMembers] = useState<any[]>([]);
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [findQuery, setFindQuery] = useState('');

  const [createChatOpen, setCreateChatOpen] = useState(false);
  const [chatName, setChatName] = useState('');
  const [chatPrivacy, setChatPrivacy] = useState<'public' | 'request' | 'invite'>('public');
  const [chatProof, setChatProof] = useState(false);
  const [chatProofPrompt, setChatProofPrompt] = useState('');

  const [createEventOpen, setCreateEventOpen] = useState(false);
  const [createEventStep, setCreateEventStep] = useState<0 | 1 | 2>(0);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [eventTitle, setEventTitle] = useState('');
  const [eventDescription, setEventDescription] = useState('');
  const [eventStarts, setEventStarts] = useState<Date>(defaultEventStart());
  const [eventTimeZone, setEventTimeZone] = useState<string>(getDeviceTimeZone());
  const [showTimeZonePicker, setShowTimeZonePicker] = useState(false); // inline expand in create form
  const [eventEnds, setEventEnds] = useState<Date>(() => defaultEventEnd());
  const [eventLocation, setEventLocation] = useState('');
  /** Storage key for a new/changed event cover; null = leave unchanged on edit. */
  const [eventCoverStorageKey, setEventCoverStorageKey] = useState<string | null>(null);
  /** Local or signed preview URL for the cover picker. */
  const [eventCoverPreviewUri, setEventCoverPreviewUri] = useState<string>('');
  const [eventCoverUploading, setEventCoverUploading] = useState(false);
  /** True when host cleared a custom cover (fall back to community profile). */
  const [eventCoverCleared, setEventCoverCleared] = useState(false);
  const [eventMaxParticipants, setEventMaxParticipants] = useState('');
  const [eventTeamSize, setEventTeamSize] = useState('2');
  const [eventVisibility, setEventVisibility] = useState<'public' | 'members' | 'private'>('members');
  const [eventMode, setEventMode] = useState<'individual' | 'group' | 'both'>('individual');
  const [eventAllowedMedia, setEventAllowedMedia] = useState<AllowedEntryMedia[]>([
    ...DEFAULT_ALLOWED_ENTRY_MEDIA,
  ]);
  const [eventQuotaMode, setEventQuotaMode] = useState<'total' | 'per_type'>('per_type');
  const [eventMaxEntriesTotal, setEventMaxEntriesTotal] = useState('1');
  const [eventMaxEntriesByType, setEventMaxEntriesByType] = useState<
    Record<AllowedEntryMedia, string>
  >({ post: '1', short: '1', long_video: '1', other: '1', quiz: '1' });
  const [eventRegistrationOpen, setEventRegistrationOpen] = useState(true);
  const [eventRulesEnabled, setEventRulesEnabled] = useState(false);
  const [eventRulesText, setEventRulesText] = useState('');
  const [eventPrizesEnabled, setEventPrizesEnabled] = useState(false);
  const [eventPrizeCurrency, setEventPrizeCurrency] = useState('INR');
  const [eventPrizeAmounts, setEventPrizeAmounts] = useState<string[]>(['', '', '']);
  /** Existing prize amounts (edit mode) — places/amounts may only increase after create. */
  const [prizeLockedAmounts, setPrizeLockedAmounts] = useState<number[]>([]);
  /** Quiz question editor + post-create "add questions" prompt. */
  const [quizEditorEvent, setQuizEditorEvent] = useState<{ id: string; title: string } | null>(
    null
  );
  /** Quiz readiness (starting soon / on hold / live) for the open detail or manage screen. */
  const [quizStatus, setQuizStatus] = useState<(QuizStatusInfo & { eventId: string }) | null>(null);
  const [releasingQuiz, setReleasingQuiz] = useState(false);
  const quizAlertedRef = useRef<Set<string>>(new Set());
  /** Host-only setup gaps (scoring off, nobody joined) for the open detail / manage screen. */
  const [readiness, setReadiness] = useState<{ eventId: string; issues: EventReadinessIssue[] } | null>(null);
  const [readinessBusy, setReadinessBusy] = useState<string | null>(null);
  const [eventDetailId, setEventDetailId] = useState<string | null>(null);
  const [manageEventId, setManageEventId] = useState<string | null>(null);
  /** Re-open Manage after quiz editor (RN can't stack two Modals reliably). */
  const manageResumeIdRef = useRef<string | null>(null);

  const openQuizEditor = useCallback(
    (ev: { id: string; title: string }) => {
      if (manageEventId) {
        manageResumeIdRef.current = manageEventId;
        setManageEventId(null);
        setTimeout(() => setQuizEditorEvent(ev), 80);
        return;
      }
      setQuizEditorEvent(ev);
    },
    [manageEventId]
  );

  const closeQuizEditor = useCallback(() => {
    setQuizEditorEvent(null);
    const resumeId = manageResumeIdRef.current;
    manageResumeIdRef.current = null;
    if (resumeId) {
      setTimeout(() => setManageEventId(resumeId), 80);
    }
  }, []);
  /** Host free-score modal (Others-only / free judge score mode). */
  const [freeScoreTarget, setFreeScoreTarget] = useState<{
    eventId: string;
    submissionId: string;
    name: string;
    current: number | null;
  } | null>(null);
  const [freeScoreText, setFreeScoreText] = useState('');
  const [freeScoreSaving, setFreeScoreSaving] = useState(false);
  const [eventCompetitionEnabled, setEventCompetitionEnabled] = useState(true);
  const [eventLegacyRankBy, setEventLegacyRankBy] = useState<'likes' | 'views' | 'judges'>('judges');
  const [eventSubmissionsOpen, setEventSubmissionsOpen] = useState(true);
  const [showcaseByEvent, setShowcaseByEvent] = useState<
    Record<string, NonNullable<CommunityEvent['competition']>['showcase']>
  >({});
  /** Nearby toggle: media grid vs points/standings (no long scroll). */
  const [entriesBoardTab, setEntriesBoardTab] = useState<'entries' | 'standings'>('entries');
  const [leaderboard, setLeaderboard] = useState<LeaderboardRow[]>([]);
  const [eventEntries, setEventEntries] = useState<CompetitionEntry[]>([]);
  /** Server quota snapshot (team-aware, not limited to the loaded entries page). */
  const [myEntryEligibility, setMyEntryEligibility] = useState<EntryEligibility | null>(null);
  const [entryCheckKind, setEntryCheckKind] = useState<AllowedEntryMedia | null>(null);
  const [eventEntriesLoading, setEventEntriesLoading] = useState(false);
  const [eventEntriesHasMore, setEventEntriesHasMore] = useState(false);
  const [eventEntriesPage, setEventEntriesPage] = useState(1);
  const [boardLoading, setBoardLoading] = useState(false);
  const [registeringEventId, setRegisteringEventId] = useState<string | null>(null);
  const [createEventFeedback, setCreateEventFeedback] = useState<string | null>(null);
  /** Show inline field errors (set after a failed Next / Create attempt). */
  const [eventShowErrors, setEventShowErrors] = useState(false);
  const competitionLoadGen = useRef(0);
  const createEventScrollRef = useRef<React.ElementRef<typeof ScrollView> | null>(null);
  const manageEventScrollRef = useRef<React.ElementRef<typeof ScrollView> | null>(null);
  const savingEventRef = useRef(false);
  const eventIdempotencyKeyRef = useRef(newEventIdempotencyKey());
  const [savingEvent, setSavingEvent] = useState(false);
  /** Stable "now" while create/edit event is open — avoids date spinner minDate churn. */
  const [createEventMinNow, setCreateEventMinNow] = useState(() => new Date());
  const [keyboardPad, setKeyboardPad] = useState(0);

  useEffect(() => {
    if (createEventOpen) {
      setCreateEventMinNow(new Date());
    }
  }, [createEventOpen]);

  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const onShow = Keyboard.addListener(showEvt, (e) => {
      // Leave room above the sticky wizard footer / home indicator.
      setKeyboardPad(Math.max(0, e.endCoordinates.height - 24));
    });
    const onHide = Keyboard.addListener(hideEvt, () => setKeyboardPad(0));
    return () => {
      onShow.remove();
      onHide.remove();
    };
  }, []);

  const ensureInputVisible = useCallback((which: 'create' | 'manage' = 'create') => {
    const ref = which === 'manage' ? manageEventScrollRef : createEventScrollRef;
    requestAnimationFrame(() => {
      setTimeout(() => {
        ref.current?.scrollToEnd({ animated: true });
      }, Platform.OS === 'ios' ? 80 : 120);
    });
  }, []);
  const [boardScoringSystem, setBoardScoringSystem] = useState<'legacy' | 'points_table' | 'quiz'>(
    'legacy'
  );
  const [boardJudgeScoreMode, setBoardJudgeScoreMode] = useState<JudgeScoreMode>('scale_1_10');
  const [boardRankMode, setBoardRankMode] = useState<'engagement' | 'judges' | 'hybrid'>('engagement');
  const [boardPointsConfig, setBoardPointsConfig] = useState<CompetitionPointsConfig | null>(null);
  const [scoringSystemDraft, setScoringSystemDraft] = useState<'legacy' | 'points_table'>('legacy');
  const [pointsConfigDraft, setPointsConfigDraft] =
    useState<CompetitionPointsConfig>(DEFAULT_POINTS_CONFIG);
  const [pointsSaving, setPointsSaving] = useState(false);
  const [publishingShowcase, setPublishingShowcase] = useState(false);
  const publishingShowcaseRef = useRef(false);
  const [newColumnLabel, setNewColumnLabel] = useState('');
  const [competitionFeedback, setCompetitionFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [manageFeedback, setManageFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [joinRequests, setJoinRequests] = useState<any[]>([]);
  const [requestsGroupId, setRequestsGroupId] = useState<string | null>(null);
  const [eventJoinRequests, setEventJoinRequests] = useState<any[]>([]);
  const [requestsEventId, setRequestsEventId] = useState<string | null>(null);
  const [inviteGroupId, setInviteGroupId] = useState<string | null>(null);
  const [inviteQuery, setInviteQuery] = useState('');
  const [inviteCandidates, setInviteCandidates] = useState<any[]>([]);
  const [teamEventId, setTeamEventId] = useState<string | null>(null);
  /** create = new team; replace = fresh invites on existing forming team */
  const [teamInviteMode, setTeamInviteMode] = useState<'create' | 'replace'>('create');
  const [teamName, setTeamName] = useState('');
  const [teamSize, setTeamSize] = useState('2');
  const [teamMemberIds, setTeamMemberIds] = useState<string[]>([]);
  const [teamSearch, setTeamSearch] = useState('');
  const [teamCandidates, setTeamCandidates] = useState<any[]>([]);
  /** Optional team crest — storage key after upload; crest/random used only if empty. */
  const [teamLogoStorageKey, setTeamLogoStorageKey] = useState<string | null>(null);
  const [teamLogoPreviewUri, setTeamLogoPreviewUri] = useState('');
  const [teamLogoUploading, setTeamLogoUploading] = useState(false);
  const [teamInviteBusy, setTeamInviteBusy] = useState(false);
  const teamInviteBusyRef = useRef(false);
  const beginTeamBusy = () => {
    if (teamInviteBusyRef.current) return false;
    teamInviteBusyRef.current = true;
    setTeamInviteBusy(true);
    return true;
  };
  const endTeamBusy = () => {
    teamInviteBusyRef.current = false;
    setTeamInviteBusy(false);
  };
  const [joiningChatId, setJoiningChatId] = useState<string | null>(null);
  const joiningChatRef = useRef(false);
  const creatingChatRef = useRef(false);
  const [reviewingRequestId, setReviewingRequestId] = useState<string | null>(null);
  const [regWizardEventId, setRegWizardEventId] = useState<string | null>(null);
  const [regWizardStep, setRegWizardStep] = useState<'choose' | 'individual'>('choose');
  const [regAgree, setRegAgree] = useState(false);
  const [regUsername, setRegUsername] = useState('');
  const [myUserId, setMyUserId] = useState<string | null>(null);

  const openTeamCreateModal = useCallback((ev: CommunityEvent) => {
    setTeamInviteMode('create');
    setTeamEventId(ev._id);
    setTeamName('');
    setTeamSize(ev.teamSize != null ? String(ev.teamSize) : '2');
    setTeamMemberIds([]);
    setTeamSearch('');
    setTeamCandidates([]);
    setTeamLogoStorageKey(null);
    setTeamLogoPreviewUri('');
  }, []);

  const openRegWizard = useCallback(
    (ev: CommunityEvent, forcePath?: 'individual' | 'group') => {
      const mode = ev.participationMode || 'individual';
      setRegUsername('');
      void getCurrentUser().then((u) => {
        if (u && u !== 'network-error') {
          setRegUsername(String(u.username || '').replace(/^@/, '') || String(u.fullName || '').trim());
          setMyUserId(u._id ? String(u._id) : null);
        }
      });
      if (forcePath === 'group' || (!forcePath && mode === 'group')) {
        setRegWizardEventId(null);
        openTeamCreateModal(ev);
        return;
      }
      setRegAgree(false);
      setRegWizardEventId(ev._id);
      if (forcePath === 'individual' || mode === 'individual') {
        setRegWizardStep('individual');
      } else {
        setRegWizardStep('choose');
      }
    },
    [openTeamCreateModal]
  );

  const surface = isDark ? 'rgba(22, 28, 38, 0.92)' : 'rgba(255, 255, 255, 0.92)';
  const hairline = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15, 23, 42, 0.08)';
  const muted = theme.colors.textSecondary;
  const ink = theme.colors.text;
  // Entries / event-detail screens use brand emerald so they match EventHero + app accent.
  const accent = entriesScreen
    ? EVENT_DARK.green
    : theme.colors.secondary || theme.colors.primary;

  // Event sheets (create / manage / register) share the emerald event-page look.
  const evPal = eventSheetPalette(isDark);
  const evAccent = evPal.accent;
  const evAccentText = evPal.accentText;
  const evHairline = evPal.hairline;
  const evSectionBg = evPal.sectionBg;

  const groupChatsRef = useRef(groupChats);
  const eventsRef = useRef(events);
  const membersRef = useRef(members);
  groupChatsRef.current = groupChats;
  eventsRef.current = events;
  membersRef.current = members;

  const loadTab = useCallback(async (opts?: { forceSpinner?: boolean }) => {
    if (!isCommunity) return;
    const hasCached =
      (tab === 'chats' && groupChatsRef.current.length > 0) ||
      (tab === 'events' && eventsRef.current.length > 0) ||
      (tab === 'find' && membersRef.current.length > 0);
    // Keep list visible when returning from chat / soft refresh.
    if (opts?.forceSpinner || !hasCached) setLoading(true);
    setError(null);
    try {
      if (tab === 'chats') {
        const res = await listGroupChats(pageId);
        setGroupChats(res.groupChats || []);
      } else if (tab === 'events') {
        if (entriesScreen && initialEventId) {
          const res = await getCommunityEvent(String(initialEventId));
          setEvents(res?.event ? [res.event] : []);
        } else {
          const res = await listCommunityEvents(pageId, 1, 30, eventScope);
          setEvents(res.events || []);
        }
      } else {
        const res = await searchCommunityMembers(pageId, findQuery.trim());
        setMembers(res.members || []);
      }
    } catch (e: any) {
      setError(e?.message || 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, [isCommunity, pageId, tab, findQuery, entriesScreen, initialEventId, eventScope]);

  useEffect(() => {
    void loadTab();
  }, [loadTab]);

  const refreshRoles = useCallback(async () => {
    if (!isCommunity) return;
    try {
      const res = await listCommunityRoles(pageId);
      setMyRole((res.myRole as CommunityRole) || (canManage ? 'owner' : null));
      setStaff(
        (res.staff || []).map((s: any) => ({
          userId: String(s.userId?._id || s.userId),
          role: s.role,
          user: s.user,
        }))
      );
    } catch {
      /* keep prior role */
    }
  }, [isCommunity, pageId, canManage]);

  useEffect(() => {
    void refreshRoles();
  }, [refreshRoles]);

  if (!isCommunity) return null;

  const tabs: { key: TabKey; label: string; icon: keyof typeof Ionicons.glyphMap }[] = eventsFocus
    ? [{ key: 'events', label: 'Events', icon: 'calendar-outline' }]
    : [
        { key: 'chats', label: 'Chats', icon: 'chatbubbles-outline' },
        { key: 'events', label: 'Events', icon: 'calendar-outline' },
        { key: 'find', label: 'Find', icon: 'people-outline' },
      ];

  const openChat = (chatId: string) => {
    router.push(`/chat/thread?chatId=${chatId}` as any);
  };

  const handleJoinChat = async (g: CommunityGroupChat) => {
    if (joiningChatRef.current) return;
    joiningChatRef.current = true;
    setJoiningChatId(g._id);
    try {
      setLoading(true);
      const res: any = await joinGroupChat(g._id, {
        proofText: g.requireJoinProof ? 'Membership proof provided' : '',
      });
      if (res?.groupChat?.chatId) openChat(res.groupChat.chatId);
      else if (g.chatId && res?.groupChat?.isMember !== false && !res?.joinRequestPending) {
        openChat(g.chatId);
      }
      await loadTab();
    } catch (e: any) {
      setError(e?.message || 'Failed to join');
    } finally {
      setLoading(false);
      joiningChatRef.current = false;
      setJoiningChatId(null);
    }
  };

  const handleCreateChat = async () => {
    if (!chatName.trim()) return;
    if (creatingChatRef.current) return;
    creatingChatRef.current = true;
    try {
      setLoading(true);
      await createGroupChat(pageId, {
        name: chatName.trim(),
        privacy: chatPrivacy,
        requireJoinProof: chatPrivacy === 'request' ? chatProof : false,
        proofPrompt: chatProofPrompt,
      });
      setCreateChatOpen(false);
      setChatName('');
      await loadTab();
    } catch (e: any) {
      setError(e?.message || 'Failed to create chat');
    } finally {
      creatingChatRef.current = false;
      setLoading(false);
    }
  };

  const resetEventForm = () => {
    setCreateEventStep(0);
    setEventShowErrors(false);
    setCreateEventFeedback(null);
    setEditingEventId(null);
    setEventTitle('');
    setEventDescription('');
    setEventTimeZone(getDeviceTimeZone());
    const start = defaultEventStart();
    setEventStarts(start);
    setEventEnds(defaultEventEnd(start));
    setShowTimeZonePicker(false);
    setEventLocation('');
    setEventCoverStorageKey(null);
    setEventCoverPreviewUri('');
    setEventCoverUploading(false);
    setEventCoverCleared(false);
    setEventMaxParticipants('');
    setEventTeamSize('2');
    setEventVisibility('members');
    setEventMode('individual');
    setEventAllowedMedia([...DEFAULT_ALLOWED_ENTRY_MEDIA]);
    setEventQuotaMode('per_type');
    setEventMaxEntriesTotal('1');
    setEventMaxEntriesByType({ post: '1', short: '1', long_video: '1', other: '1', quiz: '1' });
    setEventRegistrationOpen(true);
    setEventRulesEnabled(false);
    setEventRulesText('');
    setEventPrizesEnabled(false);
    setEventPrizeCurrency('INR');
    setEventPrizeAmounts(['', '', '']);
    setPrizeLockedAmounts([]);
    setEventCompetitionEnabled(true);
    setEventLegacyRankBy('judges');
    setEventSubmissionsOpen(true);
    setScoringSystemDraft('legacy');
    setPointsConfigDraft(DEFAULT_POINTS_CONFIG);
    setNewColumnLabel('');
    eventIdempotencyKeyRef.current = newEventIdempotencyKey();
  };

  const openCreateEvent = () => {
    resetEventForm();
    setCreateEventOpen(true);
  };

  const pickEventCoverImage = async () => {
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission needed', 'Allow photo library access to set an event image.');
        return;
      }
      const picked = await pickCroppedImage({ aspect: [1, 1] });
      if (!picked) return;
      const localUri = picked.uri;
      setEventCoverPreviewUri(localUri);
      setEventCoverUploading(true);
      setCreateEventFeedback(null);
      try {
        const up = await uploadContentImage(pageId, localUri);
        const key = up?.storageKey;
        if (!key) throw new Error('Upload did not return a storage key');
        setEventCoverStorageKey(key);
        setEventCoverCleared(false);
        if (up.signedUrl) setEventCoverPreviewUri(up.signedUrl);
      } catch (e: any) {
        setEventCoverPreviewUri('');
        setEventCoverStorageKey(null);
        const msg = e?.message || 'Failed to upload event image';
        setCreateEventFeedback(msg);
        Alert.alert('Upload failed', msg);
      } finally {
        setEventCoverUploading(false);
      }
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Could not open photo library');
    }
  };

  const pickTeamLogoImage = async () => {
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission needed', 'Allow photo library access to set a team profile.');
        return;
      }
      const picked = await pickCroppedImage({ aspect: [1, 1] });
      if (!picked) return;
      const localUri = picked.uri;
      setTeamLogoPreviewUri(localUri);
      setTeamLogoUploading(true);
      try {
        const up = await uploadContentImage(pageId, localUri);
        const key = up?.storageKey;
        if (!key) throw new Error('Upload did not return a storage key');
        setTeamLogoStorageKey(key);
        if (up.signedUrl) setTeamLogoPreviewUri(up.signedUrl);
      } catch (e: any) {
        setTeamLogoPreviewUri('');
        setTeamLogoStorageKey(null);
        Alert.alert('Upload failed', e?.message || 'Failed to upload team profile');
      } finally {
        setTeamLogoUploading(false);
      }
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Could not open photo library');
    }
  };

  const clearTeamLogoImage = () => {
    setTeamLogoStorageKey(null);
    setTeamLogoPreviewUri('');
  };

  const clearEventCoverImage = () => {
    setEventCoverStorageKey(null);
    setEventCoverPreviewUri('');
    setEventCoverCleared(true);
  };

  const syncCompetitionFormFromEvent = (ev: CommunityEvent) => {
    const comp = ev.competition;
    setEventCompetitionEnabled(!!comp?.enabled);
    setEventSubmissionsOpen(comp?.submissionsOpen !== false);
    // NEXT RELEASE: restore Points table draft from event
    // setScoringSystemDraft(comp?.scoringSystem === 'points_table' ? 'points_table' : 'legacy');
    setScoringSystemDraft('legacy');
    setPointsConfigDraft(normalizePointsConfig(comp?.pointsConfig));
    setEventLegacyRankBy(
      comp?.rankMode === 'judges' || comp?.rankMode === 'hybrid'
        ? 'judges'
        : comp?.rankBy === 'views'
          ? 'views'
          : 'likes'
    );
    setNewColumnLabel('');
  };

  const openEditEvent = (ev: CommunityEvent) => {
    setCreateEventStep(0);
    setEventShowErrors(false);
    setCreateEventFeedback(null);
    setEditingEventId(ev._id);
    setEventTitle(ev.title || '');
    setEventDescription(ev.description || '');
    const tz = normalizeTimeZone(ev.timezone || getDeviceTimeZone());
    setEventTimeZone(tz);
    {
      const start = ev.startsAt ? utcToPickerDate(ev.startsAt, tz) : defaultEventStart();
      setEventStarts(start);
      setEventEnds(
        ev.endsAt ? utcToPickerDate(ev.endsAt, tz) : defaultEventEnd(start)
      );
    }
    setEventLocation(ev.location?.address || '');
    setEventCoverStorageKey(null);
    setEventCoverCleared(false);
    setEventCoverUploading(false);
    setEventCoverPreviewUri(
      ev.coverImage && /^https?:\/\//i.test(ev.coverImage) ? ev.coverImage : ''
    );
    setEventMaxParticipants(ev.maxParticipants != null ? String(ev.maxParticipants) : '');
    setEventTeamSize(ev.teamSize != null ? String(ev.teamSize) : '2');
    setEventVisibility((ev.visibility as 'public' | 'members' | 'private') || 'members');
    setEventMode(ev.participationMode || 'individual');
    setEventAllowedMedia(
      normalizeAllowedMedia(ev.competition?.allowedMedia || ev.allowedEntryMedia)
    );
    setEventQuotaMode('per_type');
    setEventMaxEntriesTotal(
      String(
        Math.max(
          1,
          Math.min(20, Number(ev.competition?.maxEntriesTotal ?? ev.maxEntriesTotal) || 1)
        )
      )
    );
    const byType = ev.competition?.maxEntriesByType || ev.maxEntriesByType || {};
    setEventMaxEntriesByType({
      post: String(Math.max(1, Math.min(20, Number(byType.post) || 1))),
      short: String(Math.max(1, Math.min(20, Number(byType.short) || 1))),
      long_video: String(Math.max(1, Math.min(20, Number(byType.long_video) || 1))),
      other: String(Math.max(1, Math.min(20, Number(byType.other) || 1))),
      quiz: '1',
    });
    setEventRegistrationOpen(ev.registrationOpen !== false);
    setEventRulesEnabled(!!(ev.rulesEnabled ?? ev.competition?.rulesEnabled));
    setEventRulesText(String(ev.rulesText || ''));
    const existingPrizes = resolvePrizePlaces(ev);
    setEventPrizesEnabled(!!(ev.prizesEnabled ?? ev.competition?.prizesEnabled));
    setEventPrizeCurrency(ev.prizeCurrency || ev.competition?.prizeCurrency || 'INR');
    setEventPrizeAmounts(
      existingPrizes.length
        ? existingPrizes.map((p) => String(p.amount))
        : ['', '', '']
    );
    setPrizeLockedAmounts(existingPrizes.map((p) => Number(p.amount) || 0));
    syncCompetitionFormFromEvent(ev);
    setCreateEventOpen(true);
  };

  const buildEntryQuotaPayload = () => {
    const maxEntriesByType = {
      post: Math.max(1, Math.min(20, Number(eventMaxEntriesByType.post) || 1)),
      short: Math.max(1, Math.min(20, Number(eventMaxEntriesByType.short) || 1)),
      long_video: Math.max(1, Math.min(20, Number(eventMaxEntriesByType.long_video) || 1)),
      other: Math.max(1, Math.min(20, Number(eventMaxEntriesByType.other) || 1)),
      quiz: 1,
    };
    // Always per selected type — "whole count" UI was removed.
    const maxEntriesTotal = Math.max(
      1,
      eventAllowedMedia.reduce((sum, k) => sum + (maxEntriesByType[k] || 1), 0)
    );
    return {
      entryQuotaMode: 'per_type' as const,
      maxEntriesTotal,
      maxEntriesByType,
    };
  };

  const formatEntryQuotaHint = () => {
    if (!eventAllowedMedia.length) return 'Select at least one entry type';
    return eventAllowedMedia
      .map((k) => {
        const n = Math.max(1, Math.min(20, Number(eventMaxEntriesByType[k]) || 1));
        const label =
          k === 'long_video'
            ? 'videos'
            : k === 'short'
              ? 'shorts'
              : k === 'other'
                ? 'other'
                : k === 'quiz'
                  ? 'quiz attempt'
                  : 'posts';
        return `${n} ${label}`;
      })
      .join(', ');
  };

  /** Prize + rules fields shared by the create-event and competition payloads. */
  const buildPrizeRulesPayload = () => {
    const amounts = eventPrizeAmounts.map((v) => Number(v));
    const placesPayload = amounts.map((amount, i) => ({
      place: i + 1,
      amount: Number.isFinite(amount) ? amount : 0,
    }));
    return {
      prizesEnabled: eventPrizesEnabled,
      prizeCurrency: eventPrizeCurrency || 'INR',
      prizePlaces: eventPrizesEnabled ? placesPayload : [],
      rulesEnabled: eventRulesEnabled,
      rulesText: eventRulesEnabled ? eventRulesText.trim() : '',
    };
  };

  const applyEventCompetitionSettings = async (eventId: string) => {
    const allowedMedia = normalizeAllowedMedia(eventAllowedMedia);
    const quota = buildEntryQuotaPayload();
    const prizeRules = buildPrizeRulesPayload();
    const quizOnly = isQuizMedia(allowedMedia);
    const othersOnly = isOthersOnlyMedia(allowedMedia);
    if (!eventCompetitionEnabled) {
      await upsertEventCompetition(eventId, {
        enabled: false,
        allowedMedia,
        ...quota,
        ...prizeRules,
        submissionsOpen: false,
      });
      return;
    }
    if (quizOnly) {
      await upsertEventCompetition(eventId, {
        enabled: true,
        scoringSystem: 'quiz',
        rankBy: 'likes',
        rankMode: 'engagement',
        judgeScoreMode: 'scale_1_10',
        allowedMedia,
        ...quota,
        ...prizeRules,
        submissionsOpen: eventSubmissionsOpen,
        rulesText: prizeRules.rulesEnabled
          ? prizeRules.rulesText
          : 'Quiz · each correct answer = 1 point. Ties broken by fastest completion time.',
      });
      return;
    }
    // NEXT RELEASE: restore Points table save path
    // if (scoringSystemDraft === 'points_table') {
    //   const cfg = normalizePointsConfig(pointsConfigDraft);
    //   const anyCustom = (cfg.customColumns || []).some((c) => c.enabled);
    //   if (!cfg.views.enabled && !cfg.likes.enabled && !cfg.creative.enabled && !anyCustom) {
    //     throw new Error('Enable at least one scoring axis — views, likes, creative, or a custom column.');
    //   }
    //   await upsertEventCompetition(eventId, {
    //     enabled: true,
    //     scoringSystem: 'points_table',
    //     pointsConfig: cfg,
    //     rankBy: 'likes',
    //     rankMode: 'engagement',
    //     judgeWeight: 50,
    //     allowedMedia,
    //     ...quota,
    //     submissionsOpen: eventSubmissionsOpen,
    //     rulesText: `Points table · ${cfg.places} places. Allowed: ${formatAllowedMediaLabel(allowedMedia)}. Quota: ${formatEntryQuotaHint()}.`,
    //   });
    //   return;
    // }
    // Others-only events are judge-ranked with free (any number) scoring.
    const rankByJudges = othersOnly || eventLegacyRankBy === 'judges';
    const rankBy = eventLegacyRankBy === 'views' ? 'views' : 'likes';
    await upsertEventCompetition(eventId, {
      enabled: true,
      scoringSystem: 'legacy',
      rankBy,
      rankMode: rankByJudges ? 'judges' : 'engagement',
      judgeScoreMode: (othersOnly ? 'free' : 'scale_1_10') as JudgeScoreMode,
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
        ? `Ranked by judge scores (1–10). Allowed: ${formatAllowedMediaLabel(allowedMedia)}. Quota: ${formatEntryQuotaHint()}.`
        : `Ranked by ${rankBy}. Allowed: ${formatAllowedMediaLabel(allowedMedia)}. Quota: ${formatEntryQuotaHint()}.`,
    });
  };

  /** Snapshot of the form in the shape the pure validators expect. */
  const buildEventValidationInput = () => {
    const tz = normalizeTimeZone(eventTimeZone);
    const toMs = (d: Date | null | undefined) =>
      d && !Number.isNaN(d.getTime()) ? pickerDateToUtc(d, tz).getTime() : null;
    const quiz = isQuizMedia(eventAllowedMedia);
    return {
      basics: {
        title: eventTitle,
        description: eventDescription,
        location: eventLocation,
        maxParticipants: eventMaxParticipants,
        startsMs: toMs(eventStarts),
        endsMs: toMs(eventEnds),
        requireFuture: !editingEventId,
        scheduleLocked: editAfterStartLocked,
      },
      join: {
        allowedMedia: eventAllowedMedia as string[],
        mode: quiz || editAfterStartLocked ? ('individual' as const) : eventMode,
        teamSize: eventTeamSize,
        maxParticipants: eventMaxParticipants,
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

  /** Show a validation failure inside the sheet and jump to the step that owns it. */
  const failEventStep = (result: StepCheck) => {
    setEventShowErrors(true);
    setCreateEventFeedback(result.message || null);
    setCreateEventStep((result.step ?? 0) as EventFormStep);
    Keyboard.dismiss();
    createEventScrollRef.current?.scrollTo({ y: 0, animated: true });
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
    setCreateEventFeedback(null);
    setCreateEventStep(target);
    createEventScrollRef.current?.scrollTo({ y: 0, animated: false });
  };

  const handleSaveEvent = async () => {
    if (savingEventRef.current) return;
    setCreateEventFeedback(null);
    const validation = validateEventSteps(2, buildEventValidationInput());
    if (!validation.ok) {
      failEventStep(validation);
      return;
    }
    const quizEvent = isQuizMedia(eventAllowedMedia);
    // Quiz is individual-only.
    const effectiveMode: 'individual' | 'group' | 'both' = quizEvent ? 'individual' : eventMode;
    const needsTeam = effectiveMode === 'group' || effectiveMode === 'both';
    const teamSizeNum = Math.max(2, Math.min(50, Number(eventTeamSize) || 2));
    const maxCheck = validateMaxParticipants(eventMaxParticipants);
    const maxNum = maxCheck.ok ? maxCheck.value : null;
    const cleanTitle = validateEventTitle(eventTitle);
    const cleanTitleValue = cleanTitle.ok ? cleanTitle.value : eventTitle.trim();
    const cleanDescription = validateEventDescription(eventDescription);
    const cleanLocation = validateEventLocation(eventLocation);
    savingEventRef.current = true;
    setSavingEvent(true);
    try {
      const quota = buildEntryQuotaPayload();
      const tz = normalizeTimeZone(eventTimeZone);
      const startsUtc = pickerDateToUtc(eventStarts, tz);
      const endsUtc = pickerDateToUtc(eventEnds, tz);
      const editingStarted =
        !!editingEventId &&
        !!editingEvent?.startsAt &&
        new Date(editingEvent.startsAt).getTime() <= Date.now();
      const payload: Record<string, unknown> = {
        title: cleanTitleValue,
        description: cleanDescription.ok ? cleanDescription.value : '',
        timezone: tz,
        location: { address: cleanLocation.ok ? cleanLocation.value : '' },
        maxParticipants: maxNum,
        visibility: eventVisibility,
        ...buildPrizeRulesPayload(),
        registrationOpen: eventRegistrationOpen,
      };
      if (editingStarted) {
        // Schedule + participation shape locked after start — omit so we don't trip the API.
      } else {
        payload.startsAt = startsUtc.toISOString();
        payload.endsAt = endsUtc.toISOString();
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
        payload.coverImage = '';
      }
      let savedEventId = editingEventId;
      let reconcileNote: string | null = null;
      if (editingEventId) {
        const updated = await updateCommunityEvent(editingEventId, payload);
        savedEventId = updated?.event?._id || editingEventId;
        const r = updated?.participationReconcile;
        if (r?.eventCancelled) {
          reconcileNote =
            'This event was cancelled. Teams and open registrations were cleared and participants were notified.';
        } else if (r?.registrationClosed) {
          reconcileNote =
            'Registration is closed. Pending team invites were cleared and engaged members were notified.';
        } else if (r?.modeChanged && effectiveMode === 'individual' && (r.teamsWithdrawn || 0) > 0) {
          reconcileNote =
            'This event is now individual only. Existing teams were cleared and teammates were notified to register solo.';
        } else if (r?.modeChanged && effectiveMode === 'group' && (r.individualRegsCleared || 0) > 0) {
          reconcileNote =
            'This event is now team only. Individual registrations were cleared and those members were notified.';
        } else if (r?.teamSizeChanged) {
          reconcileNote =
            'Team size was updated. Forming teams were adjusted and members were notified.';
        } else if (r?.modeChanged || r?.visibilityChanged) {
          reconcileNote = 'Event settings were updated and affected members were notified.';
        }
      } else {
        const created = await createCommunityEvent(pageId, payload);
        savedEventId = created?.event?._id || null;
      }
      if (savedEventId) {
        await applyEventCompetitionSettings(savedEventId);
      }
      const createdQuizTitle = !editingEventId && quizEvent && savedEventId ? cleanTitleValue : null;
      setCreateEventOpen(false);
      setCreateEventFeedback(null);
      resetEventForm();
      await loadTab();
      if (reconcileNote) {
        Alert.alert('Members notified', reconcileNote);
      }
      if (createdQuizTitle && savedEventId) {
        const quizEventId = savedEventId;
        Alert.alert(
          'Quiz created',
          'Add your questions now, or add them any time before the event starts from Manage event.',
          [
            { text: 'Add later', style: 'cancel' },
            {
              text: 'Add questions now',
              onPress: () => openQuizEditor({ id: quizEventId, title: createdQuizTitle }),
            },
          ]
        );
      }
    } catch (e: any) {
      const msg = e?.message || (editingEventId ? 'Failed to update event' : 'Failed to create event');
      setCreateEventFeedback(msg);
      createEventScrollRef.current?.scrollTo({ y: 0, animated: true });
    } finally {
      savingEventRef.current = false;
      setSavingEvent(false);
    }
  };

  const refreshCompetitionBoard = useCallback(async (eventId: string, opts?: { silent?: boolean }) => {
    try {
      const res = await getCompetitionLeaderboard(eventId);
      setLeaderboard(res.leaderboard || []);
      setBoardScoringSystem(
        res.scoringSystem === 'points_table'
          ? 'points_table'
          : res.scoringSystem === 'quiz'
            ? 'quiz'
            : 'legacy'
      );
      setBoardJudgeScoreMode(res.competition?.judgeScoreMode === 'free' ? 'free' : 'scale_1_10');
      setBoardRankMode(
        res.rankMode === 'judges' || res.rankMode === 'hybrid' ? res.rankMode : 'engagement'
      );
      setBoardPointsConfig(res.pointsConfig ? normalizePointsConfig(res.pointsConfig) : null);
    } catch {
      // Live polling keeps the last good board on a transient failure.
      if (opts?.silent) return;
      setLeaderboard([]);
      setBoardScoringSystem('legacy');
      setBoardRankMode('engagement');
      setBoardPointsConfig(null);
    }
  }, []);

  const refreshEventEntries = useCallback(async (eventId: string, page = 1, append = false) => {
    setEventEntriesLoading(true);
    try {
      const res = await getCompetitionEntries(eventId, page, 40);
      const next = res.entries || [];
      setEventEntries((prev) => (append ? [...prev, ...next] : next));
      if (!append) setMyEntryEligibility(res.myEligibility ?? null);
      setEventEntriesPage(res.pageNumber || res.pagination?.page || page);
      setEventEntriesHasMore(!!(res.hasMore ?? res.pagination?.hasMore));
    } catch {
      if (!append) {
        setEventEntries([]);
        setMyEntryEligibility(null);
      }
      setEventEntriesHasMore(false);
    } finally {
      setEventEntriesLoading(false);
    }
  }, []);

  const openEventCompetition = async (eventId: string) => {
    // Hub / feed: push standalone entries screen (not a popup over the community list).
    if (!entriesScreen) {
      const ev = eventsRef.current.find((e) => String(e._id) === String(eventId));
      const imageHint = String(
        ev?.coverImage || ev?.page?.profileImage || communityProfileImage || ''
      ).trim();
      router.push(
        connectEventPath(eventId, {
          pageId,
          image: /^https?:\/\//i.test(imageHint) ? imageHint : null,
        }) as never
      );
      return;
    }
    const gen = ++competitionLoadGen.current;
    setTab('events');
    setEventDetailId(eventId);
    setEntriesBoardTab('entries');
    setCompetitionFeedback(null);
    setManageEventId(null);
    setEventEntries([]);
    setMyEntryEligibility(null);
    setEventEntriesHasMore(false);
    setEventEntriesPage(1);
    setBoardLoading(true);
    setLeaderboard([]);
    try {
      await Promise.all([
        refreshCompetitionBoard(eventId),
        refreshEventEntries(eventId, 1, false),
      ]);
      if (competitionLoadGen.current !== gen) return;
      try {
        const res = await getCompetitionShowcase(eventId);
        if (competitionLoadGen.current !== gen) return;
        setShowcaseByEvent((prev) => ({ ...prev, [eventId]: res.showcase }));
      } catch {
        /* no showcase yet */
      }
    } finally {
      if (competitionLoadGen.current === gen) setBoardLoading(false);
    }
  };

  // Returning from an upload: reload entries + quota so a used-up limit hides the buttons.
  const entriesFocusSeen = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!entriesScreen || !eventDetailId) return;
      if (!entriesFocusSeen.current) {
        entriesFocusSeen.current = true;
        return;
      }
      void refreshEventEntries(eventDetailId, 1, false);
      void refreshCompetitionBoard(eventDetailId);
    }, [entriesScreen, eventDetailId, refreshEventEntries, refreshCompetitionBoard])
  );

  const startEntryUpload = useCallback(
    async (eventId: string, kind: AllowedEntryMedia, href: string) => {
      if (entryCheckKind) return;
      setEntryCheckKind(kind);
      try {
        const res = await getCompetitionEntryEligibility(eventId, kind);
        if (!res.ok) {
          Alert.alert('Entry limit reached', res.reason || 'You can’t upload another entry for this event.');
          void refreshEventEntries(eventId, 1, false);
          return;
        }
      } catch {
        // Network hiccup: let the upload endpoint enforce the quota.
      } finally {
        setEntryCheckKind(null);
      }
      if (!entriesScreen) setEventDetailId(null);
      router.push(href as never);
    },
    [entryCheckKind, entriesScreen, refreshEventEntries, router]
  );

  useEffect(() => {
    deepLinkEventHandled.current = false;
  }, [initialEventId]);

  // Dedicated entries screen OR legacy deep link: open this event alone.
  useEffect(() => {
    if (!initialEventId || deepLinkEventHandled.current || !isCommunity) return;
    if (!entriesScreen) {
      deepLinkEventHandled.current = true;
      router.replace(connectEventPath(String(initialEventId), { pageId }) as never);
      return;
    }
    if (tab !== 'events') {
      setTab('events');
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
    // intentionally omit openEventCompetition — one-shot deep link
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialEventId, isCommunity, tab, loading, entriesScreen, pageId]);

  const openEntryMedia = (post?: CompetitionEntry['post'] | null) => {
    const id = post?._id ? String(post._id) : '';
    if (!id) return;
    if (!entriesScreen) setEventDetailId(null);
    router.push(contentRoute(id, post?.type) as any);
  };

  const manageEvent = events.find((e) => e._id === manageEventId) || null;
  const manageAllowedMedia = normalizeAllowedMedia(
    manageEvent?.competition?.allowedMedia || manageEvent?.allowedEntryMedia
  );
  const manageQuiz = isQuizMedia(manageAllowedMedia);
  const manageOthersOnly = isOthersOnlyMedia(manageAllowedMedia);
  const editingEvent = editingEventId
    ? events.find((e) => e._id === editingEventId) || null
    : null;
  /** After start: schedule + participation shape are frozen (matches backend). */
  const editAfterStartLocked = !!(
    editingEvent?.startsAt && new Date(editingEvent.startsAt).getTime() <= Date.now()
  );

  const detailQuizEvent = isQuizEventLike(events.find((e) => e._id === eventDetailId));

  const quizTargetId: string | null =
    manageEventId && manageQuiz
      ? manageEventId
      : eventDetailId && detailQuizEvent
        ? eventDetailId
        : null;

  const refreshQuizStatus = useCallback(async (id: string) => {
    try {
      const r = await getQuizStatus(id);
      const next = { eventId: id, availability: r.availability, isHost: r.isHost, hostAction: r.hostAction };
      setQuizStatus(next);
      return next;
    } catch {
      return null;
    }
  }, []);

  // Keep the quiz readiness fresh while a quiz event is open, and nudge the host ONCE per state.
  useEffect(() => {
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
      const releaseNow = r.hostAction === 'release';
      Alert.alert(
        releaseNow ? 'Quiz is waiting for you' : 'Quiz questions missing',
        releaseNow
          ? 'Your questions are saved, but participants are waiting. Release the quiz to open it for everyone.'
          : r.availability.state === 'scheduled'
            ? 'This quiz has no questions yet. Add them before the start time so participants can begin on time.'
            : 'This quiz has started without questions, so participants are waiting. Add them now — the end time moves out by the delay so nobody loses time.',
        [
          { text: 'Later', style: 'cancel' },
          {
            text: releaseNow ? 'Release quiz' : 'Add questions',
            onPress: () => {
              const ev = eventsRef.current.find((e) => String(e._id) === String(quizTargetId));
              if (releaseNow) void handleReleaseQuizRef.current(quizTargetId);
              else if (ev) openQuizEditor({ id: ev._id, title: ev.title });
            },
          },
        ]
      );
    };
    void check(true);
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void check(false);
    }, 30000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quizTargetId, refreshQuizStatus]);

  const readinessTargetId: string | null = manageEventId || eventDetailId || null;
  const refreshReadiness = useCallback(async (id: string) => {
    try {
      const r = await getEventReadiness(id);
      setReadiness({ eventId: id, issues: r.isHost ? r.issues || [] : [] });
    } catch {
      setReadiness(null);
    }
  }, []);
  useEffect(() => {
    if (!readinessTargetId) {
      setReadiness(null);
      return undefined;
    }
    void refreshReadiness(readinessTargetId);
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void refreshReadiness(readinessTargetId);
    }, 60000);
    return () => clearInterval(timer);
  }, [readinessTargetId, refreshReadiness]);

  const handleReadinessAction = async (eventId: string, issue: EventReadinessIssue) => {
    if (issue.action !== 'start_competition' || readinessBusy) return;
    const ev = eventsRef.current.find((e) => String(e._id) === String(eventId));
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
              scoringSystem: 'quiz',
              rankBy: 'likes',
              rankMode: 'engagement',
              judgeScoreMode: 'scale_1_10',
              judgeWeight: 50,
              allowedMedia: media,
              submissionsOpen: true,
              rulesText: 'Quiz · each correct answer = 1 point. Ties broken by fastest completion time.',
            }
      );
      setManageFeedback({ type: 'success', text: 'Scoring is on — members can take part now.' });
      await loadTab();
      await refreshReadiness(eventId);
    } catch (e: any) {
      Alert.alert('Could not turn scoring on', e?.userMessage || e?.message || 'Try again in a moment.');
    } finally {
      setReadinessBusy(null);
    }
  };

  const handleReleaseQuiz = async (id: string) => {
    if (releasingQuiz) return;
    setReleasingQuiz(true);
    try {
      const res = await releaseQuiz(id);
      setManageFeedback({
        type: 'success',
        text: 'Quiz released — participants were notified and the end time was extended.',
      });
      await refreshQuizStatus(id);
      void loadTab();
      if (res?.extendedMs) {
        const mins = Math.max(1, Math.round(res.extendedMs / 60000));
        Alert.alert('Quiz released', `Participants were notified. The end time moved out by ${mins} min so nobody loses time.`);
      }
    } catch (e: any) {
      Alert.alert('Could not release', e?.userMessage || e?.message || 'Try again in a moment.');
    } finally {
      setReleasingQuiz(false);
    }
  };
  const handleReleaseQuizRef = useRef(handleReleaseQuiz);
  handleReleaseQuizRef.current = handleReleaseQuiz;

  const confirmReleaseQuiz = (id: string) => {
    Alert.alert(
      'Release the quiz?',
      'Everyone registered is notified right away and can start. The end time moves out by the time the quiz was on hold, so nobody loses time.',
      [
        { text: 'Not yet', style: 'cancel' },
        { text: 'Release quiz', onPress: () => void handleReleaseQuiz(id) },
      ]
    );
  };

  // Quiz events have no media entries — land on the points table.
  useEffect(() => {
    if (detailQuizEvent && entriesBoardTab === 'entries') setEntriesBoardTab('standings');
  }, [detailQuizEvent, entriesBoardTab]);

  // Know who "me" is on the points table / quiz CTA.
  useEffect(() => {
    if (!entriesScreen) return undefined;
    let alive = true;
    void getCurrentUser().then((u) => {
      if (alive && u && u !== 'network-error' && u._id) setMyUserId(String(u._id));
    });
    return () => {
      alive = false;
    };
  }, [entriesScreen]);

  // Live standings: poll while the event is running (start ≤ now < end, not cancelled).
  useEffect(() => {
    if (!entriesScreen || !eventDetailId) return undefined;
    const tick = () => {
      if (AppState.currentState !== 'active') return;
      const ev = eventsRef.current.find((e) => String(e._id) === String(eventDetailId));
      if (!ev || ev.status === 'cancelled') return;
      const now = Date.now();
      const start = ev.startsAt ? new Date(ev.startsAt).getTime() : NaN;
      const end = ev.endsAt ? new Date(ev.endsAt).getTime() : NaN;
      if (!Number.isFinite(start) || now < start) return;
      if (Number.isFinite(end) && now > end) return;
      void refreshCompetitionBoard(eventDetailId, { silent: true });
    };
    const id = setInterval(tick, LIVE_BOARD_POLL_MS);
    return () => clearInterval(id);
  }, [entriesScreen, eventDetailId, refreshCompetitionBoard]);

  // Sync drafts only when opening Manage for an event — not on every events refresh
  // (that reset scoring toggles mid-edit and looked like options looping).
  useEffect(() => {
    if (!manageEventId) return;
    const ev = events.find((e) => e._id === manageEventId);
    if (!ev) return;
    // NEXT RELEASE: restore Points table draft from event
    // setScoringSystemDraft(
    //   ev.competition?.scoringSystem === 'points_table' ? 'points_table' : 'legacy'
    // );
    setScoringSystemDraft('legacy');
    setPointsConfigDraft(normalizePointsConfig(ev.competition?.pointsConfig));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally manageEventId only
  }, [manageEventId]);

  const enableCompetition = async (
    eventId: string,
    rankBy: 'likes' | 'views' = 'likes',
    rankMode: 'engagement' | 'judges' | 'hybrid' = 'judges'
  ) => {
    try {
      const ev = events.find((e) => e._id === eventId);
      const allowedMedia = normalizeAllowedMedia(
        ev?.allowedEntryMedia || ev?.competition?.allowedMedia
      );
      const quizOnly = isQuizMedia(allowedMedia);
      const othersOnly = isOthersOnlyMedia(allowedMedia);
      // Others-only is always judge-ranked with free scoring; quiz has its own system.
      const mode = othersOnly ? 'judges' : rankMode;
      await upsertEventCompetition(eventId, {
        enabled: true,
        scoringSystem: quizOnly ? 'quiz' : 'legacy',
        rankBy,
        rankMode: quizOnly ? 'engagement' : mode,
        judgeScoreMode: othersOnly ? 'free' : 'scale_1_10',
        judgeWeight: 50,
        allowedMedia,
        submissionsOpen: true,
        rulesText: quizOnly
          ? 'Quiz · each correct answer = 1 point. Ties broken by fastest completion time.'
          : mode === 'judges'
            ? `Ranked by judge scores (${othersOnly ? 'any number' : '1–10'}). Allowed: ${formatAllowedMediaLabel(allowedMedia)}.`
            : `Ranked by ${rankBy} (${mode}). Allowed: ${formatAllowedMediaLabel(allowedMedia)}.`,
      });
      setManageEventId(null);
      await loadTab();
      await openEventCompetition(eventId);
    } catch (e: any) {
      setError(e?.message || 'Failed to enable competition');
    }
  };

  const savePointsTableCompetition = async (eventId: string) => {
    const cfg = normalizePointsConfig(pointsConfigDraft);
    const anyCustom = (cfg.customColumns || []).some((c) => c.enabled);
    if (!cfg.views.enabled && !cfg.likes.enabled && !cfg.creative.enabled && !anyCustom) {
      setManageFeedback({
        type: 'error',
        text: 'Enable at least one axis — views, likes, creative, or a custom column.',
      });
      return;
    }
    setPointsSaving(true);
    setManageFeedback(null);
    try {
      const ev = events.find((e) => e._id === eventId);
      const allowedMedia = normalizeAllowedMedia(
        ev?.allowedEntryMedia || ev?.competition?.allowedMedia
      );
      await upsertEventCompetition(eventId, {
        enabled: true,
        scoringSystem: 'points_table',
        pointsConfig: cfg,
        rankBy: 'likes',
        rankMode: 'engagement',
        judgeWeight: 50,
        allowedMedia,
        submissionsOpen: true,
        rulesText: `Points table · ${cfg.places} places. Allowed: ${formatAllowedMediaLabel(allowedMedia)}.`,
      });
      setManageFeedback({
        type: 'success',
        text: 'Points table saved. Leaderboard ranks by total place points across enabled axes.',
      });
      await loadTab();
      await openEventCompetition(eventId);
    } catch (e: any) {
      const msg = e?.userMessage || e?.message || 'Could not save points table.';
      setManageFeedback({ type: 'error', text: msg });
      Alert.alert('Points table', msg);
    } finally {
      setPointsSaving(false);
    }
  };

  const promptNumericHostScore = (opts: {
    title: string;
    hint: string;
    current?: number | null;
    max: number;
    presets: number[];
    onSave: (score: number) => Promise<void>;
  }) => {
    const apply = async (raw: string) => {
      const score = Math.round(Number(raw) * 100) / 100;
      if (!Number.isFinite(score) || score < 0 || score > opts.max) {
        setCompetitionFeedback({
          type: 'error',
          text: `Score must be a number from 0 to ${opts.max}.`,
        });
        return;
      }
      try {
        await opts.onSave(score);
      } catch (e: any) {
        setCompetitionFeedback({
          type: 'error',
          text: friendlyCompetitionError(e?.message || e?.userMessage),
        });
      }
    };
    if (Platform.OS === 'ios' && typeof (Alert as any).prompt === 'function') {
      (Alert as any).prompt(
        opts.title,
        opts.hint,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Save', onPress: (text?: string) => void apply(String(text ?? '')) },
        ],
        'plain-text',
        opts.current != null ? String(opts.current) : ''
      );
      return;
    }
    Alert.alert(opts.title, opts.hint, [
      ...opts.presets.map((score) => ({
        text: String(score),
        onPress: () => void apply(String(score)),
      })),
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  };

  const promptCreativeScore = (eventId: string, submissionId: string, current?: number | null) => {
    promptNumericHostScore({
      title: 'Creative score',
      hint: 'Enter 0–100 (host creative axis)',
      current,
      max: 100,
      presets: [100, 80, 60, 40, 20, 0],
      onSave: async (score) => {
        await setCompetitionCreativeScore(eventId, submissionId, score);
        await refreshCompetitionBoard(eventId);
        setCompetitionFeedback({
          type: 'success',
          text: `Creative score saved (${score}/100). Republish winners if ranks change.`,
        });
      },
    });
  };

  const promptCustomColumnScore = (
    eventId: string,
    submissionId: string,
    column: CompetitionCustomColumn,
    current?: number | null
  ) => {
    promptNumericHostScore({
      title: column.label,
      hint: `Enter a score for “${column.label}” (0–99999). Higher ranks better.`,
      current,
      max: 99999,
      presets: [10, 5, 3, 1, 0],
      onSave: async (score) => {
        await setCompetitionCustomScore(eventId, submissionId, column.id, score);
        await refreshCompetitionBoard(eventId);
        setCompetitionFeedback({
          type: 'success',
          text: `${column.label} saved (${score}). Republish winners if ranks change.`,
        });
      },
    });
  };

  const addCustomColumnDraft = () => {
    const label = newColumnLabel.trim().slice(0, 40);
    if (!label) {
      const msg = 'Type a column name first (e.g. Wins, Style).';
      if (manageEventId) setManageFeedback({ type: 'error', text: msg });
      else setError(msg);
      return;
    }
    setPointsConfigDraft((prev) => {
      const cols = [...(prev.customColumns || [])];
      if (cols.length >= MAX_CUSTOM_COLUMNS) {
        return prev;
      }
      cols.push({ id: makeLocalColumnId(), label, enabled: true });
      return { ...prev, customColumns: cols };
    });
    setNewColumnLabel('');
    if (manageEventId) {
      setManageFeedback({
        type: 'success',
        text: `Added “${label}”. Save the points table when you’re done editing.`,
      });
    }
  };

  const saveFreeScore = async () => {
    if (!freeScoreTarget || freeScoreSaving) return;
    const raw = freeScoreText.trim();
    const score = Math.round(Number(raw) * 100) / 100;
    if (!raw || !Number.isFinite(score) || score < 0 || score > 1_000_000) {
      setCompetitionFeedback({
        type: 'error',
        text: 'Enter any number from 0 to 1,000,000.',
      });
      return;
    }
    const { eventId, submissionId, name } = freeScoreTarget;
    setFreeScoreSaving(true);
    try {
      // Optimistic so the live board reflects the change immediately.
      setLeaderboard((prev) =>
        prev.map((r) =>
          r.submissionId === submissionId ? { ...r, judgeScore: score, metric: score } : r
        )
      );
      setBoardRankMode('judges');
      await scoreCompetitionSubmission(eventId, submissionId, score);
      await refreshCompetitionBoard(eventId);
      setCompetitionFeedback({
        type: 'success',
        text: `Score saved for ${name} (${score}). You can update it any time while the event runs.`,
      });
      setFreeScoreTarget(null);
    } catch (e: any) {
      await refreshCompetitionBoard(eventId);
      setCompetitionFeedback({ type: 'error', text: friendlyCompetitionError(e?.message) });
    } finally {
      setFreeScoreSaving(false);
    }
  };

  const loadJoinRequests = async (groupChatId: string) => {
    try {
      const res = await listGroupJoinRequests(groupChatId);
      setJoinRequests(res.requests || []);
      setRequestsGroupId(groupChatId);
    } catch (e: any) {
      setError(e?.message || 'Failed to load requests');
    }
  };

  const EmptyState = ({
    icon,
    title,
    subtitle,
  }: {
    icon: keyof typeof Ionicons.glyphMap;
    title: string;
    subtitle: string;
  }) => (
    <View style={[styles.empty, { backgroundColor: surface, borderColor: hairline }]}>
      <View style={[styles.emptyIcon, { backgroundColor: isDark ? 'rgba(56,189,248,0.12)' : 'rgba(28,115,180,0.08)' }]}>
        <Ionicons name={icon} size={22} color={accent} />
      </View>
      <Text style={[styles.emptyTitle, { color: ink }]}>{title}</Text>
      <Text style={[styles.emptySub, { color: muted }]}>{subtitle}</Text>
    </View>
  );

  return (
    <View style={[styles.wrap, entriesScreen ? { marginTop: 0, flex: 1 } : null]}>
      {!entriesScreen ? (
      <View
        style={[
          styles.shell,
          {
            backgroundColor: surface,
            borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.85)',
            ...Platform.select({
              ios: {
                shadowColor: isDark ? '#000' : '#1C73B4',
                shadowOpacity: isDark ? 0.35 : 0.1,
                shadowRadius: 24,
                shadowOffset: { width: 0, height: 10 },
              },
              android: { elevation: 3 },
            }),
          },
        ]}
      >
        <LinearGradient
          colors={
            isDark
              ? ['rgba(56,189,248,0.08)', 'transparent']
              : ['rgba(28,115,180,0.06)', 'rgba(80,200,120,0.03)', 'transparent']
          }
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <View style={styles.shellHeader}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={[styles.shellEyebrow, { color: accent }]}>Event</Text>
            <Text style={[styles.shellTitle, { color: ink }]}>Spaces</Text>
            <Text style={[styles.shellSubtitle, { color: muted }]}>
              Chats, events, and people — all in one place
            </Text>
          </View>
          {canManageStaff && tab === 'chats' ? (
            <TouchableOpacity onPress={() => setCreateChatOpen(true)} activeOpacity={0.88}>
              <LinearGradient
                colors={isDark ? ['#14B8A6', '#38BDF8'] : ['#50C878', '#1C73B4']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.headerAction}
              >
                <Ionicons name="add" size={16} color="#fff" />
                <Text style={styles.headerActionText}>New chat</Text>
              </LinearGradient>
            </TouchableOpacity>
          ) : null}
          {canManageStaff && tab === 'events' ? (
            <TouchableOpacity onPress={openCreateEvent} activeOpacity={0.88}>
              <LinearGradient
                colors={evPal.cta}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.headerAction}
              >
                <Ionicons name="add" size={16} color="#fff" />
                <Text style={styles.headerActionText}>New event</Text>
              </LinearGradient>
            </TouchableOpacity>
          ) : null}
        </View>

        {!eventsFocus ? (
          <View
            style={[
              styles.tabTrack,
              {
                backgroundColor: isDark ? 'rgba(0,0,0,0.28)' : 'rgba(15,23,42,0.05)',
                borderColor: hairline,
              },
            ]}
          >
            {tabs.map((t) => {
              const active = tab === t.key;
              return (
                <TouchableOpacity
                  key={t.key}
                  style={[
                    styles.tabPill,
                    active && {
                      backgroundColor: isDark ? 'rgba(56,189,248,0.18)' : '#FFFFFF',
                      ...Platform.select({
                        ios: {
                          shadowColor: '#0f172a',
                          shadowOpacity: 0.1,
                          shadowRadius: 10,
                          shadowOffset: { width: 0, height: 3 },
                        },
                        android: { elevation: 2 },
                      }),
                    },
                  ]}
                  onPress={() => setTab(t.key)}
                  activeOpacity={0.8}
                >
                  <Ionicons name={t.icon} size={15} color={active ? accent : muted} />
                  <Text
                    style={{
                      color: active ? accent : muted,
                      fontWeight: active ? '700' : '500',
                      fontSize: 13,
                    }}
                  >
                    {t.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ) : null}

        {error ? (
          <View
            style={[
              styles.softAlert,
              {
                backgroundColor: /community|members only|permission|invite only|join/i.test(error)
                  ? isDark
                    ? 'rgba(56,189,248,0.12)'
                    : 'rgba(224,242,254,0.95)'
                  : isDark
                    ? 'rgba(248,113,113,0.12)'
                    : 'rgba(254,226,226,0.95)',
                borderColor: /community|members only|permission|invite only|join/i.test(error)
                  ? isDark
                    ? 'rgba(56,189,248,0.28)'
                    : 'rgba(14,165,233,0.22)'
                  : isDark
                    ? 'rgba(248,113,113,0.28)'
                    : 'rgba(239,68,68,0.22)',
                marginBottom: 10,
              },
            ]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, flex: 1 }}>
              <Ionicons
                name={
                  /community|members only|permission|invite only|join/i.test(error)
                    ? 'people-outline'
                    : 'alert-circle-outline'
                }
                size={18}
                color={
                  /community|members only|permission|invite only|join/i.test(error)
                    ? accent
                    : theme.colors.error
                }
                style={{ marginTop: 1 }}
              />
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    color: ink,
                    fontWeight: '700',
                    fontSize: 13,
                    marginBottom: 2,
                  }}
                >
                  {/community|members only|permission|invite only|join/i.test(error)
                    ? 'Join required'
                    : 'Something needs attention'}
                </Text>
                <Text style={{ color: muted, fontSize: 12, lineHeight: 17 }}>{error}</Text>
              </View>
              <TouchableOpacity onPress={() => setError(null)} hitSlop={10} accessibilityLabel="Dismiss">
                <Ionicons name="close" size={16} color={muted} />
              </TouchableOpacity>
            </View>
          </View>
        ) : null}

        {loading &&
        ((tab === 'chats' && groupChats.length === 0) ||
          (tab === 'events' && events.length === 0) ||
          (tab === 'find' && members.length === 0)) ? (
          <ActivityIndicator style={{ marginVertical: 28 }} color={accent} />
        ) : null}

        {!(loading && groupChats.length === 0) && tab === 'chats' ? (
          <View style={styles.list}>
            {groupChats.length === 0 ? (
              <EmptyState
                icon="chatbubbles-outline"
                title="No chats yet"
                subtitle={
                  canManageStaff
                    ? 'Create a space for planning, updates, or hangouts.'
                    : 'Chats will appear here when the host opens them.'
                }
              />
            ) : (
              <FlashList
                data={groupChats}
                keyExtractor={(g) => String(g._id)}
                style={{ maxHeight: 560 }}
                renderItem={({ item: g, index }) => {
                const canOpen = !!g.isMember;
                const onPress = () => {
                  if (canOpen) openChat(g.chatId);
                  else if (isMember && g.privacy !== 'invite') void handleJoinChat(g);
                };
                return (
                  <TouchableOpacity
                    key={g._id}
                    style={[
                      styles.row,
                      index < groupChats.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: hairline },
                    ]}
                    onPress={onPress}
                    activeOpacity={0.7}
                    disabled={
                      joiningChatId === g._id ||
                      (!canOpen && !(isMember && g.privacy !== 'invite'))
                    }
                  >
                    <View
                      style={[
                        styles.rowIcon,
                        {
                          backgroundColor: g.isDefault
                            ? isDark
                              ? 'rgba(80,200,120,0.16)'
                              : 'rgba(16,124,65,0.1)'
                            : isDark
                              ? 'rgba(56,189,248,0.14)'
                              : 'rgba(28,115,180,0.1)',
                        },
                      ]}
                    >
                      <Ionicons
                        name={g.isDefault ? 'home-outline' : privacyIcon(g.privacy)}
                        size={18}
                        color={g.isDefault ? (isDark ? '#50C878' : '#107C41') : accent}
                      />
                    </View>
                    <View style={styles.rowBody}>
                      <View style={styles.rowTitleLine}>
                        <Text style={[styles.rowTitle, { color: ink }]} numberOfLines={1}>
                          {g.name}
                        </Text>
                        {g.isDefault ? (
                          <View style={[styles.badge, { backgroundColor: isDark ? 'rgba(80,200,120,0.18)' : 'rgba(16,124,65,0.1)' }]}>
                            <Text style={{ color: isDark ? '#7DDEA3' : '#107C41', fontSize: 10, fontWeight: '700' }}>
                              MAIN
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <Text style={[styles.rowMeta, { color: muted }]} numberOfLines={1}>
                        {PRIVACY_LABEL[g.privacy] || g.privacy}
                        {g.requireJoinProof ? ' · proof' : ''} · {g.memberCount || 0} members
                      </Text>
                    </View>
                    <View style={styles.rowActions}>
                      {canModerate && g.privacy === 'request' ? (
                        <TouchableOpacity
                          onPress={() => loadJoinRequests(g._id)}
                          hitSlop={8}
                          style={[styles.ghostChip, { borderColor: hairline }]}
                        >
                          <Text style={{ color: muted, fontSize: 11, fontWeight: '600' }}>Requests</Text>
                        </TouchableOpacity>
                      ) : null}
                      {canModerate && g.privacy === 'invite' ? (
                        <TouchableOpacity
                          onPress={() => {
                            setInviteGroupId(g._id);
                            setInviteQuery('');
                            setInviteCandidates([]);
                          }}
                          hitSlop={8}
                          style={[styles.ghostChip, { borderColor: hairline }]}
                        >
                          <Text style={{ color: accent, fontSize: 11, fontWeight: '700' }}>Invite</Text>
                        </TouchableOpacity>
                      ) : null}
                      {canOpen ? (
                        <View style={[styles.openChip, { backgroundColor: isDark ? 'rgba(56,189,248,0.16)' : 'rgba(28,115,180,0.1)' }]}>
                          <Text style={{ color: accent, fontSize: 12, fontWeight: '700' }}>Open</Text>
                          <Ionicons name="chevron-forward" size={14} color={accent} />
                        </View>
                      ) : isMember ? (
                        <View style={[styles.openChip, { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.05)' }]}>
                          <Text style={{ color: muted, fontSize: 12, fontWeight: '600' }}>
                            {g.joinRequestPending ? 'Pending' : g.privacy === 'invite' ? 'Invite only' : 'Join'}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  </TouchableOpacity>
                );
              }}
              />
            )}
          </View>
        ) : null}

        {tab === 'events' && !(entriesScreen && initialEventId) ? (
          <View
            style={[
              styles.eventScopeBar,
              { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.05)' },
            ]}
          >
            {(
              [
                { key: 'active', label: 'Upcoming', icon: 'calendar-outline' },
                { key: 'completed', label: 'Completed', icon: 'archive-outline' },
              ] as const
            ).map((opt) => {
              const selected = eventScope === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    if (selected) return;
                    setEvents([]);
                    setEventScope(opt.key);
                  }}
                  style={[
                    styles.eventScopeBtn,
                    selected && {
                      backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : '#FFFFFF',
                      ...Platform.select({
                        ios: {
                          shadowColor: '#0f172a',
                          shadowOpacity: 0.08,
                          shadowRadius: 6,
                          shadowOffset: { width: 0, height: 2 },
                        },
                        android: { elevation: 1 },
                      }),
                    },
                  ]}
                >
                  <Ionicons name={opt.icon} size={14} color={selected ? ink : muted} />
                  <Text
                    style={{
                      color: selected ? ink : muted,
                      fontSize: 13,
                      fontWeight: selected ? '700' : '600',
                    }}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ) : null}

        {!(loading && events.length === 0) && tab === 'events' ? (
          <View style={styles.list}>
            {events.length === 0 ? (
              eventScope === 'completed' ? (
                <EmptyState
                  icon="archive-outline"
                  title="No completed events"
                  subtitle="Events move here 48 hours after they end, with their details and results."
                />
              ) : (
                <EmptyState
                  icon="calendar-outline"
                  title="No events yet"
                  subtitle={
                    canManageStaff
                      ? 'Schedule a meet-up, trip, or competition for members.'
                      : 'Upcoming community events will show up here.'
                  }
                />
              )
            ) : (
              <FlashList
                data={events}
                keyExtractor={(ev) => String(ev._id)}
                style={{ maxHeight: 640 }}
                renderItem={({ item }) => {
                // Drop stale team UI if host switched to individual-only or cancelled the event.
                const ev: CommunityEvent = {
                  ...item,
                  myTeam:
                    item.participationMode === 'individual' || item.status === 'cancelled'
                      ? null
                      : item.myTeam || null,
                };
                const evTz = normalizeTimeZone(ev.timezone || getDeviceTimeZone());
                const starts = new Date(ev.startsAt);
                const dayNum = starts.toLocaleDateString(undefined, {
                  timeZone: evTz,
                  day: 'numeric',
                });
                const monthShort = starts
                  .toLocaleDateString(undefined, { timeZone: evTz, month: 'short' })
                  .toUpperCase();
                const timeLabel = formatEventTimeOnly(ev.startsAt, evTz);
                const competitionOn = !!ev.competition?.enabled;
                const evEnded = isEventEnded(ev);
                const regClosedByStart = isRegistrationClosed(ev);
                const regOpen =
                  ev.registrationOpen !== false &&
                  ev.status !== 'cancelled' &&
                  !evEnded &&
                  !regClosedByStart;
                const isWaitlisted = !!ev.isWaitlisted;
                const joinRequestPending = !!ev.joinRequestPending;
                const countdown = evEnded ? 'Ended' : formatEventCountdown(ev.startsAt);
                const invitePending = !!ev.myTeam?.invitePending;
                const communityApprovalPending = !!ev.myTeam?.communityApprovalPending;
                // Forming until the team has an actual event registration (Join Competition).
                const teamForming = !!(
                  ev.myTeam &&
                  !invitePending &&
                  !communityApprovalPending &&
                  !ev.isRegistered &&
                  !joinRequestPending &&
                  !isWaitlisted
                );
                const teamReady = !!(
                  ev.myTeam &&
                  (ev.isRegistered || joinRequestPending) &&
                  !invitePending
                );
                // Prefer API membership; also allow public event visibility for non-followers.
                const memberForEvent =
                  isMember ||
                  !!ev.isCommunityMember ||
                  !!ev.canManage ||
                  !!myRole ||
                  ev.visibility === 'public';
                const canRegisterSolo =
                  !ev.isRegistered &&
                  !isWaitlisted &&
                  !joinRequestPending &&
                  !ev.myTeam &&
                  memberForEvent &&
                  regOpen &&
                  ev.participationMode !== 'group';
                const canCreateTeam =
                  !ev.isRegistered &&
                  !isWaitlisted &&
                  !joinRequestPending &&
                  !ev.myTeam &&
                  memberForEvent &&
                  regOpen &&
                  ev.participationMode !== 'individual';
                const bothPathsOpen = canRegisterSolo && canCreateTeam;
                const showChat = !!(
                  ev.chatId &&
                  (ev.isRegistered || ev.canManage)
                );
                const showAnnounce = !!(
                  ev.announcementChatId &&
                  (ev.isRegistered || ev.canManage)
                );
                const showTeam = !!ev.myTeam?.chatId;
                const iconRailBg = isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.03)';
                const iconRailBorder = isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.045)';

                return (
                  <View
                    key={ev._id}
                    style={[
                      styles.eventCardPremium,
                      {
                        backgroundColor: isDark ? 'rgba(255,255,255,0.035)' : '#FFFFFF',
                        borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.07)',
                        ...Platform.select({
                          ios: {
                            shadowColor: '#0f172a',
                            shadowOpacity: isDark ? 0.25 : 0.07,
                            shadowRadius: 16,
                            shadowOffset: { width: 0, height: 6 },
                          },
                          android: { elevation: 2 },
                        }),
                      },
                    ]}
                  >
                    <View style={styles.eventHero}>
                      {(() => {
                        const rawUri = ev.coverImage || communityProfileImage || '';
                        const profileUri = /^https?:\/\//i.test(rawUri) ? rawUri : '';
                        const initial = (communityName || ev.title || '?').trim().charAt(0).toUpperCase();
                        return (
                          <View style={styles.eventProfileRail}>
                            <View
                              style={[
                                styles.eventProfileAvatar,
                                {
                                  backgroundColor: isDark
                                    ? 'rgba(56,189,248,0.18)'
                                    : 'rgba(28,115,180,0.12)',
                                  borderColor: isDark
                                    ? 'rgba(255,255,255,0.14)'
                                    : 'rgba(15,23,42,0.08)',
                                },
                              ]}
                            >
                              {profileUri ? (
                                <Image
                                  source={{
                                    uri: optimizeMediaUrl(profileUri, { width: 160, height: 160 }),
                                  }}
                                  style={styles.eventProfileImage}
                                />
                              ) : (
                                <Text
                                  style={{
                                    color: isDark ? '#38BDF8' : '#1C73B4',
                                    fontWeight: '800',
                                    fontSize: 22,
                                  }}
                                >
                                  {initial}
                                </Text>
                              )}
                            </View>
                            <View
                              style={[
                                styles.eventDateChip,
                                {
                                  backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
                                  borderColor: isDark
                                    ? 'rgba(251,191,36,0.4)'
                                    : 'rgba(217,119,6,0.28)',
                                },
                              ]}
                            >
                              <Text
                                style={[styles.eventDateChipDay, { color: isDark ? '#FBBF24' : '#B45309' }]}
                              >
                                {dayNum}
                              </Text>
                              <Text
                                style={[
                                  styles.eventDateChipMonth,
                                  { color: isDark ? '#FCD34D' : '#D97706' },
                                ]}
                              >
                                {monthShort}
                              </Text>
                            </View>
                          </View>
                        );
                      })()}

                      <View style={styles.eventHeroBody}>
                        <View style={styles.eventTitleRow}>
                          <Text style={[styles.eventTitle, { color: ink }]} numberOfLines={2}>
                            {ev.title}
                          </Text>
                          {ev.canManage ? (
                            <TouchableOpacity
                              onPress={() => {
                                setManageFeedback(null);
                                setManageEventId(ev._id);
                              }}
                              hitSlop={10}
                              style={[
                                styles.eventOverflowBtn,
                                {
                                  backgroundColor: isDark
                                    ? 'rgba(255,255,255,0.06)'
                                    : 'rgba(15,23,42,0.05)',
                                },
                              ]}
                            >
                              <Ionicons name="ellipsis-horizontal" size={16} color={muted} />
                            </TouchableOpacity>
                          ) : null}
                        </View>

                        <Text style={[styles.eventWhen, { color: muted }]} numberOfLines={2}>
                          {timeLabel}
                          {'  ·  '}
                          {MODE_LABEL[ev.participationMode] || ev.participationMode}
                          {ev.participationMode !== 'individual' && ev.teamSize
                            ? ` · ${ev.teamSize}/team`
                            : ''}
                          {ev.maxParticipants
                            ? ` · max ${ev.maxParticipants}`
                            : ''}
                          {countdown ? `  ·  ${countdown}` : ''}
                          {ev.waitlistCount ? `  ·  ${ev.waitlistCount} waitlisted` : ''}
                        </Text>
                        {ev.createdAt ? (
                          <Text style={[styles.eventWhen, { color: muted, marginTop: 2 }]} numberOfLines={1}>
                            Created{' '}
                            {new Date(ev.createdAt).toLocaleDateString(undefined, {
                              weekday: 'short',
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric',
                            })}
                          </Text>
                        ) : null}
                        {(ev.page?.name || communityName) ? (
                          <Text
                            style={[
                              styles.eventWhen,
                              { color: accent, fontWeight: '600', marginTop: 2 },
                            ]}
                            numberOfLines={1}
                          >
                            {ev.page?.name || communityName}
                          </Text>
                        ) : null}
                        <View style={styles.eventLocRow}>
                          <Ionicons name="globe-outline" size={13} color={muted} />
                          <Text style={[styles.eventWhen, { color: muted, marginTop: 0 }]} numberOfLines={1}>
                            Event timezone: {timeZoneCityLabel(evTz)} · {getTimeZoneShortName(evTz)} (
                            {getTimeZoneOffsetLabel(evTz)})
                          </Text>
                        </View>
                        <Text style={[styles.eventWhen, { color: muted, marginTop: 2 }]} numberOfLines={1}>
                          Members can join
                          {ev.visibility === 'public'
                            ? ' · Public'
                            : ev.visibility === 'private'
                              ? ' · Private'
                              : ' · Members only'}
                        </Text>

                        {ev.location?.address ? (
                          <View style={styles.eventLocRow}>
                            <Ionicons name="location-outline" size={13} color={muted} />
                            <Text style={[styles.eventWhen, { color: muted, marginTop: 0 }]} numberOfLines={1}>
                              {ev.location.address}
                            </Text>
                          </View>
                        ) : null}

                        <View style={styles.eventBadgeRow}>
                          {teamForming ? (
                            <View
                              style={[
                                styles.miniBadge,
                                {
                                  backgroundColor: isDark
                                    ? 'rgba(245,158,11,0.18)'
                                    : 'rgba(245,158,11,0.12)',
                                },
                              ]}
                            >
                              <Ionicons
                                name="people-outline"
                                size={11}
                                color={isDark ? '#FBBF24' : '#D97706'}
                              />
                              <Text
                                style={{
                                  color: isDark ? '#FBBF24' : '#B45309',
                                  fontSize: 10,
                                  fontWeight: '700',
                                }}
                              >
                                {ev.myTeam?.name
                                  ? `${ev.myTeam.name} · forming `
                                  : 'Team forming '}
                                {Math.max(1, Number(ev.myTeam?.memberCount) || 1)}/
                                {Math.max(2, Number(ev.myTeam?.expectedSize) || 2)}
                              </Text>
                            </View>
                          ) : null}
                          {ev.isRegistered || teamReady ? (
                            <View
                              style={[
                                styles.miniBadge,
                                {
                                  backgroundColor: isDark
                                    ? 'rgba(80,200,120,0.18)'
                                    : 'rgba(16,124,65,0.1)',
                                },
                              ]}
                            >
                              <Ionicons
                                name="checkmark-circle"
                                size={11}
                                color={isDark ? '#7DDEA3' : '#107C41'}
                              />
                              <Text
                                style={{
                                  color: isDark ? '#7DDEA3' : '#107C41',
                                  fontSize: 10,
                                  fontWeight: '700',
                                }}
                                numberOfLines={1}
                              >
                                {teamReady
                                  ? ev.myTeam?.name
                                    ? `${ev.myTeam.name} · ready`
                                    : 'Team ready'
                                  : ev.myTeam?.name
                                    ? `On ${ev.myTeam.name}`
                                    : 'You’re in'}
                              </Text>
                            </View>
                          ) : null}
                          {isWaitlisted ? (
                            <View
                              style={[
                                styles.miniBadge,
                                {
                                  backgroundColor: isDark
                                    ? 'rgba(245,158,11,0.18)'
                                    : 'rgba(245,158,11,0.12)',
                                },
                              ]}
                            >
                              <Ionicons
                                name="hourglass-outline"
                                size={11}
                                color={isDark ? '#FBBF24' : '#D97706'}
                              />
                              <Text
                                style={{
                                  color: isDark ? '#FBBF24' : '#B45309',
                                  fontSize: 10,
                                  fontWeight: '700',
                                }}
                              >
                                Waitlisted
                              </Text>
                            </View>
                          ) : null}
                          {competitionOn ? (
                            <View
                              style={[
                                styles.miniBadge,
                                {
                                  backgroundColor: isDark
                                    ? 'rgba(251,191,36,0.16)'
                                    : 'rgba(245,158,11,0.12)',
                                },
                              ]}
                            >
                              <Ionicons
                                name="trophy"
                                size={10}
                                color={isDark ? '#FBBF24' : '#D97706'}
                              />
                              <Text
                                style={{
                                  color: isDark ? '#FBBF24' : '#B45309',
                                  fontSize: 10,
                                  fontWeight: '700',
                                }}
                              >
                                {isQuizEventLike(ev)
                                  ? 'Quiz'
                                  : ev.competition?.scoringSystem === 'points_table'
                                    ? 'Points table'
                                    : ev.competition?.rankMode === 'judges' ||
                                        isOthersOnlyMedia(
                                          normalizeAllowedMedia(
                                            ev.competition?.allowedMedia || ev.allowedEntryMedia
                                          )
                                        )
                                      ? 'By judges'
                                      : ev.competition?.rankBy === 'views'
                                        ? 'By views'
                                        : 'By likes'}
                              </Text>
                            </View>
                          ) : null}
                          {evEnded && ev.status !== 'cancelled' ? (
                            <View
                              style={[
                                styles.miniBadge,
                                {
                                  backgroundColor: isDark
                                    ? 'rgba(148,163,184,0.18)'
                                    : 'rgba(71,85,105,0.1)',
                                },
                              ]}
                            >
                              <Ionicons
                                name="checkmark-done"
                                size={11}
                                color={isDark ? '#CBD5E1' : '#475569'}
                              />
                              <Text
                                style={{
                                  color: isDark ? '#CBD5E1' : '#475569',
                                  fontSize: 10,
                                  fontWeight: '700',
                                }}
                              >
                                Completed
                              </Text>
                            </View>
                          ) : !regOpen ? (
                            <View
                              style={[
                                styles.miniBadge,
                                {
                                  backgroundColor: isDark
                                    ? 'rgba(255,255,255,0.08)'
                                    : 'rgba(15,23,42,0.06)',
                                },
                              ]}
                            >
                              <Text style={{ color: muted, fontSize: 10, fontWeight: '700' }}>
                                {ev.status === 'cancelled'
                                  ? 'Cancelled'
                                  : regClosedByStart
                                    ? 'Registration closed'
                                    : 'Closed'}
                              </Text>
                            </View>
                          ) : null}
                        </View>
                      </View>
                    </View>

                    {(canRegisterSolo ||
                      canCreateTeam ||
                      ev.isRegistered ||
                      teamForming ||
                      teamReady ||
                      isWaitlisted ||
                      joinRequestPending ||
                      (ev.canManage && (ev.pendingJoinRequestCount || 0) > 0)) && (
                      <View style={styles.eventCtaRow}>
                        {ev.canManage && (ev.pendingJoinRequestCount || 0) > 0 ? (
                          <TouchableOpacity
                            style={[styles.eventSecondaryCta, { borderColor: hairline, flex: 1 }]}
                            onPress={async () => {
                              setRequestsEventId(ev._id);
                              try {
                                const res = await listEventJoinRequests(ev._id);
                                setEventJoinRequests(res.requests || []);
                              } catch (e: any) {
                                setError(e?.message || 'Failed to load join requests');
                                setEventJoinRequests([]);
                              }
                            }}
                          >
                            <Ionicons name="hand-left-outline" size={15} color={accent} />
                            <Text style={[styles.eventSecondaryCtaText, { color: accent }]}>
                              Requests ({ev.pendingJoinRequestCount})
                            </Text>
                          </TouchableOpacity>
                        ) : null}
                        {bothPathsOpen ? (
                          <Text
                            style={{
                              width: '100%',
                              color: muted,
                              fontSize: 12,
                              fontWeight: '600',
                              marginBottom: 2,
                            }}
                          >
                            Join as individual or create a team — pick one path.
                          </Text>
                        ) : null}
                        {invitePending ? (
                          <View
                            style={[
                              styles.eventRegisteredBar,
                              {
                                backgroundColor: isDark
                                  ? 'rgba(245,158,11,0.12)'
                                  : 'rgba(245,158,11,0.1)',
                                borderColor: isDark
                                  ? 'rgba(251,191,36,0.22)'
                                  : 'rgba(217,119,6,0.18)',
                                flex: 1,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.eventRegisteredLabel,
                                { color: isDark ? '#FBBF24' : '#B45309', flex: 1 },
                              ]}
                            >
                              Team invite pending
                              {ev.myTeam?.name ? ` for “${ev.myTeam.name}”` : ''}. Accept or
                              decline in Notifications — you can’t register solo until then.
                            </Text>
                          </View>
                        ) : null}
                        {canRegisterSolo || canCreateTeam ? (
                          <TouchableOpacity
                            style={[
                              styles.eventPrimaryCta,
                              { flex: 1 },
                              registeringEventId === ev._id ? { opacity: 0.7 } : null,
                            ]}
                            activeOpacity={0.88}
                            disabled={registeringEventId === ev._id}
                            onPress={() => openRegWizard(ev)}
                          >
                            <LinearGradient
                              colors={isDark ? ['#14B8A6', '#38BDF8'] : ['#0F766E', '#1C73B4']}
                              start={{ x: 0, y: 0 }}
                              end={{ x: 1, y: 0 }}
                              style={styles.eventPrimaryCtaInner}
                            >
                              <Ionicons
                                name={
                                  ev.visibility === 'private' ? 'hand-left-outline' : 'ticket-outline'
                                }
                                size={16}
                                color="#fff"
                              />
                              <Text style={styles.eventPrimaryCtaText}>
                                {ev.visibility === 'private'
                                  ? 'Request to join'
                                  : ev.isFull
                                    ? 'Join waitlist'
                                    : 'Register'}
                              </Text>
                            </LinearGradient>
                          </TouchableOpacity>
                        ) : null}
                        {teamForming && !canRegisterSolo && !canCreateTeam ? (
                          <View style={{ flex: 1, gap: 8 }}>
                            <View
                              style={[
                                styles.eventRegisteredBar,
                                {
                                  backgroundColor: isDark
                                    ? 'rgba(245,158,11,0.12)'
                                    : 'rgba(245,158,11,0.1)',
                                  borderColor: isDark
                                    ? 'rgba(251,191,36,0.22)'
                                    : 'rgba(217,119,6,0.18)',
                                },
                              ]}
                            >
                              <View style={styles.eventRegisteredStatus}>
                                <Ionicons
                                  name="hourglass-outline"
                                  size={16}
                                  color={isDark ? '#FBBF24' : '#D97706'}
                                />
                                <Text
                                  style={[
                                    styles.eventRegisteredLabel,
                                    { color: isDark ? '#FBBF24' : '#B45309', flex: 1 },
                                  ]}
                                >
                                  {ev.myTeam?.name ? `“${ev.myTeam.name}” · ` : ''}
                                  {(Number(ev.myTeam?.pendingCommunityCount) || 0) > 0
                                    ? `Waiting for community approval (${Math.max(1, Number(ev.myTeam?.memberCount) || 1)}/${Math.max(2, Number(ev.myTeam?.expectedSize) || 2)}).`
                                    : `Waiting for teammates (${Math.max(1, Number(ev.myTeam?.memberCount) || 1)}/${Math.max(2, Number(ev.myTeam?.expectedSize) || 2)}).`}{' '}
                                  Join Competition unlocks when everyone has accepted
                                  {((Number(ev.myTeam?.pendingCommunityCount) || 0) > 0
                                    ? ' and community approvals land'
                                    : '')}
                                  .
                                </Text>
                              </View>
                            </View>
                            {ev.myTeam?._id &&
                            ev.myTeam?.isCaptain &&
                            regOpen &&
                            ((ev.myTeam.pendingInvites?.length || 0) > 0 ||
                              (ev.myTeam.pendingCommunityApprovals?.length || 0) > 0) ? (
                              <View style={{ gap: 6 }}>
                                {(ev.myTeam.pendingInvites || []).map((p) => (
                                  <View
                                    key={`inv-${p._id}`}
                                    style={[
                                      styles.eventSecondaryCta,
                                      {
                                        borderColor: hairline,
                                        justifyContent: 'space-between',
                                      },
                                    ]}
                                  >
                                    <Text
                                      style={[styles.eventSecondaryCtaText, { color: ink, flex: 1 }]}
                                      numberOfLines={1}
                                    >
                                      {p.fullName || p.username || 'Invitee'} · pending
                                    </Text>
                                    <TouchableOpacity
                                      disabled={teamInviteBusy}
                                      onPress={() => {
                                        Alert.alert(
                                          'Cancel this invitation?',
                                          'They will be notified and can no longer accept. You can invite a replacement right away.',
                                          [
                                            { text: 'Keep', style: 'cancel' },
                                            {
                                              text: 'Cancel invitation',
                                              style: 'destructive',
                                              onPress: async () => {
                                                if (!ev.myTeam?._id) return;
                                                if (!beginTeamBusy()) return;
                                                try {
                                                  await cancelEventTeamInvite(ev.myTeam._id, {
                                                    userId: p._id,
                                                  });
                                                  await loadTab();
                                                } catch (e: any) {
                                                  setError(e?.message || 'Could not cancel invite');
                                                } finally {
                                                  endTeamBusy();
                                                }
                                              },
                                            },
                                          ]
                                        );
                                      }}
                                      hitSlop={8}
                                    >
                                      <Text style={{ color: '#E11D48', fontWeight: '700', fontSize: 12 }}>
                                        Cancel
                                      </Text>
                                    </TouchableOpacity>
                                  </View>
                                ))}
                                {(ev.myTeam.pendingCommunityApprovals || []).map((p) => (
                                  <View
                                    key={`com-${p._id}`}
                                    style={[
                                      styles.eventSecondaryCta,
                                      {
                                        borderColor: hairline,
                                        justifyContent: 'space-between',
                                      },
                                    ]}
                                  >
                                    <Text
                                      style={[styles.eventSecondaryCtaText, { color: ink, flex: 1 }]}
                                      numberOfLines={1}
                                    >
                                      {p.fullName || p.username || 'Invitee'} · community approval
                                    </Text>
                                    <TouchableOpacity
                                      disabled={teamInviteBusy}
                                      onPress={() => {
                                        Alert.alert(
                                          'Cancel this invitation?',
                                          'They will be notified and removed from the wait for community approval. You can invite a replacement right away.',
                                          [
                                            { text: 'Keep', style: 'cancel' },
                                            {
                                              text: 'Cancel invitation',
                                              style: 'destructive',
                                              onPress: async () => {
                                                if (!ev.myTeam?._id) return;
                                                if (!beginTeamBusy()) return;
                                                try {
                                                  await cancelEventTeamInvite(ev.myTeam._id, {
                                                    userId: p._id,
                                                  });
                                                  await loadTab();
                                                } catch (e: any) {
                                                  setError(e?.message || 'Could not cancel invite');
                                                } finally {
                                                  endTeamBusy();
                                                }
                                              },
                                            },
                                          ]
                                        );
                                      }}
                                      hitSlop={8}
                                    >
                                      <Text style={{ color: '#E11D48', fontWeight: '700', fontSize: 12 }}>
                                        Cancel
                                      </Text>
                                    </TouchableOpacity>
                                  </View>
                                ))}
                              </View>
                            ) : null}
                            {ev.myTeam?._id && ev.myTeam?.isCaptain ? (
                              <>
                                <TouchableOpacity
                                  style={[
                                    styles.eventPrimaryCta,
                                    !ev.myTeam.canJoinCompetition || teamInviteBusy || !regOpen
                                      ? { opacity: 0.55 }
                                      : null,
                                  ]}
                                  disabled={
                                    !ev.myTeam.canJoinCompetition || teamInviteBusy || !regOpen
                                  }
                                  onPress={async () => {
                                    if (!ev.myTeam?._id || !ev.myTeam.canJoinCompetition) return;
                                    if (!beginTeamBusy()) return;
                                    try {
                                      await joinCompetitionForTeam(ev.myTeam._id);
                                      await loadTab();
                                    } catch (e: any) {
                                      setError(e?.message || 'Could not join competition');
                                    } finally {
                                      endTeamBusy();
                                    }
                                  }}
                                >
                                  <LinearGradient
                                    colors={
                                      isDark ? ['#14B8A6', '#38BDF8'] : ['#0F766E', '#1C73B4']
                                    }
                                    start={{ x: 0, y: 0 }}
                                    end={{ x: 1, y: 0 }}
                                    style={styles.eventPrimaryCtaInner}
                                  >
                                    {teamInviteBusy ? (
                                      <ActivityIndicator color="#fff" size="small" />
                                    ) : (
                                      <Ionicons
                                        name="checkmark-circle-outline"
                                        size={16}
                                        color="#fff"
                                      />
                                    )}
                                    <Text style={styles.eventPrimaryCtaText}>Join Competition</Text>
                                  </LinearGradient>
                                </TouchableOpacity>
                                {!ev.myTeam.canJoinCompetition ? (
                                  <Text style={{ color: muted, fontSize: 11, lineHeight: 15 }}>
                                    {regOpen
                                      ? 'Join Competition stays disabled until every teammate accepts and any community approvals land.'
                                      : 'Competition started — invitations and replacements are closed.'}
                                  </Text>
                                ) : null}
                              </>
                            ) : null}
                            {ev.myTeam?._id && ev.myTeam?.isCaptain && regOpen ? (
                              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                                {(Number(ev.myTeam?.pendingCount) || 0) +
                                  (Number(ev.myTeam?.pendingCommunityCount) || 0) >
                                0 ? (
                                  <TouchableOpacity
                                    style={[
                                      styles.eventSecondaryCta,
                                      { borderColor: hairline, flexGrow: 1 },
                                    ]}
                                    disabled={teamInviteBusy}
                                    onPress={() => {
                                      Alert.alert(
                                        'Cancel all pending invites?',
                                        'Invitees will be notified and can no longer accept. You can invite replacements right away.',
                                        [
                                          { text: 'Keep', style: 'cancel' },
                                          {
                                            text: 'Cancel all',
                                            style: 'destructive',
                                            onPress: async () => {
                                              if (!ev.myTeam?._id) return;
                                              if (!beginTeamBusy()) return;
                                              try {
                                                await cancelEventTeamInvite(ev.myTeam._id);
                                                await loadTab();
                                              } catch (e: any) {
                                                setError(e?.message || 'Could not cancel invites');
                                              } finally {
                                                endTeamBusy();
                                              }
                                            },
                                          },
                                        ]
                                      );
                                    }}
                                  >
                                    <Text style={[styles.eventSecondaryCtaText, { color: muted }]}>
                                      Cancel all
                                    </Text>
                                  </TouchableOpacity>
                                ) : null}
                                {(Number(ev.myTeam?.openInviteSlots) || 0) > 0 ? (
                                <TouchableOpacity
                                  style={[
                                    styles.eventSecondaryCta,
                                    { borderColor: hairline, flexGrow: 1 },
                                  ]}
                                  onPress={() => {
                                    setTeamInviteMode('replace');
                                    setTeamEventId(ev._id);
                                    setTeamName(ev.myTeam?.name || '');
                                    setTeamSize(
                                      String(ev.myTeam?.expectedSize || ev.teamSize || 2)
                                    );
                                    setTeamMemberIds([]);
                                    setTeamSearch('');
                                    setTeamCandidates([]);
                                  }}
                                >
                                  <Ionicons name="refresh-outline" size={15} color={accent} />
                                  <Text style={[styles.eventSecondaryCtaText, { color: accent }]}>
                                    Invite replacement
                                  </Text>
                                </TouchableOpacity>
                                ) : null}
                                {ev.participationMode === 'both' ||
                                ev.participationMode === 'group' ? (
                                  <TouchableOpacity
                                    style={[
                                      styles.eventSecondaryCta,
                                      { borderColor: hairline, flexGrow: 1 },
                                    ]}
                                    disabled={teamInviteBusy}
                                    onPress={() => {
                                      const switchSolo = ev.participationMode === 'both';
                                      Alert.alert(
                                        switchSolo ? 'Switch to individual?' : 'Withdraw team?',
                                        switchSolo
                                          ? 'This withdraws the team and expires pending invites so you can Register solo.'
                                          : 'This withdraws the team and expires pending invites.',
                                        [
                                          { text: 'Keep team', style: 'cancel' },
                                          {
                                            text: switchSolo ? 'Switch to individual' : 'Withdraw',
                                            style: 'destructive',
                                            onPress: async () => {
                                              if (!ev.myTeam?._id) return;
                                              if (!beginTeamBusy()) return;
                                              try {
                                                await withdrawEventTeam(ev.myTeam._id);
                                                await loadTab();
                                              } catch (e: any) {
                                                setError(e?.message || 'Could not withdraw team');
                                              } finally {
                                                endTeamBusy();
                                              }
                                            },
                                          },
                                        ]
                                      );
                                    }}
                                  >
                                    <Text style={[styles.eventSecondaryCtaText, { color: muted }]}>
                                      {ev.participationMode === 'both'
                                        ? 'Switch to individual'
                                        : 'Withdraw team'}
                                    </Text>
                                  </TouchableOpacity>
                                ) : null}
                              </View>
                            ) : ev.myTeam?._id &&
                              !ev.myTeam?.isCaptain &&
                              !invitePending ? (
                              <TouchableOpacity
                                style={[
                                  styles.eventSecondaryCta,
                                  { borderColor: hairline },
                                ]}
                                disabled={teamInviteBusy}
                                onPress={() => {
                                  Alert.alert(
                                    'Leave this team?',
                                    ev.participationMode === 'both'
                                      ? 'You can register as an individual after leaving.'
                                      : 'You will leave this forming team.',
                                    [
                                      { text: 'Stay', style: 'cancel' },
                                      {
                                        text: 'Leave team',
                                        style: 'destructive',
                                        onPress: async () => {
                                          if (!ev.myTeam?._id) return;
                                          if (!beginTeamBusy()) return;
                                          try {
                                            await leaveEventTeam(ev.myTeam._id);
                                            await loadTab();
                                          } catch (e: any) {
                                            setError(e?.message || 'Could not leave team');
                                          } finally {
                                            endTeamBusy();
                                          }
                                        },
                                      },
                                    ]
                                  );
                                }}
                              >
                                <Text style={[styles.eventSecondaryCtaText, { color: muted }]}>
                                  {ev.participationMode === 'both'
                                    ? 'Leave team · go solo'
                                    : 'Leave team'}
                                </Text>
                              </TouchableOpacity>
                            ) : null}
                          </View>
                        ) : null}
                        {(ev.isRegistered ||
                          (teamReady && !joinRequestPending) ||
                          isWaitlisted ||
                          joinRequestPending) &&
                        !canRegisterSolo &&
                        !canCreateTeam &&
                        !teamForming &&
                        !invitePending ? (
                          <View
                            style={[
                              styles.eventRegisteredBar,
                              {
                                backgroundColor: isDark
                                  ? isWaitlisted || joinRequestPending
                                    ? 'rgba(245,158,11,0.12)'
                                    : 'rgba(80,200,120,0.12)'
                                  : isWaitlisted || joinRequestPending
                                    ? 'rgba(245,158,11,0.1)'
                                    : 'rgba(16,124,65,0.08)',
                                borderColor: isDark
                                  ? isWaitlisted || joinRequestPending
                                    ? 'rgba(251,191,36,0.22)'
                                    : 'rgba(125,222,163,0.22)'
                                  : isWaitlisted || joinRequestPending
                                    ? 'rgba(217,119,6,0.18)'
                                    : 'rgba(16,124,65,0.16)',
                              },
                            ]}
                          >
                            <View style={styles.eventRegisteredStatus}>
                              <Ionicons 
                                name={
                                  isWaitlisted || joinRequestPending
                                    ? 'hourglass-outline'
                                    : 'checkmark-circle'
                                }
                                size={16}
                                color={
                                  isWaitlisted || joinRequestPending
                                    ? isDark
                                      ? '#FBBF24'
                                      : '#D97706'
                                    : isDark
                                      ? '#7DDEA3'
                                      : '#107C41'
                                }
                              />
                              <Text
                                style={[
                                  styles.eventRegisteredLabel,
                                  {
                                    color: isWaitlisted || joinRequestPending
                                      ? isDark
                                        ? '#FBBF24'
                                        : '#B45309'
                                      : isDark
                                        ? '#7DDEA3'
                                        : '#107C41',
                                  },
                                ]}
                                numberOfLines={1}
                              >
                                {joinRequestPending
                                  ? 'Pending host approval'
                                  : isWaitlisted
                                    ? 'On waitlist'
                                    : "You're registered"}
                              </Text>
                            </View>
                            <TouchableOpacity
                              style={[
                                styles.eventLeaveBtn,
                                {
                                  backgroundColor: isDark
                                    ? 'rgba(255,255,255,0.08)'
                                    : 'rgba(15,23,42,0.06)',
                                },
                              ]}
                              onPress={() => {
                                confirmDestructive(
                                  joinRequestPending
                                    ? 'Cancel join request?'
                                    : isWaitlisted
                                      ? 'Leave waitlist?'
                                      : ev.participationMode === 'both' && !ev.myTeam
                                        ? 'Leave individual registration?'
                                        : 'Leave event?',
                                  joinRequestPending
                                    ? 'Your request to join will be withdrawn.'
                                    : isWaitlisted
                                      ? 'You will lose your place on the waitlist.'
                                      : ev.participationMode === 'both' && !ev.myTeam
                                        ? 'You can create a team afterward. Pick one path: individual or team.'
                                        : 'You will leave this event. You can register again if seats remain.',
                                  joinRequestPending ? 'Cancel request' : 'Leave',
                                  async () => {
                                    try {
                                      await leaveCommunityEvent(ev._id);
                                      await loadTab();
                                    } catch (e: any) {
                                      setError(e?.message || 'Failed to leave');
                                    }
                                  }
                                );
                              }}
                              activeOpacity={0.75}
                              hitSlop={6}
                              accessibilityLabel={
                                joinRequestPending
                                  ? 'Cancel join request'
                                  : isWaitlisted
                                    ? 'Leave waitlist'
                                    : 'Leave event'
                              }
                            >
                              <Text style={[styles.eventLeaveBtnText, { color: muted }]}>
                                {joinRequestPending
                                  ? 'Cancel'
                                  : ev.participationMode === 'both' && !ev.myTeam && !isWaitlisted
                                    ? 'Leave · team'
                                    : 'Leave'}
                              </Text>
                            </TouchableOpacity>
                          </View>
                        ) : null}
                      </View>
                    )}

                    {/* Primary path into gallery + submit — easy to miss in the icon rail alone */}
                    {teamForming && competitionOn && !ev.canManage ? (
                      <View
                        style={{
                          marginTop: 8,
                          paddingHorizontal: 12,
                          paddingVertical: 10,
                          borderRadius: 12,
                          borderWidth: StyleSheet.hairlineWidth,
                          borderColor: hairline,
                          backgroundColor: isDark
                            ? 'rgba(245,158,11,0.08)'
                            : 'rgba(245,158,11,0.08)',
                        }}
                      >
                        <Text style={{ color: muted, fontSize: 12, lineHeight: 17 }}>
                          Competition entry unlocks when your full team has joined (
                          {Math.max(1, Number(ev.myTeam?.memberCount) || 1)}/
                          {Math.max(2, Number(ev.myTeam?.expectedSize) || 2)} accepted).
                        </Text>
                      </View>
                    ) : null}
                    {(competitionOn || ev.canManage) &&
                    !teamForming &&
                    (ev.isRegistered || teamReady || ev.canManage || isWaitlisted) ? (
                      <TouchableOpacity
                        style={styles.eventPrimaryCta}
                        activeOpacity={0.88}
                        onPress={() => void openEventCompetition(ev._id)}
                        accessibilityLabel="Open event entries"
                      >
                        <LinearGradient
                          colors={['#50C878', '#0F766E']}
                          start={{ x: 0, y: 0 }}
                          end={{ x: 1, y: 0 }}
                          style={styles.eventPrimaryCtaInner}
                        >
                          <Ionicons name="trophy" size={16} color="#fff" />
                          <Text style={styles.eventPrimaryCtaText}>
                            {competitionOn
                              ? 'Open event entries'
                              : 'Set up competition'}
                          </Text>
                          <Ionicons name="chevron-forward" size={16} color="#fff" />
                        </LinearGradient>
                      </TouchableOpacity>
                    ) : null}

                    <View
                      style={[
                        styles.eventIconRail,
                        { backgroundColor: iconRailBg, borderColor: iconRailBorder },
                      ]}
                    >
                      {showChat ? (
                        <TouchableOpacity
                          style={styles.eventIconBtn}
                          onPress={() => {
                            roomUnread.clear(ev.chatId!);
                            openChat(ev.chatId!);
                          }}
                          accessibilityLabel={
                            roomUnread.counts[ev.chatId!]
                              ? `Event chat, ${roomUnread.counts[ev.chatId!]} unread`
                              : 'Event chat'
                          }
                        >
                          <View>
                            <Ionicons name="chatbubble-ellipses-outline" size={18} color={muted} />
                            <UnreadBadge count={roomUnread.counts[ev.chatId!]} />
                          </View>
                          <Text
                            style={[
                              styles.eventIconLabel,
                              { color: roomUnread.counts[ev.chatId!] ? (isDark ? '#E2E8F0' : '#0F172A') : muted },
                              roomUnread.counts[ev.chatId!] ? { fontWeight: '800' } : null,
                            ]}
                          >
                            Chat
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                      {showTeam ? (
                        <TouchableOpacity
                          style={styles.eventIconBtn}
                          onPress={() => {
                            roomUnread.clear(String(ev.myTeam!.chatId));
                            openChat(String(ev.myTeam!.chatId));
                          }}
                          accessibilityLabel={
                            roomUnread.counts[String(ev.myTeam!.chatId)]
                              ? `Team chat, ${roomUnread.counts[String(ev.myTeam!.chatId)]} unread`
                              : 'Team chat'
                          }
                        >
                          <View>
                            <Ionicons name="people-outline" size={18} color={muted} />
                            <UnreadBadge count={roomUnread.counts[String(ev.myTeam!.chatId)]} />
                          </View>
                          <Text
                            style={[
                              styles.eventIconLabel,
                              {
                                color: roomUnread.counts[String(ev.myTeam!.chatId)]
                                  ? (isDark ? '#E2E8F0' : '#0F172A')
                                  : muted,
                              },
                              roomUnread.counts[String(ev.myTeam!.chatId)] ? { fontWeight: '800' } : null,
                            ]}
                          >
                            Team
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                      {showAnnounce ? (
                        <TouchableOpacity
                          style={styles.eventIconBtn}
                          onPress={() => {
                            roomUnread.clear(ev.announcementChatId!);
                            openChat(ev.announcementChatId!);
                          }}
                          accessibilityLabel={
                            roomUnread.counts[ev.announcementChatId!]
                              ? `Announcements, ${roomUnread.counts[ev.announcementChatId!]} unread`
                              : 'Announcements'
                          }
                        >
                          <View>
                            <Ionicons name="megaphone-outline" size={18} color={muted} />
                            <UnreadBadge count={roomUnread.counts[ev.announcementChatId!]} />
                          </View>
                          <Text
                            style={[
                              styles.eventIconLabel,
                              {
                                color: roomUnread.counts[ev.announcementChatId!]
                                  ? (isDark ? '#E2E8F0' : '#0F172A')
                                  : muted,
                              },
                              roomUnread.counts[ev.announcementChatId!] ? { fontWeight: '800' } : null,
                            ]}
                          >
                            Announce
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                      <TouchableOpacity
                        style={styles.eventIconBtn}
                        onPress={() => openEventCompetition(ev._id)}
                        accessibilityLabel="Event entries"
                      >
                        <Ionicons
                          name={competitionOn ? 'trophy' : 'trophy-outline'}
                          size={18}
                          color={muted}
                        />
                        <Text style={[styles.eventIconLabel, { color: muted }]}>
                          {competitionOn ? 'Entries' : 'Compete'}
                        </Text>
                      </TouchableOpacity>
                      {ev.canManage ? (
                        <TouchableOpacity
                          style={styles.eventIconBtn}
                          onPress={() => setManageEventId(ev._id)}
                          accessibilityLabel="Manage event"
                        >
                          <Ionicons name="settings-outline" size={18} color={muted} />
                          <Text style={[styles.eventIconLabel, { color: muted }]}>Manage</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </View>
                );
              }}
              />
            )}
          </View>
        ) : null}

        {!(loading && members.length === 0) && tab === 'find' ? (
          <View style={styles.list}>
            <FindTravelersPanel pageId={pageId} />
            {canManageStaff && staff.length > 0 ? (
              <View style={{ marginBottom: 10 }}>
                <Text style={[styles.rowMeta, { color: muted, marginBottom: 6, fontWeight: '700' }]}>
                  Staff · unlimited admins & moderators
                </Text>
                {staff.map((s) => (
                  <View key={s.userId} style={[styles.row, { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: hairline }]}>
                    <View style={[styles.avatar, { backgroundColor: isDark ? 'rgba(56,189,248,0.16)' : 'rgba(28,115,180,0.12)' }]}>
                      <Text style={{ color: accent, fontWeight: '700', fontSize: 14 }}>
                        {(s.user?.fullName || s.user?.username || '?').charAt(0).toUpperCase()}
                      </Text>
                    </View>
                    <View style={styles.rowBody}>
                      <Text style={[styles.rowTitle, { color: ink }]} numberOfLines={1}>
                        {s.user?.fullName || s.user?.username || 'Staff'}
                      </Text>
                      <Text style={[styles.rowMeta, { color: muted }]}>{s.role}</Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => {
                        confirmDestructive(
                          'Revoke staff role?',
                          `${s.user?.fullName || s.user?.username || 'This member'} will lose ${s.role} access.`,
                          'Revoke',
                          async () => {
                            try {
                              await revokeCommunityRole(pageId, s.userId);
                              await refreshRoles();
                              await loadTab();
                            } catch (e: any) {
                              setError(e?.message || 'Failed to revoke');
                            }
                          }
                        );
                      }}
                      style={[styles.ghostChip, { borderColor: hairline }]}
                    >
                      <Text style={{ color: theme.colors.error, fontSize: 11, fontWeight: '700' }}>Revoke</Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            ) : null}
            <View style={[styles.searchBar, { borderColor: hairline, backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.03)' }]}>
              <Ionicons name="search" size={16} color={muted} />
              <TextInput
                value={findQuery}
                onChangeText={setFindQuery}
                placeholder={canManageStaff ? 'Quick search by name (staff tools)' : 'Search members by name'}
                placeholderTextColor={muted}
                style={[styles.searchInput, { color: ink }]}
                onSubmitEditing={() => void loadTab()}
                returnKeyType="search"
              />
              <TouchableOpacity onPress={() => void loadTab()} hitSlop={8}>
                <Text style={{ color: accent, fontWeight: '700', fontSize: 13 }}>Search</Text>
              </TouchableOpacity>
            </View>
            {members.length === 0 ? (
              <EmptyState
                icon="people-outline"
                title="No name matches"
                subtitle="Use Find Members above for language and travel filters, or try another name."
              />
            ) : (
              <FlashList
                data={members}
                keyExtractor={(item) => String(item._id)}
                style={{ maxHeight: 560 }}
                renderItem={({ item, index }) => {
                const role = item.communityRole || 'member';
                const isStaff = role === 'admin' || role === 'moderator';
                return (
                  <View
                    key={item._id}
                    style={[
                      styles.row,
                      index < members.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: hairline },
                    ]}
                  >
                    <TouchableOpacity
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}
                      onPress={() => router.push(`/profile/${item._id}` as any)}
                      activeOpacity={0.7}
                    >
                      <View style={[styles.avatar, { backgroundColor: isDark ? 'rgba(56,189,248,0.16)' : 'rgba(28,115,180,0.12)' }]}>
                        <Text style={{ color: accent, fontWeight: '700', fontSize: 14 }}>
                          {(item.fullName || item.username || '?').charAt(0).toUpperCase()}
                        </Text>
                      </View>
                      <View style={styles.rowBody}>
                        <Text style={[styles.rowTitle, { color: ink }]} numberOfLines={1}>
                          {item.fullName || item.username}
                        </Text>
                        <Text style={[styles.rowMeta, { color: muted }]}>
                          @{item.username} · {role}
                        </Text>
                      </View>
                    </TouchableOpacity>
                    {canManageStaff && role === 'member' ? (
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        <TouchableOpacity
                          onPress={async () => {
                            try {
                              await assignCommunityRole(pageId, item._id, 'admin');
                              await refreshRoles();
                              await loadTab();
                            } catch (e: any) {
                              setError(e?.message || 'Failed');
                            }
                          }}
                          style={[styles.ghostChip, { borderColor: hairline }]}
                        >
                          <Text style={{ color: accent, fontSize: 11, fontWeight: '700' }}>Admin</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={async () => {
                            try {
                              await assignCommunityRole(pageId, item._id, 'moderator');
                              await refreshRoles();
                              await loadTab();
                            } catch (e: any) {
                              setError(e?.message || 'Failed');
                            }
                          }}
                          style={[styles.ghostChip, { borderColor: hairline }]}
                        >
                          <Text style={{ color: muted, fontSize: 11, fontWeight: '700' }}>Mod</Text>
                        </TouchableOpacity>
                      </View>
                    ) : canManageStaff && isStaff ? (
                      <TouchableOpacity
                        onPress={() => {
                          confirmDestructive(
                            'Revoke staff role?',
                            `${item.fullName || item.username || 'This member'} will lose staff access.`,
                            'Revoke',
                            async () => {
                              try {
                                await revokeCommunityRole(pageId, item._id);
                                await refreshRoles();
                                await loadTab();
                              } catch (e: any) {
                                setError(e?.message || 'Failed');
                              }
                            }
                          );
                        }}
                        style={[styles.ghostChip, { borderColor: hairline }]}
                      >
                        <Text style={{ color: theme.colors.error, fontSize: 11, fontWeight: '700' }}>Revoke</Text>
                      </TouchableOpacity>
                    ) : (
                      <Ionicons name="chevron-forward" size={16} color={muted} />
                    )}
                  </View>
                );
              }}
              />
            )}
          </View>
        ) : null}
      </View>
      ) : null}

      {/* Create chat modal */}
      <Modal
        visible={createChatOpen}
        transparent
        animationType="fade"
        onRequestClose={() => {
          Keyboard.dismiss();
          setCreateChatOpen(false);
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{ flex: 1 }}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
        >
          <View style={[styles.modalOverlay, styles.modalOverlaySheet]}>
            <Pressable
              style={styles.modalBackdropHit}
              onPress={() => {
                Keyboard.dismiss();
                setCreateChatOpen(false);
              }}
              accessibilityLabel="Close"
            />
            <View
              style={[
                styles.modalCard,
                styles.modalCardSheet,
                { backgroundColor: theme.colors.surface },
              ]}
            >
              <View style={styles.modalHeaderRow}>
                <Text style={[styles.modalTitle, { color: ink, marginBottom: 0, flex: 1 }]}>
                  New group chat
                </Text>
                <TouchableOpacity
                  onPress={() => setCreateChatOpen(false)}
                  hitSlop={10}
                  style={[
                    styles.modalCloseBtn,
                    {
                      backgroundColor: isDark
                        ? 'rgba(255,255,255,0.08)'
                        : 'rgba(15,23,42,0.06)',
                    },
                  ]}
                  accessibilityLabel="Close"
                >
                  <Ionicons name="close" size={18} color={muted} />
                </TouchableOpacity>
              </View>
              <ScrollView
                style={styles.modalScroll}
                contentContainerStyle={styles.modalScrollContent}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                showsVerticalScrollIndicator={false}
              >
                <Text style={[styles.modalHint, { color: muted }]}>
                  Name the space and choose who can join.
                </Text>
                <TextInput
                  value={chatName}
                  onChangeText={setChatName}
                  placeholder="Chat name"
                  placeholderTextColor={muted}
                  style={[
                    styles.input,
                    {
                      color: ink,
                      borderColor: hairline,
                      backgroundColor: isDark
                        ? 'rgba(255,255,255,0.04)'
                        : 'rgba(15,23,42,0.03)',
                    },
                  ]}
                />
                <View style={styles.rowWrap}>
                  {(['public', 'request', 'invite'] as const).map((p) => (
                    <TouchableOpacity
                      key={p}
                      onPress={() => setChatPrivacy(p)}
                      style={[
                        styles.chip,
                        { borderColor: hairline },
                        chatPrivacy === p && { backgroundColor: accent, borderColor: accent },
                      ]}
                    >
                      <Text
                        style={{
                          color: chatPrivacy === p ? '#fff' : ink,
                          fontSize: 12,
                          fontWeight: '600',
                        }}
                      >
                        {PRIVACY_LABEL[p]}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
                {chatPrivacy === 'request' ? (
                  <>
                    <TouchableOpacity
                      onPress={() => setChatProof((v) => !v)}
                      style={styles.rowWrap}
                    >
                      <Ionicons
                        name={chatProof ? 'checkbox' : 'square-outline'}
                        size={18}
                        color={accent}
                      />
                      <Text style={{ color: ink, marginLeft: 8 }}>Require proof</Text>
                    </TouchableOpacity>
                    {chatProof ? (
                      <TextInput
                        value={chatProofPrompt}
                        onChangeText={setChatProofPrompt}
                        placeholder="Proof prompt (e.g. upload student ID)"
                        placeholderTextColor={muted}
                        style={[styles.input, { color: ink, borderColor: hairline }]}
                      />
                    ) : null}
                  </>
                ) : null}
                <TouchableOpacity
                  style={[styles.primaryBtn, { backgroundColor: accent }]}
                  onPress={handleCreateChat}
                >
                  <Text style={styles.primaryBtnText}>Create chat</Text>
                </TouchableOpacity>
              </ScrollView>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Create / edit event modal — only closes via X or successful save */}
      <Modal
        visible={createEventOpen}
        transparent
        animationType="fade"
        onRequestClose={() => {
          // Android back: dismiss keyboard only — don't abandon the draft.
          Keyboard.dismiss();
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{ flex: 1 }}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
        >
          <View style={[styles.modalOverlay, styles.modalOverlaySheet]}>
            <Pressable
              style={styles.modalBackdropHit}
              onPress={Keyboard.dismiss}
              accessibilityLabel="Dismiss keyboard"
            />
            <View
              style={[
                styles.modalCard,
                styles.modalCardSheet,
                { backgroundColor: theme.colors.surface },
              ]}
            >
              <EventCreateHero
                isDark={isDark}
                ink={ink}
                editing={!!editingEventId}
                step={createEventStep}
                closeDisabled={savingEvent}
                onClose={() => {
                  if (savingEventRef.current) return;
                  Keyboard.dismiss();
                  setCreateEventOpen(false);
                  resetEventForm();
                }}
              />

              <EventWizardSteps
                isDark={isDark}
                steps={['Basics', 'Join', 'Compete']}
                current={createEventStep}
                muted={muted}
                onPressStep={(idx) => goToEventStep(idx as EventFormStep)}
              />

              {editingEventId ? (
                <Text style={{ color: muted, fontSize: 11, lineHeight: 15, marginHorizontal: 16, marginBottom: 6 }}>
                  {editAfterStartLocked
                    ? 'The event has started. Changes you save are announced in the event chat so everyone stays informed.'
                    : 'When you save, everyone in the event chat gets a message listing what changed (time, venue, rules…).'}
                </Text>
              ) : null}
              {createEventFeedback ? (
                <View
                  style={[
                    styles.softAlert,
                    {
                      backgroundColor: isDark ? 'rgba(239,68,68,0.12)' : 'rgba(254,226,226,0.9)',
                      borderColor: isDark ? 'rgba(248,113,113,0.3)' : 'rgba(239,68,68,0.25)',
                      marginHorizontal: 16,
                      marginTop: 4,
                      marginBottom: 6,
                    },
                  ]}
                >
                  <Ionicons name="alert-circle-outline" size={16} color="#EF4444" />
                  <Text style={{ flex: 1, color: ink, fontSize: 12, lineHeight: 17 }}>
                    {createEventFeedback}
                  </Text>
                </View>
              ) : null}
              <ScrollView
                ref={createEventScrollRef}
                style={styles.modalScroll}
                contentContainerStyle={[
                  styles.modalScrollContent,
                  { paddingBottom: 28 + (createEventOpen ? keyboardPad : 0) },
                ]}
                showsVerticalScrollIndicator
                keyboardShouldPersistTaps="always"
                keyboardDismissMode="on-drag"
                automaticallyAdjustKeyboardInsets
                nestedScrollEnabled
                bounces
                scrollEventThrottle={16}
              >
              {createEventStep === 0 ? (
              <>
              <View
                style={[
                  styles.formSection,
                  {
                    borderColor: evHairline,
                    backgroundColor: evSectionBg,
                  },
                ]}
              >
                <Text style={[styles.formSectionTitle, { color: evAccentText }]}>Basics</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 }}>
                  <TouchableOpacity
                    onPress={pickEventCoverImage}
                    disabled={eventCoverUploading || loading}
                    activeOpacity={0.85}
                    style={{
                      width: 72,
                      height: 72,
                      borderRadius: 18,
                      overflow: 'hidden',
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: evHairline,
                      backgroundColor: isDark ? 'rgba(80,200,120,0.16)' : 'rgba(80,200,120,0.1)',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {eventCoverPreviewUri ||
                    (!eventCoverCleared && communityProfileImage && /^https?:\/\//i.test(communityProfileImage)) ? (
                      <Image
                        source={{
                          uri: optimizeMediaUrl(
                            eventCoverPreviewUri || communityProfileImage || '',
                            { width: 160, height: 160 }
                          ),
                        }}
                        style={{ width: '100%', height: '100%' }}
                      />
                    ) : (
                      <Ionicons name="image-outline" size={26} color={muted} />
                    )}
                    {eventCoverUploading ? (
                      <View
                        style={{
                          ...StyleSheet.absoluteFill,
                          backgroundColor: 'rgba(15,23,42,0.45)',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <ActivityIndicator color="#fff" />
                      </View>
                    ) : null}
                  </TouchableOpacity>
                  <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
                    <Text style={{ color: ink, fontWeight: '700', fontSize: 13 }}>Event image</Text>
                    <Text style={{ color: muted, fontSize: 11, lineHeight: 15 }}>
                      Optional. Defaults to the community profile photo if you skip this.
                    </Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      <TouchableOpacity
                        onPress={pickEventCoverImage}
                        disabled={eventCoverUploading || loading}
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                          borderRadius: 999,
                          backgroundColor: isDark ? 'rgba(80,200,120,0.18)' : 'rgba(80,200,120,0.1)',
                        }}
                      >
                        <Text style={{ color: isDark ? '#50C878' : '#16A34A', fontWeight: '700', fontSize: 12 }}>
                          {eventCoverPreviewUri ? 'Change' : 'Upload'}
                        </Text>
                      </TouchableOpacity>
                      {eventCoverPreviewUri || eventCoverStorageKey ? (
                        <TouchableOpacity
                          onPress={clearEventCoverImage}
                          disabled={eventCoverUploading || loading}
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 6,
                            borderRadius: 999,
                            backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.05)',
                          }}
                        >
                          <Text style={{ color: muted, fontWeight: '700', fontSize: 12 }}>Use community photo</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </View>
                </View>
                {(() => {
                  const titleCheck = validateEventTitle(eventTitle);
                  const showTitleError =
                    !titleCheck.ok && (eventShowErrors || eventTitle.trim().length > 0);
                  const descCheck = validateEventDescription(eventDescription);
                  const showDescError = !descCheck.ok && eventDescription.trim().length > 0;
                  const errColor = theme.colors.error;
                  return (
                    <>
                      <TextInput
                        value={eventTitle}
                        onChangeText={(t) => {
                          setEventTitle(t);
                          setCreateEventFeedback(null);
                        }}
                        placeholder="Event title *"
                        placeholderTextColor={muted}
                        maxLength={EVENT_LIMITS.TITLE_MAX}
                        autoCapitalize="sentences"
                        returnKeyType="next"
                        style={[
                          styles.input,
                          {
                            color: ink,
                            borderColor: showTitleError ? errColor : evHairline,
                            marginBottom: 4,
                          },
                        ]}
                      />
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
                        <Text style={{ flex: 1, color: showTitleError ? errColor : muted, fontSize: 11, lineHeight: 15 }}>
                          {showTitleError && !titleCheck.ok ? titleCheck.error : 'Required · at least 3 characters'}
                        </Text>
                        <Text style={{ color: muted, fontSize: 11 }}>
                          {eventTitle.length}/{EVENT_LIMITS.TITLE_MAX}
                        </Text>
                      </View>
                      <TextInput
                        value={eventDescription}
                        onChangeText={(t) => {
                          setEventDescription(t);
                          setCreateEventFeedback(null);
                        }}
                        placeholder="Description for members (optional)"
                        placeholderTextColor={muted}
                        multiline
                        maxLength={EVENT_LIMITS.DESCRIPTION_MAX}
                        style={[
                          styles.input,
                          {
                            color: ink,
                            borderColor: showDescError ? errColor : evHairline,
                            minHeight: 72,
                            textAlignVertical: 'top',
                            marginBottom: 4,
                          },
                        ]}
                      />
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                        <Text style={{ flex: 1, color: showDescError ? errColor : muted, fontSize: 11, lineHeight: 15 }}>
                          {showDescError && !descCheck.ok ? descCheck.error : ' '}
                        </Text>
                        <Text style={{ color: muted, fontSize: 11 }}>
                          {eventDescription.length}/{EVENT_LIMITS.DESCRIPTION_MAX}
                        </Text>
                      </View>
                    </>
                  );
                })()}
              </View>

              <View
                style={[
                  styles.formSection,
                  {
                    borderColor: evHairline,
                    backgroundColor: evSectionBg,
                  },
                ]}
              >
                <Text style={[styles.formSectionTitle, { color: evAccentText }]}>When & where</Text>
                {editAfterStartLocked ? (
                  <Text style={{ color: muted, fontSize: 11, marginBottom: 8, lineHeight: 16 }}>
                    Start and end times are locked — the event has already started.
                  </Text>
                ) : null}
                <DateTimeField
                  accentColor={evAccent}
                  label="Starts"
                  mode="datetime"
                  value={eventStarts}
                  onChange={(next) => {
                    if (!next) return;
                    setCreateEventFeedback(null);
                    // Keep the event length when the start moves; never leave end <= start.
                    const span =
                      eventStarts && eventEnds && eventEnds.getTime() > eventStarts.getTime()
                        ? eventEnds.getTime() - eventStarts.getTime()
                        : 2 * 60 * 60 * 1000;
                    if (!eventEnds || eventEnds.getTime() <= next.getTime()) {
                      setEventEnds(new Date(next.getTime() + span));
                    }
                    setEventStarts(next);
                  }}
                  minimumDate={editAfterStartLocked ? undefined : createEventMinNow}
                  disabled={editAfterStartLocked}
                />
                <DateTimeField
                  accentColor={evAccent}
                  label="Ends"
                  mode="datetime"
                  value={eventEnds}
                  onChange={(next) => {
                    if (!next) return;
                    setCreateEventFeedback(null);
                    setEventEnds(next);
                  }}
                  minimumDate={
                    editAfterStartLocked ? undefined : eventStarts || createEventMinNow
                  }
                  placeholder="Select end date & time"
                  disabled={editAfterStartLocked}
                />
                <TimeZoneInlinePicker
                  accentColor={evAccent}
                  value={eventTimeZone}
                  onChange={setEventTimeZone}
                  open={showTimeZonePicker}
                  onOpenChange={setShowTimeZonePicker}
                />
                <Text style={{ color: muted, fontSize: 11, marginBottom: 8, lineHeight: 16 }}>
                  Preview:{' '}
                  <Text style={{ color: ink, fontWeight: '700' }}>
                    {formatEventDateTime(
                      pickerDateToUtc(eventStarts, eventTimeZone),
                      eventTimeZone
                    )}
                  </Text>
                </Text>
                <Text style={{ color: muted, fontSize: 11, marginBottom: 8, lineHeight: 15 }}>
                  {editAfterStartLocked
                    ? 'Schedule is fixed after the event starts. Timezone label still shows on the card.'
                    : 'Event times use this timezone (12-hour). You can reschedule until the event starts.'}
                </Text>
                {(() => {
                  const locCheck = validateEventLocation(eventLocation);
                  const showLocError = !locCheck.ok && eventLocation.trim().length > 0;
                  return (
                    <>
                      <TextInput
                        value={eventLocation}
                        onChangeText={(t) => {
                          setEventLocation(t);
                          setCreateEventFeedback(null);
                        }}
                        placeholder="Venue or address (optional)"
                        placeholderTextColor={muted}
                        maxLength={EVENT_LIMITS.LOCATION_MAX}
                        style={[
                          styles.input,
                          {
                            color: ink,
                            borderColor: showLocError ? theme.colors.error : evHairline,
                            marginBottom: 4,
                          },
                        ]}
                      />
                      {showLocError && !locCheck.ok ? (
                        <Text style={{ color: theme.colors.error, fontSize: 11, lineHeight: 15 }}>
                          {locCheck.error}
                        </Text>
                      ) : null}
                    </>
                  );
                })()}
              </View>

              <View
                style={[
                  styles.formSection,
                  {
                    borderColor: evHairline,
                    backgroundColor: evSectionBg,
                  },
                ]}
              >
                <Text style={[styles.formSectionTitle, { color: evAccentText }]}>Capacity</Text>
                <Text style={{ color: muted, fontSize: 11, marginBottom: 8, lineHeight: 15 }}>
                  Total people who can register. Leave blank for unlimited. For teams, this must
                  match members per team × number of teams.
                </Text>
                <View style={styles.capacityRow}>
                  <TouchableOpacity
                    style={[styles.capacityBtn, { borderColor: evHairline }]}
                    onPress={() => {
                      const n = Math.max(0, (Number(eventMaxParticipants) || 0) - 1);
                      setEventMaxParticipants(n > 0 ? String(n) : '');
                    }}
                  >
                    <Ionicons name="remove" size={18} color={ink} />
                  </TouchableOpacity>
                  <View style={{ flex: 1, alignItems: 'center' }}>
                    <TextInput
                      value={eventMaxParticipants}
                      onChangeText={(t) => {
                        const cleaned = t.replace(/[^\d]/g, '').replace(/^0+/, '').slice(0, 6);
                        setEventMaxParticipants(cleaned);
                        setCreateEventFeedback(null);
                      }}
                      maxLength={6}
                      keyboardType="number-pad"
                      placeholder="Unlimited"
                      placeholderTextColor={muted}
                      style={[
                        styles.capacityInput,
                        {
                          color: ink,
                          borderColor: evHairline,
                          backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.03)',
                        },
                      ]}
                      onFocus={() => ensureInputVisible('create')}
                    />
                    <Text style={{ color: muted, fontSize: 11, marginTop: 4 }}>
                      Max participants
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={[styles.capacityBtn, { borderColor: evHairline }]}
                    onPress={() => {
                      const n = Math.min(
                        EVENT_LIMITS.MAX_PARTICIPANTS_MAX,
                        Math.max(1, (Number(eventMaxParticipants) || 0) + 1)
                      );
                      setEventMaxParticipants(String(n));
                    }}
                  >
                    <Ionicons name="add" size={18} color={ink} />
                  </TouchableOpacity>
                </View>
                {(() => {
                  const maxCheck = validateMaxParticipants(eventMaxParticipants);
                  return !maxCheck.ok ? (
                    <Text style={{ color: theme.colors.error, fontSize: 11, marginTop: 8, fontWeight: '600' }}>
                      {maxCheck.error}
                    </Text>
                  ) : null;
                })()}
              </View>

              <View
                style={[
                  styles.formSection,
                  {
                    borderColor: evHairline,
                    backgroundColor: evSectionBg,
                  },
                ]}
              >
                <Text style={[styles.formSectionTitle, { color: evAccentText }]}>Who can see it</Text>
                <Text style={{ color: muted, fontSize: 11, marginBottom: 8, lineHeight: 15 }}>
                  Visibility for the event page. Joining still requires being a community member
                  (and an open registration).
                </Text>
                <View style={styles.choiceGrid}>
                  {(
                    [
                      { key: 'members' as const, label: 'Members', hint: 'Community only', icon: 'people-outline' as const },
                      { key: 'public' as const, label: 'Public', hint: 'Anyone can view', icon: 'globe-outline' as const },
                      { key: 'private' as const, label: 'Request', hint: 'Invite / request', icon: 'hand-left-outline' as const },
                    ] as const
                  ).map((opt) => {
                    const active = eventVisibility === opt.key;
                    return (
                      <TouchableOpacity
                        key={opt.key}
                        onPress={() => setEventVisibility(opt.key)}
                        style={[
                          styles.choiceCard,
                          {
                            borderColor: active ? evAccent : evHairline,
                            backgroundColor: active
                              ? isDark
                                ? 'rgba(80,200,120,0.14)'
                                : 'rgba(80,200,120,0.08)'
                              : 'transparent',
                          },
                        ]}
                      >
                        <Ionicons name={opt.icon} size={16} color={active ? evAccent : muted} />
                        <Text style={{ color: active ? evAccent : ink, fontWeight: '700', fontSize: 12 }}>
                          {opt.label}
                        </Text>
                        <Text style={{ color: muted, fontSize: 10 }}>{opt.hint}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
              </>
              ) : null}

              {createEventStep === 1 ? (
              <>
              <View
                style={[
                  styles.formSection,
                  {
                    borderColor: evHairline,
                    backgroundColor: evSectionBg,
                  },
                ]}
              >
                <Text style={[styles.formSectionTitle, { color: evAccentText }]}>
                  Allowed entries
                </Text>
                <Text style={{ color: muted, fontSize: 11, marginBottom: 8, lineHeight: 15 }}>
                  {editAfterStartLocked
                    ? 'Entry types are locked after the event starts.'
                    : 'Defaults to Others. Tap a type to allow it, then set how many of that type each member can upload. Quiz is exclusive — it can’t be combined with other types.'}
                </Text>
                <View style={[styles.choiceGrid, styles.choiceGridWrap]}>
                  {(
                    [
                      { key: 'post' as const, label: 'Posts', hint: 'Feed photos', icon: 'image-outline' as const },
                      { key: 'short' as const, label: 'Shorts', hint: 'Short videos', icon: 'flash-outline' as const },
                      { key: 'long_video' as const, label: 'Videos', hint: 'Long videos', icon: 'videocam-outline' as const },
                      { key: 'other' as const, label: 'Others', hint: 'Score cards, etc.', icon: 'document-text-outline' as const },
                      { key: 'quiz' as const, label: 'Quiz', hint: 'Timed questions', icon: 'help-circle-outline' as const },
                    ] as const
                  ).map((opt) => {
                    const active = eventAllowedMedia.includes(opt.key);
                    const limit = Math.max(
                      1,
                      Math.min(20, Number(eventMaxEntriesByType[opt.key]) || 1)
                    );
                    return (
                      <TouchableOpacity
                        key={opt.key}
                        disabled={editAfterStartLocked}
                        onPress={() => {
                          if (editAfterStartLocked) return;
                          if (opt.key === 'quiz') {
                            if (active) {
                              setEventAllowedMedia([...DEFAULT_ALLOWED_ENTRY_MEDIA]);
                            } else {
                              // Quiz is exclusive and individual-only.
                              setEventAllowedMedia(['quiz']);
                              setEventMode('individual');
                            }
                            return;
                          }
                          setEventAllowedMedia((prev) => {
                            // Leaving quiz: start fresh with just the tapped type.
                            if (prev.includes('quiz')) return [opt.key];
                            if (prev.includes(opt.key)) {
                              return prev.filter((k) => k !== opt.key);
                            }
                            return CLASSIC_ENTRY_MEDIA.filter(
                              (k) => k === opt.key || prev.includes(k)
                            );
                          });
                        }}
                        style={[
                          styles.choiceCard,
                          editAfterStartLocked ? { opacity: 0.55 } : null,
                          {
                            flexBasis: '46%',
                            flexGrow: 1,
                            position: 'relative',
                            borderColor: active
                              ? isDark
                                ? 'rgba(34,197,94,0.55)'
                                : 'rgba(22,163,74,0.45)'
                              : evHairline,
                            backgroundColor: active
                              ? isDark
                                ? 'rgba(34,197,94,0.12)'
                                : 'rgba(34,197,94,0.08)'
                              : 'transparent',
                          },
                        ]}
                      >
                        {active ? (
                          <View style={styles.allowedTick}>
                            <Ionicons name="checkmark" size={11} color="#fff" />
                          </View>
                        ) : null}
                        <Ionicons
                          name={opt.icon}
                          size={16}
                          color={active ? (isDark ? '#4ADE80' : '#16A34A') : muted}
                        />
                        <Text
                          style={{
                            color: active ? (isDark ? '#86EFAC' : '#15803D') : ink,
                            fontWeight: '700',
                            fontSize: 12,
                          }}
                        >
                          {opt.label}
                        </Text>
                        <Text style={{ color: muted, fontSize: 10 }}>{opt.hint}</Text>
                        {active && opt.key !== 'quiz' && !editAfterStartLocked ? (
                          <View
                            style={styles.perTypeStepper}
                            onStartShouldSetResponder={() => true}
                          >
                            <TouchableOpacity
                              hitSlop={6}
                              onPress={() =>
                                setEventMaxEntriesByType((prev) => ({
                                  ...prev,
                                  [opt.key]: String(Math.max(1, limit - 1)),
                                }))
                              }
                              style={[styles.perTypeStepBtn, { borderColor: evHairline }]}
                            >
                              <Ionicons name="remove" size={14} color={ink} />
                            </TouchableOpacity>
                            <Text style={{ color: ink, fontWeight: '800', fontSize: 13, minWidth: 18, textAlign: 'center' }}>
                              {limit}
                            </Text>
                            <TouchableOpacity
                              hitSlop={6}
                              onPress={() =>
                                setEventMaxEntriesByType((prev) => ({
                                  ...prev,
                                  [opt.key]: String(Math.min(20, limit + 1)),
                                }))
                              }
                              style={[styles.perTypeStepBtn, { borderColor: evHairline }]}
                            >
                              <Ionicons name="add" size={14} color={ink} />
                            </TouchableOpacity>
                          </View>
                        ) : null}
                      </TouchableOpacity>
                    );
                  })}
                </View>
                {isQuizMedia(eventAllowedMedia) ? (
                  <View
                    style={[
                      styles.softAlert,
                      {
                        marginTop: 10,
                        marginBottom: 0,
                        borderColor: isDark ? 'rgba(34,226,122,0.35)' : 'rgba(22,163,74,0.3)',
                        backgroundColor: isDark ? 'rgba(34,226,122,0.1)' : 'rgba(34,197,94,0.08)',
                      },
                    ]}
                  >
                    <Ionicons name="time-outline" size={16} color={isDark ? '#4ADE80' : '#16A34A'} />
                    <Text style={{ flex: 1, color: ink, fontSize: 12, lineHeight: 17 }}>
                      Participants can start and finish the quiz any time after the start time and
                      before the end time.
                    </Text>
                  </View>
                ) : (
                  <Text style={{ color: muted, fontSize: 11, marginTop: 8 }}>
                    Per type · {formatEntryQuotaHint()}
                  </Text>
                )}

                <Text style={[styles.formSectionTitle, { color: muted, marginTop: 12 }]}>
                  Who can join
                </Text>
                <Text style={{ color: muted, fontSize: 11, marginBottom: 8, lineHeight: 15 }}>
                  {editAfterStartLocked
                    ? 'Who can join is locked after the event starts.'
                    : isQuizMedia(eventAllowedMedia)
                      ? 'Quiz events are individual only — Team and Both are disabled.'
                      : 'Only community members can register. Choose whether they join solo, as a team, or either.'}
                </Text>
                <View style={styles.choiceGrid}>
                  {(
                    [
                      { key: 'individual' as const, label: 'Individual', hint: 'Solo signup', icon: 'person-outline' as const },
                      { key: 'group' as const, label: 'Team', hint: 'Teams only', icon: 'people-outline' as const },
                      { key: 'both' as const, label: 'Both', hint: 'Solo or team', icon: 'git-merge-outline' as const },
                    ] as const
                  ).map((opt) => {
                    const quizLocked = isQuizMedia(eventAllowedMedia);
                    const disabled =
                      editAfterStartLocked || (quizLocked && opt.key !== 'individual');
                    const active = (quizLocked ? 'individual' : eventMode) === opt.key;
                    return (
                      <TouchableOpacity
                        key={opt.key}
                        disabled={disabled}
                        accessibilityState={{ disabled, selected: active }}
                        onPress={() => setEventMode(opt.key)}
                        style={[
                          styles.choiceCard,
                          disabled ? { opacity: 0.35 } : null,
                          {
                            borderColor: active ? evAccent : evHairline,
                            backgroundColor: active
                              ? isDark
                                ? 'rgba(80,200,120,0.14)'
                                : 'rgba(80,200,120,0.08)'
                              : 'transparent',
                          },
                        ]}
                      >
                        <Ionicons name={opt.icon} size={16} color={active ? evAccent : muted} />
                        <Text style={{ color: active ? evAccent : ink, fontWeight: '700', fontSize: 12 }}>
                          {opt.label}
                        </Text>
                        <Text style={{ color: muted, fontSize: 10 }}>{opt.hint}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {!isQuizMedia(eventAllowedMedia) && (eventMode === 'group' || eventMode === 'both') ? (
                  <View style={{ marginTop: 12, opacity: editAfterStartLocked ? 0.55 : 1 }}>
                    <Text style={[styles.formSectionTitle, { color: evAccentText }]}>
                      Members per team
                    </Text>
                    <Text style={{ color: muted, fontSize: 11, marginBottom: 8, lineHeight: 15 }}>
                      {editAfterStartLocked
                        ? 'Team size is locked after the event starts.'
                        : 'Every team must have this many people. Max participants must be a multiple of this number.'}
                    </Text>
                    <View
                      style={styles.capacityRow}
                      pointerEvents={editAfterStartLocked ? 'none' : 'auto'}
                    >
                      <TouchableOpacity
                        style={[styles.capacityBtn, { borderColor: evHairline }]}
                        disabled={editAfterStartLocked}
                        onPress={() => {
                          const n = Math.max(2, (Number(eventTeamSize) || 2) - 1);
                          setEventTeamSize(String(n));
                        }}
                      >
                        <Ionicons name="remove" size={18} color={ink} />
                      </TouchableOpacity>
                      <View style={{ flex: 1, alignItems: 'center' }}>
                        <TextInput
                          value={eventTeamSize}
                          editable={!editAfterStartLocked}
                          onChangeText={(t) => {
                            const cleaned = t.replace(/[^\d]/g, '').slice(0, 2);
                            setEventTeamSize(cleaned);
                            setCreateEventFeedback(null);
                          }}
                          maxLength={2}
                          onBlur={() => {
                            const n = Math.max(2, Math.min(50, Number(eventTeamSize) || 2));
                            setEventTeamSize(String(n));
                          }}
                          keyboardType="number-pad"
                          placeholder="2"
                          placeholderTextColor={muted}
                          style={[
                            styles.capacityInput,
                            {
                              color: ink,
                              borderColor: evHairline,
                              backgroundColor: isDark
                                ? 'rgba(255,255,255,0.04)'
                                : 'rgba(15,23,42,0.03)',
                            },
                          ]}
                          onFocus={() => ensureInputVisible('create')}
                        />
                        <Text style={{ color: muted, fontSize: 11, marginTop: 4 }}>
                          People per team
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={[styles.capacityBtn, { borderColor: evHairline }]}
                        disabled={editAfterStartLocked}
                        onPress={() => {
                          const n = Math.min(50, Math.max(2, (Number(eventTeamSize) || 2) + 1));
                          setEventTeamSize(String(n));
                        }}
                      >
                        <Ionicons name="add" size={18} color={ink} />
                      </TouchableOpacity>
                    </View>
                    {(() => {
                      const size = Math.max(2, Number(eventTeamSize) || 2);
                      const max = eventMaxParticipants.trim()
                        ? Number(eventMaxParticipants.trim())
                        : null;
                      if (max != null && Number.isFinite(max) && max >= size && max % size === 0) {
                        return (
                          <Text
                            style={{
                              color: isDark ? '#7DDEA3' : '#107C41',
                              fontSize: 11,
                              marginTop: 8,
                              fontWeight: '600',
                            }}
                          >
                            Fits {max / size} team{max / size === 1 ? '' : 's'} ({size} × {max / size}{' '}
                            = {max})
                          </Text>
                        );
                      }
                      if (max != null && Number.isFinite(max)) {
                        return (
                          <Text
                            style={{
                              color: theme.colors.error,
                              fontSize: 11,
                              marginTop: 8,
                              fontWeight: '600',
                            }}
                          >
                            Set max participants to a multiple of {size} (e.g. {size * 2}, {size * 3}
                            , {size * 4})
                          </Text>
                        );
                      }
                      return (
                        <Text style={{ color: muted, fontSize: 11, marginTop: 8 }}>
                          Tip: set max participants to {size * 2}, {size * 3}, or {size * 5} so teams
                          fill evenly.
                        </Text>
                      );
                    })()}
                  </View>
                ) : null}

                <Text style={{ color: muted, fontSize: 11, marginTop: 10, lineHeight: 15 }}>
                  Registration stays open after create. Close it anytime from Manage event.
                </Text>
              </View>
              </>
              ) : null}

              {createEventStep === 2 ? (
              <>
              <View
                style={[
                  styles.formSection,
                  {
                    borderColor: evHairline,
                    backgroundColor: evSectionBg,
                  },
                ]}
              >
                <Text style={[styles.formSectionTitle, { color: evAccentText }]}>Competition</Text>
                <Text style={{ color: muted, fontSize: 11, marginBottom: 10, lineHeight: 16 }}>
                  Same options as Manage event — set ranking now so entries can open with the event.
                </Text>
                <TouchableOpacity
                  onPress={() => setEventCompetitionEnabled((v) => !v)}
                  style={[
                    styles.regToggle,
                    {
                      borderColor: evHairline,
                      backgroundColor: eventCompetitionEnabled
                        ? isDark
                          ? 'rgba(80,200,120,0.12)'
                          : 'rgba(80,200,120,0.08)'
                        : 'transparent',
                    },
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: ink, fontWeight: '700', fontSize: 13 }}>
                      Enable scoring system
                    </Text>
                    <Text style={{ color: muted, fontSize: 11, marginTop: 2 }}>
                      Leaderboard, entries gallery, and ranking
                    </Text>
                  </View>
                  <Ionicons
                    name={eventCompetitionEnabled ? 'toggle' : 'toggle-outline'}
                    size={34}
                    color={eventCompetitionEnabled ? evAccent : muted}
                  />
                </TouchableOpacity>

                {eventCompetitionEnabled ? (
                  <View style={{ gap: 12, marginTop: 12 }}>
                    {/* NEXT RELEASE: uncomment Scoring system tabs (Ranking | Points table). */}
                    {false && (
                    <>
                    <Text style={{ color: muted, fontSize: 11, fontWeight: '700' }}>
                      Scoring system
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      {(
                        [
                          { key: 'legacy' as const, label: 'Ranking' },
                          { key: 'points_table' as const, label: 'Points table' },
                        ] as const
                      ).map((opt) => {
                        const on = scoringSystemDraft === opt.key;
                        return (
                          <TouchableOpacity
                            key={opt.key}
                            onPress={() => setScoringSystemDraft(opt.key)}
                            style={{
                              flex: 1,
                              paddingVertical: 10,
                              borderRadius: 12,
                              borderWidth: StyleSheet.hairlineWidth,
                              borderColor: on ? evAccent : evHairline,
                              backgroundColor: on
                                ? isDark
                                  ? 'rgba(80,200,120,0.14)'
                                  : 'rgba(80,200,120,0.08)'
                                : 'transparent',
                              alignItems: 'center',
                            }}
                          >
                            <Text
                              style={{ color: on ? evAccent : ink, fontWeight: '700', fontSize: 13 }}
                            >
                              {opt.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    </>
                    )}

                    {isQuizMedia(eventAllowedMedia) ? (
                      <QuizScoringCard
                        isDark={isDark}
                        ink={ink}
                        muted={muted}
                        note="Add questions after creating, or anytime before the start."
                      />
                    ) : scoringSystemDraft === 'legacy' ? (
                      <View style={{ gap: 8 }}>
                        {(
                          [
                            {
                              key: 'judges' as const,
                              icon: 'star-outline' as const,
                              label: 'Rank by judge scores',
                            },
                            {
                              key: 'likes' as const,
                              icon: 'heart-outline' as const,
                              label: 'Rank by likes',
                            },
                            {
                              key: 'views' as const,
                              icon: 'eye-outline' as const,
                              label: 'Rank by views',
                            },
                          ] as const
                        ).map((opt) => {
                          const othersOnly = isOthersOnlyMedia(eventAllowedMedia);
                          const disabled = othersOnly && opt.key !== 'judges';
                          const on = othersOnly
                            ? opt.key === 'judges'
                            : eventLegacyRankBy === opt.key;
                          return (
                            <TouchableOpacity
                              key={opt.key}
                              disabled={disabled}
                              accessibilityState={{ disabled, selected: on }}
                              onPress={() => setEventLegacyRankBy(opt.key)}
                              style={[
                                styles.manageRow,
                                disabled ? { opacity: 0.35 } : null,
                                {
                                  borderColor: on ? evAccent : evHairline,
                                  backgroundColor: on
                                    ? isDark
                                      ? 'rgba(80,200,120,0.1)'
                                      : 'rgba(80,200,120,0.06)'
                                    : 'transparent',
                                },
                              ]}
                            >
                              <Ionicons
                                name={opt.icon}
                                size={18}
                                color={on ? evAccent : muted}
                              />
                              <Text style={[styles.manageRowText, { color: ink }]}>
                                {opt.label}
                              </Text>
                              {on ? (
                                <Ionicons name="checkmark-circle" size={18} color={evAccent} />
                              ) : null}
                            </TouchableOpacity>
                          );
                        })}
                        {isOthersOnlyMedia(eventAllowedMedia) ? (
                          <Text style={{ color: muted, fontSize: 11, lineHeight: 16 }}>
                            Others-only events are ranked by judge scores. Judges can enter any
                            number they want (e.g. 1, 2, 3, 10) and update scores live while the
                            competition is running.
                          </Text>
                        ) : null}
                      </View>
                    ) : (
                      <View
                        style={{
                          gap: 10,
                          padding: 12,
                          borderRadius: 14,
                          borderWidth: StyleSheet.hairlineWidth,
                          borderColor: evHairline,
                          backgroundColor: isDark
                            ? 'rgba(255,255,255,0.03)'
                            : 'rgba(15,23,42,0.02)',
                        }}
                      >
                        <Text style={{ color: ink, fontWeight: '800', fontSize: 14 }}>
                          Build your awards table
                        </Text>
                        <Text style={{ color: muted, fontSize: 12, lineHeight: 17 }}>
                          Set places, point values, and which axes count. Saved with the event.
                        </Text>
                        <Text style={{ color: muted, fontSize: 11, fontWeight: '700' }}>
                          Quick start
                        </Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                          {POINTS_PRESETS.map((preset) => (
                            <TouchableOpacity
                              key={preset.label}
                              onPress={() =>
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
                              style={{
                                paddingHorizontal: 10,
                                paddingVertical: 6,
                                borderRadius: 999,
                                borderWidth: StyleSheet.hairlineWidth,
                                borderColor: evHairline,
                              }}
                            >
                              <Text style={{ color: ink, fontSize: 11, fontWeight: '600' }}>
                                {preset.label}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                          }}
                        >
                          <Text style={{ color: ink, fontWeight: '700', fontSize: 13 }}>
                            Award places ({pointsConfigDraft.places})
                          </Text>
                          <View style={{ flexDirection: 'row', gap: 8 }}>
                            <TouchableOpacity
                              onPress={() =>
                                setPointsConfigDraft((prev) =>
                                  normalizePointsConfig({
                                    ...prev,
                                    places: Math.max(3, prev.places - 1),
                                  })
                                )
                              }
                              style={[
                                styles.manageRow,
                                {
                                  borderColor: evHairline,
                                  paddingVertical: 6,
                                  paddingHorizontal: 12,
                                },
                              ]}
                            >
                              <Text style={{ color: ink, fontWeight: '700' }}>−</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() =>
                                setPointsConfigDraft((prev) =>
                                  normalizePointsConfig({
                                    ...prev,
                                    places: Math.min(20, prev.places + 1),
                                  })
                                )
                              }
                              style={[
                                styles.manageRow,
                                {
                                  borderColor: evHairline,
                                  paddingVertical: 6,
                                  paddingHorizontal: 12,
                                },
                              ]}
                            >
                              <Text style={{ color: ink, fontWeight: '700' }}>+</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                        <View
                          style={{
                            borderRadius: 12,
                            borderWidth: StyleSheet.hairlineWidth,
                            borderColor: evHairline,
                            overflow: 'hidden',
                          }}
                        >
                          {pointsConfigDraft.placePoints.map((pts, idx) => (
                            <View
                              key={`create-place-${idx}`}
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: 10,
                                paddingHorizontal: 12,
                                paddingVertical: 8,
                                borderTopWidth: idx === 0 ? 0 : StyleSheet.hairlineWidth,
                                borderTopColor: evHairline,
                              }}
                            >
                              <Text style={{ flex: 1, color: ink, fontSize: 13, fontWeight: '600' }}>
                                {idx === 0
                                  ? '1st'
                                  : idx === 1
                                    ? '2nd'
                                    : idx === 2
                                      ? '3rd'
                                      : `${idx + 1}th`}
                              </Text>
                              <TextInput
                                value={String(pts)}
                                keyboardType="number-pad"
                                onFocus={() => ensureInputVisible('create')}
                                onChangeText={(t) => {
                                  const n = Math.max(
                                    0,
                                    Math.round(Number(t.replace(/[^\d]/g, '')) || 0)
                                  );
                                  setPointsConfigDraft((prev) => {
                                    const placePoints = [...prev.placePoints];
                                    placePoints[idx] = n;
                                    return { ...prev, placePoints };
                                  });
                                }}
                                style={{
                                  width: 88,
                                  borderWidth: StyleSheet.hairlineWidth,
                                  borderColor: evHairline,
                                  borderRadius: 10,
                                  paddingHorizontal: 10,
                                  paddingVertical: 8,
                                  color: ink,
                                  fontWeight: '700',
                                  textAlign: 'right',
                                }}
                              />
                            </View>
                          ))}
                        </View>
                        <Text style={{ color: muted, fontSize: 11, fontWeight: '700' }}>
                          Which axes earn place points?
                        </Text>
                        {(
                          [
                            { key: 'views' as const, label: 'Views' },
                            { key: 'likes' as const, label: 'Likes' },
                          ] as const
                        ).map((axis) => {
                          const cfg = pointsConfigDraft[axis.key];
                          return (
                            <View key={`create-${axis.key}`} style={{ gap: 6 }}>
                              <TouchableOpacity
                                onPress={() =>
                                  setPointsConfigDraft((prev) => ({
                                    ...prev,
                                    [axis.key]: {
                                      ...prev[axis.key],
                                      enabled: !prev[axis.key].enabled,
                                    },
                                  }))
                                }
                                style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
                              >
                                <Ionicons
                                  name={cfg.enabled ? 'checkbox' : 'square-outline'}
                                  size={18}
                                  color={cfg.enabled ? evAccent : muted}
                                />
                                <Text style={{ color: ink, fontWeight: '600' }}>
                                  {axis.label} axis
                                </Text>
                              </TouchableOpacity>
                              {cfg.enabled ? (
                                <View style={{ flexDirection: 'row', gap: 8, marginLeft: 26 }}>
                                  {(['absolute', 'ratio'] as const).map((method) => {
                                    const on = cfg.method === method;
                                    return (
                                      <TouchableOpacity
                                        key={method}
                                        onPress={() =>
                                          setPointsConfigDraft((prev) => ({
                                            ...prev,
                                            [axis.key]: { ...prev[axis.key], method },
                                          }))
                                        }
                                        style={{
                                          paddingHorizontal: 10,
                                          paddingVertical: 5,
                                          borderRadius: 999,
                                          borderWidth: StyleSheet.hairlineWidth,
                                          borderColor: on ? evAccent : evHairline,
                                          backgroundColor: on
                                            ? isDark
                                              ? 'rgba(80,200,120,0.14)'
                                              : 'rgba(80,200,120,0.08)'
                                            : 'transparent',
                                        }}
                                      >
                                        <Text
                                          style={{
                                            color: on ? evAccent : muted,
                                            fontSize: 11,
                                            fontWeight: '700',
                                            textTransform: 'capitalize',
                                          }}
                                        >
                                          {method}
                                        </Text>
                                      </TouchableOpacity>
                                    );
                                  })}
                                </View>
                              ) : null}
                            </View>
                          );
                        })}
                        <TouchableOpacity
                          onPress={() =>
                            setPointsConfigDraft((prev) => ({
                              ...prev,
                              creative: { enabled: !prev.creative.enabled },
                            }))
                          }
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
                        >
                          <Ionicons
                            name={
                              pointsConfigDraft.creative.enabled ? 'checkbox' : 'square-outline'
                            }
                            size={18}
                            color={pointsConfigDraft.creative.enabled ? evAccent : muted}
                          />
                          <Text style={{ color: ink, fontWeight: '600' }}>
                            Creative axis (score entries later)
                          </Text>
                        </TouchableOpacity>
                        <Text style={{ color: muted, fontSize: 11, fontWeight: '700', marginTop: 4 }}>
                          Custom columns ({(pointsConfigDraft.customColumns || []).length}/
                          {MAX_CUSTOM_COLUMNS})
                        </Text>
                        {(pointsConfigDraft.customColumns || []).map((col) => (
                          <View
                            key={col.id}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 8,
                              padding: 10,
                              borderRadius: 12,
                              borderWidth: StyleSheet.hairlineWidth,
                              borderColor: evHairline,
                            }}
                          >
                            <TouchableOpacity
                              onPress={() =>
                                setPointsConfigDraft((prev) => ({
                                  ...prev,
                                  customColumns: (prev.customColumns || []).map((c) =>
                                    c.id === col.id ? { ...c, enabled: !c.enabled } : c
                                  ),
                                }))
                              }
                            >
                              <Ionicons
                                name={col.enabled ? 'checkbox' : 'square-outline'}
                                size={18}
                                color={col.enabled ? evAccent : muted}
                              />
                            </TouchableOpacity>
                            <TextInput
                              value={col.label}
                              onFocus={() => ensureInputVisible('create')}
                              onChangeText={(t) =>
                                setPointsConfigDraft((prev) => ({
                                  ...prev,
                                  customColumns: (prev.customColumns || []).map((c) =>
                                    c.id === col.id ? { ...c, label: t.slice(0, 40) } : c
                                  ),
                                }))
                              }
                              placeholder="Column name"
                              placeholderTextColor={muted}
                              style={{
                                flex: 1,
                                borderWidth: StyleSheet.hairlineWidth,
                                borderColor: evHairline,
                                borderRadius: 10,
                                paddingHorizontal: 10,
                                paddingVertical: 8,
                                color: ink,
                                fontWeight: '600',
                              }}
                            />
                            <TouchableOpacity
                              onPress={() => {
                                confirmDestructive(
                                  'Remove this column?',
                                  `"${col.label || 'Custom column'}" will be removed from the draft table.`,
                                  'Remove',
                                  () => {
                                    setPointsConfigDraft((prev) => ({
                                      ...prev,
                                      customColumns: (prev.customColumns || []).filter(
                                        (c) => c.id !== col.id
                                      ),
                                    }));
                                  }
                                );
                              }}
                              hitSlop={8}
                            >
                              <Ionicons name="trash-outline" size={18} color={theme.colors.error} />
                            </TouchableOpacity>
                          </View>
                        ))}
                        {(pointsConfigDraft.customColumns || []).length < MAX_CUSTOM_COLUMNS ? (
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                            <TextInput
                              value={newColumnLabel}
                              onChangeText={setNewColumnLabel}
                              placeholder="New column e.g. Wins"
                              placeholderTextColor={muted}
                              onFocus={() => ensureInputVisible('create')}
                              style={{
                                flex: 1,
                                borderWidth: StyleSheet.hairlineWidth,
                                borderColor: evHairline,
                                borderRadius: 10,
                                paddingHorizontal: 10,
                                paddingVertical: 10,
                                color: ink,
                                fontWeight: '600',
                              }}
                              onSubmitEditing={addCustomColumnDraft}
                              returnKeyType="done"
                            />
                            <TouchableOpacity
                              onPress={addCustomColumnDraft}
                              style={{
                                paddingHorizontal: 14,
                                paddingVertical: 10,
                                borderRadius: 12,
                                backgroundColor: evAccent,
                              }}
                            >
                              <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>
                                Add
                              </Text>
                            </TouchableOpacity>
                          </View>
                        ) : null}
                      </View>
                    )}

                    <EntryWindowChips isDark={isDark} muted={muted} />
                  </View>
                ) : null}
              </View>
              <View
                style={[
                  styles.formSection,
                  {
                    borderColor: evHairline,
                    backgroundColor: evSectionBg,
                  },
                ]}
              >
                <Text style={[styles.formSectionTitle, { color: evAccentText }]}>Rules & prizes</Text>
                <PrizeRulesEditor
                  isDark={isDark}
                  ink={ink}
                  muted={muted}
                  hairline={evHairline}
                  accent={evAccent}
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
                  lockedAmounts={prizeLockedAmounts.length ? prizeLockedAmounts : undefined}
                  onFocusInput={() => ensureInputVisible('create')}
                />
              </View>
              </>
              ) : null}

              </ScrollView>

              <View style={[styles.wizardFooter, { borderTopColor: evHairline }]}>
                {createEventStep > 0 ? (
                  <TouchableOpacity
                    onPress={() => goToEventStep(Math.max(0, createEventStep - 1) as EventFormStep)}
                    disabled={savingEvent}
                    activeOpacity={0.8}
                    style={[
                      styles.wizardNavBtn,
                      {
                        borderColor: evHairline,
                        backgroundColor: evPal.tint,
                      },
                    ]}
                    accessibilityLabel="Previous step"
                  >
                    <Ionicons name="chevron-back" size={16} color={evAccentText} />
                    <Text style={{ color: evAccentText, fontWeight: '800', fontSize: 14 }}>Back</Text>
                  </TouchableOpacity>
                ) : null}
                {createEventStep < 2 ? (
                  <TouchableOpacity
                    onPress={() => goToEventStep(Math.min(2, createEventStep + 1) as EventFormStep)}
                    activeOpacity={0.88}
                    style={{ flex: 1 }}
                    accessibilityLabel="Next step"
                  >
                    <LinearGradient
                      colors={evPal.cta}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                      style={[styles.primaryBtn, { marginTop: 0, flexDirection: 'row', gap: 6 }]}
                    >
                      <Text style={styles.primaryBtnText}>Next</Text>
                      <Ionicons name="chevron-forward" size={16} color="#fff" />
                    </LinearGradient>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    onPress={handleSaveEvent}
                    activeOpacity={0.88}
                    style={{ flex: 1, opacity: savingEvent ? 0.7 : 1 }}
                    disabled={savingEvent}
                    accessibilityState={{ busy: savingEvent, disabled: savingEvent }}
                  >
                    <LinearGradient
                      colors={evPal.cta}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                      style={[styles.primaryBtn, { marginTop: 0, flexDirection: 'row', gap: 8 }]}
                    >
                      {savingEvent ? <ActivityIndicator color="#fff" /> : null}
                      <Text style={styles.primaryBtnText}>
                        {savingEvent
                          ? editingEventId
                            ? 'Saving…'
                            : 'Creating…'
                          : editingEventId
                            ? 'Save changes'
                            : 'Create event'}
                      </Text>
                    </LinearGradient>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Registration wizard: choose path / individual review + Join Competition */}
      <Modal
        visible={!!regWizardEventId}
        transparent
        animationType="fade"
        onRequestClose={() => {
          Keyboard.dismiss();
          setRegWizardEventId(null);
          setRegAgree(false);
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{ flex: 1 }}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
        >
          <View style={[styles.modalOverlay, styles.modalOverlaySheet]}>
            <Pressable
              style={styles.modalBackdropHit}
              onPress={() => {
                Keyboard.dismiss();
                setRegWizardEventId(null);
                setRegAgree(false);
              }}
              accessibilityLabel="Dismiss"
            />
            <View
              style={[
                styles.modalCard,
                styles.modalCardSheet,
                { backgroundColor: theme.colors.surface },
              ]}
            >
              {(() => {
                const wizEv = events.find((e) => e._id === regWizardEventId);
                if (!wizEv) return null;
                const wizTz = normalizeTimeZone(wizEv.timezone || getDeviceTimeZone());
                const scheduleLabel = formatEventDateTime(wizEv.startsAt, wizTz, {
                  includeZone: true,
                });
                const endLabel = wizEv.endsAt
                  ? formatEventDateTime(wizEv.endsAt, wizTz, { includeZone: true })
                  : '';
                const wizAllowed = normalizeAllowedMedia(
                  wizEv.competition?.allowedMedia || wizEv.allowedEntryMedia
                );
                const wizRules =
                  (wizEv.competition?.rulesText || '').trim() ||
                  [
                    wizAllowed.length
                      ? `Allowed: ${formatAllowedMediaLabel(wizAllowed)}`
                      : null,
                    `Quota: ${formatEventQuotaLabel(wizEv)}`,
                    isQuizEventLike(wizEv)
                      ? 'Scoring: quiz (correct answers, then fastest time)'
                      : wizEv.competition?.scoringSystem === 'points_table'
                      ? 'Scoring: points table'
                      : wizEv.competition?.rankMode === 'judges'
                        ? 'Scoring: judges'
                        : wizEv.competition?.enabled
                          ? 'Scoring: engagement'
                          : null,
                  ]
                    .filter(Boolean)
                    .join('. ');
                if (regWizardStep === 'choose') {
                  return (
                    <>
                      <EventSheetHeader
                        isDark={isDark}
                        icon="people-outline"
                        eyebrow="Register"
                        title="How will you join?"
                        subtitle={wizEv.title}
                        ink={ink}
                        onClose={() => {
                                setRegWizardEventId(null);
                                setRegAgree(false);
                        }}
                      />
                    <ScrollView
                      style={styles.modalScroll}
                      contentContainerStyle={styles.modalScrollContent}
                      keyboardShouldPersistTaps="handled"
                      showsVerticalScrollIndicator={false}
                    >
                      <Text style={[styles.modalHint, { color: muted }]}>
                        Pick one path for “{wizEv.title}”. You can’t register as both individual and
                        group.
                      </Text>
                      <TouchableOpacity
                        style={[styles.primaryBtn, { backgroundColor: evAccent, marginBottom: 10 }]}
                        onPress={() => setRegWizardStep('individual')}
                      >
                        <Text style={styles.primaryBtnText}>Individual</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.eventSecondaryCta, { borderColor: evHairline }]}
                        onPress={() => {
                          setRegWizardEventId(null);
                          openTeamCreateModal(wizEv);
                        }}
                      >
                        <Ionicons name="people-outline" size={15} color={evAccent} />
                        <Text style={[styles.eventSecondaryCtaText, { color: evAccent }]}>Group</Text>
                      </TouchableOpacity>
                    </ScrollView>
                    </>
                  );
                }
                return (
                  <>
                    <EventSheetHeader
                      isDark={isDark}
                      icon="trophy-outline"
                      eyebrow="Register"
                      title="Join Competition"
                      subtitle={wizEv.title}
                      ink={ink}
                      onClose={() => {
                              setRegWizardEventId(null);
                              setRegAgree(false);
                      }}
                    />
                  <ScrollView
                    style={styles.modalScroll}
                    contentContainerStyle={styles.modalScrollContent}
                    keyboardShouldPersistTaps="handled"
                    keyboardDismissMode="on-drag"
                    showsVerticalScrollIndicator={false}
                  >
                    <Text style={[styles.rowMeta, { color: muted, marginBottom: 6 }]}>
                      Registering as
                    </Text>
                    <View
                      style={[
                        styles.input,
                        {
                          borderColor: evHairline,
                          justifyContent: 'center',
                          marginBottom: 12,
                        },
                      ]}
                    >
                      <Text style={{ color: ink, fontWeight: '700' }}>
                        {regUsername
                          ? regUsername.includes(' ')
                            ? regUsername
                            : `@${regUsername}`
                          : 'Your Taatom account'}
                      </Text>
                    </View>
                    <Text style={[styles.rowMeta, { color: muted, marginBottom: 4 }]}>
                      Competition details
                    </Text>
                    <View style={{ marginBottom: 12 }}>
                      <Text style={{ color: ink, fontWeight: '700', fontSize: 16, marginBottom: 6 }}>
                        {wizEv.title}
                      </Text>
                      {wizEv.description ? (
                        <Text style={{ color: muted, fontSize: 13, marginBottom: 8 }}>
                          {wizEv.description}
                        </Text>
                      ) : null}
                      <Text style={{ color: muted, fontSize: 12, marginBottom: 4 }}>
                        Starts {scheduleLabel || '—'}
                      </Text>
                      {endLabel ? (
                        <Text style={{ color: muted, fontSize: 12, marginBottom: 4 }}>
                          Ends {endLabel}
                        </Text>
                      ) : null}
                      <Text style={{ color: muted, fontSize: 12, marginBottom: 4 }}>
                        Mode:{' '}
                        {MODE_LABEL[wizEv.participationMode] ||
                          wizEv.participationMode ||
                          'individual'}
                        {wizEv.teamSize ? ` · team of ${wizEv.teamSize}` : ''}
                      </Text>
                      {wizAllowed.length ? (
                        <Text style={{ color: muted, fontSize: 12, marginBottom: 4 }}>
                          Allowed media: {formatAllowedMediaLabel(wizAllowed)}
                        </Text>
                      ) : null}
                      <Text style={{ color: muted, fontSize: 12, marginBottom: 4 }}>
                        Entry quota: {formatEventQuotaLabel(wizEv)}
                      </Text>
                      {wizRules ? (
                        <Text style={{ color: muted, fontSize: 12, marginTop: 4 }}>
                          Rules: {wizRules}
                        </Text>
                      ) : null}
                    </View>
                    <TouchableOpacity
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 10,
                        marginBottom: 14,
                      }}
                      onPress={() => setRegAgree((v) => !v)}
                      activeOpacity={0.8}
                    >
                      <Ionicons
                        name={regAgree ? 'checkbox' : 'square-outline'}
                        size={22}
                        color={regAgree ? evAccent : muted}
                      />
                      <Text style={{ color: ink, flex: 1, fontSize: 13 }}>
                        I reviewed the competition details and agree to the rules and timeline.
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.primaryBtn,
                        {
                          backgroundColor: evAccent,
                          opacity: !regAgree || registeringEventId === wizEv._id ? 0.55 : 1,
                        },
                      ]}
                      disabled={!regAgree || registeringEventId === wizEv._id}
                      onPress={async () => {
                        if (!regAgree || registeringEventId) return;
                        setRegisteringEventId(wizEv._id);
                        try {
                          await registerForCommunityEvent(wizEv._id);
                          setRegWizardEventId(null);
                          setRegAgree(false);
                          await loadTab();
                          if (entriesScreen && String(eventDetailId || '') === String(wizEv._id)) {
                            await refreshCompetitionBoard(wizEv._id);
                          }
                        } catch (e: any) {
                          setError(e?.message || 'Register failed');
                        } finally {
                          setRegisteringEventId(null);
                        }
                      }}
                    >
                      {registeringEventId === wizEv._id ? (
                        <ActivityIndicator color="#fff" />
                      ) : (
                        <Text style={styles.primaryBtnText}>Join Competition</Text>
                      )}
                    </TouchableOpacity>
                  </ScrollView>
                  </>
                );
              })()}
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Create team / fresh invites modal */}
      <Modal
        visible={!!teamEventId}
        transparent
        animationType="fade"
        onRequestClose={() => {
          Keyboard.dismiss();
          setTeamEventId(null);
          setTeamInviteMode('create');
          clearTeamLogoImage();
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{ flex: 1 }}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
        >
          <View style={[styles.modalOverlay, styles.modalOverlaySheet]}>
            <Pressable
              style={styles.modalBackdropHit}
              onPress={() => {
                Keyboard.dismiss();
                setTeamEventId(null);
                setTeamInviteMode('create');
              }}
              accessibilityLabel="Dismiss"
            />
            <View
              style={[
                styles.modalCard,
                styles.modalCardSheet,
                { backgroundColor: theme.colors.surface },
              ]}
            >
              <EventSheetHeader
                isDark={isDark}
                icon="people-outline"
                eyebrow="Team registration"
                title={teamInviteMode === 'replace' ? 'Invite replacement' : 'Register as a group'}
                subtitle="Build your roster and invite teammates"
                ink={ink}
                onClose={() => {
                  Keyboard.dismiss();
                  setTeamEventId(null);
                  setTeamInviteMode('create');
                  clearTeamLogoImage();
                }}
              />
              <ScrollView
                style={styles.modalScroll}
                contentContainerStyle={styles.modalScrollContent}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                showsVerticalScrollIndicator={false}
              >
                {(() => {
                  const teamEv = events.find((e) => e._id === teamEventId);
                  const required =
                    teamInviteMode === 'replace'
                      ? Math.max(
                          1,
                          Number(teamEv?.myTeam?.openInviteSlots) ||
                            Math.max(2, Number(teamEv?.myTeam?.expectedSize) || 2) -
                              Math.max(1, Number(teamEv?.myTeam?.memberCount) || 1)
                        )
                      : Math.max(2, Number(teamEv?.teamSize || teamSize) || 2) - 1;
                  return (
                    <Text style={[styles.modalHint, { color: muted }]}>
                      {teamInviteMode === 'replace'
                        ? `Previous pending invites expire when you send these. Invite exactly ${required} teammate${
                            required === 1 ? '' : 's'
                          }. After everyone accepts (and any community approvals), tap Join Competition.`
                        : `Only existing Taatom users can be invited. Invite exactly ${required} teammate${
                            required === 1 ? '' : 's'
                          }. After everyone accepts, the team creator taps Join Competition${
                            teamEv?.maxParticipants
                              ? ` · max ${teamEv.maxParticipants}`
                              : ''
                          }.`}
                    </Text>
                  );
                })()}
                {teamInviteMode === 'create' ? (
                  <>
                    <Text style={[styles.rowMeta, { color: muted, marginBottom: 6 }]}>
                      Enter Group Name — it shows on invites, chat, and the points table.
                    </Text>
                    <TextInput
                      value={teamName}
                      onChangeText={setTeamName}
                      placeholder="Enter Group Name"
                      placeholderTextColor={muted}
                      autoFocus
                      style={[styles.input, { color: ink, borderColor: evHairline }]}
                    />
                    <Text style={[styles.rowMeta, { color: muted, marginBottom: 6, marginTop: 4 }]}>
                      Team profile (optional) — used on the points table. Skip to use a random crest.
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 }}>
                      <View
                        style={{
                          width: 56,
                          height: 56,
                          borderRadius: 28,
                          overflow: 'hidden',
                          backgroundColor: isDark ? 'rgba(80,200,120,0.18)' : 'rgba(80,200,120,0.12)',
                          alignItems: 'center',
                          justifyContent: 'center',
                          borderWidth: StyleSheet.hairlineWidth,
                          borderColor: evHairline,
                        }}
                      >
                        {teamLogoPreviewUri ? (
                          <Image
                            source={{
                              uri: optimizeMediaUrl(teamLogoPreviewUri, { width: 112, height: 112 }),
                            }}
                            style={{ width: '100%', height: '100%' }}
                          />
                        ) : (
                          <Ionicons name="shield-outline" size={24} color={evAccent} />
                        )}
                      </View>
                      <TouchableOpacity
                        onPress={() => void pickTeamLogoImage()}
                        disabled={teamLogoUploading || teamInviteBusy}
                        style={{
                          paddingHorizontal: 14,
                          paddingVertical: 10,
                          borderRadius: 12,
                          backgroundColor: evAccent,
                          opacity: teamLogoUploading ? 0.7 : 1,
                        }}
                      >
                        <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>
                          {teamLogoUploading ? 'Uploading…' : teamLogoPreviewUri ? 'Change' : 'Upload'}
                        </Text>
                      </TouchableOpacity>
                      {teamLogoPreviewUri || teamLogoStorageKey ? (
                        <TouchableOpacity onPress={clearTeamLogoImage} hitSlop={8}>
                          <Text style={{ color: muted, fontWeight: '600', fontSize: 13 }}>Remove</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                    {(() => {
                      const teamEv = events.find((e) => e._id === teamEventId);
                      const locked = teamEv?.teamSize != null;
                      return (
                        <TextInput
                          value={locked ? String(teamEv!.teamSize) : teamSize}
                          onChangeText={locked ? undefined : setTeamSize}
                          editable={!locked}
                          placeholder="Members per team"
                          placeholderTextColor={muted}
                          keyboardType="number-pad"
                          style={[
                            styles.input,
                            {
                              color: ink,
                              borderColor: evHairline,
                              opacity: locked ? 0.7 : 1,
                            },
                          ]}
                        />
                      );
                    })()}
                  </>
                ) : (
                  <Text style={[styles.rowMeta, { color: muted, marginBottom: 8 }]}>
                    Team “{teamName || 'Team'}” — Invite Team Members for open slots.
                  </Text>
                )}
                <Text style={[styles.rowMeta, { color: muted, marginBottom: 6 }]}>
                  Invite Team Members
                </Text>
                <View style={[styles.searchBar, { borderColor: evHairline, marginBottom: 10 }]}>
                  <Ionicons name="search" size={16} color={muted} />
                  <TextInput
                    value={teamSearch}
                    onChangeText={setTeamSearch}
                    placeholder="Search existing Taatom users"
                    placeholderTextColor={muted}
                    style={[styles.searchInput, { color: ink }]}
                    onSubmitEditing={async () => {
                      try {
                        const res = await searchUsers(teamSearch.trim(), 1, 20);
                        const users = (res?.users || []).filter(
                          (u: any) => u?._id && (!myUserId || String(u._id) !== myUserId)
                        );
                        setTeamCandidates(users);
                      } catch (e: any) {
                        setError(e?.message || 'Search failed');
                      }
                    }}
                    returnKeyType="search"
                  />
                  <TouchableOpacity
                    onPress={async () => {
                      try {
                        const res = await searchUsers(teamSearch.trim(), 1, 20);
                        const users = (res?.users || []).filter(
                          (u: any) => u?._id && (!myUserId || String(u._id) !== myUserId)
                        );
                        setTeamCandidates(users);
                      } catch (e: any) {
                        setError(e?.message || 'Search failed');
                      }
                    }}
                    hitSlop={8}
                  >
                    <Text style={{ color: evAccent, fontWeight: '700', fontSize: 13 }}>Search</Text>
                  </TouchableOpacity>
                </View>
                {teamCandidates.map((m) => {
                  const selected = teamMemberIds.includes(m._id);
                  return (
                    <TouchableOpacity
                      key={m._id}
                      style={[styles.requestRow, { borderColor: evHairline }]}
                      onPress={() => {
                        setTeamMemberIds((prev) =>
                          selected ? prev.filter((id) => id !== m._id) : [...prev, m._id]
                        );
                      }}
                    >
                      <Text style={{ color: ink, flex: 1, fontWeight: '600' }} numberOfLines={1}>
                        {m.fullName || m.username}
                      </Text>
                      <Ionicons
                        name={selected ? 'checkbox' : 'square-outline'}
                        size={18}
                        color={selected ? evAccent : muted}
                      />
                    </TouchableOpacity>
                  );
                })}
                {(() => {
                  const teamEv = events.find((e) => e._id === teamEventId);
                  const invitesNeeded =
                    teamInviteMode === 'replace'
                      ? Math.max(
                          1,
                          Number(teamEv?.myTeam?.openInviteSlots) ||
                            Math.max(2, Number(teamEv?.myTeam?.expectedSize) || 2) -
                              Math.max(1, Number(teamEv?.myTeam?.memberCount) || 1)
                        )
                      : Math.max(0, Math.max(2, Number(teamEv?.teamSize || teamSize) || 2) - 1);
                  return (
                    <Text style={[styles.rowMeta, { color: muted, marginVertical: 8 }]}>
                      {teamMemberIds.length}/{invitesNeeded} invite
                      {invitesNeeded === 1 ? '' : 's'} selected
                    </Text>
                  );
                })()}
                <TouchableOpacity
                  style={[
                    styles.primaryBtn,
                    { backgroundColor: evAccent, opacity: teamInviteBusy ? 0.7 : 1 },
                  ]}
                  disabled={teamInviteBusy}
                  onPress={async () => {
                    if (!teamEventId) return;
                    const teamEv = events.find((e) => e._id === teamEventId);
                    try {
                      if (!beginTeamBusy()) return;
                      if (teamInviteMode === 'replace') {
                        const teamId = teamEv?.myTeam?._id;
                        if (!teamId) {
                          setError('Team not found');
                          return;
                        }
                        const slots = Math.max(
                          1,
                          Number(teamEv?.myTeam?.openInviteSlots) ||
                            Math.max(2, Number(teamEv?.myTeam?.expectedSize) || 2) -
                              Math.max(1, Number(teamEv?.myTeam?.memberCount) || 1)
                        );
                        if (teamMemberIds.length !== slots) {
                          setError(
                            `Invite exactly ${slots} teammate${slots === 1 ? '' : 's'}. Old pending invites expire when you send these.`
                          );
                          return;
                        }
                        await replaceEventTeamInvites(teamId, { memberIds: teamMemberIds });
                      } else {
                        const trimmedName = teamName.trim().replace(/\s+/g, ' ');
                        if (!trimmedName) {
                          Alert.alert(
                            'Group name',
                            'Enter a group name before inviting teammates.'
                          );
                          return;
                        }
                        const size = Math.max(2, Number(teamEv?.teamSize || teamSize) || 2);
                        if (teamMemberIds.length !== size - 1) {
                          setError(
                            `Invite exactly ${size - 1} teammate${
                              size - 1 === 1 ? '' : 's'
                            }. The team can enter the competition only after everyone accepts.`
                          );
                          return;
                        }
                        await createEventTeam(teamEventId, {
                          name: trimmedName,
                          expectedSize: size,
                          memberIds: teamMemberIds,
                          ...(teamLogoStorageKey ? { logo: teamLogoStorageKey } : {}),
                        });
                      }
                      Keyboard.dismiss();
                      setTeamEventId(null);
                      setTeamInviteMode('create');
                      setTeamName('');
                      clearTeamLogoImage();
                      await loadTab();
                    } catch (e: any) {
                      setError(
                        e?.message ||
                          (teamInviteMode === 'replace'
                            ? 'Could not update invites'
                            : 'Team create failed')
                      );
                    } finally {
                      endTeamBusy();
                    }
                  }}
                >
                  <Text style={styles.primaryBtnText}>
                    {teamInviteMode === 'replace' ? 'Send invites' : 'Send invitations'}
                  </Text>
                </TouchableOpacity>
              </ScrollView>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Invite to invite-only chat */}
      <Modal
        visible={!!inviteGroupId}
        transparent
        animationType="fade"
        onRequestClose={() => {
          Keyboard.dismiss();
          setInviteGroupId(null);
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{ flex: 1 }}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
        >
          <View style={[styles.modalOverlay, styles.modalOverlaySheet]}>
            <Pressable
              style={styles.modalBackdropHit}
              onPress={() => {
                Keyboard.dismiss();
                setInviteGroupId(null);
              }}
              accessibilityLabel="Close"
            />
            <View
              style={[
                styles.modalCard,
                styles.modalCardSheet,
                { backgroundColor: theme.colors.surface },
              ]}
            >
              <View style={styles.modalHeaderRow}>
                <Text style={[styles.modalTitle, { color: ink, marginBottom: 0, flex: 1 }]}>
                  Invite member
                </Text>
                <TouchableOpacity
                  onPress={() => setInviteGroupId(null)}
                  hitSlop={10}
                  style={[
                    styles.modalCloseBtn,
                    {
                      backgroundColor: isDark
                        ? 'rgba(255,255,255,0.08)'
                        : 'rgba(15,23,42,0.06)',
                    },
                  ]}
                  accessibilityLabel="Close"
                >
                  <Ionicons name="close" size={18} color={muted} />
                </TouchableOpacity>
              </View>
              <ScrollView
                style={styles.modalScroll}
                contentContainerStyle={styles.modalScrollContent}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                showsVerticalScrollIndicator={false}
              >
                <Text style={[styles.modalHint, { color: muted }]}>
                  Search community members to invite into this invite-only chat.
                </Text>
                <View style={[styles.searchBar, { borderColor: evHairline, marginBottom: 10 }]}>
                  <Ionicons name="search" size={16} color={muted} />
                  <TextInput
                    value={inviteQuery}
                    onChangeText={setInviteQuery}
                    placeholder="Search members"
                    placeholderTextColor={muted}
                    style={[styles.searchInput, { color: ink }]}
                    onSubmitEditing={async () => {
                      try {
                        const res = await searchCommunityMembers(pageId, inviteQuery.trim());
                        setInviteCandidates(res.members || []);
                      } catch (e: any) {
                        setError(e?.message || 'Search failed');
                      }
                    }}
                    returnKeyType="search"
                  />
                  <TouchableOpacity
                    onPress={async () => {
                      try {
                        const res = await searchCommunityMembers(pageId, inviteQuery.trim());
                        setInviteCandidates(res.members || []);
                      } catch (e: any) {
                        setError(e?.message || 'Search failed');
                      }
                    }}
                    hitSlop={8}
                  >
                    <Text style={{ color: evAccent, fontWeight: '700', fontSize: 13 }}>Search</Text>
                  </TouchableOpacity>
                </View>
                {inviteCandidates.map((m) => (
                  <View key={m._id} style={[styles.requestRow, { borderColor: evHairline }]}>
                    <Text style={{ color: ink, flex: 1, fontWeight: '600' }} numberOfLines={1}>
                      {m.fullName || m.username}
                    </Text>
                    <TouchableOpacity
                      onPress={async () => {
                        if (!inviteGroupId) return;
                        try {
                          await inviteToGroupChat(inviteGroupId, m._id);
                          setInviteGroupId(null);
                          await loadTab();
                        } catch (e: any) {
                          setError(e?.message || 'Invite failed');
                        }
                      }}
                    >
                      <Text style={{ color: evAccent, fontWeight: '700' }}>Invite</Text>
                    </TouchableOpacity>
                  </View>
                ))}
                {inviteCandidates.length === 0 ? (
                  <Text style={{ color: muted, textAlign: 'center', paddingVertical: 16 }}>
                    Search to find members
                  </Text>
                ) : null}
              </ScrollView>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Join requests */}
      <Modal visible={!!requestsGroupId} transparent animationType="fade" onRequestClose={() => setRequestsGroupId(null)}>
        <View style={styles.modalOverlay}>
          <Pressable
            style={styles.modalBackdropHit}
            onPress={() => setRequestsGroupId(null)}
            accessibilityLabel="Close"
          />
          <View style={[styles.modalCard, { backgroundColor: theme.colors.surface }]}>
            <View style={styles.modalHeaderRow}>
              <Text style={[styles.modalTitle, { color: ink, marginBottom: 0, flex: 1 }]}>Join requests</Text>
              <TouchableOpacity
                onPress={() => setRequestsGroupId(null)}
                hitSlop={10}
                style={[styles.modalCloseBtn, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)' }]}
                accessibilityLabel="Close"
              >
                <Ionicons name="close" size={18} color={muted} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 320 }}>
              {joinRequests.map((r) => (
                <View key={r._id} style={[styles.requestRow, { borderColor: evHairline }]}>
                  <Text style={{ color: ink, flex: 1, fontWeight: '600' }}>
                    {r.userId?.fullName || r.userId?.username || 'User'}
                  </Text>
                  <TouchableOpacity
                    disabled={reviewingRequestId === r._id}
                    onPress={async () => {
                      if (reviewingRequestId) return;
                      setReviewingRequestId(r._id);
                      try {
                        await reviewGroupJoinRequest(r._id, 'accept');
                        if (requestsGroupId) await loadJoinRequests(requestsGroupId);
                        await loadTab();
                      } catch (e: any) {
                        setError(e?.message || 'Failed to accept');
                      } finally {
                        setReviewingRequestId(null);
                      }
                    }}
                  >
                    <Text style={{ color: evAccent, fontWeight: '700' }}>Accept</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => {
                      confirmDestructive(
                        'Reject join request?',
                        `${r.userId?.fullName || r.userId?.username || 'This member'} will not be added to the chat.`,
                        'Reject',
                        async () => {
                          if (reviewingRequestId) return;
                          setReviewingRequestId(r._id);
                          try {
                            await reviewGroupJoinRequest(r._id, 'reject');
                            if (requestsGroupId) await loadJoinRequests(requestsGroupId);
                          } catch (e: any) {
                            setError(e?.message || 'Failed to reject');
                          } finally {
                            setReviewingRequestId(null);
                          }
                        }
                      );
                    }}
                  >
                    <Text style={{ color: theme.colors.error, marginLeft: 14, fontWeight: '600' }}>Reject</Text>
                  </TouchableOpacity>
                </View>
              ))}
              {joinRequests.length === 0 ? (
                <Text style={{ color: muted, textAlign: 'center', paddingVertical: 16 }}>No pending requests</Text>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Private event join requests (host Accept / Deny) */}
      <Modal
        visible={!!requestsEventId}
        transparent
        animationType="fade"
        onRequestClose={() => setRequestsEventId(null)}
      >
        <View style={styles.modalOverlay}>
          <Pressable
            style={styles.modalBackdropHit}
            onPress={() => setRequestsEventId(null)}
            accessibilityLabel="Close"
          />
          <View style={[styles.modalCard, { backgroundColor: theme.colors.surface }]}>
            <View style={styles.modalHeaderRow}>
              <Text style={[styles.modalTitle, { color: ink, marginBottom: 0, flex: 1 }]}>
                Event join requests
              </Text>
              <TouchableOpacity
                onPress={() => setRequestsEventId(null)}
                hitSlop={10}
                style={[
                  styles.modalCloseBtn,
                  { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)' },
                ]}
                accessibilityLabel="Close"
              >
                <Ionicons name="close" size={18} color={muted} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 360 }}>
              {eventJoinRequests.map((r) => {
                const label = r.teamId
                  ? `Team ${r.teamId?.name || 'Team'}`
                  : r.userId?.fullName || r.userId?.username || 'Member';
                return (
                  <View key={r._id} style={[styles.requestRow, { borderColor: evHairline }]}>
                    <Text style={{ color: ink, flex: 1, fontWeight: '600' }} numberOfLines={2}>
                      {label}
                    </Text>
                    <TouchableOpacity
                      disabled={reviewingRequestId === r._id}
                      onPress={async () => {
                        if (reviewingRequestId) return;
                        setReviewingRequestId(r._id);
                        try {
                          await reviewEventJoinRequest(r._id, 'accept');
                          if (requestsEventId) {
                            const res = await listEventJoinRequests(requestsEventId);
                            setEventJoinRequests(res.requests || []);
                          }
                          await loadTab();
                        } catch (e: any) {
                          setError(e?.message || 'Failed to accept');
                        } finally {
                          setReviewingRequestId(null);
                        }
                      }}
                    >
                      <Text style={{ color: evAccent, fontWeight: '700' }}>Accept</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => {
                        confirmDestructive(
                          'Deny join request?',
                          `${label} will not be added to this event.`,
                          'Deny',
                          async () => {
                            if (reviewingRequestId) return;
                            setReviewingRequestId(r._id);
                            try {
                              await reviewEventJoinRequest(r._id, 'reject');
                              if (requestsEventId) {
                                const res = await listEventJoinRequests(requestsEventId);
                                setEventJoinRequests(res.requests || []);
                              }
                              await loadTab();
                            } catch (e: any) {
                              setError(e?.message || 'Failed to deny');
                            } finally {
                              setReviewingRequestId(null);
                            }
                          }
                        );
                      }}
                    >
                      <Text style={{ color: theme.colors.error, marginLeft: 14, fontWeight: '600' }}>
                        Deny
                      </Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
              {eventJoinRequests.length === 0 ? (
                <Text style={{ color: muted, textAlign: 'center', paddingVertical: 16 }}>
                  No pending requests
                </Text>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Host manage sheet */}
      <Modal visible={!!manageEvent} transparent animationType="fade" onRequestClose={() => setManageEventId(null)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{ flex: 1 }}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
        >
          <View style={[styles.modalOverlay, styles.modalOverlaySheet]}>
            <Pressable
              style={styles.modalBackdropHit}
              onPress={() => {
                Keyboard.dismiss();
                setManageEventId(null);
              }}
              accessibilityLabel="Dismiss"
            />
            <View
              style={[
                styles.modalCard,
                styles.modalCardSheet,
                { backgroundColor: theme.colors.surface, maxHeight: '92%' },
              ]}
            >
              <EventSheetHeader
                isDark={isDark}
                icon="settings-outline"
                eyebrow="Manage event"
                title={manageEvent?.title || 'Event'}
                subtitle="Edit details, scoring, registration and winners"
                ink={ink}
                onClose={() => {
                  setManageFeedback(null);
                  setManageEventId(null);
                }}
              />
              <ScrollView
                ref={manageEventScrollRef}
                style={styles.modalScroll}
                showsVerticalScrollIndicator
                keyboardShouldPersistTaps="always"
                keyboardDismissMode="on-drag"
                automaticallyAdjustKeyboardInsets
                nestedScrollEnabled
                bounces
                scrollEventThrottle={16}
                contentContainerStyle={{
                  paddingBottom: 28 + (manageEvent ? keyboardPad : 0),
                  gap: 8,
                }}
              >
            {manageEvent && readiness?.eventId === manageEvent._id ? (
              <EventReadinessBanner
                issues={readiness.issues}
                isDark={isDark}
                ink={ink}
                muted={muted}
                busyCode={readinessBusy}
                onAction={(issue) => void handleReadinessAction(manageEvent._id, issue)}
              />
            ) : null}
            {manageFeedback ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'flex-start',
                  gap: 8,
                  marginBottom: 4,
                  padding: 12,
                  borderRadius: 12,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor:
                    manageFeedback.type === 'success'
                      ? isDark
                        ? 'rgba(80,200,120,0.35)'
                        : 'rgba(16,124,65,0.25)'
                      : isDark
                        ? 'rgba(248,113,113,0.4)'
                        : 'rgba(220,38,38,0.25)',
                  backgroundColor:
                    manageFeedback.type === 'success'
                      ? isDark
                        ? 'rgba(80,200,120,0.12)'
                        : 'rgba(16,124,65,0.08)'
                      : isDark
                        ? 'rgba(248,113,113,0.12)'
                        : 'rgba(254,226,226,0.9)',
                }}
              >
                <Ionicons
                  name={manageFeedback.type === 'success' ? 'checkmark-circle' : 'alert-circle'}
                  size={18}
                  color={
                    manageFeedback.type === 'success'
                      ? isDark
                        ? '#7DDEA3'
                        : '#107C41'
                      : theme.colors.error
                  }
                />
                <Text
                  style={{
                    flex: 1,
                    color:
                      manageFeedback.type === 'success'
                        ? isDark
                          ? '#7DDEA3'
                          : '#107C41'
                        : theme.colors.error,
                    fontSize: 13,
                    fontWeight: '600',
                    lineHeight: 18,
                  }}
                >
                  {manageFeedback.text}
                </Text>
                <TouchableOpacity onPress={() => setManageFeedback(null)} hitSlop={10}>
                  <Ionicons name="close" size={16} color={muted} />
                </TouchableOpacity>
              </View>
            ) : null}
              <Text style={[styles.manageSectionLabel, { color: evAccentText }]}>Quick actions</Text>
              <View style={styles.manageActionGrid}>
                <TouchableOpacity
                  style={[
                    styles.manageActionTile,
                    {
                      borderColor: evHairline,
                      backgroundColor: evSectionBg,
                    },
                  ]}
                  onPress={() => {
                    if (!manageEvent) return;
                    openEditEvent(manageEvent);
                    setManageEventId(null);
                  }}
                >
                  <Ionicons name="create-outline" size={20} color={evAccent} />
                  <Text style={[styles.manageRowText, { color: ink }]}>Edit details</Text>
                </TouchableOpacity>
                {manageEvent?.announcementChatId ? (
                  <TouchableOpacity
                    style={[
                      styles.manageActionTile,
                      {
                        borderColor: evHairline,
                        backgroundColor: evSectionBg,
                      },
                    ]}
                    onPress={() => {
                      openChat(manageEvent.announcementChatId!);
                      setManageEventId(null);
                    }}
                  >
                    <Ionicons name="megaphone-outline" size={20} color={evAccent} />
                    <Text style={[styles.manageRowText, { color: ink }]}>Announcement chat</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
              <Text style={[styles.manageSectionLabel, { color: evAccentText }]}>Scoring</Text>
              <View
                style={[
                  styles.formSection,
                  {
                    borderColor: evHairline,
                    backgroundColor: evSectionBg,
                    gap: 8,
                    marginBottom: 0,
                  },
                ]}
              >
              {/* NEXT RELEASE: uncomment Scoring mode tabs (Ranking | Points table). */}
              {false && (
              <>
              <Text style={[styles.rowMeta, { color: muted, fontWeight: '700' }]}>
                Scoring mode
              </Text>
              <View
                style={[
                  styles.segmentTrack,
                  { backgroundColor: isDark ? 'rgba(255,255,255,0.07)' : 'rgba(15,23,42,0.06)' },
                ]}
              >
                {([
                  { key: 'legacy' as const, label: 'Ranking' },
                  { key: 'points_table' as const, label: 'Points table' },
                ]).map((opt) => {
                  const on = scoringSystemDraft === opt.key;
                  return (
                    <TouchableOpacity
                      key={opt.key}
                      onPress={() => setScoringSystemDraft(opt.key)}
                      activeOpacity={0.85}
                      style={[
                        styles.segmentPill,
                        on && {
                          backgroundColor: isDark ? 'rgba(245,158,11,0.22)' : '#FFFFFF',
                          borderColor: isDark ? 'rgba(251,191,36,0.35)' : 'rgba(217,119,6,0.25)',
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: on ? (isDark ? '#FBBF24' : '#B45309') : muted,
                          fontWeight: '700',
                          fontSize: 13,
                        }}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              </>
              )}

              {manageQuiz ? (
                <>
                  <QuizScoringCard
                    isDark={isDark}
                    ink={ink}
                    muted={muted}
                    note="Players can start any time between the event start and end."
                  />
                  {manageEvent && quizStatus?.eventId === manageEvent._id ? (
                    <QuizStatusBanner
                      status={quizStatus}
                      isDark={isDark}
                      ink={ink}
                      muted={muted}
                      onAddQuestions={() => openQuizEditor({ id: manageEvent._id, title: manageEvent.title })}
                      onRelease={() => confirmReleaseQuiz(manageEvent._id)}
                      releasing={releasingQuiz}
                    />
                  ) : null}
                  {(() => {
                    // Questions stay editable until the quiz is live (before start, or while on hold).
                    const editable =
                      manageEvent && quizStatus?.eventId === manageEvent._id
                        ? quizStatus.availability.state !== 'live'
                        : new Date(manageEvent?.startsAt || 0).getTime() > Date.now();
                    return (
                      <TouchableOpacity
                        style={[styles.manageRow, { borderColor: evHairline }]}
                        onPress={() => {
                          if (!manageEvent) return;
                          openQuizEditor({ id: manageEvent._id, title: manageEvent.title });
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={editable ? 'Add or edit quiz questions' : 'View quiz questions'}
                      >
                        <Ionicons name="help-circle-outline" size={18} color={evAccent} />
                        <Text style={[styles.manageRowText, { color: ink }]}>
                          {editable ? 'Add / edit quiz questions' : 'View quiz questions'}
                        </Text>
                        <Ionicons name="chevron-forward" size={16} color={muted} />
                      </TouchableOpacity>
                    );
                  })()}
                </>
              ) : scoringSystemDraft === 'legacy' ? (
                <>
                  <TouchableOpacity
                    style={[styles.manageRow, { borderColor: evHairline }]}
                    onPress={async () => {
                      if (!manageEvent) return;
                      setManageFeedback(null);
                      try {
                        await enableCompetition(manageEvent._id, 'likes', 'judges');
                        setManageFeedback(null);
                      } catch (e: any) {
                        const msg =
                          e?.userMessage || e?.message || 'Could not open scoring. Try again.';
                        setManageFeedback({ type: 'error', text: msg });
                        Alert.alert('Scoring', msg);
                      }
                    }}
                  >
                    <Ionicons name="star-outline" size={18} color={evAccent} />
                    <Text style={[styles.manageRowText, { color: ink }]}>
                      Open scoring · rank by judges
                    </Text>
                  </TouchableOpacity>
                  {manageOthersOnly ? (
                    <Text style={{ color: muted, fontSize: 11, lineHeight: 16 }}>
                      Others-only events are ranked by judge scores. Judges can enter any number and
                      update it live while the event runs.
                    </Text>
                  ) : null}
                  {!manageOthersOnly ? (
                  <TouchableOpacity
                    style={[styles.manageRow, { borderColor: evHairline }]}
                    onPress={async () => {
                      if (!manageEvent) return;
                      setManageFeedback(null);
                      try {
                        await enableCompetition(manageEvent._id, 'likes', 'engagement');
                        setManageFeedback(null);
                      } catch (e: any) {
                        const msg =
                          e?.userMessage || e?.message || 'Could not open scoring. Try again.';
                        setManageFeedback({ type: 'error', text: msg });
                        Alert.alert('Scoring', msg);
                      }
                    }}
                  >
                    <Ionicons name="heart-outline" size={18} color={evAccent} />
                    <Text style={[styles.manageRowText, { color: ink }]}>
                      Open scoring · rank by likes
                    </Text>
                  </TouchableOpacity>
                  ) : null}
                  {!manageOthersOnly ? (
                  <TouchableOpacity
                    style={[styles.manageRow, { borderColor: evHairline }]}
                    onPress={async () => {
                      if (!manageEvent) return;
                      setManageFeedback(null);
                      try {
                        await enableCompetition(manageEvent._id, 'views', 'engagement');
                      } catch (e: any) {
                        const msg =
                          e?.userMessage || e?.message || 'Could not open scoring. Try again.';
                        setManageFeedback({ type: 'error', text: msg });
                        Alert.alert('Scoring', msg);
                      }
                    }}
                  >
                    <Ionicons name="eye-outline" size={18} color={evAccent} />
                    <Text style={[styles.manageRowText, { color: ink }]}>
                      Open scoring · rank by views
                    </Text>
                  </TouchableOpacity>
                  ) : null}
                </>
              ) : (
                <View
                  style={{
                    gap: 10,
                    padding: 12,
                    borderRadius: 14,
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: evHairline,
                    backgroundColor: evSectionBg,
                  }}
                >
                  <Text style={{ color: ink, fontWeight: '800', fontSize: 14 }}>
                    Build your awards table
                  </Text>
                  <Text style={{ color: muted, fontSize: 12, lineHeight: 17 }}>
                    This is your custom table — set how many places win points, type any point
                    values, and pick which axes count. Final rank = sum of place points (e.g. 1st
                    views 30 + 3rd likes-ratio 10 = 40).
                  </Text>
                  <Text style={{ color: muted, fontSize: 11, fontWeight: '700' }}>
                    Quick start (then edit freely)
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {POINTS_PRESETS.map((preset) => (
                      <TouchableOpacity
                        key={preset.label}
                        onPress={() =>
                          setPointsConfigDraft(
                            normalizePointsConfig({
                              ...pointsConfigDraft,
                              places: preset.places,
                              placePoints: preset.placePoints,
                              views: {
                                ...pointsConfigDraft.views,
                                enabled: true,
                                method: preset.viewsMethod || pointsConfigDraft.views.method,
                              },
                              likes: {
                                ...pointsConfigDraft.likes,
                                enabled: true,
                                method: preset.likesMethod || pointsConfigDraft.likes.method,
                              },
                            })
                          )
                        }
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                          borderRadius: 999,
                          borderWidth: StyleSheet.hairlineWidth,
                          borderColor: evHairline,
                        }}
                      >
                        <Text style={{ color: ink, fontSize: 11, fontWeight: '600' }}>
                          {preset.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={{ color: ink, fontWeight: '700', fontSize: 13 }}>
                      Award places ({pointsConfigDraft.places})
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <TouchableOpacity
                        onPress={() =>
                          setPointsConfigDraft((prev) =>
                            normalizePointsConfig({
                              ...prev,
                              places: Math.max(3, prev.places - 1),
                            })
                          )
                        }
                        style={[styles.manageRow, { borderColor: evHairline, paddingVertical: 6, paddingHorizontal: 12 }]}
                      >
                        <Text style={{ color: ink, fontWeight: '700' }}>−</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() =>
                          setPointsConfigDraft((prev) =>
                            normalizePointsConfig({
                              ...prev,
                              places: Math.min(20, prev.places + 1),
                            })
                          )
                        }
                        style={[styles.manageRow, { borderColor: evHairline, paddingVertical: 6, paddingHorizontal: 12 }]}
                      >
                        <Text style={{ color: ink, fontWeight: '700' }}>+</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                  <View
                    style={{
                      borderRadius: 12,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: evHairline,
                      overflow: 'hidden',
                    }}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                        backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.04)',
                      }}
                    >
                      <Text style={{ flex: 1, color: muted, fontSize: 11, fontWeight: '700' }}>
                        Place
                      </Text>
                      <Text style={{ width: 88, color: muted, fontSize: 11, fontWeight: '700', textAlign: 'right' }}>
                        Points
                      </Text>
                    </View>
                    {pointsConfigDraft.placePoints.map((pts, idx) => (
                      <View
                        key={`place-${idx}`}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 10,
                          paddingHorizontal: 12,
                          paddingVertical: 8,
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: evHairline,
                        }}
                      >
                        <Text style={{ flex: 1, color: ink, fontSize: 13, fontWeight: '600' }}>
                          {idx === 0 ? '1st' : idx === 1 ? '2nd' : idx === 2 ? '3rd' : `${idx + 1}th`}
                        </Text>
                        <TextInput
                          value={String(pts)}
                          keyboardType="number-pad"
                          onFocus={() => ensureInputVisible('manage')}
                          onChangeText={(t) => {
                            const n = Math.max(0, Math.round(Number(t.replace(/[^\d]/g, '')) || 0));
                            setPointsConfigDraft((prev) => {
                              const placePoints = [...prev.placePoints];
                              placePoints[idx] = n;
                              return { ...prev, placePoints };
                            });
                          }}
                          style={{
                            width: 88,
                            borderWidth: StyleSheet.hairlineWidth,
                            borderColor: evHairline,
                            borderRadius: 10,
                            paddingHorizontal: 10,
                            paddingVertical: 8,
                            color: ink,
                            fontWeight: '700',
                            textAlign: 'right',
                          }}
                        />
                      </View>
                    ))}
                  </View>
                  <Text style={{ color: muted, fontSize: 11, fontWeight: '700' }}>
                    Which axes earn place points?
                  </Text>
                  {(
                    [
                      { key: 'views' as const, label: 'Views' },
                      { key: 'likes' as const, label: 'Likes' },
                    ] as const
                  ).map((axis) => {
                    const cfg = pointsConfigDraft[axis.key];
                    return (
                      <View key={axis.key} style={{ gap: 6 }}>
                        <TouchableOpacity
                          onPress={() =>
                            setPointsConfigDraft((prev) => ({
                              ...prev,
                              [axis.key]: { ...prev[axis.key], enabled: !prev[axis.key].enabled },
                            }))
                          }
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
                        >
                          <Ionicons
                            name={cfg.enabled ? 'checkbox' : 'square-outline'}
                            size={18}
                            color={cfg.enabled ? evAccent : muted}
                          />
                          <Text style={{ color: ink, fontWeight: '600' }}>{axis.label} axis</Text>
                        </TouchableOpacity>
                        {cfg.enabled ? (
                          <View style={{ flexDirection: 'row', gap: 8, marginLeft: 26 }}>
                            {(['absolute', 'ratio'] as const).map((method) => {
                              const on = cfg.method === method;
                              return (
                                <TouchableOpacity
                                  key={method}
                                  onPress={() =>
                                    setPointsConfigDraft((prev) => ({
                                      ...prev,
                                      [axis.key]: { ...prev[axis.key], method },
                                    }))
                                  }
                                  style={{
                                    paddingHorizontal: 10,
                                    paddingVertical: 5,
                                    borderRadius: 999,
                                    borderWidth: StyleSheet.hairlineWidth,
                                    borderColor: on ? evAccent : evHairline,
                                    backgroundColor: on
                                      ? isDark
                                        ? 'rgba(80,200,120,0.14)'
                                        : 'rgba(80,200,120,0.08)'
                                      : 'transparent',
                                  }}
                                >
                                  <Text
                                    style={{
                                      color: on ? evAccent : muted,
                                      fontSize: 11,
                                      fontWeight: '700',
                                      textTransform: 'capitalize',
                                    }}
                                  >
                                    {method}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                  <TouchableOpacity
                    onPress={() =>
                      setPointsConfigDraft((prev) => ({
                        ...prev,
                        creative: { enabled: !prev.creative.enabled },
                      }))
                    }
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
                  >
                    <Ionicons
                      name={pointsConfigDraft.creative.enabled ? 'checkbox' : 'square-outline'}
                      size={18}
                      color={pointsConfigDraft.creative.enabled ? evAccent : muted}
                    />
                    <Text style={{ color: ink, fontWeight: '600' }}>
                      Creative axis (you score each entry 0–100 later)
                    </Text>
                  </TouchableOpacity>

                  <Text style={{ color: muted, fontSize: 11, fontWeight: '700', marginTop: 4 }}>
                    Your columns ({(pointsConfigDraft.customColumns || []).length}/
                    {MAX_CUSTOM_COLUMNS})
                  </Text>
                  <Text style={{ color: muted, fontSize: 12, lineHeight: 17 }}>
                    Add any column you need — Wins, Style, Goals, Jury taste — then score each entry
                    on the leaderboard. Same place points table applies.
                  </Text>
                  {(pointsConfigDraft.customColumns || []).map((col) => (
                    <View
                      key={col.id}
                      style={{
                        gap: 8,
                        padding: 10,
                        borderRadius: 12,
                        borderWidth: StyleSheet.hairlineWidth,
                        borderColor: evHairline,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <TouchableOpacity
                          onPress={() =>
                            setPointsConfigDraft((prev) => ({
                              ...prev,
                              customColumns: (prev.customColumns || []).map((c) =>
                                c.id === col.id ? { ...c, enabled: !c.enabled } : c
                              ),
                            }))
                          }
                        >
                          <Ionicons
                            name={col.enabled ? 'checkbox' : 'square-outline'}
                            size={18}
                            color={col.enabled ? evAccent : muted}
                          />
                        </TouchableOpacity>
                        <TextInput
                          value={col.label}
                          onChangeText={(t) =>
                            setPointsConfigDraft((prev) => ({
                              ...prev,
                              customColumns: (prev.customColumns || []).map((c) =>
                                c.id === col.id ? { ...c, label: t.slice(0, 40) } : c
                              ),
                            }))
                          }
                          placeholder="Column name"
                          placeholderTextColor={muted}
                          style={{
                            flex: 1,
                            borderWidth: StyleSheet.hairlineWidth,
                            borderColor: evHairline,
                            borderRadius: 10,
                            paddingHorizontal: 10,
                            paddingVertical: 8,
                            color: ink,
                            fontWeight: '600',
                          }}
                        />
                        <TouchableOpacity
                          onPress={() => {
                            confirmDestructive(
                              'Remove this column?',
                              `"${col.label || 'Custom column'}" will be removed from the draft table.`,
                              'Remove',
                              () => {
                                setPointsConfigDraft((prev) => ({
                                  ...prev,
                                  customColumns: (prev.customColumns || []).filter(
                                    (c) => c.id !== col.id
                                  ),
                                }));
                              }
                            );
                          }}
                          hitSlop={8}
                          accessibilityLabel={`Remove ${col.label}`}
                        >
                          <Ionicons name="trash-outline" size={18} color={theme.colors.error} />
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                  {(pointsConfigDraft.customColumns || []).length < MAX_CUSTOM_COLUMNS ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <TextInput
                        value={newColumnLabel}
                        onChangeText={setNewColumnLabel}
                        placeholder="New column e.g. Wins"
                        placeholderTextColor={muted}
                        onFocus={() => ensureInputVisible('manage')}
                        style={{
                          flex: 1,
                          borderWidth: StyleSheet.hairlineWidth,
                          borderColor: evHairline,
                          borderRadius: 10,
                          paddingHorizontal: 10,
                          paddingVertical: 10,
                          color: ink,
                          fontWeight: '600',
                        }}
                        onSubmitEditing={addCustomColumnDraft}
                        returnKeyType="done"
                      />
                      <TouchableOpacity
                        onPress={addCustomColumnDraft}
                        style={{
                          paddingHorizontal: 14,
                          paddingVertical: 10,
                          borderRadius: 12,
                          backgroundColor: evAccent,
                        }}
                      >
                        <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>Add</Text>
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <Text style={{ color: muted, fontSize: 11 }}>
                      Max {MAX_CUSTOM_COLUMNS} custom columns. Remove one to add another.
                    </Text>
                  )}

                  <TouchableOpacity
                    style={[
                      styles.primaryBtn,
                      { backgroundColor: evAccent, opacity: pointsSaving ? 0.6 : 1, marginTop: 4 },
                    ]}
                    disabled={pointsSaving}
                    onPress={() => {
                      if (!manageEvent) return;
                      void savePointsTableCompetition(manageEvent._id);
                    }}
                  >
                    <Text style={styles.primaryBtnText}>
                      {pointsSaving ? 'Saving…' : 'Save my points table'}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
              </View>
              {manageEvent?.competition?.enabled ? (
                <TouchableOpacity
                  activeOpacity={0.88}
                  style={{ marginTop: 6 }}
                  disabled={publishingShowcase}
                  onPress={() => {
                    if (!manageEvent || publishingShowcaseRef.current) return;
                    confirmDestructive(
                      'Publish winner showcase?',
                      'Top entries will be shown publicly on this event for members to see.',
                      'Publish',
                      async () => {
                        if (publishingShowcaseRef.current) return;
                        publishingShowcaseRef.current = true;
                        setPublishingShowcase(true);
                        setManageFeedback(null);
                        try {
                          const prizeN = resolvePrizePlaces(manageEvent).length;
                          const res = await publishCompetitionShowcase(
                            manageEvent._id,
                            prizeN > 0 ? prizeN : 5
                          );
                          setShowcaseByEvent((prev) => ({
                            ...prev,
                            [manageEvent._id]: res.showcase,
                          }));
                          setManageFeedback({
                            type: 'success',
                            text: 'Winner showcase published. Members can see the top entries on the competition screen.',
                          });
                          await loadTab();
                        } catch (e: any) {
                          const msg =
                            e?.userMessage ||
                            e?.message ||
                            'Could not publish winners. Add competition entries first, then try again.';
                          setManageFeedback({ type: 'error', text: msg });
                        } finally {
                          publishingShowcaseRef.current = false;
                          setPublishingShowcase(false);
                        }
                      },
                      'Go back'
                    );
                  }}
                >
                  <LinearGradient
                    colors={isDark ? ['#B45309', '#D97706'] : ['#F59E0B', '#D97706']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={[styles.primaryBtn, { flexDirection: 'row', gap: 8, marginTop: 0 }]}
                  >
                    <Ionicons name="ribbon" size={18} color="#fff" />
                    <Text style={styles.primaryBtnText}>
                      {publishingShowcase ? 'Publishing…' : 'Publish winner showcase'}
                    </Text>
                  </LinearGradient>
                </TouchableOpacity>
              ) : null}
              {manageEvent?.registrationOpen !== false ||
              (manageEvent?.competition?.enabled &&
                manageEvent?.competition?.submissionsOpen !== false) ||
              manageEvent?.status !== 'cancelled' ? (
              <View
                style={[
                  styles.manageDangerZone,
                  {
                    borderColor: isDark ? 'rgba(248,113,113,0.28)' : 'rgba(220,38,38,0.2)',
                    backgroundColor: isDark ? 'rgba(248,113,113,0.05)' : 'rgba(254,226,226,0.35)',
                  },
                ]}
              >
              <Text style={[styles.manageSectionLabel, { color: theme.colors.error, marginTop: 0 }]}>
                Danger zone
              </Text>
              {manageEvent?.registrationOpen !== false ? (
                <TouchableOpacity
                  style={[styles.manageRow, { borderColor: evHairline }]}
                  onPress={() => {
                    if (!manageEvent) return;
                    confirmDestructive(
                      'Close registration?',
                      'No one else will be able to register or join the waitlist for this event.',
                      'Close registration',
                      async () => {
                        try {
                          const updated = await updateCommunityEvent(manageEvent._id, {
                            registrationOpen: false,
                          });
                          setManageEventId(null);
                          await loadTab();
                          if (updated?.participationReconcile?.registrationClosed) {
                            Alert.alert(
                              'Members notified',
                              'Registration is closed. Pending team invites were cleared and engaged members were notified.'
                            );
                          }
                        } catch (e: any) {
                          setError(e?.message || 'Failed');
                        }
                      }
                    );
                  }}
                >
                  <Ionicons name="lock-closed-outline" size={18} color={muted} />
                  <Text style={[styles.manageRowText, { color: ink }]}>Close registration</Text>
                </TouchableOpacity>
              ) : null}
              {manageEvent?.competition?.enabled && manageEvent?.competition?.submissionsOpen !== false ? (
                <TouchableOpacity
                  style={[styles.manageRow, { borderColor: evHairline }]}
                  onPress={() => {
                    if (!manageEvent) return;
                    confirmDestructive(
                      'Close competition entries?',
                      'Members will no longer be able to upload new entries for this event.',
                      'Close entries',
                      async () => {
                        try {
                          const saved = await upsertEventCompetition(manageEvent._id, {
                            submissionsOpen: false,
                          });
                          setManageEventId(null);
                          await loadTab();
                          if (saved?.competitionReconcile?.submissionsClosed) {
                            Alert.alert(
                              'Members notified',
                              'Competition entries are closed and registered participants were notified.'
                            );
                          }
                        } catch (e: any) {
                          setError(e?.message || 'Failed');
                        }
                      }
                    );
                  }}
                >
                  <Ionicons name="pause-circle-outline" size={18} color={muted} />
                  <Text style={[styles.manageRowText, { color: ink }]}>Close competition entries</Text>
                </TouchableOpacity>
              ) : null}
              {manageEvent?.status !== 'cancelled' ? (
                <TouchableOpacity
                  style={[styles.manageRow, { borderColor: evHairline }]}
                  onPress={() => {
                    if (!manageEvent) return;
                    confirmDestructive(
                      'Cancel this event?',
                      `"${manageEvent.title}" will be cancelled for everyone. This cannot be undone from the app.`,
                      'Cancel event',
                      async () => {
                        try {
                          const updated = await updateCommunityEvent(manageEvent._id, {
                            status: 'cancelled',
                          });
                          setManageEventId(null);
                          await loadTab();
                          if (updated?.participationReconcile?.eventCancelled) {
                            Alert.alert(
                              'Members notified',
                              'This event was cancelled. Teams and open registrations were cleared and participants were notified.'
                            );
                          }
                        } catch (e: any) {
                          setError(e?.message || 'Failed');
                        }
                      }
                    );
                  }}
                >
                  <Ionicons name="trash-outline" size={18} color={theme.colors.error} />
                  <Text style={[styles.manageRowText, { color: theme.colors.error }]}>Cancel event</Text>
                </TouchableOpacity>
              ) : null}
              </View>
              ) : null}
              </ScrollView>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Competition entries — standalone screen content when entriesScreen; otherwise unused (opens via route). */}
      {entriesScreen && !eventDetailId ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <ActivityIndicator color={accent} />
          <Text style={{ color: muted, marginTop: 12, fontWeight: '600' }}>Loading event…</Text>
        </View>
      ) : null}
      {entriesScreen &&
      eventDetailId &&
      (() => {
        const gated = events.find((e) => e._id === eventDetailId);
        return !!(gated?.requiresMembership && !gated?.isCommunityMember);
      })() ? (
        <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 20, paddingBottom: 32 }}>
          <View
            style={[
              styles.empty,
              {
                backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#FFFFFF',
                borderColor: hairline,
                paddingVertical: 28,
              },
            ]}
          >
            <View
              style={[
                styles.emptyIcon,
                {
                  width: 64,
                  height: 64,
                  borderRadius: 20,
                  backgroundColor: 'rgba(80,200,120,0.16)',
                },
              ]}
            >
              <Ionicons
                name={
                  events.find((e) => e._id === eventDetailId)?.visibility === 'private'
                    ? 'lock-closed-outline'
                    : 'shield-checkmark-outline'
                }
                size={28}
                color={accent}
              />
            </View>
            <Text style={[styles.emptyTitle, { color: ink, fontSize: 18 }]}>
              {events.find((e) => e._id === eventDetailId)?.visibility === 'private'
                ? 'This event is private'
                : `Join ${communityName || 'this community'} to continue`}
            </Text>
            <Text style={[styles.emptySub, { color: muted, marginBottom: 18 }]}>
              {events.find((e) => e._id === eventDetailId)?.visibility === 'private'
                ? 'Only approved community members can open this event. Request to join, then come back to register.'
                : 'Follow the community to unlock event details, registration, and entries.'}
            </Text>
            <TouchableOpacity
              activeOpacity={0.88}
              onPress={() => router.push(connectPagePath(pageId) as never)}
              style={{ alignSelf: 'stretch', borderRadius: 16, overflow: 'hidden' }}
            >
              <LinearGradient
                colors={['#50C878', '#0F766E']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={{
                  minHeight: 48,
                  borderRadius: 16,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  paddingHorizontal: 16,
                }}
              >
                <Ionicons name="people-outline" size={18} color="#fff" />
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 15 }}>
                  Open community to join
                </Text>
              </LinearGradient>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
      {eventDetailId &&
      entriesScreen &&
      !(
        events.find((e) => e._id === eventDetailId)?.requiresMembership &&
        !events.find((e) => e._id === eventDetailId)?.isCommunityMember
      ) ? (
          <View style={{ flex: 1, paddingHorizontal: 16 }}>
            <ScrollView
              style={styles.modalScroll}
              contentContainerStyle={[styles.modalScrollContent, { paddingTop: 4 }]}
              showsVerticalScrollIndicator
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
              bounces
              scrollEventThrottle={16}
            >
              {(() => {
                const rawDetail = events.find((e) => e._id === eventDetailId);
                const detailEv = rawDetail
                  ? {
                      ...rawDetail,
                      myTeam:
                        rawDetail.participationMode === 'individual' ||
                        rawDetail.status === 'cancelled'
                          ? null
                          : rawDetail.myTeam || null,
                    }
                  : undefined;
                const allowed = normalizeAllowedMedia(
                  detailEv?.competition?.allowedMedia || detailEv?.allowedEntryMedia
                );
                const detailIsQuiz = isQuizEventLike(detailEv) || isQuizMedia(allowed);
                const detailOthersOnly = isOthersOnlyMedia(allowed);
                const scoring = detailIsQuiz
                  ? 'Correct answers · fastest time'
                  : detailOthersOnly
                    ? 'Judge scores (any number)'
                    : boardScoringSystem === 'points_table' ||
                        detailEv?.competition?.scoringSystem === 'points_table'
                      ? 'Points table'
                      : detailEv?.competition?.rankMode || 'engagement';
                const myEntries = eventEntries.filter((e) => e.isMine);
                const submissionGate = getEventSubmissionGate(detailEv);
                const uploadsOpen = submissionGate === 'open';
                const gateMessage = eventSubmissionGateMessage(submissionGate);
                const uploadActions: Array<{
                  key: AllowedEntryMedia;
                  label: string;
                  hint: string;
                  icon: keyof typeof Ionicons.glyphMap;
                  href: string;
                }> = [];
                const canUpload = (kind: AllowedEntryMedia) => {
                  const serverKind = myEntryEligibility?.kinds?.[kind];
                  return serverKind
                    ? serverKind.ok
                    : canUploadEntryKind(detailEv, myEntries, kind);
                };
                const detailTeamReady = !!(
                  detailEv?.myTeam &&
                  detailEv.isRegistered &&
                  !detailEv.isWaitlisted &&
                  !detailEv.joinRequestPending
                );
                const detailTeamForming = !!(
                  detailEv?.myTeam &&
                  !detailEv.myTeam.invitePending &&
                  !detailEv.myTeam.communityApprovalPending &&
                  !detailEv.isRegistered &&
                  !detailEv.joinRequestPending &&
                  !detailEv.isWaitlisted
                );
                const isParticipant = !!(
                  detailEv?.isRegistered &&
                  !detailEv?.isWaitlisted &&
                  !detailEv?.joinRequestPending
                );
                const regWindowOpen =
                  !!detailEv &&
                  detailEv.status !== 'cancelled' &&
                  !isRegistrationClosed(detailEv);
                const detailMemberForEvent =
                  isMember ||
                  !!detailEv?.isCommunityMember ||
                  !!detailEv?.canManage ||
                  !!myRole ||
                  detailEv?.visibility === 'public';
                const detailCanRegisterSolo =
                  regWindowOpen &&
                  detailMemberForEvent &&
                  detailEv?.registrationOpen !== false &&
                  !detailEv?.isRegistered &&
                  !detailEv?.isWaitlisted &&
                  !detailEv?.joinRequestPending &&
                  !detailEv?.myTeam &&
                  detailEv?.participationMode !== 'group';
                const detailCanCreateTeam =
                  regWindowOpen &&
                  detailMemberForEvent &&
                  detailEv?.registrationOpen !== false &&
                  !detailEv?.isRegistered &&
                  !detailEv?.isWaitlisted &&
                  !detailEv?.joinRequestPending &&
                  !detailEv?.myTeam &&
                  detailEv?.participationMode !== 'individual';
                const notRegisteredAfterStart = uploadsOpen && !isParticipant;
                if (eventDetailId && uploadsOpen && isParticipant) {
                  if (allowed.includes('post') && canUpload('post')) {
                    uploadActions.push({
                      key: 'post',
                      label: 'Upload post',
                      hint: 'New photos · likes start at 0',
                      icon: 'images-outline',
                      href: `/(tabs)/post?postType=photo&eventId=${encodeURIComponent(eventDetailId)}`,
                    });
                  }
                  if (allowed.includes('short') && canUpload('short')) {
                    uploadActions.push({
                      key: 'short',
                      label: 'Upload short',
                      hint: 'New short · views start at 0',
                      icon: 'flash-outline',
                      href: `/(tabs)/post?postType=short&eventId=${encodeURIComponent(eventDetailId)}`,
                    });
                  }
                  if (allowed.includes('long_video') && canUpload('long_video')) {
                    uploadActions.push({
                      key: 'long_video',
                      label: 'Upload video',
                      hint: 'Long video · no creator approval',
                      icon: 'videocam-outline',
                      href: `/upload-long-video?eventId=${encodeURIComponent(eventDetailId)}`,
                    });
                  }
                  if (allowed.includes('other') && canUpload('other')) {
                    uploadActions.push({
                      key: 'other',
                      label: 'Upload other',
                      hint: 'Score cards, sheets, etc.',
                      icon: 'document-text-outline',
                      href: `/(tabs)/post?postType=photo&eventId=${encodeURIComponent(eventDetailId)}&entryKind=other`,
                    });
                  }
                }
                const atQuota =
                  uploadsOpen &&
                  isParticipant &&
                  uploadActions.length === 0 &&
                  (myEntryEligibility ? (myEntryEligibility.used ?? 0) > 0 : myEntries.length > 0);
                const blockedReason = notRegisteredAfterStart
                  ? 'Registration closed when the event started — only registered participants can upload entries.'
                  : uploadsOpen &&
                      uploadActions.length === 0 &&
                      myEntryEligibility &&
                      !myEntryEligibility.ok
                    ? myEntryEligibility.reason
                    : null;
                const detailTz = normalizeTimeZone(detailEv?.timezone || getDeviceTimeZone());
                const scheduleLabel = detailEv?.startsAt
                  ? formatEventDateTime(detailEv.startsAt, detailTz)
                  : null;
                const tzShort = `${timeZoneCityLabel(detailTz)} · ${getTimeZoneShortName(detailTz)}`;
                const metaRows: Array<{
                  icon: keyof typeof Ionicons.glyphMap;
                  label: string;
                  value: string;
                }> = [
                  ...(scheduleLabel
                    ? [{ icon: 'calendar-outline' as const, label: 'When', value: scheduleLabel }]
                    : []),
                  { icon: 'globe-outline', label: 'Timezone', value: tzShort },
                  {
                    icon: 'albums-outline',
                    label: 'Allowed',
                    value: formatAllowedMediaLabel(allowed),
                  },
                  {
                    icon: 'speedometer-outline',
                    label: 'Limit',
                    value: formatEventQuotaLabel(detailEv),
                  },
                  {
                    icon: 'podium-outline',
                    label: 'Ranking',
                    value: String(scoring).replace(/_/g, ' '),
                  },
                ];
                const myQuizRow =
                  detailIsQuiz && myUserId
                    ? leaderboard.find((r) => String(r.userId || r.user?._id || '') === myUserId)
                    : undefined;
                const myQuizDone = isQuizAttemptComplete(myQuizRow);
                const heroRankingLabel = String(scoring).replace(/_/g, ' ');
                const heroCta: {
                  label: string;
                  icon: keyof typeof Ionicons.glyphMap;
                  disabled: boolean;
                  hint: string | null;
                  onPress: () => void;
                } = (() => {
                  const none = () => {};
                  if (!detailEv) {
                    return { label: 'Loading…', icon: 'time-outline', disabled: true, hint: null, onPress: none };
                  }
                  if (detailEv.status === 'cancelled') {
                    return { label: 'Event cancelled', icon: 'close-circle-outline', disabled: true, hint: null, onPress: none };
                  }
                  if (isParticipant) {
                    if (detailIsQuiz) {
                      if (myQuizDone && myQuizRow) {
                        return {
                          label: 'Quiz completed',
                          icon: 'checkmark-circle-outline',
                          disabled: true,
                          hint: `You scored ${Number(myQuizRow.correctCount) || 0}/${Number(myQuizRow.totalQuestions) || 0}${rowDurationLabel(myQuizRow) ? ` in ${rowDurationLabel(myQuizRow)}` : ''}.`,
                          onPress: none,
                        };
                      }
                      const waitingState =
                        quizStatus?.eventId === detailEv._id &&
                        (quizStatus.availability.state === 'on_hold' ||
                          quizStatus.availability.state === 'preparing')
                          ? quizStatus.availability
                          : null;
                      if (submissionGate === 'open' && waitingState) {
                        return {
                          label: waitingState.state === 'on_hold' ? 'Quiz on hold' : 'Starting soon',
                          icon: waitingState.state === 'on_hold' ? 'pause-circle-outline' : 'hourglass-outline',
                          disabled: true,
                          hint: waitingState.message,
                          onPress: none,
                        };
                      }
                      if (submissionGate === 'open') {
                        return {
                          label: 'Start Quiz',
                          icon: 'play-circle-outline',
                          disabled: false,
                          hint: 'Start and finish any time before the event ends — the timer decides tie-breaks.',
                          onPress: () => router.push(connectEventQuizPath(detailEv._id, { pageId }) as never),
                        };
                      }
                      return {
                        label:
                          submissionGate === 'not_started'
                            ? 'Registered'
                            : submissionGate === 'unavailable'
                              ? 'Waiting for host'
                              : 'Quiz closed',
                        icon: 'checkmark-circle-outline',
                        disabled: true,
                        hint:
                          submissionGate === 'not_started'
                            ? 'You’re in. The quiz opens at the start time.'
                            : submissionGate === 'unavailable'
                              ? "The host hasn't opened this quiz yet. We'll let you know the moment it opens."
                              : eventSubmissionGateMessage(submissionGate),
                        onPress: none,
                      };
                    }
                    return {
                      label: 'Registered',
                      icon: 'checkmark-circle-outline',
                      disabled: true,
                      hint: uploadsOpen
                        ? 'Upload your entry below.'
                        : 'You’re registered. Uploads unlock at the start time.',
                      onPress: none,
                    };
                  }
                  if (detailEv.isWaitlisted) {
                    return { label: 'On waitlist', icon: 'hourglass-outline', disabled: true, hint: null, onPress: none };
                  }
                  if (detailEv.joinRequestPending) {
                    return { label: 'Request pending', icon: 'hourglass-outline', disabled: true, hint: 'Waiting for host approval.', onPress: none };
                  }
                  if (regWindowOpen && (detailTeamForming || detailEv.myTeam)) {
                    return { label: 'Team in progress', icon: 'people-outline', disabled: true, hint: 'Finish your team roster in the registration card below.', onPress: none };
                  }
                  if (!regWindowOpen) {
                    return {
                      label: 'Registration closed',
                      icon: 'lock-closed-outline',
                      disabled: true,
                      hint:
                        detailEv.myTeam || detailTeamForming
                          ? 'Your team was not complete before the event started, so it can’t join now.'
                          : 'Registration closes when the event starts.',
                      onPress: none,
                    };
                  }
                  if (!detailMemberForEvent) {
                    return {
                      label: 'Join community to register',
                      icon: 'people-outline',
                      disabled: false,
                      hint: null,
                      onPress: () => router.push(connectPagePath(pageId) as never),
                    };
                  }
                  if (detailEv.registrationOpen === false) {
                    return { label: 'Registration paused', icon: 'pause-circle-outline', disabled: true, hint: null, onPress: none };
                  }
                  if (detailCanRegisterSolo || detailCanCreateTeam) {
                    return {
                      label: 'Join Event',
                      icon: 'enter-outline',
                      disabled: false,
                      hint: 'Registration closes at the start time.',
                      onPress: () => openRegWizard(detailEv),
                    };
                  }
                  return { label: 'Not available', icon: 'ban-outline', disabled: true, hint: null, onPress: none };
                })();
                return (
                  <>
                    <EventHero
                      event={detailEv as CommunityEvent}
                      communityName={communityName}
                      scheduleLabel={scheduleLabel}
                      tzLabel={tzShort}
                      allowedLabel={isQuizMedia(allowed) ? 'Quiz' : formatAllowedMediaLabel(allowed)}
                      rankingLabel={heroRankingLabel}
                      ctaLabel={heroCta.label}
                      ctaIcon={heroCta.icon}
                      ctaDisabled={heroCta.disabled}
                      ctaBusy={registeringEventId === detailEv?._id}
                      onCta={heroCta.onPress}
                      ctaHint={heroCta.hint}
                    />
                    {detailEv && readiness?.eventId === detailEv._id ? (
                      <EventReadinessBanner
                        issues={readiness.issues}
                        isDark={isDark}
                        ink={ink}
                        muted={muted}
                        busyCode={readinessBusy}
                        onAction={(issue) => void handleReadinessAction(detailEv._id, issue)}
                      />
                    ) : null}
                    {detailEv && detailEv.status !== 'cancelled' ? (
                      <LivePollCard
                        eventId={detailEv._id}
                        eventTitle={detailEv.title}
                        isDark={isDark}
                        ink={ink}
                        muted={muted}
                      />
                    ) : null}
                    {detailIsQuiz && quizStatus?.eventId === detailEv?._id ? (
                      <QuizStatusBanner
                        status={quizStatus}
                        isDark={isDark}
                        ink={ink}
                        muted={muted}
                        onAddQuestions={() =>
                          detailEv && openQuizEditor({ id: detailEv._id, title: detailEv.title })
                        }
                        onRelease={() => detailEv && confirmReleaseQuiz(detailEv._id)}
                        releasing={releasingQuiz}
                      />
                    ) : null}
                    <View
                      style={{
                        borderRadius: 22,
                        overflow: 'hidden',
                        marginBottom: 14,
                        borderWidth: StyleSheet.hairlineWidth,
                        borderColor: entriesScreen
                          ? EVENT_DARK.hairline
                          : isDark
                            ? 'rgba(255,255,255,0.1)'
                            : 'rgba(28,115,180,0.12)',
                        backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#FFFFFF',
                      }}
                    >
                      <View style={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 2 }}>
                        <Text style={{ color: muted, fontSize: 11, fontWeight: '800', letterSpacing: 0.8 }}>
                          EVENT DETAILS
                        </Text>
                      </View>

                      <View
                        style={{
                          paddingHorizontal: 14,
                          paddingBottom: 14,
                          gap: 0,
                        }}
                      >
                        {metaRows.map((row, idx) => (
                          <View
                            key={row.label}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'flex-start',
                              gap: 12,
                              paddingVertical: 11,
                              borderTopWidth: idx === 0 ? 0 : StyleSheet.hairlineWidth,
                              borderTopColor: hairline,
                            }}
                          >
                            <View
                              style={{
                                width: 32,
                                height: 32,
                                borderRadius: 10,
                                alignItems: 'center',
                                justifyContent: 'center',
                                backgroundColor: entriesScreen
                                  ? 'rgba(80,200,120,0.14)'
                                  : isDark
                                    ? 'rgba(56,189,248,0.12)'
                                    : 'rgba(28,115,180,0.08)',
                              }}
                            >
                              <Ionicons name={row.icon} size={15} color={accent} />
                            </View>
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text
                                style={{
                                  color: muted,
                                  fontSize: 10,
                                  fontWeight: '700',
                                  letterSpacing: 0.5,
                                  textTransform: 'uppercase',
                                }}
                              >
                                {row.label}
                              </Text>
                              <Text
                                style={{
                                  color: ink,
                                  fontSize: 13,
                                  fontWeight: '600',
                                  marginTop: 2,
                                  lineHeight: 18,
                                  textTransform: row.label === 'Ranking' ? 'capitalize' : 'none',
                                }}
                              >
                                {row.value}
                              </Text>
                            </View>
                          </View>
                        ))}
                      </View>
                    </View>

                    {detailIsQuiz ? null : (
                    <Text style={{ color: muted, fontSize: 12, lineHeight: 18, marginBottom: 12, paddingHorizontal: 2 }}>
                      Only a <Text style={{ fontWeight: '700', color: ink }}>new upload</Text> for
                      this event counts — likes and views start fresh.
                    </Text>
                    )}
                    {regWindowOpen && detailEv ? (
                      <View
                        style={{
                          borderRadius: 18,
                          borderWidth: StyleSheet.hairlineWidth,
                          borderColor: isParticipant
                            ? isDark
                              ? 'rgba(125,222,163,0.25)'
                              : 'rgba(16,124,65,0.18)'
                            : hairline,
                          backgroundColor: isParticipant
                            ? isDark
                              ? 'rgba(80,200,120,0.1)'
                              : 'rgba(16,124,65,0.06)'
                            : isDark
                              ? 'rgba(255,255,255,0.04)'
                              : '#FFFFFF',
                          padding: 14,
                          marginBottom: 12,
                          gap: 10,
                        }}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                          <Ionicons
                            name={isParticipant ? 'checkmark-circle' : 'ticket-outline'}
                            size={18}
                            color={isParticipant ? (isDark ? '#7DDEA3' : '#107C41') : accent}
                          />
                          <Text style={{ flex: 1, color: ink, fontSize: 14, fontWeight: '800' }}>
                            {isParticipant ? 'You’re registered' : 'Registration open'}
                          </Text>
                        </View>
                        <Text style={{ color: muted, fontSize: 12, lineHeight: 17 }}>
                          {isParticipant
                            ? `Uploads unlock at the start time${scheduleLabel ? ` (${scheduleLabel})` : ''}.`
                            : detailTeamForming
                              ? `Your team is forming (${Math.max(1, Number(detailEv.myTeam?.memberCount) || 1)}/${Math.max(2, Number(detailEv.myTeam?.expectedSize) || 2)}).${
                                  detailEv.myTeam?.canJoinCompetition
                                    ? ' Roster is ready — tap Join Competition.'
                                    : (Number(detailEv.myTeam?.pendingCommunityCount) || 0) > 0
                                      ? ' Waiting for community approvals.'
                                      : ' Everyone must accept, then the creator taps Join Competition.'
                                }`
                              : detailEv.myTeam?.invitePending
                                ? 'You have a team invite — accept or decline it in Notifications before the event starts.'
                                : detailEv.myTeam?.communityApprovalPending
                                  ? 'You accepted the team invite — waiting for community admin approval.'
                                  : detailEv.isWaitlisted
                                  ? 'You’re on the waitlist. You’ll be moved in if a spot opens before the start.'
                                  : detailEv.joinRequestPending
                                    ? 'Your join request is waiting for host approval.'
                                    : !detailMemberForEvent
                                      ? 'Join this community to register for the event.'
                                      : detailEv.registrationOpen === false
                                        ? 'The host has paused registration.'
                                        : `Register before the event starts${scheduleLabel ? ` (${scheduleLabel})` : ''}. Registration closes at the start time and only registered participants can upload.`}
                        </Text>
                        {detailTeamForming &&
                        detailEv.myTeam?.isCaptain &&
                        regWindowOpen &&
                        ((detailEv.myTeam.pendingInvites?.length || 0) > 0 ||
                          (detailEv.myTeam.pendingCommunityApprovals?.length || 0) > 0) ? (
                          <View style={{ gap: 6 }}>
                            {(detailEv.myTeam.pendingInvites || []).map((p) => (
                              <View
                                key={`d-inv-${p._id}`}
                                style={[
                                  styles.eventSecondaryCta,
                                  { borderColor: hairline, justifyContent: 'space-between' },
                                ]}
                              >
                                <Text
                                  style={[styles.eventSecondaryCtaText, { color: ink, flex: 1 }]}
                                  numberOfLines={1}
                                >
                                  {p.fullName || p.username || 'Invitee'} · pending
                                </Text>
                                <TouchableOpacity
                                  disabled={teamInviteBusy}
                                  onPress={() => {
                                    Alert.alert(
                                      'Cancel this invitation?',
                                      'They will be notified and can no longer accept. You can invite a replacement right away.',
                                      [
                                        { text: 'Keep', style: 'cancel' },
                                        {
                                          text: 'Cancel invitation',
                                          style: 'destructive',
                                          onPress: async () => {
                                            if (!detailEv.myTeam?._id) return;
                                            if (!beginTeamBusy()) return;
                                            try {
                                              await cancelEventTeamInvite(detailEv.myTeam._id, {
                                                userId: p._id,
                                              });
                                              await loadTab();
                                            } catch (e: any) {
                                              setError(e?.message || 'Could not cancel invite');
                                            } finally {
                                              endTeamBusy();
                                            }
                                          },
                                        },
                                      ]
                                    );
                                  }}
                                  hitSlop={8}
                                >
                                  <Text style={{ color: '#E11D48', fontWeight: '700', fontSize: 12 }}>
                                    Cancel
                                  </Text>
                                </TouchableOpacity>
                              </View>
                            ))}
                            {(detailEv.myTeam.pendingCommunityApprovals || []).map((p) => (
                              <View
                                key={`d-com-${p._id}`}
                                style={[
                                  styles.eventSecondaryCta,
                                  { borderColor: hairline, justifyContent: 'space-between' },
                                ]}
                              >
                                <Text
                                  style={[styles.eventSecondaryCtaText, { color: ink, flex: 1 }]}
                                  numberOfLines={1}
                                >
                                  {p.fullName || p.username || 'Invitee'} · community approval
                                </Text>
                                <TouchableOpacity
                                  disabled={teamInviteBusy}
                                  onPress={() => {
                                    Alert.alert(
                                      'Cancel this invitation?',
                                      'They will be notified and removed from the community-approval wait. You can invite a replacement right away.',
                                      [
                                        { text: 'Keep', style: 'cancel' },
                                        {
                                          text: 'Cancel invitation',
                                          style: 'destructive',
                                          onPress: async () => {
                                            if (!detailEv.myTeam?._id) return;
                                            if (!beginTeamBusy()) return;
                                            try {
                                              await cancelEventTeamInvite(detailEv.myTeam._id, {
                                                userId: p._id,
                                              });
                                              await loadTab();
                                            } catch (e: any) {
                                              setError(e?.message || 'Could not cancel invite');
                                            } finally {
                                              endTeamBusy();
                                            }
                                          },
                                        },
                                      ]
                                    );
                                  }}
                                  hitSlop={8}
                                >
                                  <Text style={{ color: '#E11D48', fontWeight: '700', fontSize: 12 }}>
                                    Cancel
                                  </Text>
                                </TouchableOpacity>
                              </View>
                            ))}
                          </View>
                        ) : null}
                        {detailTeamForming && detailEv.myTeam?.isCaptain ? (
                          <>
                            <TouchableOpacity
                              style={[
                                styles.eventPrimaryCta,
                                !detailEv.myTeam.canJoinCompetition ||
                                teamInviteBusy ||
                                !regWindowOpen
                                  ? { opacity: 0.55 }
                                  : null,
                              ]}
                              disabled={
                                !detailEv.myTeam.canJoinCompetition ||
                                teamInviteBusy ||
                                !regWindowOpen
                              }
                              onPress={async () => {
                                if (
                                  !detailEv.myTeam?._id ||
                                  !detailEv.myTeam.canJoinCompetition
                                ) {
                                  return;
                                }
                                if (!beginTeamBusy()) return;
                                try {
                                  await joinCompetitionForTeam(detailEv.myTeam._id);
                                  await loadTab();
                                  void refreshEventEntries(detailEv._id, 1, false);
                                  if (entriesScreen) {
                                    await refreshCompetitionBoard(detailEv._id);
                                  }
                                } catch (e: any) {
                                  Alert.alert(
                                    'Join Competition',
                                    e?.message || 'Could not join'
                                  );
                                } finally {
                                  endTeamBusy();
                                }
                              }}
                            >
                              <LinearGradient
                                colors={
                                  isDark ? ['#14B8A6', '#38BDF8'] : ['#0F766E', '#1C73B4']
                                }
                                start={{ x: 0, y: 0 }}
                                end={{ x: 1, y: 0 }}
                                style={styles.eventPrimaryCtaInner}
                              >
                                {teamInviteBusy ? (
                                  <ActivityIndicator color="#fff" size="small" />
                                ) : (
                                  <Ionicons
                                    name="checkmark-circle-outline"
                                    size={16}
                                    color="#fff"
                                  />
                                )}
                                <Text style={styles.eventPrimaryCtaText}>Join Competition</Text>
                              </LinearGradient>
                            </TouchableOpacity>
                            {!detailEv.myTeam.canJoinCompetition ? (
                              <Text style={{ color: muted, fontSize: 11, lineHeight: 15 }}>
                                {regWindowOpen
                                  ? 'Join Competition stays disabled until every teammate accepts and any community approvals land.'
                                  : 'Competition started — invitations and replacements are closed.'}
                              </Text>
                            ) : null}
                          </>
                        ) : null}
                        {detailTeamForming && detailEv.myTeam?.isCaptain && regWindowOpen ? (
                          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                            {(Number(detailEv.myTeam?.pendingCount) || 0) +
                              (Number(detailEv.myTeam?.pendingCommunityCount) || 0) >
                            0 ? (
                              <TouchableOpacity
                                style={[styles.eventSecondaryCta, { borderColor: hairline, flexGrow: 1 }]}
                                disabled={teamInviteBusy}
                                onPress={() => {
                                  Alert.alert(
                                    'Cancel all pending invites?',
                                    'Invitees will be notified and can no longer accept. You can invite replacements right away.',
                                    [
                                      { text: 'Keep', style: 'cancel' },
                                      {
                                        text: 'Cancel all',
                                        style: 'destructive',
                                        onPress: async () => {
                                          if (!detailEv.myTeam?._id) return;
                                          if (!beginTeamBusy()) return;
                                          try {
                                            await cancelEventTeamInvite(detailEv.myTeam._id);
                                            await loadTab();
                                          } catch (e: any) {
                                            setError(e?.message || 'Could not cancel invites');
                                          } finally {
                                            endTeamBusy();
                                          }
                                        },
                                      },
                                    ]
                                  );
                                }}
                              >
                                <Text style={[styles.eventSecondaryCtaText, { color: muted }]}>
                                  Cancel all
                                </Text>
                              </TouchableOpacity>
                            ) : null}
                            {(Number(detailEv.myTeam?.openInviteSlots) || 0) > 0 ? (
                              <TouchableOpacity
                                style={[styles.eventSecondaryCta, { borderColor: hairline, flexGrow: 1 }]}
                                onPress={() => {
                                  setTeamInviteMode('replace');
                                  setTeamEventId(detailEv._id);
                                  setTeamName(detailEv.myTeam?.name || '');
                                  setTeamSize(
                                    String(detailEv.myTeam?.expectedSize || detailEv.teamSize || 2)
                                  );
                                  setTeamMemberIds([]);
                                  setTeamSearch('');
                                  setTeamCandidates([]);
                                }}
                              >
                                <Ionicons name="refresh-outline" size={15} color={accent} />
                                <Text style={[styles.eventSecondaryCtaText, { color: accent }]}>
                                  Invite replacement
                                </Text>
                              </TouchableOpacity>
                            ) : null}
                          </View>
                        ) : null}
                        {detailCanRegisterSolo || detailCanCreateTeam ? (
                          <TouchableOpacity
                            style={[
                              styles.eventPrimaryCta,
                              registeringEventId === detailEv._id ? { opacity: 0.7 } : null,
                            ]}
                            activeOpacity={0.88}
                            disabled={registeringEventId === detailEv._id}
                            onPress={() => openRegWizard(detailEv)}
                          >
                            <LinearGradient
                              colors={isDark ? ['#14B8A6', '#38BDF8'] : ['#0F766E', '#1C73B4']}
                              start={{ x: 0, y: 0 }}
                              end={{ x: 1, y: 0 }}
                              style={styles.eventPrimaryCtaInner}
                            >
                              <Ionicons
                                name={
                                  detailEv.visibility === 'private'
                                    ? 'hand-left-outline'
                                    : 'ticket-outline'
                                }
                                size={16}
                                color="#fff"
                              />
                              <Text style={styles.eventPrimaryCtaText}>
                                {detailEv.visibility === 'private'
                                  ? 'Request to join'
                                  : detailEv.isFull
                                    ? 'Join waitlist'
                                    : 'Register'}
                              </Text>
                            </LinearGradient>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    ) : null}
                    {detailIsQuiz ? (
                      <View
                        style={[
                          styles.softAlert,
                          {
                            backgroundColor: 'rgba(34,226,122,0.1)',
                            borderColor: 'rgba(34,226,122,0.3)',
                            marginBottom: 14,
                            borderRadius: 16,
                            paddingVertical: 12,
                          },
                        ]}
                      >
                        <Ionicons name="help-circle-outline" size={18} color={EVENT_DARK.green} />
                        <Text style={{ flex: 1, color: ink, fontSize: 13, lineHeight: 18, fontWeight: '600' }}>
                          Quiz event — participants can start and finish the quiz any time after the
                          start time and before the end time. Ranked by correct answers, then the
                          fastest completion time.
                        </Text>
                      </View>
                    ) : gateMessage ? (
                      <View
                        style={[
                          styles.softAlert,
                          {
                            backgroundColor: entriesScreen
                              ? 'rgba(80,200,120,0.12)'
                              : isDark
                                ? 'rgba(56,189,248,0.12)'
                                : 'rgba(224,242,254,0.9)',
                            borderColor: entriesScreen
                              ? 'rgba(80,200,120,0.28)'
                              : isDark
                                ? 'rgba(56,189,248,0.28)'
                                : 'rgba(14,165,233,0.22)',
                            marginBottom: 14,
                            borderRadius: 16,
                            paddingVertical: 12,
                          },
                        ]}
                      >
                        <View
                          style={{
                            width: 28,
                            height: 28,
                            borderRadius: 9,
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: entriesScreen
                              ? 'rgba(80,200,120,0.2)'
                              : isDark
                                ? 'rgba(56,189,248,0.2)'
                                : 'rgba(14,165,233,0.15)',
                          }}
                        >
                          <Ionicons
                            name="time-outline"
                            size={15}
                            color={entriesScreen ? EVENT_DARK.green : isDark ? '#38BDF8' : '#0284C7'}
                          />
                        </View>
                        <Text style={{ flex: 1, color: ink, fontSize: 13, lineHeight: 18, fontWeight: '600' }}>
                          {gateMessage}
                        </Text>
                      </View>
                    ) : atQuota || blockedReason ? (
                      <View
                        style={[
                          styles.softAlert,
                          {
                            backgroundColor: isDark ? 'rgba(245,158,11,0.12)' : 'rgba(254,243,199,0.75)',
                            borderColor: isDark ? 'rgba(251,191,36,0.25)' : 'rgba(217,119,6,0.2)',
                            marginBottom: 14,
                            borderRadius: 16,
                          },
                        ]}
                      >
                        <Ionicons
                          name="information-circle-outline"
                          size={16}
                          color={isDark ? '#FBBF24' : '#B45309'}
                        />
                        <Text style={{ flex: 1, color: ink, fontSize: 12, lineHeight: 17 }}>
                          {atQuota
                            ? myEntryEligibility?.mode === 'team'
                              ? `Your team has hit the entry limit (${formatEventQuotaLabel(detailEv)}). Ask the host to remove one before uploading again.`
                              : `You’ve hit the entry limit (${formatEventQuotaLabel(detailEv)}). Ask the host to remove one before uploading again.`
                            : blockedReason}
                        </Text>
                      </View>
                    ) : (
                      <View style={{ gap: 8, marginBottom: 14 }}>
                        {uploadActions.map((action) => (
                          <TouchableOpacity
                            key={action.key}
                            style={{ borderRadius: 16, overflow: 'hidden' }}
                            activeOpacity={0.9}
                            disabled={!!entryCheckKind}
                            onPress={() => {
                              if (!eventDetailId) return;
                              void startEntryUpload(eventDetailId, action.key, action.href);
                            }}
                            accessibilityLabel={action.label}
                          >
                            <LinearGradient
                              colors={
                                entriesScreen
                                  ? ['#50C878', '#0F766E']
                                  : isDark
                                    ? ['rgba(28,115,180,0.55)', 'rgba(14,79,122,0.7)']
                                    : ['#1C73B4', '#0E4F7A']
                              }
                              start={{ x: 0, y: 0 }}
                              end={{ x: 1, y: 0 }}
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: 12,
                                paddingHorizontal: 14,
                                paddingVertical: 13,
                              }}
                            >
                              <View
                                style={{
                                  width: 34,
                                  height: 34,
                                  borderRadius: 11,
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  backgroundColor: 'rgba(255,255,255,0.16)',
                                }}
                              >
                                <Ionicons name={action.icon} size={17} color="#fff" />
                              </View>
                              <View style={{ flex: 1 }}>
                                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>
                                  {action.label}
                                </Text>
                                <Text
                                  style={{
                                    color: 'rgba(255,255,255,0.82)',
                                    fontSize: 11,
                                    marginTop: 2,
                                  }}
                                >
                                  {action.hint}
                                </Text>
                              </View>
                              {entryCheckKind === action.key ? (
                                <ActivityIndicator size="small" color="#fff" />
                              ) : (
                                <Ionicons name="chevron-forward" size={16} color="#fff" />
                              )}
                            </LinearGradient>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                  </>
                );
              })()}

              {eventDetailId &&
              showcaseByEvent[eventDetailId]?.publishedAt &&
              (showcaseByEvent[eventDetailId]?.entries?.length || 0) > 0 ? (
                <View style={{ marginBottom: 16 }}>
                  <Text style={[styles.rowMeta, { color: muted, fontWeight: '700', marginBottom: 10 }]}>
                    Winner showcase
                  </Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingRight: 8 }}>
                    {(showcaseByEvent[eventDetailId]?.entries || []).map((entry) => {
                      const thumb = mediaThumbUri(entry.post || entry);
                      const kind =
                        entry.post?.type === 'short'
                          ? 'Short'
                          : entry.post?.type === 'long_video'
                            ? 'Video'
                            : 'Post';
                      return (
                        <View
                          key={String(entry.submissionId || entry.postId || entry.rank)}
                          style={[
                            styles.showcaseCard,
                            {
                              backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#fff',
                              shadowColor: '#0f172a',
                            },
                          ]}
                        >
                          <View style={{ height: 168, backgroundColor: isDark ? '#1e293b' : '#e2e8f0' }}>
                            <View
                              style={{
                                position: 'absolute',
                                top: 8,
                                left: 8,
                                zIndex: 2,
                                minWidth: 26,
                                height: 26,
                                paddingHorizontal: 8,
                                borderRadius: 13,
                                alignItems: 'center',
                                justifyContent: 'center',
                                backgroundColor: '#F59E0B',
                              }}
                            >
                              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>
                                {entry.rank}
                              </Text>
                            </View>
                            {thumb ? (
                              <Image source={{ uri: thumb }} style={{ width: '100%', height: '100%' }} />
                            ) : (
                              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                                <Ionicons
                                  name={
                                    kind === 'Short'
                                      ? 'flash-outline'
                                      : kind === 'Video'
                                        ? 'videocam-outline'
                                        : 'image-outline'
                                  }
                                  size={28}
                                  color={muted}
                                />
                              </View>
                            )}
                            <LinearGradient
                              colors={['transparent', 'rgba(15,23,42,0.78)']}
                              style={{
                                position: 'absolute',
                                left: 0,
                                right: 0,
                                bottom: 0,
                                paddingHorizontal: 10,
                                paddingBottom: 10,
                                paddingTop: 28,
                              }}
                            >
                              <Text style={{ color: '#FDE68A', fontWeight: '800', fontSize: 12 }}>
                                #{entry.rank} · {kind}
                                {entry.totalPoints != null || entry.metric != null
                                  ? ` · ${Math.round(Number(entry.totalPoints ?? entry.metric))} pts`
                                  : ''}
                              </Text>
                              <Text style={{ color: '#fff', fontSize: 13, fontWeight: '700' }} numberOfLines={1}>
                                {entry.user?.fullName || entry.user?.username || 'Winner'}
                              </Text>
                            </LinearGradient>
                          </View>
                          {entry.post?.caption ? (
                            <Text
                              style={{ color: muted, fontSize: 11, paddingHorizontal: 10, paddingVertical: 8 }}
                              numberOfLines={2}
                            >
                              {entry.post.caption}
                            </Text>
                          ) : null}
                        </View>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : null}

              <View
                style={{
                  flexDirection: 'row',
                  gap: 4,
                  padding: 4,
                  borderRadius: 14,
                  marginBottom: 12,
                  marginTop: 4,
                  backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.05)',
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: hairline,
                }}
              >
                {(
                  [
                    {
                      key: 'entries' as const,
                      label:
                        eventEntries.length > 0
                          ? `Entries · ${eventEntries.length}`
                          : 'Entries',
                    },
                    {
                      key: 'standings' as const,
                      label: 'Points table',
                    },
                  ] as const
                )
                  .filter((t) => !(detailQuizEvent && t.key === 'entries'))
                  .map((t) => {
                  const active = entriesBoardTab === t.key;
                  return (
                    <TouchableOpacity
                      key={t.key}
                      onPress={() => setEntriesBoardTab(t.key)}
                      style={{
                        flex: 1,
                        paddingVertical: 10,
                        borderRadius: 11,
                        alignItems: 'center',
                        backgroundColor: active
                          ? isDark
                            ? 'rgba(56,189,248,0.22)'
                            : '#FFFFFF'
                          : 'transparent',
                        ...(active
                          ? Platform.select({
                              ios: {
                                shadowColor: '#0F172A',
                                shadowOpacity: 0.08,
                                shadowRadius: 6,
                                shadowOffset: { width: 0, height: 2 },
                              },
                              android: { elevation: 1 },
                            })
                          : null),
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={t.label}
                    >
                      <Text
                        style={{
                          color: active ? accent : muted,
                          fontWeight: '800',
                          fontSize: 13,
                        }}
                      >
                        {t.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {entriesBoardTab === 'entries' ? (
              <>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 8,
                }}
              >
                <Text style={[styles.rowMeta, { color: muted, fontWeight: '700', marginBottom: 0 }]}>
                  Event entries
                  {eventEntries.length > 0 ? ` · ${eventEntries.length}` : ''}
                </Text>
                {eventDetailId ? (
                  <TouchableOpacity
                    onPress={() => void refreshEventEntries(eventDetailId, 1, false)}
                  >
                    <Text style={{ color: accent, fontWeight: '600', fontSize: 12 }}>Refresh</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
              <Text style={{ color: muted, fontSize: 12, lineHeight: 17, marginBottom: 10 }}>
                Everyone who joined can browse participants’ posts, shorts, and videos here. Tap to
                open.
              </Text>
              {eventEntriesLoading && eventEntries.length === 0 ? (
                <ActivityIndicator color={accent} style={{ marginVertical: 12 }} />
              ) : eventEntries.length === 0 ? (
                <Text style={{ color: muted, marginBottom: 14, lineHeight: 20 }}>
                  No entries yet. Be the first to submit your content below.
                </Text>
              ) : (
                <View
                  style={{
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    gap: 10,
                    marginBottom: 16,
                  }}
                >
                  {eventEntries.map((entry) => {
                    const thumb = mediaThumbUri(entry.post);
                    const kind =
                      entry.entryMediaKind === 'other'
                        ? 'Other'
                        : entry.post?.type === 'short'
                          ? 'Short'
                          : entry.post?.type === 'long_video'
                            ? 'Video'
                            : 'Post';
                    const name =
                      entry.mode === 'team'
                        ? entry.team?.name || 'Team'
                        : entry.user?.fullName || entry.user?.username || 'Entrant';
                    const detailEv = events.find((e) => e._id === eventDetailId);
                    const eventLabel =
                      entry.eventTitle ||
                      entry.post?.communityEventTitle ||
                      detailEv?.title ||
                      'Event';
                    const pageLabel =
                      entry.pageName || entry.post?.communityPageName || 'Community';
                    return (
                      <TouchableOpacity
                        key={String(entry.submissionId)}
                        style={[
                          styles.entryCardPremium,
                          {
                            borderColor: entry.isMine
                              ? isDark
                                ? 'rgba(56,189,248,0.5)'
                                : 'rgba(28,115,180,0.4)'
                              : hairline,
                            backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#FFFFFF',
                          },
                        ]}
                        onPress={() => openEntryMedia(entry.post)}
                        activeOpacity={0.88}
                      >
                        <View style={{ height: 140, backgroundColor: isDark ? '#1e293b' : '#e2e8f0' }}>
                          {thumb ? (
                            <Image
                              source={{ uri: thumb }}
                              style={{ width: '100%', height: '100%' }}
                            />
                          ) : (
                            <View
                              style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
                            >
                              <Ionicons
                                name={
                                  kind === 'Short'
                                    ? 'flash-outline'
                                    : kind === 'Video'
                                      ? 'videocam-outline'
                                      : 'image-outline'
                                }
                                size={26}
                                color={muted}
                              />
                            </View>
                          )}
                          {(kind === 'Short' || kind === 'Video') && (
                            <View
                              style={{
                                position: 'absolute',
                                right: 8,
                                bottom: 8,
                                width: 28,
                                height: 28,
                                borderRadius: 14,
                                backgroundColor: 'rgba(15,23,42,0.55)',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              <Ionicons name="play" size={14} color="#fff" />
                            </View>
                          )}
                          <View
                            style={{
                              position: 'absolute',
                              left: 8,
                              top: 8,
                              paddingHorizontal: 8,
                              paddingVertical: 3,
                              borderRadius: 999,
                              backgroundColor: entry.isMine
                                ? 'rgba(28,115,180,0.92)'
                                : 'rgba(15,23,42,0.6)',
                            }}
                          >
                            <Text style={{ color: '#fff', fontSize: 10, fontWeight: '800' }}>
                              {kind}
                              {entry.isMine ? ' · You' : ''}
                            </Text>
                          </View>
                          <LinearGradient
                            colors={['transparent', 'rgba(15,23,42,0.6)']}
                            style={{
                              position: 'absolute',
                              left: 0,
                              right: 0,
                              bottom: 0,
                              paddingHorizontal: 8,
                              paddingBottom: 6,
                              paddingTop: 20,
                            }}
                          >
                            <Text
                              style={{ color: '#FDE68A', fontSize: 9, fontWeight: '800' }}
                              numberOfLines={1}
                            >
                              {eventLabel}
                            </Text>
                          </LinearGradient>
                        </View>
                        <View style={{ paddingHorizontal: 10, paddingVertical: 8 }}>
                          <Text style={{ color: ink, fontWeight: '700', fontSize: 12 }} numberOfLines={1}>
                            {name}
                          </Text>
                          <Text
                            style={{
                              color: isDark ? '#FBBF24' : '#B45309',
                              fontSize: 10,
                              fontWeight: '700',
                              marginTop: 2,
                            }}
                            numberOfLines={1}
                          >
                            {pageLabel} · Event entry
                          </Text>
                          {entry.post?.caption ? (
                            <Text style={{ color: muted, fontSize: 11, marginTop: 2 }} numberOfLines={2}>
                              {entry.post.caption}
                            </Text>
                          ) : null}
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
              {eventEntriesHasMore && eventDetailId ? (
                <TouchableOpacity
                  onPress={() =>
                    void refreshEventEntries(eventDetailId, eventEntriesPage + 1, true)
                  }
                  disabled={eventEntriesLoading}
                  style={[
                    styles.manageRow,
                    {
                      borderColor: hairline,
                      marginTop: 10,
                      marginBottom: 4,
                      justifyContent: 'center',
                      opacity: eventEntriesLoading ? 0.7 : 1,
                    },
                  ]}
                >
                  {eventEntriesLoading ? (
                    <ActivityIndicator color={accent} size="small" />
                  ) : (
                    <Text style={{ color: accent, fontWeight: '700', fontSize: 13 }}>
                      Load more entries
                    </Text>
                  )}
                </TouchableOpacity>
              ) : null}
              </>
              ) : (
              <>
              {competitionFeedback ? (
                <View
                  style={[
                    styles.feedbackBanner,
                    {
                      backgroundColor:
                        competitionFeedback.type === 'success'
                          ? isDark
                            ? 'rgba(80,200,120,0.16)'
                            : 'rgba(16,124,65,0.1)'
                          : isDark
                            ? 'rgba(248,113,113,0.16)'
                            : 'rgba(220,38,38,0.1)',
                      borderColor:
                        competitionFeedback.type === 'success'
                          ? isDark
                            ? 'rgba(80,200,120,0.35)'
                            : 'rgba(16,124,65,0.25)'
                          : isDark
                            ? 'rgba(248,113,113,0.35)'
                            : 'rgba(220,38,38,0.25)',
                    },
                  ]}
                >
                  <Ionicons
                    name={
                      competitionFeedback.type === 'success'
                        ? 'checkmark-circle'
                        : 'alert-circle'
                    }
                    size={18}
                    color={
                      competitionFeedback.type === 'success'
                        ? isDark
                          ? '#7DDEA3'
                          : '#107C41'
                        : theme.colors.error
                    }
                  />
                  <Text
                    style={{
                      flex: 1,
                      color:
                        competitionFeedback.type === 'success'
                          ? isDark
                            ? '#7DDEA3'
                            : '#107C41'
                          : theme.colors.error,
                      fontSize: 13,
                      fontWeight: '600',
                      lineHeight: 18,
                    }}
                  >
                    {competitionFeedback.text}
                  </Text>
                  <TouchableOpacity
                    onPress={() => setCompetitionFeedback(null)}
                    hitSlop={10}
                    accessibilityLabel="Dismiss message"
                  >
                    <Ionicons name="close" size={16} color={muted} />
                  </TouchableOpacity>
                </View>
              ) : null}

              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 8,
                }}
              >
                <Text style={[styles.rowMeta, { color: muted, fontWeight: '700', marginBottom: 0 }]}>
                  Points table
                </Text>
                {eventDetailId ? (
                  <TouchableOpacity onPress={() => void refreshCompetitionBoard(eventDetailId)}>
                    <Text style={{ color: accent, fontWeight: '600', fontSize: 12 }}>Refresh</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
              <Text style={{ color: muted, fontSize: 12, lineHeight: 17, marginBottom: 10 }}>
                Live ranks and scores for everyone in this event — no need to scroll past entries.
              </Text>
              {boardLoading && leaderboard.length === 0 ? (
                <ActivityIndicator color={accent} style={{ marginVertical: 12 }} />
              ) : leaderboard.length === 0 ? (
                <Text style={{ color: muted, textAlign: 'center', paddingVertical: 12 }}>
                  No competitors on the points table yet — register or complete a team to appear here
                </Text>
              ) : (
                (() => {
                  const detailEv = events.find((e) => e._id === eventDetailId);
                  const isPoints = boardScoringSystem === 'points_table';
                  const isQuizBoard =
                    boardScoringSystem === 'quiz' || isQuizEventLike(detailEv);
                  const freeJudge =
                    !isQuizBoard &&
                    (boardJudgeScoreMode === 'free' ||
                      detailEv?.competition?.judgeScoreMode === 'free' ||
                      isOthersOnlyMedia(
                        normalizeAllowedMedia(
                          detailEv?.competition?.allowedMedia || detailEv?.allowedEntryMedia
                        )
                      ));
                  const prizeByPlace: Record<number, number | undefined> = {};
                  for (const prize of resolvePrizePlaces(detailEv)) {
                    prizeByPlace[Number(prize.place)] = Number(prize.amount);
                  }
                  const pointsCfg =
                    boardPointsConfig ||
                    (detailEv?.competition?.pointsConfig
                      ? normalizePointsConfig(detailEv.competition.pointsConfig)
                      : null);
                  const columns = buildStandingsColumns({
                    isPoints,
                    isQuiz: isQuizBoard,
                    pointsConfig: pointsCfg,
                    rankBy: detailEv?.competition?.rankBy,
                    rankMode: boardRankMode || detailEv?.competition?.rankMode,
                  });
                  const canHostScore = !!detailEv?.canManage;
                  const creativeEnabled = !!(
                    pointsCfg?.creative?.enabled ||
                    detailEv?.competition?.pointsConfig?.creative?.enabled
                  );
                  const enabledCustomCols = (
                    pointsCfg?.customColumns ||
                    detailEv?.competition?.pointsConfig?.customColumns ||
                    []
                  ).filter((c) => c.enabled);
                  return (
                    <>
                    <EventPodium
                      rows={leaderboard}
                      isQuiz={isQuizBoard}
                      prizeByPlace={prizeByPlace}
                      currency={detailEv?.prizeCurrency || detailEv?.competition?.prizeCurrency}
                      myUserId={myUserId}
                      placeCount={
                        resolvePrizePlaces(detailEv).length ||
                        Object.keys(prizeByPlace || {}).length ||
                        3
                      }
                      ink={ink}
                      muted={muted}
                    />
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      style={{
                        borderRadius: 14,
                        borderWidth: StyleSheet.hairlineWidth,
                        borderColor: hairline,
                        backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#fff',
                      }}
                    >
                      <View style={{ minWidth: '100%' }}>
                        <View
                          style={[
                            styles.standingsHeader,
                            {
                              borderBottomColor: isDark
                                ? 'rgba(251,191,36,0.25)'
                                : 'rgba(217,119,6,0.2)',
                              backgroundColor: isDark
                                ? 'rgba(245,158,11,0.08)'
                                : 'rgba(254,243,199,0.55)',
                            },
                          ]}
                        >
                          <Text
                            style={{
                              width: 28,
                              color: muted,
                              fontSize: 11,
                              fontWeight: '800',
                            }}
                          >
                            #
                          </Text>
                          <Text
                            style={{
                              width: 168,
                              color: muted,
                              fontSize: 11,
                              fontWeight: '800',
                            }}
                          >
                            Competitors
                          </Text>
                          {columns.map((col) => (
                            <Text
                              key={col.key}
                              style={{
                                width: col.width,
                                color: muted,
                                fontSize: 11,
                                fontWeight: '800',
                                textAlign: 'center',
                              }}
                            >
                              {col.label}
                            </Text>
                          ))}
                          {isQuizBoard ? null : (
                          <Text
                            style={{
                              width: 132,
                              color: muted,
                              fontSize: 11,
                              fontWeight: '800',
                              paddingLeft: 6,
                            }}
                          >
                            Entries
                          </Text>
                          )}
                        </View>
                        {leaderboard.map((row, idx) => {
                          const crest = competitorCrestFor(row);
                          const name =
                            row.mode === 'team'
                              ? row.team?.name || 'Team'
                              : row.user?.fullName || row.user?.username || 'Entrant';
                          const thumbs = standingsEntryThumbs(row);
                          return (
                            <View
                              key={`${row.rank}-${row.submissionId || row.team?._id || row.userId || idx}`}
                              style={{
                                borderTopWidth: idx === 0 ? 0 : StyleSheet.hairlineWidth,
                                borderTopColor: hairline,
                                paddingHorizontal: 10,
                                paddingVertical: 10,
                              }}
                            >
                              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                <Text
                                  style={{
                                    width: 28,
                                    color: ink,
                                    fontWeight: '800',
                                    fontSize: 13,
                                  }}
                                >
                                  {row.rank != null ? row.rank : '—'}
                                </Text>
                                <View
                                  style={{
                                    width: 168,
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    gap: 8,
                                    paddingRight: 6,
                                  }}
                                >
                                  <View
                                    style={{
                                      width: 32,
                                      height: 32,
                                      borderRadius: 16,
                                      overflow: 'hidden',
                                      backgroundColor: rowAvatarUri(row)
                                        ? '#0F3D2E'
                                        : crest.bg,
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      borderWidth:
                                        myUserId &&
                                        String(row.userId || row.user?._id || '') === myUserId
                                          ? 2
                                          : 0,
                                      borderColor: EVENT_DARK.green,
                                    }}
                                  >
                                    {rowAvatarUri(row) ? (
                                      <Image
                                        source={{
                                          uri: optimizeMediaUrl(rowAvatarUri(row), {
                                            width: 80,
                                            height: 80,
                                          }),
                                        }}
                                        style={{ width: '100%', height: '100%' }}
                                      />
                                    ) : (
                                      <Ionicons name={crest.icon} size={16} color={crest.fg} />
                                    )}
                                  </View>
                                  <View style={{ flex: 1 }}>
                                    <Text
                                      style={{ color: ink, fontWeight: '700', fontSize: 13 }}
                                      numberOfLines={1}
                                    >
                                      {name}
                                      {myUserId &&
                                      String(row.userId || row.user?._id || '') === myUserId
                                        ? ' (Me)'
                                        : ''}
                                    </Text>
                                    <Text style={{ color: muted, fontSize: 10 }} numberOfLines={1}>
                                      {row.awaitingEntry || row.rank == null
                                        ? 'Awaiting'
                                        : row.mode === 'team'
                                          ? 'Team'
                                          : row.boardRole === 'host'
                                            ? 'Host'
                                            : row.boardRole === 'owner'
                                              ? 'Owner'
                                              : row.boardRole === 'admin'
                                                ? 'Admin'
                                                : row.boardRole === 'moderator'
                                                  ? 'Moderator'
                                                  : 'Individual'}
                                      {isQuizBoard &&
                                      !row.awaitingEntry &&
                                      rowDurationLabel(row)
                                        ? ` · ⏱ ${rowDurationLabel(row)}`
                                        : ''}
                                    </Text>
                                  </View>
                                  {canModerate && row.submissionId && eventDetailId ? (
                                    <TouchableOpacity
                                      hitSlop={8}
                                      accessibilityLabel={`Remove entry from ${name}`}
                                      onPress={() => {
                                        const sid = row.submissionId!;
                                        const eid = eventDetailId;
                                        confirmDestructive(
                                          'Remove this entry?',
                                          `${name}'s submission will be removed from the competition. They can upload a new entry if entries are still open.`,
                                          'Remove',
                                          async () => {
                                            try {
                                              await removeCompetitionSubmission(
                                                eid,
                                                sid,
                                                'Removed by host'
                                              );
                                              setCompetitionFeedback({
                                                type: 'success',
                                                text: 'Entry removed. They can submit a new post.',
                                              });
                                              await Promise.all([
                                                refreshCompetitionBoard(eid),
                                                refreshEventEntries(eid, 1, false),
                                              ]);
                                            } catch (e: any) {
                                              setCompetitionFeedback({
                                                type: 'error',
                                                text: friendlyCompetitionError(
                                                  e?.message ||
                                                    e?.userMessage ||
                                                    'Could not remove that entry.'
                                                ),
                                              });
                                            }
                                          }
                                        );
                                      }}
                                    >
                                      <Text
                                        style={{
                                          color: theme.colors.error,
                                          fontSize: 11,
                                          fontWeight: '700',
                                        }}
                                      >
                                        Remove
                                      </Text>
                                    </TouchableOpacity>
                                  ) : null}
                                </View>
                                {columns.map((col) => (
                                  <Text
                                    key={col.key}
                                    style={{
                                      width: col.width,
                                      color: col.key === 'pts' ? ink : muted,
                                      fontWeight: col.key === 'pts' ? '800' : '600',
                                      fontSize: 12,
                                      textAlign: 'center',
                                      fontVariant: ['tabular-nums'],
                                    }}
                                  >
                                    {col.value(row)}
                                  </Text>
                                ))}
                                {isQuizBoard ? null : (
                                <View
                                  style={{
                                    width: 132,
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    gap: 4,
                                    paddingLeft: 6,
                                  }}
                                >
                                  {thumbs.length === 0 || row.awaitingEntry ? (
                                    <Text style={{ color: muted, fontSize: 10, fontWeight: '600' }}>
                                      Awaiting entry
                                    </Text>
                                  ) : (
                                    thumbs.slice(0, 5).map((entry, tIdx) => {
                                      const thumb = mediaThumbUri(entry.post || entry);
                                      const post = entry.post;
                                      const postId = String(entry.postId || post?._id || '');
                                      return (
                                        <TouchableOpacity
                                          key={`${entry.submissionId || postId || tIdx}`}
                                          onPress={() => {
                                            if (!postId) return;
                                            if (!entriesScreen) setEventDetailId(null);
                                            router.push(
                                              contentRoute(postId, post?.type) as any
                                            );
                                          }}
                                          style={{
                                            width: 28,
                                            height: 28,
                                            borderRadius: 8,
                                            overflow: 'hidden',
                                            backgroundColor: isDark ? '#1e293b' : '#e2e8f0',
                                            borderWidth: StyleSheet.hairlineWidth,
                                            borderColor: hairline,
                                          }}
                                          accessibilityLabel="Open entry"
                                        >
                                          {thumb ? (
                                            <Image
                                              source={{ uri: thumb }}
                                              style={{ width: '100%', height: '100%' }}
                                            />
                                          ) : (
                                            <View
                                              style={{
                                                flex: 1,
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                              }}
                                            >
                                              <Ionicons
                                                name={
                                                  post?.type === 'short'
                                                    ? 'flash-outline'
                                                    : post?.type === 'long_video'
                                                      ? 'videocam-outline'
                                                      : 'image-outline'
                                                }
                                                size={12}
                                                color={muted}
                                              />
                                            </View>
                                          )}
                                        </TouchableOpacity>
                                      );
                                    })
                                  )}
                                </View>
                                )}
                              </View>
                              {canHostScore && row.submissionId && eventDetailId && !isQuizBoard ? (
                                <View
                                  style={{
                                    flexDirection: 'row',
                                    flexWrap: 'wrap',
                                    gap: 6,
                                    marginTop: 8,
                                    marginLeft: 28,
                                  }}
                                >
                                  {canHostScore &&
                                  isPoints &&
                                  (creativeEnabled || enabledCustomCols.length > 0) ? (
                                    <>
                                      {creativeEnabled ? (
                                        <TouchableOpacity
                                          onPress={() =>
                                            promptCreativeScore(
                                              eventDetailId,
                                              row.submissionId!,
                                              row.creativeScore
                                            )
                                          }
                                          style={{
                                            paddingHorizontal: 8,
                                            paddingVertical: 4,
                                            borderRadius: 999,
                                            borderWidth: StyleSheet.hairlineWidth,
                                            borderColor: hairline,
                                          }}
                                        >
                                          <Text
                                            style={{
                                              color: accent,
                                              fontSize: 11,
                                              fontWeight: '700',
                                            }}
                                          >
                                            Creative
                                            {row.creativeScore != null
                                              ? ` ${row.creativeScore}`
                                              : ''}
                                          </Text>
                                        </TouchableOpacity>
                                      ) : null}
                                      {enabledCustomCols.map((col) => {
                                        const current =
                                          row.customScores?.[col.id] ??
                                          row.customBreakdown?.find((b) => b.columnId === col.id)
                                            ?.score ??
                                          null;
                                        return (
                                          <TouchableOpacity
                                            key={col.id}
                                            onPress={() =>
                                              promptCustomColumnScore(
                                                eventDetailId,
                                                row.submissionId!,
                                                col,
                                                current
                                              )
                                            }
                                            style={{
                                              paddingHorizontal: 8,
                                              paddingVertical: 4,
                                              borderRadius: 999,
                                              borderWidth: StyleSheet.hairlineWidth,
                                              borderColor: hairline,
                                            }}
                                          >
                                            <Text
                                              style={{
                                                color: accent,
                                                fontSize: 11,
                                                fontWeight: '700',
                                              }}
                                            >
                                              {col.label}
                                              {current != null ? ` ${current}` : ''}
                                            </Text>
                                          </TouchableOpacity>
                                        );
                                      })}
                                    </>
                                  ) : null}
                                  {canHostScore && !isPoints ? (
                                    <TouchableOpacity
                                      onPress={() => {
                                        const sid = row.submissionId!;
                                        const eid = eventDetailId;
                                        if (freeJudge) {
                                          // Any number ≥ 0 — typed, can be updated live.
                                          setFreeScoreTarget({
                                            eventId: eid,
                                            submissionId: sid,
                                            name,
                                            current:
                                              row.judgeScore != null &&
                                              Number.isFinite(Number(row.judgeScore))
                                                ? Number(row.judgeScore)
                                                : null,
                                          });
                                          setFreeScoreText(
                                            row.judgeScore != null ? String(row.judgeScore) : ''
                                          );
                                          return;
                                        }
                                        Alert.alert('Judge score', 'Pick a score from 1–10', [
                                          ...[10, 8, 6, 4, 2].map((score) => ({
                                            text: String(score),
                                            onPress: async () => {
                                              try {
                                                // Optimistic: Pts/Judge update immediately while board reloads.
                                                setLeaderboard((prev) =>
                                                  prev.map((r) =>
                                                    r.submissionId === sid
                                                      ? {
                                                          ...r,
                                                          judgeScore: score,
                                                          metric: score,
                                                        }
                                                      : r
                                                  )
                                                );
                                                setBoardRankMode('judges');
                                                await scoreCompetitionSubmission(eid, sid, score);
                                                await refreshCompetitionBoard(eid);
                                                setCompetitionFeedback({
                                                  type: 'success',
                                                  text: `Judge score saved (${score}/10). Republish winners if you want the showcase updated.`,
                                                });
                                              } catch (e: any) {
                                                await refreshCompetitionBoard(eid);
                                                setCompetitionFeedback({
                                                  type: 'error',
                                                  text: friendlyCompetitionError(e?.message),
                                                });
                                              }
                                            },
                                          })),
                                          { text: 'Cancel', style: 'cancel' as const },
                                        ]);
                                      }}
                                    >
                                      <Ionicons name="star-outline" size={16} color={accent} />
                                    </TouchableOpacity>
                                  ) : null}
                                </View>
                              ) : null}
                            </View>
                          );
                        })}
                      </View>
                    </ScrollView>
                    </>
                  );
                })()
              )}
              </>
              )}
            </ScrollView>
          </View>
      ) : null}

      <QuizQuestionEditorModal
        visible={!!quizEditorEvent}
        eventId={quizEditorEvent?.id ?? null}
        eventTitle={quizEditorEvent?.title}
        onClose={closeQuizEditor}
        onSaved={(count, availability) => {
          setManageFeedback({
            type: 'success',
            text: `${count} quiz question${count === 1 ? '' : 's'} saved.`,
          });
          void loadTab();
          const id = quizEditorEvent?.id;
          if (id) {
            void refreshQuizStatus(id);
            if (availability?.readyToRelease) {
              // Late upload: the quiz stays on hold until the host explicitly releases it.
              setTimeout(
                () =>
                  Alert.alert(
                    'Questions saved — release the quiz?',
                    'Participants are waiting. Release the quiz now to open it for everyone.',
                    [
                      { text: 'Not yet', style: 'cancel' },
                      { text: 'Release quiz', onPress: () => void handleReleaseQuiz(id) },
                    ]
                  ),
                400
              );
            }
          }
        }}
      />

      <Modal
        visible={!!freeScoreTarget}
        transparent
        animationType="fade"
        onRequestClose={() => setFreeScoreTarget(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1 }}
        >
          <Pressable
            style={[styles.modalOverlay, { justifyContent: 'center', padding: 24 }]}
            onPress={() => setFreeScoreTarget(null)}
          >
            <Pressable
              onPress={() => {}}
              style={{
                borderRadius: 22,
                padding: 18,
                gap: 12,
                backgroundColor: EVENT_DARK.bgDeep,
                borderWidth: 1,
                borderColor: EVENT_DARK.hairline,
              }}
            >
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 17 }}>Judge score</Text>
              <Text style={{ color: EVENT_DARK.muted, fontSize: 12, lineHeight: 17 }}>
                {freeScoreTarget?.name ? `${freeScoreTarget.name} — ` : ''}type any number you
                want (e.g. 1, 2, 3, 10, 250). You can change it again while the event is live.
              </Text>
              <TextInput
                value={freeScoreText}
                onChangeText={(t) => setFreeScoreText(t.replace(/[^\d.]/g, ''))}
                keyboardType="decimal-pad"
                autoFocus
                placeholder="Score"
                placeholderTextColor={EVENT_DARK.muted}
                onSubmitEditing={() => void saveFreeScore()}
                style={{
                  color: '#fff',
                  fontSize: 22,
                  fontWeight: '800',
                  borderWidth: 1,
                  borderColor: EVENT_DARK.hairline,
                  backgroundColor: 'rgba(0,0,0,0.3)',
                  borderRadius: 14,
                  paddingHorizontal: 14,
                  paddingVertical: 12,
                }}
              />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TouchableOpacity
                  onPress={() => setFreeScoreTarget(null)}
                  style={{
                    flex: 1,
                    paddingVertical: 13,
                    borderRadius: 14,
                    alignItems: 'center',
                    backgroundColor: 'rgba(255,255,255,0.08)',
                  }}
                >
                  <Text style={{ color: '#fff', fontWeight: '700' }}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => void saveFreeScore()}
                  disabled={freeScoreSaving}
                  style={{
                    flex: 1,
                    paddingVertical: 13,
                    borderRadius: 14,
                    alignItems: 'center',
                    backgroundColor: EVENT_DARK.green,
                    opacity: freeScoreSaving ? 0.7 : 1,
                  }}
                >
                  {freeScoreSaving ? (
                    <ActivityIndicator color="#042F2E" />
                  ) : (
                    <Text style={{ color: '#042F2E', fontWeight: '800' }}>Save</Text>
                  )}
                </TouchableOpacity>
              </View>
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 16, marginBottom: 10 },
  shell: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 16,
    overflow: 'hidden',
  },
  shellHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  shellEyebrow: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    marginBottom: 3,
  },
  shellTitle: { fontSize: 24, fontWeight: '800', letterSpacing: -0.5 },
  shellSubtitle: { fontSize: 12, marginTop: 4, lineHeight: 16 },
  headerAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  headerActionText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  tabTrack: {
    flexDirection: 'row',
    borderRadius: 16,
    padding: 4,
    marginBottom: 10,
    gap: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tabPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
  },
  list: { marginTop: 6, gap: 14 },
  eventCardPremium: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 16,
    gap: 14,
    overflow: 'hidden',
  },
  wizardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  wizardNavBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  manageActionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  manageActionTile: {
    width: '48%',
    flexGrow: 1,
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  manageSectionLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    marginTop: 8,
  },
  manageDangerZone: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    gap: 8,
    marginTop: 12,
  },
  ruleChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 8,
  },
  ruleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: '100%',
  },
  softAlert: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 12,
  },
  showcaseCard: {
    width: 148,
    borderRadius: 18,
    overflow: 'hidden',
    shadowOpacity: 0.1,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  entryCardPremium: {
    width: '47%',
    flexGrow: 1,
    maxWidth: '48%',
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
  },
  standingsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  segmentTrack: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: 14,
    gap: 2,
  },
  segmentPill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  eventHero: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'flex-start',
  },
  eventProfileRail: {
    width: 56,
    alignItems: 'center',
  },
  eventProfileAvatar: {
    width: 56,
    height: 56,
    borderRadius: 16,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  eventProfileImage: {
    width: '100%',
    height: '100%',
  },
  eventDateChip: {
    marginTop: -9,
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOpacity: 0.1,
        shadowRadius: 5,
        shadowOffset: { width: 0, height: 2 },
      },
      android: { elevation: 2 },
    }),
  },
  eventDateChipDay: {
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 14,
  },
  eventDateChipMonth: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.4,
    lineHeight: 11,
  },
  eventHeroBody: { flex: 1, minWidth: 0 },
  eventTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  eventScopeBar: {
    flexDirection: 'row',
    borderRadius: 12,
    padding: 3,
    marginBottom: 12,
    gap: 3,
  },
  eventScopeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 9,
  },
  eventTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.3,
    lineHeight: 21,
  },
  eventOverflowBtn: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eventWhen: {
    fontSize: 12,
    marginTop: 4,
    lineHeight: 16,
  },
  eventLocRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  eventBadgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  miniBadge: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  eventCtaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  eventPrimaryCta: {
    flex: 1,
    borderRadius: 14,
    overflow: 'hidden',
  },
  eventPrimaryCtaInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 12,
  },
  eventPrimaryCtaText: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 14,
    letterSpacing: -0.1,
  },
  eventSecondaryCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  eventSecondaryCtaText: {
    fontWeight: '700',
    fontSize: 13,
  },
  eventRegisteredBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    minHeight: 44,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  eventRegisteredStatus: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minWidth: 0,
  },
  eventRegisteredLabel: {
    flexShrink: 1,
    fontWeight: '700',
    fontSize: 13,
    lineHeight: 18,
    letterSpacing: -0.1,
  },
  eventLeaveBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  eventLeaveBtnText: {
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 16,
    includeFontPadding: false,
    textAlignVertical: 'center' as const,
  },
  eventIconRail: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(148,163,184,0.14)',
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  eventIconBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 6,
  },
  eventIconLabel: {
    fontSize: 10,
    fontWeight: '600',
  },
  manageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  manageRowText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
  },
  contentPickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    padding: 8,
  },
  contentThumb: {
    width: 52,
    height: 52,
    borderRadius: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
  },
  rowIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBody: { flex: 1, minWidth: 0 },
  rowTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowTitle: { fontSize: 15, fontWeight: '700', letterSpacing: -0.2, flexShrink: 1 },
  rowMeta: { fontSize: 12, marginTop: 3, lineHeight: 16 },
  rowActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  badge: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  openChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  ghostChip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  empty: {
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 18,
    paddingVertical: 32,
    paddingHorizontal: 18,
    marginTop: 8,
  },
  emptyIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: { fontSize: 15, fontWeight: '700', marginBottom: 4 },
  emptySub: { fontSize: 13, textAlign: 'center', lineHeight: 18 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
  },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 0 },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
  },
  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  formSection: {
    borderWidth: 1,
    borderRadius: 20,
    padding: 14,
    marginBottom: 12,
  },
  formSectionTitle: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    marginBottom: 10,
  },
  tzField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
  },
  tzIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  capacityInput: {
    width: '100%',
    maxWidth: 140,
    textAlign: 'center',
    fontSize: 18,
    fontWeight: '800',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: Platform.OS === 'ios' ? 10 : 6,
  },
  capacityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  capacityBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choiceGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  choiceGridWrap: {
    flexWrap: 'wrap',
  },
  choiceCard: {
    flex: 1,
    minWidth: 0,
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 4,
  },
  allowedTick: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#16A34A',
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      ios: {
        shadowColor: '#16A34A',
        shadowOpacity: 0.35,
        shadowRadius: 4,
        shadowOffset: { width: 0, height: 1 },
      },
      android: { elevation: 2 },
    }),
  },
  perTypeStepper: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  perTypeStepBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  regToggle: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  primaryBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    paddingVertical: 14,
    marginTop: 4,
  },
  primaryBtnText: { color: '#fff', fontWeight: '800', fontSize: 15, letterSpacing: -0.1 },
  input: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 10,
    fontSize: 14,
  },
  error: { marginVertical: 8, fontSize: 13 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  /** Bottom-anchored sheets stay above the keyboard more reliably. */
  modalOverlaySheet: {
    justifyContent: 'flex-end',
    paddingBottom: Platform.OS === 'ios' ? 12 : 20,
  },
  modalBackdropHit: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  modalCard: { borderRadius: 22, padding: 18 },
  modalCardSheet: {
    borderRadius: 28,
    maxHeight: '88%',
    width: '100%',
    alignSelf: 'center',
    overflow: 'hidden',
  },
  modalScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  modalScrollContent: {
    paddingBottom: 28,
    flexGrow: 1,
  },
  modalTitle: { fontSize: 18, fontWeight: '800', marginBottom: 4, letterSpacing: -0.2 },
  modalHint: { fontSize: 13, lineHeight: 18, marginBottom: 14 },
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10, alignItems: 'center' },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  requestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
  },
});
