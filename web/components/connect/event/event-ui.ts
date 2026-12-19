import type { AllowedEntryMedia, CommunityEvent, EventPrizePlace } from "../../../lib/community-api";

const CURRENCY_SYMBOL: Record<string, string> = {
  INR: "₹",
  USD: "$",
  EUR: "€",
  GBP: "£",
  AUD: "A$",
  CAD: "C$",
  JPY: "¥",
  AED: "AED ",
};

export function formatMoney(amount: number | null | undefined, currency = "INR"): string {
  const n = Number(amount);
  if (!Number.isFinite(n)) return "—";
  const code = String(currency || "INR").toUpperCase();
  const symbol = CURRENCY_SYMBOL[code] ?? `${code} `;
  return `${symbol}${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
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
  if (!Number.isFinite(n) || n < 0) return "—";
  const total = Math.floor(n / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (v: number) => String(v).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function isQuizEventLike(
  ev?: Pick<CommunityEvent, "isQuizEvent" | "allowedEntryMedia" | "competition"> | null
): boolean {
  if (!ev) return false;
  if (ev.isQuizEvent) return true;
  if (ev.competition?.scoringSystem === "quiz") return true;
  const raw = ev.competition?.allowedMedia ?? ev.allowedEntryMedia;
  if (raw === "quiz") return true;
  return Array.isArray(raw) && raw.length === 1 && raw[0] === "quiz";
}

export function resolvePrizePlaces(
  ev?: Pick<CommunityEvent, "prizesEnabled" | "prizePlaces" | "competition"> | null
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
  ev?: Pick<CommunityEvent, "prizesEnabled" | "prizePlaces" | "prizeTotal" | "competition"> | null
): number {
  if (!ev) return 0;
  if (Number.isFinite(Number(ev.prizeTotal)) && Number(ev.prizeTotal) > 0) {
    return Number(ev.prizeTotal);
  }
  return resolvePrizePlaces(ev).reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
}

export type CountdownTarget = {
  phase: "starts" | "ends" | "ended";
  remainingMs: number;
  /** 0..1 ring progress. */
  progress: number;
  label: string;
};

export function computeCountdown(
  startsAt?: string | null,
  endsAt?: string | null,
  now = Date.now()
): CountdownTarget {
  const start = startsAt ? new Date(startsAt).getTime() : NaN;
  const end = endsAt ? new Date(endsAt).getTime() : NaN;
  if (Number.isFinite(start) && now < start) {
    const total = 7 * 86_400_000;
    return {
      phase: "starts",
      remainingMs: start - now,
      progress: Math.min(1, Math.max(0, 1 - (start - now) / total)),
      label: "Starts in",
    };
  }
  if (Number.isFinite(end)) {
    if (now < end) {
      const from = Number.isFinite(start) ? start : end - 86_400_000;
      const total = Math.max(1, end - from);
      return {
        phase: "ends",
        remainingMs: end - now,
        progress: Math.min(1, Math.max(0, (end - now) / total)),
        label: "Ends in",
      };
    }
    return { phase: "ended", remainingMs: 0, progress: 0, label: "Ended" };
  }
  if (Number.isFinite(start)) {
    return { phase: "ended", remainingMs: 0, progress: 0, label: "Started" };
  }
  return { phase: "ended", remainingMs: 0, progress: 0, label: "—" };
}

export function splitHms(ms: number): { h: string; m: string; s: string } {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (v: number) => String(v).padStart(2, "0");
  return { h: pad(h), m: pad(m), s: pad(s) };
}

export type QuizBanner = {
  id: string;
  title: string;
  subtitle: string;
  cta: string;
  /** Tailwind gradient classes. */
  gradient: string;
  emoji: string;
};

/** Placeholder creatives — rotate every 10s without remounting the quiz. */
export const QUIZ_BANNERS: QuizBanner[] = [
  {
    id: "travel",
    title: "Explore the World",
    subtitle: "Your next adventure awaits!",
    cta: "Learn More",
    gradient: "from-sky-500 to-sky-800",
    emoji: "✈️",
  },
  {
    id: "stay",
    title: "Book Smart Stays",
    subtitle: "Hotels up to 40% off this week",
    cta: "View Deals",
    gradient: "from-amber-500 to-amber-800",
    emoji: "🏨",
  },
  {
    id: "food",
    title: "Taste Local Flavours",
    subtitle: "Find the best street food near you",
    cta: "Discover",
    gradient: "from-rose-500 to-rose-900",
    emoji: "🍜",
  },
  {
    id: "gear",
    title: "Pack Light, Go Far",
    subtitle: "Travel gear for every journey",
    cta: "Shop Now",
    gradient: "from-emerald-500 to-emerald-800",
    emoji: "🎒",
  },
];

export const QUIZ_BANNER_ROTATE_MS = 10_000;

export function isQuizMedia(allowed: AllowedEntryMedia[]): boolean {
  return allowed.length === 1 && allowed[0] === "quiz";
}

export function isOthersOnlyMedia(allowed: AllowedEntryMedia[]): boolean {
  return allowed.length === 1 && allowed[0] === "other";
}
