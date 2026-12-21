"use client";

/**
 * Shared chrome for the event create / manage panels — web twin of the app's
 * EventSheetHeader: emerald band, glowing hero badge with pulsing rings, floating
 * icons, and an icon stepper whose progress line animates between steps.
 */

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Award,
  Calendar,
  Check,
  Pencil,
  Plus,
  Settings,
  Sparkles,
  Star,
  Ticket,
  Trophy,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "../../../lib/utils";

/** Pull the band out to the card edges (card uses p-4 sm:p-5). */
const BLEED = "-mx-4 -mt-4 sm:-mx-5 sm:-mt-5";

const BAND =
  "relative overflow-hidden bg-gradient-to-br from-emerald-50 to-emerald-200/70 dark:from-[#0F3D2E] dark:to-[#071A14]";

const FLOAT_SLOTS: { cls: string; size: number; delay: number; duration: number }[] = [
  { cls: "right-16 top-3", size: 18, delay: 0, duration: 3.6 },
  { cls: "right-5 top-12", size: 15, delay: 0.4, duration: 4.4 },
  { cls: "right-24 bottom-2", size: 14, delay: 0.8, duration: 4 },
  { cls: "right-36 top-4", size: 12, delay: 1.2, duration: 4.8 },
];

function FloatingIcons({ icons }: { icons: LucideIcon[] }) {
  const reduce = useReducedMotion();
  return (
    <>
      <span
        aria-hidden
        className="pointer-events-none absolute -right-10 -top-16 h-44 w-44 rounded-full bg-emerald-400/20 blur-2xl"
      />
      {FLOAT_SLOTS.map((s, i) => {
        const Icon = icons[i % icons.length];
        return (
          <motion.span
            key={i}
            aria-hidden
            className={cn(
              "pointer-events-none absolute text-emerald-600/35 dark:text-emerald-400/35",
              s.cls
            )}
            animate={reduce ? undefined : { y: [0, -9, 0], rotate: [-10, 10, -10], opacity: [0.55, 1, 0.55] }}
            transition={{ duration: s.duration, delay: s.delay, repeat: Infinity, ease: "easeInOut" }}
          >
            <Icon style={{ width: s.size, height: s.size }} />
          </motion.span>
        );
      })}
    </>
  );
}

function Ripple({ delay = 0 }: { delay?: number }) {
  const reduce = useReducedMotion();
  if (reduce) return null;
  return (
    <motion.span
      aria-hidden
      className="pointer-events-none absolute inset-0 rounded-[1.1rem] border-2 border-emerald-500/50"
      initial={{ scale: 1, opacity: 0.55 }}
      animate={{ scale: 1.9, opacity: 0 }}
      transition={{ duration: 2.2, delay, repeat: Infinity, ease: "easeOut" }}
    />
  );
}

