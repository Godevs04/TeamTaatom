"use client";

import * as React from "react";
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  type MotionValue,
} from "framer-motion";
import { Heart, MapPin } from "lucide-react";
import { cn } from "@/lib/utils";
import { EASE_OUT, EASE_PREMIUM, SHOWCASE_PLACES, type ShowcasePlace } from "./data";
import { ProfilePreviewCard, type ProfilePreview } from "./profile-preview-card";

export type ShowcaseMode = "login" | "signup" | "welcome";

type Slot = { left: number; top: number; rotate: number; visible: boolean; scale?: number };

/** Where each of the six place cards sits in each mode (percent of the panel). */
const SLOTS: Record<ShowcaseMode, Slot[]> = {
  login: [
    { left: 9, top: 12, rotate: -7, visible: true },
    { left: 55, top: 6, rotate: 6, visible: true },
    { left: 31, top: 27, rotate: -2, visible: true, scale: 1.12 },
    { left: 66, top: 33, rotate: 8, visible: true },
    { left: 5, top: 41, rotate: 5, visible: true },
    { left: 63, top: 60, rotate: -6, visible: false },
  ],
  signup: [
    { left: 4, top: 11, rotate: -8, visible: true },
    { left: 70, top: 5, rotate: 7, visible: true },
    { left: 33, top: 30, rotate: 0, visible: false, scale: 0.7 },
    { left: 76, top: 40, rotate: 8, visible: false, scale: 0.7 },
    { left: 3, top: 71, rotate: 6, visible: true },
    { left: 71, top: 72, rotate: -6, visible: true },
  ],
  welcome: [
    { left: 6, top: 12, rotate: -9, visible: true },
    { left: 80, top: 7, rotate: 8, visible: true },
    { left: 3, top: 42, rotate: 4, visible: true, scale: 0.92 },
    { left: 84, top: 44, rotate: -5, visible: true, scale: 0.92 },
    { left: 9, top: 74, rotate: 7, visible: true },
    { left: 77, top: 75, rotate: -7, visible: true },
  ],
};

const DEPTHS = [26, 18, 12, 22, 30, 16];

function PlaceCard({ place }: { place: ShowcasePlace }) {
  return (
    // contrast-ok: surface has explicit dark text/overlays
    <div className="w-[136px] rounded-2xl bg-white p-1.5 pb-2 shadow-[0_18px_40px_-12px_rgba(6,40,70,0.55)] ring-1 ring-black/5 dark:bg-zinc-900 dark:ring-white/10">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={place.src} alt="" className="aspect-[4/3] w-full rounded-xl object-cover" draggable={false} />
      <div className="px-1 pt-1.5">
        <p className="truncate text-[11px] font-semibold leading-tight text-slate-900 dark:text-white">{place.name}</p>
        <div className="mt-0.5 flex items-center justify-between text-[9.5px] text-slate-500">
          <span className="inline-flex min-w-0 items-center gap-0.5 truncate">
            <MapPin className="h-2.5 w-2.5 shrink-0" aria-hidden />
            {place.country}
          </span>
          <span className="inline-flex shrink-0 items-center gap-0.5 text-rose-500">
            <Heart className="h-2.5 w-2.5 fill-current" aria-hidden />
            {place.likes}
          </span>
        </div>
      </div>
    </div>
  );
}

