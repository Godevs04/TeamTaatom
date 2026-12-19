import type { AllowedEntryMedia, CommunityEvent, EventPrizePlace } from '../../../services/community';

/**
 * Brand accent tokens shared by event UI.
 * Screens should use the app light/dark theme for backgrounds/text;
 * keep emerald accents for rings, CTAs, and prize highlights.
 */
export const EVENT_ACCENT = {
  /** Brand emerald (same as colors.accent / success). */
  green: '#50C878',
  greenSoft: 'rgba(80,200,120,0.16)',
  greenGlow: 'rgba(80,200,120,0.28)',
  hairline: 'rgba(80,200,120,0.22)',
  gold: '#FBBF24',
  silver: '#CBD5E1',
  bronze: '#D08A5B',
};

/** @deprecated Prefer app theme + EVENT_ACCENT; kept for gradual migration. */
export const EVENT_DARK = {
  bg: '#050B0A',
  bgDeep: '#020605',
  surface: 'rgba(255,255,255,0.05)',
  surfaceStrong: 'rgba(255,255,255,0.09)',
  hairline: EVENT_ACCENT.hairline,
  headerTop: '#0F3D2E',
  headerBottom: '#071A14',
  green: EVENT_ACCENT.green,
  greenSoft: EVENT_ACCENT.greenSoft,
  greenGlow: EVENT_ACCENT.greenGlow,
  text: '#F1F5F9',
  muted: '#8E9AA8',
  gold: EVENT_ACCENT.gold,
  silver: EVENT_ACCENT.silver,
  bronze: EVENT_ACCENT.bronze,
};

/** Resolve event chrome colors from the active app theme. */
export function eventThemeColors(theme: {
  colors: {
    background: string;
    text: string;
    textSecondary: string;
    card?: string;
    border?: string;
  };
}, isDark: boolean) {
  return {
    bg: theme.colors.background,
    ink: theme.colors.text,
    muted: theme.colors.textSecondary,
    surface: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.04)',
    surfaceStrong: isDark ? 'rgba(255,255,255,0.1)' : '#FFFFFF',
    hairline: isDark ? 'rgba(80,200,120,0.22)' : 'rgba(80,200,120,0.28)',
    green: EVENT_ACCENT.green,
    greenSoft: EVENT_ACCENT.greenSoft,
    gold: EVENT_ACCENT.gold,
    silver: EVENT_ACCENT.silver,
    bronze: EVENT_ACCENT.bronze,
  };
}

const CURRENCY_SYMBOL: Record<string, string> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
  AUD: 'A$',
  CAD: 'C$',
  JPY: '¥',
  AED: 'AED ',
};

export function formatMoney(amount: number | null | undefined, currency = 'INR'): string {
  const n = Number(amount);
  if (!Number.isFinite(n)) return '—';
  const code = String(currency || 'INR').toUpperCase();
  const symbol = CURRENCY_SYMBOL[code] ?? `${code} `;
  return `${symbol}${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

export function ordinal(n: number): string {
  const v = Math.abs(Math.round(n));
  const mod100 = v % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${v}th`;
  switch (v % 10) {
    case 1:
      return `${v}st`;
    case 2:
      return `${v}nd`;
    case 3:
      return `${v}rd`;
    default:
      return `${v}th`;
  }
}

