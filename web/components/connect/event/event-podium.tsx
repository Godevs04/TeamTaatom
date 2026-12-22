"use client";

import * as React from "react";
import { Clock, Trophy } from "lucide-react";
import { cn } from "../../../lib/utils";
import { optimizeMediaUrl } from "../../../lib/optimize-media-url";
import type { LeaderboardRow } from "../../../lib/community-api";
import { formatDurationMs, formatMoney } from "./event-ui";

/** `@username` for individual competitors (teams have none). */
export function rowHandle(row: LeaderboardRow): string {
  if (row.mode === "team") return "";
  const u = String(row.user?.username || "").replace(/^@/, "").trim();
  return u ? `@${u}` : "";
}

export function rowDisplayName(row: LeaderboardRow): string {
  if (row.mode === "team") return row.team?.name || "Team";
  return row.user?.fullName || row.user?.username || "Entrant";
}

/** Prefer real profile / team logo; empty string means fall back to crest. */
export function rowAvatarUri(row: LeaderboardRow): string {
  const raw = String(
    row.mode === "team"
      ? (row.team as { logo?: string; profilePic?: string; image?: string } | null | undefined)
          ?.logo ||
          (row.team as { profilePic?: string } | null | undefined)?.profilePic ||
          (row.team as { image?: string } | null | undefined)?.image ||
          ""
      : row.user?.profilePic || row.user?.avatar || ""
  ).trim();
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.length > 4 && !raw.includes(" ")) return raw;
  return "";
}

export function isQuizAttemptComplete(row?: LeaderboardRow | null): boolean {
  if (!row) return false;
  if (row.awaitingEntry) return false;
  return row.durationMs != null || (row.correctCount != null && Number(row.totalQuestions) > 0);
}

export function isStandingsFinisher(row?: LeaderboardRow | null, isQuiz?: boolean): boolean {
  if (!row) return false;
  if (row.awaitingEntry) return false;
  if (row.rank == null) return false;
  if (isQuiz) return isQuizAttemptComplete(row);
  return !!(row.submissionId || (row.entries && row.entries.length));
}

export function rowScoreLabel(row: LeaderboardRow, isQuiz?: boolean): string {
  if (isQuiz) {
    if (!isQuizAttemptComplete(row)) return "—";
    const correct = Number(row.correctCount) || 0;
    const total = Number(row.totalQuestions) || 0;
    return total ? `${correct}/${total}` : `${correct}`;
  }
  if (row.awaitingEntry || row.rank == null) return "—";
  const n = Number(row.totalPoints ?? row.judgeScore ?? row.metric);
  return Number.isFinite(n) ? String(Math.round(n * 10) / 10) : "0";
}

export function rowDurationLabel(row: LeaderboardRow): string | null {
  if (row.quizDurationLabel) return row.quizDurationLabel;
  if (row.durationMs != null) return formatDurationMs(row.durationMs);
  return null;
}

const CREST_EMOJIS = ["⚽", "🏀", "🏆", "⚡", "🔥", "🚀", "💎", "⭐", "🛡️", "🪐", "🌿", "🎵"] as const;
const CREST_BG = [
  "bg-orange-800 text-orange-50",
  "bg-orange-700 text-orange-50",
  "bg-yellow-700 text-yellow-50",
  "bg-blue-700 text-blue-50",
  "bg-red-700 text-red-50",
  "bg-violet-700 text-violet-50",
  "bg-teal-700 text-teal-50",
  "bg-pink-700 text-pink-50",
  "bg-indigo-900 text-indigo-50",
  "bg-lime-800 text-lime-50",
  "bg-green-800 text-green-50",
  "bg-amber-900 text-amber-50",
] as const;

function hashIdToIndex(id: string, mod: number): number {
  let h = 0;
  const s = String(id || "x");
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return mod ? h % mod : 0;
}

export function competitorCrestFor(row: {
  mode?: string;
  team?: { _id?: string; name?: string } | null;
  user?: { _id?: string } | null;
  userId?: string | null;
  submissionId?: string;
}) {
  const id =
    row.mode === "team"
      ? String(row.team?._id || row.team?.name || "team")
      : String(row.user?._id || row.userId || row.submissionId || "user");
  const idx = hashIdToIndex(id, CREST_EMOJIS.length);
  return {
    emoji: row.mode === "team" ? "🛡️" : CREST_EMOJIS[idx],
    bg: CREST_BG[idx],
    text: "",
  };
}

export function RowAvatar({
  row,
  size,
  ringClass,
}: {
  row: LeaderboardRow;
  size: number;
  ringClass?: string;
}) {
  const uri = rowAvatarUri(row);
  const name = rowDisplayName(row);
  const crest = competitorCrestFor(row);
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-full text-white ring-[3px]",
        uri ? "bg-teal-900" : crest.bg,
        ringClass || "ring-emerald-500/30"
      )}
      style={{ width: size, height: size }}
    >
      {uri ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={optimizeMediaUrl(uri, { width: size * 2, quality: 75 })}
          alt={name}
          className="h-full w-full object-cover"
        />
      ) : (
        <span aria-hidden style={{ fontSize: size * 0.42 }}>
          {crest.emoji}
        </span>
      )}
    </span>
  );
}

function placeTone(place: number) {
  if (place === 1) return { badge: "bg-[#F5C84B]", ring: "ring-[#F5C84B]" };
  if (place === 2) return { badge: "bg-[#C8D3D1]", ring: "ring-[#C8D3D1]" };
  if (place === 3) return { badge: "bg-[#D08A5B]", ring: "ring-[#D08A5B]" };
  return { badge: "bg-[#50C878]", ring: "ring-[#50C878]" };
}