function HeroBadge({ Icon, keyId, size = 56 }: { Icon: LucideIcon; keyId: string; size?: number }) {
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <Ripple />
      <Ripple delay={1.1} />
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={keyId}
          initial={{ scale: 0.4, rotate: -25, opacity: 0 }}
          animate={{ scale: 1, rotate: 0, opacity: 1 }}
          exit={{ scale: 0.6, opacity: 0, transition: { duration: 0.12 } }}
          transition={{ type: "spring", stiffness: 260, damping: 14 }}
          className="relative flex h-full w-full items-center justify-center rounded-[1.1rem] bg-gradient-to-br from-emerald-400 to-teal-700 text-white shadow-[0_8px_20px_rgba(22,163,74,0.35)]"
        >
          <Icon style={{ width: size * 0.5, height: size * 0.5 }} />
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

const CREATE_STEPS: { Icon: LucideIcon; title: string }[] = [
  { Icon: Calendar, title: "Set the stage" },
  { Icon: Users, title: "Open the doors" },
  { Icon: Trophy, title: "Game on" },
];

/** Icon-led header for the create / edit event wizard. */
export function EventCreateHero({ editing, step }: { editing: boolean; step: number }) {
  const cfg = CREATE_STEPS[Math.min(Math.max(step, 0), CREATE_STEPS.length - 1)];
  return (
    <div className={cn(BAND, BLEED, "mb-4 px-4 py-4 sm:px-5 sm:py-5")}>
      <FloatingIcons icons={[Sparkles, Star, Award, Ticket]} />
      <div className="relative flex items-center gap-4">
        <HeroBadge Icon={cfg.Icon} keyId={`step-${step}`} />
        <div className="min-w-0">
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-white/80 px-2.5 py-1 text-[10.5px] font-extrabold uppercase tracking-[0.12em] text-emerald-700 dark:bg-white/10 dark:text-emerald-300">
            {editing ? <Pencil className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
            {editing ? "Edit" : "New"}
          </span>
          <AnimatePresence mode="wait" initial={false}>
            <motion.h3
              key={cfg.title}
              initial={{ opacity: 0, x: 14 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10, transition: { duration: 0.1 } }}
              transition={{ duration: 0.28, ease: "easeOut" }}
              className="mt-1.5 truncate text-2xl font-black tracking-tight text-slate-900 dark:text-white"
            >
              {cfg.title}
            </motion.h3>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

/** Header for the Manage event console (replaces the plain text header). */
export function EventPanelHeader({
  eyebrow,
  title,
  subtitle,
  onClose,
}: {
  eyebrow: string;
  title: string;
  subtitle?: string;
  onClose: () => void;
}) {
  return (
    <div className={cn(BAND, BLEED, "sticky top-0 z-10 mb-3 px-4 py-3.5 sm:px-5")}>
      <FloatingIcons icons={[Sparkles, Star, Trophy, Award]} />
      <div className="relative flex items-center gap-3.5">
        <HeroBadge Icon={Settings} keyId="manage" size={48} />
        <div className="min-w-0 flex-1">
          <p className="text-[10.5px] font-extrabold uppercase tracking-[0.12em] text-emerald-700 dark:text-emerald-400">
            {eyebrow}
          </p>
          <p className="truncate text-lg font-black tracking-tight text-slate-900 dark:text-white">{title}</p>
          {subtitle ? (
            <p className="truncate text-xs text-emerald-900/70 dark:text-emerald-200/70">{subtitle}</p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-500/30 bg-white/80 text-emerald-800 transition hover:bg-white dark:bg-white/10 dark:text-emerald-200 dark:hover:bg-white/20"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

const STEP_ICONS: LucideIcon[] = [Calendar, Users, Trophy];

/** Icon stepper; the connecting line fills as you advance. */
export function EventWizardSteps({
  steps,
  current,
  onPressStep,
}: {
  steps: readonly string[];
  current: number;
  onPressStep: (index: number) => void;
}) {
  const reduce = useReducedMotion();
  const last = Math.max(steps.length - 1, 1);
  const inset = `${100 / (steps.length * 2)}%`;
  return (
    <div className="relative mb-5 flex items-start">
      <div
        aria-hidden
        className="absolute top-[19px] h-[3px] rounded-full bg-slate-200 dark:bg-zinc-700"
        style={{ left: inset, right: inset }}
      />
      <div aria-hidden className="absolute top-[19px] h-[3px]" style={{ left: inset, right: inset }}>
        <motion.div
          className="h-full rounded-full bg-emerald-500"
          initial={false}
          animate={{ width: `${(current / last) * 100}%` }}
          transition={{ duration: 0.38, ease: "easeOut" }}
        />
      </div>
      {steps.map((label, idx) => {
        const active = current === idx;
        const done = current > idx;
        const Icon = STEP_ICONS[idx % STEP_ICONS.length];
        return (
          <button
            key={label}
            type="button"
            onClick={() => onPressStep(idx)}
            aria-label={`Step ${idx + 1}: ${label}`}
            aria-current={active ? "step" : undefined}
            className="relative flex flex-1 flex-col items-center gap-1.5 outline-none"
          >
            <motion.span
              initial={false}
              animate={{ scale: active ? 1.12 : 1 }}
              transition={{ type: "spring", stiffness: 300, damping: 16 }}
              className={cn(
                "relative flex h-10 w-10 items-center justify-center rounded-full",
                active || done
                  ? "bg-emerald-500 text-white"
                  : "bg-slate-100 text-slate-400 dark:bg-zinc-800 dark:text-zinc-500",
                active && "ring-[3px] ring-emerald-500/25"
              )}
            >
              {active && !reduce ? (
                <motion.span
                  aria-hidden
                  className="absolute inset-0 rounded-full border-2 border-emerald-500/50"
                  initial={{ scale: 1, opacity: 0.55 }}
                  animate={{ scale: 1.8, opacity: 0 }}
                  transition={{ duration: 2, repeat: Infinity, ease: "easeOut" }}
                />
              ) : null}
              {done ? <Check className="h-[18px] w-[18px]" /> : <Icon className="h-[18px] w-[18px]" />}
            </motion.span>
            <span
              className={cn(
                "text-[11px] tracking-wide",
                active
                  ? "font-extrabold text-emerald-700 dark:text-emerald-400"
                  : done
                    ? "font-semibold text-emerald-700/80 dark:text-emerald-400/80"
                    : "font-semibold text-slate-500 dark:text-zinc-400"
              )}
            >
              {label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
