"use client";

import * as React from "react";
import { cn } from "../../../lib/utils";
import { QUIZ_BANNERS, QUIZ_BANNER_ROTATE_MS, type QuizBanner } from "./event-ui";

type Props = {
  banners?: QuizBanner[];
  intervalMs?: number;
};

/**
 * Placeholder banner ad slot. Owns its own timer + state so rotating creatives
 * never re-render (or remount) the quiz around it.
 */
function QuizBannerAdsBase({ banners = QUIZ_BANNERS, intervalMs = QUIZ_BANNER_ROTATE_MS }: Props) {
  const [index, setIndex] = React.useState(0);
  const [visible, setVisible] = React.useState(true);
  const count = banners.length;

  React.useEffect(() => {
    if (count < 2) return undefined;
    let swap: ReturnType<typeof setTimeout> | undefined;
    const id = setInterval(() => {
      setVisible(false);
      swap = setTimeout(() => {
        setIndex((i) => (i + 1) % count);
        setVisible(true);
      }, 220);
    }, intervalMs);
    return () => {
      clearInterval(id);
      if (swap) clearTimeout(swap);
    };
  }, [count, intervalMs]);

  const banner = banners[index % Math.max(1, count)];
  if (!banner) return null;

  return (
    <div
      className="relative rounded-2xl border border-dashed border-emerald-400/60 bg-[#050B0A]/90 p-1.5 pt-3"
      aria-label="Advertisement"
    >
      <span className="absolute -top-2 left-1/2 -translate-x-1/2 rounded-full bg-green-600 px-2.5 py-0.5 text-[10px] font-extrabold text-white">
        Advertisement
      </span>
      <div
        className={cn(
          "flex items-center gap-3 rounded-xl bg-gradient-to-br px-3 py-2.5 text-white transition-opacity duration-200",
          banner.gradient,
          visible ? "opacity-100" : "opacity-0"
        )}
      >
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/20 text-2xl">
          {banner.emoji}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-extrabold">{banner.title}</p>
          <p className="truncate text-[11px] text-white/85">{banner.subtitle}</p>
        </div>
        <button
          type="button"
          className="shrink-0 rounded-lg bg-white px-3 py-2 text-xs font-extrabold text-slate-900"
        >
          {banner.cta}
        </button>
      </div>
      <div className="mt-1.5 flex justify-center gap-1">
        {banners.map((b, i) => (
          <span
            key={b.id}
            className={cn(
              "h-1.5 rounded-full bg-white/25 transition-all",
              i === index % count ? "w-3 bg-emerald-400" : "w-1.5"
            )}
          />
        ))}
      </div>
    </div>
  );
}

export const QuizBannerAds = React.memo(QuizBannerAdsBase);