function FloatingCard({
  place,
  slot,
  index,
  depth,
  mx,
  my,
  reduce,
}: {
  place: ShowcasePlace;
  slot: Slot;
  index: number;
  depth: number;
  mx: MotionValue<number>;
  my: MotionValue<number>;
  reduce: boolean;
}) {
  const x = useTransform(mx, (v) => v * depth);
  const y = useTransform(my, (v) => v * depth);
  return (
    <motion.div
      className="pointer-events-none absolute z-10"
      initial={{ opacity: 0, scale: 0.8, left: `${slot.left}%`, top: `${slot.top + 6}%`, rotate: slot.rotate - 8 }}
      animate={{
        opacity: slot.visible ? 1 : 0,
        scale: slot.visible ? slot.scale ?? 1 : slot.scale ?? 0.8,
        left: `${slot.left}%`,
        top: `${slot.top}%`,
        rotate: slot.rotate,
      }}
      transition={{
        duration: 1.05,
        ease: EASE_PREMIUM,
        delay: 0.08 * index,
        opacity: { duration: 0.6, delay: slot.visible ? 0.1 + 0.06 * index : 0 },
      }}
      style={{ x: reduce ? 0 : x, y: reduce ? 0 : y }}
    >
      <motion.div
        animate={reduce ? undefined : { y: [0, -7, 0] }}
        transition={{ duration: 5.5 + index * 0.7, repeat: Infinity, ease: "easeInOut", delay: index * 0.4 }}
      >
        <PlaceCard place={place} />
      </motion.div>
    </motion.div>
  );
}

function Backdrop({ reduce }: { reduce: boolean }) {
  return (
    <>
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(120% 85% at 0% 0%, rgba(56,189,248,.55) 0%, transparent 55%), radial-gradient(95% 75% at 100% 100%, rgba(80,200,120,.75) 0%, transparent 60%), linear-gradient(140deg, #0B3A66 0%, #1C73B4 46%, #1E9C90 100%)",
        }}
      />
      <motion.div
        aria-hidden
        className="absolute -left-24 top-1/3 h-80 w-80 rounded-full bg-sky-300/30 blur-3xl"
        animate={reduce ? undefined : { x: [0, 60, 0], y: [0, -40, 0] }}
        transition={{ duration: 16, repeat: Infinity, ease: "easeInOut" }}
      />
      <motion.div
        aria-hidden
        className="absolute -right-16 -top-10 h-72 w-72 rounded-full bg-emerald-300/30 blur-3xl"
        animate={reduce ? undefined : { x: [0, -50, 0], y: [0, 50, 0] }}
        transition={{ duration: 19, repeat: Infinity, ease: "easeInOut" }}
      />
      <svg className="absolute inset-0 h-full w-full opacity-[0.16]" viewBox="0 0 600 700" preserveAspectRatio="xMidYMid slice" aria-hidden>
        {Array.from({ length: 11 }).map((_, i) => (
          <path
            key={i}
            d={`M-40 ${80 + i * 58} C 120 ${30 + i * 58}, 220 ${150 + i * 58}, 360 ${70 + i * 58} S 560 ${10 + i * 58}, 660 ${96 + i * 58}`}
            fill="none"
            stroke="#fff"
            strokeWidth="1.1"
          />
        ))}
      </svg>
    </>
  );
}

function Confetti() {
  const pieces = React.useMemo(() => {
    const colors = ["#50C878", "#7FD1FF", "#FFFFFF", "#FFD166", "#1C73B4", "#F9A8D4"];
    return Array.from({ length: 64 }).map((_, i) => {
      const angle = (Math.PI * 2 * i) / 64 + Math.random() * 0.4;
      const dist = 180 + Math.random() * 260;
      return {
        id: i,
        color: colors[i % colors.length],
        x: Math.cos(angle) * dist,
        yUp: Math.sin(angle) * dist * 0.6 - 120,
        yDown: 260 + Math.random() * 260,
        rotate: Math.random() * 720 - 360,
        w: 6 + Math.random() * 6,
        h: 8 + Math.random() * 8,
        delay: Math.random() * 0.25,
        dur: 2.2 + Math.random() * 1.2,
        round: Math.random() > 0.6,
      };
    });
  }, []);
  return (
    <div className="pointer-events-none absolute left-1/2 top-[38%] z-30" aria-hidden>
      {pieces.map((p) => (
        <motion.span
          key={p.id}
          className="absolute block"
          style={{
            width: p.w,
            height: p.round ? p.w : p.h,
            background: p.color,
            borderRadius: p.round ? 999 : 2,
          }}
          initial={{ x: 0, y: 0, opacity: 1, rotate: 0, scale: 0.6 }}
          animate={{ x: [0, p.x * 0.85, p.x], y: [0, p.yUp, p.yDown], opacity: [1, 1, 0], rotate: p.rotate, scale: 1 }}
          transition={{ duration: p.dur, delay: p.delay, ease: [0.15, 0.6, 0.4, 1], times: [0, 0.35, 1] }}
        />
      ))}
    </div>
  );
}