function resolvePlaceCount(
  placeCount: number | undefined,
  prizeByPlace?: Record<number, number | undefined>
): number {
  if (Number.isFinite(Number(placeCount)) && Number(placeCount) > 0) {
    return Math.min(10, Math.max(1, Math.round(Number(placeCount))));
  }
  const keys = Object.keys(prizeByPlace || {})
    .map((k) => Number(k))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (keys.length) return Math.min(10, Math.max(...keys));
  return 3;
}

function PodiumSlot({
  row,
  place,
  isQuiz,
  prize,
  currency,
  mine,
  compact,
}: {
  row?: LeaderboardRow;
  place: number;
  isQuiz?: boolean;
  prize?: number;
  currency?: string;
  mine?: boolean;
  compact?: boolean;
}) {
  const size = place === 1 ? (compact ? 64 : 84) : compact ? 48 : 62;
  const tone = placeTone(place);
  if (!row) {
    return (
      <div
        className={cn(
          "flex min-w-[4.5rem] max-w-[7.25rem] flex-1 flex-col items-center",
          place !== 1 && (compact ? "mt-3.5" : "mt-7")
        )}
      >
        <span
          className="flex items-center justify-center rounded-full border-2 border-dashed border-emerald-500/30 bg-emerald-500/5 text-xs font-extrabold text-slate-500 dark:text-zinc-500"
          style={{ width: size, height: size }}
        >
          {place}
        </span>
      </div>
    );
  }
  const duration = isQuiz ? rowDurationLabel(row) : null;
  return (
    <div
      className={cn(
        "flex min-w-[4.5rem] max-w-[7.25rem] flex-1 flex-col items-center",
        place !== 1 && (compact ? "mt-3.5" : "mt-7")
      )}
    >
      <span
        className={cn(
          "z-10 -mb-2 flex h-[22px] w-[22px] items-center justify-center rounded-full border-2 border-white text-[11px] font-black text-[#050B0A] dark:border-zinc-950",
          tone.badge
        )}
      >
        {place}
      </span>
      <RowAvatar row={row} size={size} ringClass={mine ? "ring-[#50C878]" : tone.ring} />
      <span className="mt-2 max-w-full truncate rounded-lg bg-slate-900/5 px-2 py-0.5 text-xs font-bold text-slate-900 dark:bg-white/10 dark:text-white">
        {rowDisplayName(row)}
        {mine ? " (Me)" : ""}
      </span>
      {rowHandle(row) ? (
        <span className="mt-0.5 max-w-full truncate text-[10px] font-semibold text-slate-500 dark:text-zinc-400">
          {rowHandle(row)}
        </span>
      ) : null}
      <span className="mt-1.5 text-sm font-extrabold text-slate-900 dark:text-white">
        {rowScoreLabel(row, isQuiz)}
      </span>
      {duration ? (
        <span className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 dark:text-zinc-400">
          <Clock className="h-2.5 w-2.5" />
          {duration}
        </span>
      ) : null}
      {prize != null ? (
        <span className="mt-0.5 text-[11px] font-extrabold text-[#50C878]">
          {formatMoney(prize, currency)}
        </span>
      ) : null}
    </div>
  );
}

type Props = {
  rows: LeaderboardRow[];
  isQuiz?: boolean;
  prizeByPlace?: Record<number, number | undefined>;
  currency?: string;
  myUserId?: string | null;
  placeCount?: number;
};

function EventPodiumBase({ rows, isQuiz, prizeByPlace, currency, myUserId, placeCount }: Props) {
  const n = resolvePlaceCount(placeCount, prizeByPlace);
  const finishers = React.useMemo(
    () => rows.filter((r) => isStandingsFinisher(r, isQuiz)),
    [rows, isQuiz]
  );
  const top = finishers.slice(0, n);
  const isMine = (row?: LeaderboardRow) =>
    !!row && !!myUserId && String(row.userId || row.user?._id || "") === String(myUserId);

  if (!finishers.length) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 px-4 py-6 text-center">
        <Trophy className="h-5 w-5 text-slate-500 dark:text-zinc-500" />
        <p className="text-sm font-semibold text-slate-500 dark:text-zinc-400">
          Standings unlock as competitors finish
        </p>
      </div>
    );
  }

  if (n <= 3) {
    const slots = [top[1], top[0], top[2]];
    const places = [2, 1, 3];
    return (
      <div className="flex items-start justify-center gap-2.5 pb-4 pt-2.5">
        {places.map((place, i) => (
          <PodiumSlot
            key={place}
            row={slots[i]}
            place={place}
            isQuiz={isQuiz}
            prize={prizeByPlace?.[place]}
            currency={currency}
            mine={isMine(slots[i])}
          />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-2 pb-4 pt-2">
      <p className="text-center text-[11px] font-extrabold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
        Top {n} prize places
      </p>
      <div className="flex flex-wrap items-start justify-center gap-2">
        {Array.from({ length: n }, (_, i) => i + 1).map((place) => (
          <PodiumSlot
            key={place}
            row={top[place - 1]}
            place={place}
            isQuiz={isQuiz}
            prize={prizeByPlace?.[place]}
            currency={currency}
            mine={isMine(top[place - 1])}
            compact
          />
        ))}
      </div>
    </div>
  );
}

export const EventPodium = React.memo(EventPodiumBase);
