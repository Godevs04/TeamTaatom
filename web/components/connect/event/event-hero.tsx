"use client";

import * as React from "react";
import { CalendarDays, HelpCircle, Loader2, Trophy, Users, BookOpen, Layers, BarChart3 } from "lucide-react";
import { cn } from "../../../lib/utils";
import type { CommunityEvent } from "../../../lib/community-api";
import {
  computeCountdown,
  formatMoney,
  isQuizEventLike,
  ordinal,
  prizeTotalOf,
  resolvePrizePlaces,
  splitHms,
} from "./event-ui";

type Props = {
  event: CommunityEvent;
  communityName?: string;
  scheduleLabel?: string | null;
  tzLabel?: string | null;
  allowedLabel?: string | null;
  rankingLabel?: string | null;
  ctaLabel: string;
  ctaDisabled?: boolean;
  ctaBusy?: boolean;
  onCta?: () => void;
  ctaHint?: string | null;
};

const RING = 168;
const STROKE = 12;
const FINAL_SECONDS_MS = 10_000;

function CountdownRing({
  startsAt,
  endsAt,
}: {
  startsAt?: string | null;
  endsAt?: string | null;
}) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);
  const cd = computeCountdown(startsAt, endsAt, now);
  const { h, m, s } = splitHms(cd.remainingMs);
  const radius = (RING - STROKE) / 2;
  const circumference = 2 * Math.PI * radius;
  const dash = circumference * cd.progress;
  const ended = cd.phase === "ended";
  const urgent = !ended && cd.remainingMs > 0 && cd.remainingMs <= FINAL_SECONDS_MS;
  // Same source as HH:MM:SS (floor) so "Ns left" never disagrees with the digits.
  const secLeft = Math.max(0, Math.floor(cd.remainingMs / 1000));
  return (
    <div
      className={cn(
        "relative flex items-center justify-center",
        urgent && "countdown-urgent-pulse"
      )}
      style={{ width: RING, height: RING }}
      role="timer"
      aria-label={`${cd.label} ${h}:${m}:${s}`}
    >
      {urgent ? (
        <span
          aria-hidden
          className="countdown-urgent-glow pointer-events-none absolute inset-[-9px] rounded-full bg-orange-500/35"
          key={secLeft}
        />
      ) : null}
      <svg width={RING} height={RING} className="absolute inset-0 -rotate-90">
        <circle
          cx={RING / 2}
          cy={RING / 2}
          r={radius}
          stroke="currentColor"
          className="text-slate-900/10 dark:text-white/10"
          strokeWidth={STROKE}
          fill="none"
        />
        <circle
          cx={RING / 2}
          cy={RING / 2}
          r={radius}
          stroke={urgent ? "#F97316" : "#50C878"}
          strokeWidth={urgent ? STROKE + 2 : STROKE}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${dash} ${circumference}`}
        />
      </svg>
      <div
        className={cn(
          "relative flex h-[130px] w-[130px] flex-col items-center justify-center rounded-full",
          urgent ? "bg-orange-500/15" : "bg-emerald-500/10 dark:bg-white/5"
        )}
      >
        <span
          className={cn(
            "mb-1 text-[10px] font-extrabold uppercase tracking-wider",
            urgent ? "text-orange-600 dark:text-orange-400" : "text-slate-600 dark:text-[#B4C7C2]"
          )}
        >
          {urgent ? `${secLeft}s left` : cd.label}
        </span>
        {ended ? (
          <span className="text-2xl font-bold text-slate-900 dark:text-white">—</span>
        ) : (
          <>
            <span
              key={urgent ? secLeft : "steady"}
              className={cn(
                "text-[22px] font-bold tabular-nums",
                urgent
                  ? "countdown-urgent-tick text-orange-600 dark:text-orange-400"
                  : "text-slate-900 dark:text-white"
              )}
            >
              {h} : {m} : {s}
            </span>
            <span
              className={cn(
                "mt-0.5 flex gap-4 text-[9px]",
                urgent
                  ? "text-orange-600/80 dark:text-orange-400/80"
                  : "text-slate-600 dark:text-[#B4C7C2]"
              )}
            >
              <span>hours</span>
              <span>min</span>
              <span>sec</span>
            </span>
          </>
        )}
      </div>
    </div>
  );
}

function PodiumStep({
  place,
  amount,
  currency,
  heightClass,
  selected,
  onSelect,
}: {
  place: number;
  amount?: number;
  currency: string;
  heightClass: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex w-24 flex-col items-center focus:outline-none"
      aria-pressed={selected}
    >
      {amount != null ? (
        <span
          className={cn(
            "mb-1.5 flex min-w-[56px] flex-col items-center rounded-full bg-slate-900/5 px-2 py-1.5 dark:bg-white/10",
            place === 1 && "min-w-[68px] py-2",
            selected && "ring-2 ring-emerald-400/70"
          )}
        >
          <span
            className={cn(
              "text-xs font-extrabold text-slate-900 dark:text-white",
              place === 1 && "text-[15px]"
            )}
          >
            {formatMoney(amount, currency)}
          </span>
          <span className="text-[9px] text-slate-600 dark:text-[#B4C7C2]">{ordinal(place)}</span>
        </span>
      ) : null}
      <span
        className={cn(
          "flex w-full items-center justify-center rounded-t-xl text-3xl font-extrabold",
          heightClass,
          place === 1
            ? "bg-gradient-to-b from-[#50C878] to-[#0F766E] text-white"
            : "bg-gradient-to-b from-slate-400 to-slate-500 text-white dark:from-[#1F3B3A] dark:to-[#102523]",
          place === 2 && "dark:text-slate-300",
          place === 3 && "dark:text-[#D08A5B]"
        )}
      >
        {place}
      </span>
    </button>
  );
}

function EventHeroBase({
  event,
  communityName,
  scheduleLabel,
  tzLabel,
  allowedLabel,
  rankingLabel,
  ctaLabel,
  ctaDisabled,
  ctaBusy,
  onCta,
  ctaHint,
}: Props) {
  const [tab, setTab] = React.useState<"prizes" | "rules">("prizes");
  const [selectedPlace, setSelectedPlace] = React.useState(1);
  const prizes = React.useMemo(() => resolvePrizePlaces(event), [event]);
  const prizeTotal = prizeTotalOf(event);
  const currency = event.prizeCurrency || event.competition?.prizeCurrency || "INR";
  const rulesEnabled = event.rulesEnabled ?? event.competition?.rulesEnabled;
  const rulesText = String(event.rulesText || event.competition?.rulesText || "").trim();
  const isQuiz = isQuizEventLike(event);
  const participants = Number(event.participantCount) || 0;
  const max = event.maxParticipants ? Number(event.maxParticipants) : null;
  const byPlace = (place: number) => prizes.find((p) => Number(p.place) === place)?.amount;
  const selectedAmount = byPlace(selectedPlace);
  const morePrizes = prizes.filter((p) => Number(p.place) > 3);

  return (
    <section className="mb-4 overflow-hidden rounded-[30px] border border-emerald-500/25 bg-white text-slate-900 shadow-sm dark:border-white/10 dark:bg-[#020605] dark:text-white dark:shadow-xl">
      <div className="space-y-2.5 bg-gradient-to-b from-[#E8F8EF] to-[#D4F0E0] px-5 pb-4 pt-5 dark:from-[#0B6B4A] dark:to-[#0A3D33]">
        <div className="flex items-start gap-2.5">
          <div className="min-w-0 flex-1">
            <h2 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              {event.title}
            </h2>
            <p className="mt-0.5 text-[13px] text-[#2F5A48] dark:text-[#CFE9DD]">
              {[isQuiz ? "Quiz" : null, communityName || event.page?.name]
                .filter(Boolean)
                .join(" · ") || "Community event"}
            </p>
          </div>
          {isQuiz ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#50C878] px-2.5 py-1 text-[10px] font-black tracking-wider text-[#042F2E]">
              <HelpCircle className="h-3 w-3" /> QUIZ
            </span>
          ) : null}
        </div>
        {scheduleLabel ? (
          <p className="flex items-center gap-1.5 text-[13px] text-[#1E4D3A] dark:text-[#E6F5EE]">
            <CalendarDays className="h-3.5 w-3.5 shrink-0 text-[#0F766E] dark:text-[#CFE9DD]" />
            <span className="truncate">
              {scheduleLabel}
              {tzLabel ? ` · ${tzLabel}` : ""}
            </span>
          </p>
        ) : null}
        <div className="flex items-center rounded-2xl border border-emerald-500/30 bg-white/70 px-3 py-2.5 dark:border-white/10 dark:bg-black/20">
          <div className="flex flex-1 items-center justify-center gap-1.5 text-sm">
            <Users className="h-4 w-4 text-[#0F766E] dark:text-[#CFE9DD]" />
            <b className="font-extrabold">{participants.toLocaleString()}</b>
            {max ? (
              <span className="text-[#3D6B58] dark:text-[#CFE9DD]">/ {max.toLocaleString()}</span>
            ) : null}
          </div>
          <span className="h-5 w-px bg-emerald-700/20 dark:bg-white/20" />
          <div className="flex flex-1 items-center justify-center gap-1.5 text-sm">
            <Trophy className="h-4 w-4 text-[#0F766E] dark:text-[#CFE9DD]" />
            <span className="text-[#3D6B58] dark:text-[#CFE9DD]">Prize:</span>
            <b className="font-extrabold">
              {event.prizesEnabled && prizeTotal > 0 ? formatMoney(prizeTotal, currency) : "—"}
            </b>
          </div>
        </div>
      </div>

      <div className="flex flex-col items-center gap-4 bg-white px-5 pb-5 pt-6 dark:bg-transparent">
        <CountdownRing startsAt={event.startsAt} endsAt={event.endsAt} />

        {allowedLabel || rankingLabel ? (
          <div className="flex flex-wrap justify-center gap-1.5">
            {allowedLabel ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-[#B4C7C2]">
                <Layers className="h-3 w-3" />
                {allowedLabel}
              </span>
            ) : null}
            {rankingLabel ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold capitalize text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-[#B4C7C2]">
                <BarChart3 className="h-3 w-3" />
                {rankingLabel}
              </span>
            ) : null}
          </div>
        ) : null}

        <div
          className="flex w-full rounded-full bg-slate-900/5 p-1 dark:bg-white/[0.06]"
          role="tablist"
        >
          {(
            [
              { key: "prizes" as const, label: "Prizes", Icon: Trophy },
              { key: "rules" as const, label: "Rules", Icon: BookOpen },
            ] as const
          ).map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={cn(
                "flex flex-1 items-center justify-center gap-1.5 rounded-full py-2.5 text-[13px] font-bold transition-colors",
                tab === key
                  ? "bg-[#50C878] text-[#042F2E] dark:bg-[#0F3D2E] dark:text-white"
                  : "text-slate-600 dark:text-[#B4C7C2]"
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {tab === "prizes" ? (
          prizes.length ? (
            <div className="w-full">
              <div className="flex items-end justify-center gap-2 pt-1.5">
                <PodiumStep
                  place={2}
                  amount={byPlace(2)}
                  currency={currency}
                  heightClass="h-[58px]"
                  selected={selectedPlace === 2}
                  onSelect={() => setSelectedPlace(2)}
                />
                <PodiumStep
                  place={1}
                  amount={byPlace(1)}
                  currency={currency}
                  heightClass="h-[84px]"
                  selected={selectedPlace === 1}
                  onSelect={() => setSelectedPlace(1)}
                />
                <PodiumStep
                  place={3}
                  amount={byPlace(3)}
                  currency={currency}
                  heightClass="h-[44px]"
                  selected={selectedPlace === 3}
                  onSelect={() => setSelectedPlace(3)}
                />
              </div>
              <div className="mt-2.5 flex items-baseline gap-2 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3.5 dark:border-white/10 dark:bg-white/[0.06]">
                <span className="text-lg font-extrabold">{ordinal(selectedPlace)}</span>
                <span className="flex-1 text-[13px] text-slate-600 dark:text-[#B4C7C2]">place</span>
                <span className="text-xl font-extrabold">
                  {selectedAmount != null ? formatMoney(selectedAmount, currency) : "—"}
                </span>
              </div>
              {morePrizes.length ? (
                <ul className="mt-2 space-y-1.5">
                  {morePrizes.map((p) => (
                    <li
                      key={p.place}
                      className="flex justify-between rounded-xl bg-slate-900/5 px-3.5 py-2 text-xs dark:bg-white/[0.04]"
                    >
                      <span className="font-semibold text-slate-600 dark:text-[#B4C7C2]">
                        {ordinal(Number(p.place))} place
                      </span>
                      <span className="font-bold">{formatMoney(p.amount, currency)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              <p className="mt-2.5 text-center text-[10px] text-slate-600 dark:text-[#B4C7C2]">
                Prizes are display-only — no in-app payouts.
              </p>
            </div>
          ) : (
            <p className="py-4 text-center text-[13px] text-slate-600 dark:text-[#B4C7C2]">
              No prizes announced for this event.
            </p>
          )
        ) : rulesEnabled && rulesText ? (
          <div className="w-full whitespace-pre-wrap rounded-2xl border border-emerald-500/20 bg-slate-50 p-3.5 text-[13px] leading-5 text-slate-800 dark:border-white/10 dark:bg-white/5 dark:text-slate-100">
            {rulesText}
          </div>
        ) : (
          <p className="py-4 text-center text-[13px] text-slate-600 dark:text-[#B4C7C2]">
            The host hasn’t added rules for this event.
          </p>
        )}

        <button
          type="button"
          onClick={onCta}
          disabled={ctaDisabled || ctaBusy}
          className={cn(
            "mt-1 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full text-base font-extrabold transition-opacity",
            // Disabled = clearly readable "status" pill (never a washed-out opacity fade).
            ctaDisabled && !ctaBusy
              ? "cursor-default border border-emerald-600/30 bg-emerald-100 text-emerald-900 dark:border-white/15 dark:bg-white/10 dark:text-white"
              : "bg-[#50C878] text-[#042F2E]",
            ctaBusy && "opacity-80"
          )}
        >
          {ctaBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {ctaLabel}
        </button>
        {ctaHint ? (
          <p className="text-center text-xs leading-4 text-slate-600 dark:text-[#B4C7C2]">
            {ctaHint}
          </p>
        ) : null}
      </div>
    </section>
  );
}

export const EventHero = React.memo(EventHeroBase);