export type WelcomeInfo = {
  firstName: string;
  username: string;
  joined: string;
  onExplore: () => void;
  onEditProfile: () => void;
};

export function ShowcasePanel({
  mode,
  preview,
  welcome,
  compact = false,
  className,
}: {
  mode: ShowcaseMode;
  preview: ProfilePreview;
  welcome?: WelcomeInfo | null;
  compact?: boolean;
  className?: string;
}) {
  const reduce = !!useReducedMotion();
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const mx = useSpring(rawX, { stiffness: 60, damping: 18, mass: 0.6 });
  const my = useSpring(rawY, { stiffness: 60, damping: 18, mass: 0.6 });

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reduce || compact) return;
    const r = e.currentTarget.getBoundingClientRect();
    rawX.set((e.clientX - r.left) / r.width - 0.5);
    rawY.set((e.clientY - r.top) / r.height - 0.5);
  };
  const onPointerLeave = () => {
    rawX.set(0);
    rawY.set(0);
  };

  const welcomeFooter = welcome ? (
    <div className="space-y-3">
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <button
          type="button"
          onClick={welcome.onExplore}
          className="group relative h-11 overflow-hidden rounded-xl bg-[#1C73B4] text-sm font-semibold text-white shadow-lg shadow-sky-900/25 transition-transform hover:-translate-y-0.5 active:translate-y-0"
        >
          <span className="relative z-10">Start exploring</span>
          <span className="absolute inset-y-0 -left-1/2 w-1/2 -skew-x-12 bg-white/25 transition-transform duration-700 group-hover:translate-x-[320%]" aria-hidden />
        </button>
        <button
          type="button"
          onClick={welcome.onEditProfile}
          className="h-11 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-white/15 dark:text-slate-200 dark:hover:bg-white/5"
        >
          Edit profile
        </button>
      </div>
      <p className="text-center text-[11px] text-slate-500">Joined {welcome.joined}</p>
    </div>
  ) : null;

  if (compact) {
    return (
      <div className={cn("relative overflow-hidden rounded-[22px] p-4", className)}>
        <Backdrop reduce />
        <div className="relative">
          <AnimatePresence mode="wait" initial={false}>
            {mode === "login" ? (
              <motion.div
                key="login"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.4, ease: EASE_OUT }}
                className="py-3 text-white"
              >
                <p className="font-display text-2xl font-semibold leading-tight">Every trip, kept as a story.</p>
                <p className="mt-1.5 text-sm text-white/80">Sign in to pick up where you left off.</p>
              </motion.div>
            ) : (
              <motion.div
                key="card"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.4, ease: EASE_OUT }}
              >
                {mode === "welcome" && welcome ? (
                  <p className="mb-3 text-center font-display text-xl font-semibold text-white">
                    Welcome to Taatom, {welcome.firstName} 🎉
                  </p>
                ) : null}
                <ProfilePreviewCard
                  preview={preview}
                  badge={mode === "welcome" ? "You're in" : "Live preview"}
                  footer={mode === "welcome" ? welcomeFooter : null}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        {mode === "welcome" && !reduce ? <Confetti /> : null}
      </div>
    );
  }

  return (
    <div
      className={cn("relative h-full min-h-[640px] overflow-hidden rounded-[24px]", className)}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
    >
      <Backdrop reduce={reduce} />

      <motion.span
        className="absolute left-5 top-5 z-20 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-[11px] font-semibold text-white ring-1 ring-white/25 backdrop-blur-md"
        layout
        transition={{ duration: 0.5, ease: EASE_OUT }}
      >
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-300 opacity-70" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-300" />
        </span>
        {mode === "login" ? "Live on Taatom" : mode === "signup" ? "Live preview" : "Profile ready"}
      </motion.span>

      {SHOWCASE_PLACES.map((place, i) => (
        <FloatingCard
          key={place.id}
          place={place}
          slot={SLOTS[mode][i]}
          index={i}
          depth={DEPTHS[i]}
          mx={mx}
          my={my}
          reduce={reduce}
        />
      ))}

      <AnimatePresence mode="wait">
        {mode === "login" ? (
          <motion.div
            key="login-copy"
            className="absolute inset-x-8 bottom-8 z-20 text-white"
            initial={{ opacity: 0, y: 24, filter: "blur(8px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: 16, filter: "blur(8px)" }}
            transition={{ duration: 0.7, ease: EASE_OUT, delay: 0.25 }}
          >
            <p className="max-w-sm font-display text-[2.1rem] font-semibold leading-[1.08] tracking-tight">
              Every trip,
              <br />
              <span className="italic text-emerald-200">kept as a story.</span>
            </p>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-white/80">
              Places with context, photographs with care, and the journeys that stay with you.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              {["Places", "Journeys", "TripScore", "Communities"].map((t) => (
                <span key={t} className="rounded-full bg-white/12 px-3 py-1 text-[11px] font-medium text-white ring-1 ring-white/20 backdrop-blur-sm">
                  {t}
                </span>
              ))}
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="card"
            className="absolute inset-0 z-20 flex flex-col items-center justify-center px-8"
            initial={{ opacity: 0, scale: 0.9, y: 30, filter: "blur(10px)" }}
            animate={{ opacity: 1, scale: 1, y: 0, filter: "blur(0px)" }}
            exit={{ opacity: 0, scale: 0.94, filter: "blur(8px)" }}
            transition={{ duration: 0.8, ease: EASE_OUT, delay: 0.2 }}
          >
            <AnimatePresence>
              {mode === "welcome" && welcome ? (
                <motion.div
                  className="mb-6 text-center text-white"
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.7, ease: EASE_OUT, delay: 0.35 }}
                >
                  <p className="font-display text-[2.2rem] font-semibold leading-tight tracking-tight">
                    Welcome to Taatom, {welcome.firstName} <span aria-hidden>🎉</span>
                  </p>
                  <p className="mt-2 text-sm text-white/80">Your profile is ready · @{welcome.username}</p>
                </motion.div>
              ) : null}
            </AnimatePresence>
            <motion.div layout transition={{ duration: 0.7, ease: EASE_PREMIUM }} className="w-full max-w-[350px]">
              <ProfilePreviewCard
                preview={preview}
                badge={mode === "welcome" ? "You're in" : "Preview"}
                footer={mode === "welcome" ? welcomeFooter : null}
              />
            </motion.div>
            {mode === "signup" ? (
              <motion.p
                className="mt-5 inline-flex items-center text-xs font-medium text-white/85"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.7 }}
              >
                Your profile builds as you type
                <motion.span
                  aria-hidden
                  className="ml-0.5 inline-block h-3.5 w-[1.5px] rounded-full bg-white/90"
                  animate={reduce ? undefined : { opacity: [1, 1, 0, 0] }}
                  transition={{ duration: 1.1, repeat: Infinity, times: [0, 0.5, 0.5, 1], ease: "linear" }}
                />
              </motion.p>
            ) : null}
          </motion.div>
        )}
      </AnimatePresence>

      {mode === "welcome" && !reduce ? <Confetti /> : null}
    </div>
  );
}
