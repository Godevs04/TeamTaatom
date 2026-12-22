"use client";

import * as React from "react";
import { Award, Flame, Globe2, Leaf, Medal, Rocket, Sparkles, Star, Trophy, Zap, type LucideIcon } from "lucide-react";
import { cn } from "../../../lib/utils";
import { optimizeMediaUrl } from "../../../lib/optimize-media-url";
import { formatDurationMs } from "./event-ui";

/** Ten decorative looks for winners without a photo — picked by rank (1 → first, 2 → second…). */
export const SHOWCASE_DECOR: Array<{ from: string; to: string; Icon: LucideIcon }> = [
  { from: "#F59E0B", to: "#B45309", Icon: Trophy },
  { from: "#64748B", to: "#334155", Icon: Medal },
  { from: "#C2410C", to: "#7C2D12", Icon: Award },
  { from: "#0F766E", to: "#115E59", Icon: Star },
  { from: "#7C3AED", to: "#4C1D95", Icon: Rocket },
  { from: "#2563EB", to: "#1E3A8A", Icon: Zap },
  { from: "#DB2777", to: "#831843", Icon: Sparkles },
  { from: "#16A34A", to: "#14532D", Icon: Leaf },
  { from: "#0891B2", to: "#164E63", Icon: Globe2 },
  { from: "#DC2626", to: "#7F1D1D", Icon: Flame },
];

export function showcaseDecorFor(rank?: number, index = 0) {
  const n = Number.isFinite(Number(rank)) && Number(rank) > 0 ? Number(rank) : index + 1;
  return SHOWCASE_DECOR[(n - 1) % SHOWCASE_DECOR.length];
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "★";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export type ShowcaseEntryLike = {
  rank?: number;
  metric?: number;
  totalPoints?: number;
  correctCount?: number;
  totalQuestions?: number;
  durationMs?: number | null;
  post?: { type?: string; caption?: string } | null;
  user?: { fullName?: string; username?: string; profilePic?: string } | null;
};

/**
 * One winner card. Picture priority: the winning entry's media → the winner's profile photo →
 * a decorative design (chosen by rank) with their initials. The full name always sits on top.
 */
export function WinnerShowcaseCard({
  entry,
  index,
  mediaThumb,
  quiz,
  className,
}: {
  entry: ShowcaseEntryLike;
  index: number;
  mediaThumb?: string;
  /** The event is a quiz — label winners "Quiz" with score/time even if the payload lacks them. */
  quiz?: boolean;
  className?: string;
}) {
  const rank = entry.rank ?? index + 1;
  const name = entry.user?.fullName || entry.user?.username || "Winner";
  const handle = String(entry.user?.username || "").replace(/^@/, "").trim();
  const rawPic = String(entry.user?.profilePic || "").trim();
  const profileUri = /^https?:\/\//i.test(rawPic) ? rawPic : "";
  const heroUri = mediaThumb || profileUri;
  const decor = showcaseDecorFor(rank, index);
  const Icon = decor.Icon;

  const isQuiz = !entry.post && (!!quiz || entry.correctCount != null);
  const kind = isQuiz
    ? "Quiz"
    : entry.post?.type === "short"
      ? "Short"
      : entry.post?.type === "long_video"
        ? "Video"
        : entry.post?.type === "photo"
          ? "Photo"
          : "Post";
  let score = "";
  if (isQuiz) {
    const total = Number(entry.totalQuestions) || 0;
    score = total ? ` · ${Number(entry.correctCount) || 0}/${total}` : "";
    if (entry.durationMs != null) score += ` · ${formatDurationMs(entry.durationMs)}`;
  } else if (entry.totalPoints != null || entry.metric != null) {
    const n = Number(entry.totalPoints ?? entry.metric);
    if (Number.isFinite(n)) score = ` · ${Math.round(n)} pts`;
  }

  return (
    <div
      className={cn(
        // contrast-ok: surface has explicit dark text/overlays
        "w-36 shrink-0 overflow-hidden rounded-2xl bg-white shadow-[0_4px_16px_rgba(15,23,42,0.07)] dark:bg-zinc-900 dark:shadow-none",
        className
      )}
    >
      <div className="relative h-40 overflow-hidden bg-slate-800">
        {heroUri ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={optimizeMediaUrl(heroUri, { width: 480 })}
            alt={name}
            className="h-full w-full object-cover"
          />
        ) : (
          <div
            className="absolute inset-0"
            style={{ backgroundImage: `linear-gradient(135deg, ${decor.from}, ${decor.to})` }}
            aria-hidden
          >
            <span className="absolute -right-8 -top-9 h-32 w-32 rounded-full bg-white/20" />
            <span className="absolute -left-7 bottom-5 h-20 w-20 rounded-full bg-white/15" />
            <Icon className="absolute -right-3 bottom-7 h-24 w-24 text-white/10" strokeWidth={1.5} />
            <div className="absolute inset-0 flex items-center justify-center pb-6">
              <span className="flex h-[60px] w-[60px] items-center justify-center rounded-full border-2 border-white/55 bg-white/20 text-[22px] font-extrabold tracking-wide text-white">
                {initialsOf(name)}
              </span>
            </div>
          </div>
        )}
        <span className="absolute left-2 top-2 z-10 flex h-6 min-w-[1.5rem] items-center justify-center rounded-full border-[1.5px] border-white/85 bg-amber-500 px-1.5 text-[11px] font-extrabold text-white shadow">
          {rank}
        </span>
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/85 to-transparent px-2.5 pb-2.5 pt-8">
          <p className="truncate text-[10px] font-bold text-amber-300">
            #{rank} · {kind}
            {score}
          </p>
          <p className="line-clamp-2 text-[13px] font-extrabold leading-tight text-white">{name}</p>
          {handle ? <p className="truncate text-[11px] font-semibold text-white/75">@{handle}</p> : null}
        </div>
      </div>
      {entry.post?.caption ? (
        <p className="line-clamp-2 px-2.5 py-2 text-[10px] text-slate-500 dark:text-zinc-400">{entry.post.caption}</p>
      ) : null}
    </div>
  );
}
