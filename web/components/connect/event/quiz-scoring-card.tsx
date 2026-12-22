"use client";

/**
 * Visual replacements for the wall-of-text scoring / entry-window copy (web twin of
 * the app's QuizScoringCard + EntryWindowChips).
 */

import * as React from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  CheckCircle2,
  ChevronRight,
  GraduationCap,
  Info,
  Lock,
  PlayCircle,
  StopCircle,
  Timer,
  Trophy,
  Award,
  XCircle,
  Clock,
  type LucideIcon,
} from "lucide-react";
import { cn } from "../../../lib/utils";

function Rise({
  index,
  className,
  children,
}: {
  index: number;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.42, delay: 0.08 + index * 0.11, ease: "easeOut" }}
    >
      {children}
    </motion.div>
  );
}

function NudgeArrow() {
  const reduce = useReducedMotion();
  return (
    <motion.span
      aria-hidden
      className="text-emerald-600 dark:text-emerald-400"
      animate={reduce ? undefined : { x: [0, 4, 0] }}
      transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut" }}
    >
      <ChevronRight className="h-4 w-4" />
    </motion.span>
  );
}

const TILES: {
  Icon: LucideIcon;
  value?: string;
  label: string;
  tone: string;
}[] = [
  {
    Icon: CheckCircle2,
    value: "+1",
    label: "Correct",
    tone: "bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400",
  },
  {
    Icon: XCircle,
    value: "0",
    label: "Wrong",
    tone: "bg-slate-500/10 text-slate-500 dark:bg-slate-400/10 dark:text-slate-400",
  },
  {
    Icon: Timer,
    label: "Tie-break",
    tone: "bg-amber-500/10 text-amber-700 dark:bg-amber-400/10 dark:text-amber-300",
  },
];

const PATH: { Icon: LucideIcon; label: string }[] = [
  { Icon: Award, label: "Most correct" },
  { Icon: Clock, label: "Fastest time" },
  { Icon: Trophy, label: "Rank" },
];

export function QuizScoringCard({ note, className }: { note?: string; className?: string }) {
  return (
    <div
      className={cn(
        "space-y-3 rounded-2xl border border-emerald-300/50 bg-emerald-50/60 p-3.5 dark:border-emerald-700/40 dark:bg-emerald-950/25",
        className
      )}
    >
      <Rise index={0} className="flex items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-[10px] bg-emerald-500/20 text-emerald-600 dark:text-emerald-400">
          <GraduationCap className="h-4 w-4" />
        </span>
        <p className="text-[15px] font-extrabold tracking-tight text-slate-900 dark:text-zinc-50">Quiz scoring</p>
      </Rise>

      <div className="grid grid-cols-3 gap-2">
        {TILES.map((t, i) => (
          <Rise key={t.label} index={i + 1}>
            <div
              className={cn(
                "flex min-h-[82px] flex-col items-center justify-center gap-1 rounded-2xl py-3",
                t.tone
              )}
            >
              {t.value ? (
                <span className="text-[28px] font-black leading-8 tracking-tight">{t.value}</span>
              ) : (
                <t.Icon className="h-7 w-7" />
              )}
              <span className="inline-flex items-center gap-1 text-[11px] font-extrabold tracking-wide">
                {t.value ? <t.Icon className="h-3 w-3" /> : null}
                {t.label}
              </span>
            </div>
          </Rise>
        ))}
      </div>

      <Rise index={4} className="flex items-start">
        {PATH.map((s, i) => (
          <React.Fragment key={s.label}>
            {i > 0 ? (
              <span className="flex h-[38px] w-[18px] shrink-0 items-center justify-center">
                <NudgeArrow />
              </span>
            ) : null}
            <span className="flex flex-1 flex-col items-center gap-1.5">
              <span className="flex h-[38px] w-[38px] items-center justify-center rounded-full border border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <s.Icon className="h-[17px] w-[17px]" />
              </span>
              <span className="text-center text-[11.5px] font-bold leading-[14px] text-slate-800 dark:text-zinc-100">
                {s.label}
              </span>
            </span>
          </React.Fragment>
        ))}
      </Rise>

      {note ? (
        <Rise index={5} className="flex items-center gap-1.5">
          <Info className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <p className="text-[11.5px] leading-4 text-slate-500 dark:text-zinc-400">{note}</p>
        </Rise>
      ) : null}
    </div>
  );
}

const WINDOW_CHIPS: { Icon: LucideIcon; label: string }[] = [
  { Icon: PlayCircle, label: "Opens at start" },
  { Icon: StopCircle, label: "Closes at end" },
  { Icon: Lock, label: "Host can close early" },
];

/** "Opens at start · Closes at end · Host can close early" as tiny chips. */
export function EntryWindowChips() {
  return (
    <div
      className="flex flex-wrap gap-1.5"
      aria-label="Members can upload between the event start and end. The host can close entries early from Manage event."
    >
      {WINDOW_CHIPS.map((c, i) => (
        <Rise key={c.label} index={i}>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-bold text-slate-600 dark:text-zinc-300">
            <c.Icon className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            {c.label}
          </span>
        </Rise>
      ))}
    </div>
  );
}