/** m:ss (or h:mm:ss) from milliseconds. */
export function formatDurationMs(ms: number | null | undefined): string {
  const n = Number(ms);
  if (!Number.isFinite(n) || n < 0) return '—';
  const total = Math.floor(n / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (v: number) => String(v).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function isQuizEventLike(
  ev?: Pick<CommunityEvent, 'isQuizEvent' | 'allowedEntryMedia' | 'competition'> | null
): boolean {
  if (!ev) return false;
  if (ev.isQuizEvent) return true;
  if (ev.competition?.scoringSystem === 'quiz') return true;
  const raw = ev.competition?.allowedMedia ?? ev.allowedEntryMedia;
  if (raw === 'quiz') return true;
  return Array.isArray(raw) && raw.length === 1 && raw[0] === 'quiz';
}

export function isOthersOnlyMedia(media?: AllowedEntryMedia[] | AllowedEntryMedia | string | null) {
  if (Array.isArray(media)) return media.length === 1 && media[0] === 'other';
  return media === 'other';
}

export function resolvePrizePlaces(
  ev?: Pick<CommunityEvent, 'prizesEnabled' | 'prizePlaces' | 'competition'> | null
): EventPrizePlace[] {
  if (!ev) return [];
  const enabled = ev.prizesEnabled ?? ev.competition?.prizesEnabled;
  if (!enabled) return [];
  const raw = ev.prizePlaces?.length ? ev.prizePlaces : ev.competition?.prizePlaces || [];
  return [...raw]
    .filter((p) => p && Number.isFinite(Number(p.amount)))
    .sort((a, b) => Number(a.place) - Number(b.place));
}

export function prizeTotalOf(
  ev?: Pick<CommunityEvent, 'prizesEnabled' | 'prizePlaces' | 'prizeTotal' | 'competition'> | null
): number {
  if (!ev) return 0;
  if (Number.isFinite(Number(ev.prizeTotal)) && Number(ev.prizeTotal) > 0) {
    return Number(ev.prizeTotal);
  }
  return resolvePrizePlaces(ev).reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
}

export type CountdownTarget = {
  /** 'starts' = before startsAt, 'ends' = running, 'ended' = past endsAt/start */
  phase: 'starts' | 'ends' | 'ended';
  remainingMs: number;
  /** 0..1 progress of the ring (elapsed share of the current window). */
  progress: number;
  label: string;
};

/** Countdown to startsAt (upcoming) or endsAt (running). */
export function computeCountdown(
  startsAt?: string | null,
  endsAt?: string | null,
  now = Date.now(),
  createdAt?: string | null
): CountdownTarget {
  const start = startsAt ? new Date(startsAt).getTime() : NaN;
  const end = endsAt ? new Date(endsAt).getTime() : NaN;
  if (Number.isFinite(start) && now < start) {
    const created = createdAt ? new Date(createdAt).getTime() : NaN;
    const base = Number.isFinite(created) && created < start ? created : start - 7 * 86_400_000;
    const total = Math.max(1, start - base);
    return {
      phase: 'starts',
      remainingMs: start - now,
      progress: Math.min(1, Math.max(0, 1 - (start - now) / total)),
      label: 'Starts in',
    };
  }
  if (Number.isFinite(end)) {
    if (now < end) {
      const from = Number.isFinite(start) ? start : end - 86_400_000;
      const total = Math.max(1, end - from);
      return {
        phase: 'ends',
        remainingMs: end - now,
        progress: Math.min(1, Math.max(0, (end - now) / total)),
        label: 'Ends in',
      };
    }
    return { phase: 'ended', remainingMs: 0, progress: 0, label: 'Ended' };
  }
  if (Number.isFinite(start)) {
    return { phase: 'ended', remainingMs: 0, progress: 0, label: 'Started' };
  }
  return { phase: 'ended', remainingMs: 0, progress: 0, label: '—' };
}

export function splitHms(ms: number): { h: string; m: string; s: string } {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (v: number) => String(v).padStart(2, '0');
  return { h: pad(h), m: pad(m), s: pad(s) };
}

/** Placeholder banner creatives for the quiz screen (rotate every 10s). */
export type QuizBanner = {
  id: string;
  title: string;
  subtitle: string;
  cta: string;
  icon: string;
  colors: [string, string];
};

export const QUIZ_BANNERS: QuizBanner[] = [
  {
    id: 'travel',
    title: 'Explore the World',
    subtitle: 'Your next adventure awaits!',
    cta: 'Learn More',
    icon: 'airplane',
    colors: ['#0EA5E9', '#0369A1'],
  },
  {
    id: 'stay',
    title: 'Book Smart Stays',
    subtitle: 'Hotels up to 40% off this week',
    cta: 'View Deals',
    icon: 'bed',
    colors: ['#F59E0B', '#B45309'],
  },
  {
    id: 'food',
    title: 'Taste Local Flavours',
    subtitle: 'Find the best street food near you',
    cta: 'Discover',
    icon: 'restaurant',
    colors: ['#EF4444', '#9F1239'],
  },
  {
    id: 'gear',
    title: 'Pack Light, Go Far',
    subtitle: 'Travel gear for every journey',
    cta: 'Shop Now',
    icon: 'bag-handle',
    colors: ['#10B981', '#047857'],
  },
];

export const QUIZ_BANNER_ROTATE_MS = 10_000;
