"use client";

import * as React from "react";
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, useTransform } from "framer-motion";
import { AtSign, BadgeCheck, Check, Loader2, Mail } from "lucide-react";
import { cn } from "@/lib/utils";
import { EASE_OUT, initialsOf } from "./data";

export type UsernameStatus = "idle" | "checking" | "ok" | "taken";

export type ProfilePreview = {
  fullName: string;
  username: string;
  email: string;
  usernameStatus: UsernameStatus;
  verified: boolean;
  photoUrl?: string | null;
  /** 0–1 while uploading, null otherwise. */
  uploadProgress: number | null;
};

export const EMPTY_PREVIEW: ProfilePreview = {
  fullName: "",
  username: "",
  email: "",
  usernameStatus: "idle",
  verified: false,
  photoUrl: null,
  uploadProgress: null,
};

const spring = { type: "spring", stiffness: 420, damping: 26 } as const;

/** Sample profile shown until the visitor starts typing. */
const SAMPLE = {
  fullName: "Kavinkumar K",
  /** A travel photo stands in for the sample profile picture. */
  avatar: "/auth/places/kirkjufell.jpg",
  username: "kavin_14_k",
  email: "kavinkumar@taatom.com",
  stats: { posts: 128, followers: 2400, following: 312, tripScore: 860 },
};

function formatCount(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, "")}k`;
  return String(Math.round(n));
}

/** Number that rolls smoothly to its new value. */
function RollingNumber({ value }: { value: number }) {
  const reduce = useReducedMotion();
  const mv = useMotionValue(0);
  const text = useTransform(mv, (v) => formatCount(v));
  React.useEffect(() => {
    if (reduce) {
      mv.set(value);
      return;
    }
    const controls = animate(mv, value, { duration: 1.1, ease: EASE_OUT });
    return () => controls.stop();
  }, [value, mv, reduce]);
  return <motion.span>{text}</motion.span>;
}

/** Muted sample value, shown in place of an empty field. */
function Sample({ children }: { children: React.ReactNode }) {
  return <span className="block truncate text-slate-300 dark:text-slate-600">{children}</span>; // contrast-ok: sample-card placeholder
}

/** Text that fades in once, then updates in place as the user types. */
function LiveText({
  value,
  placeholder,
  className,
}: {
  value: string;
  placeholder: React.ReactNode;
  className?: string;
}) {
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      {value ? (
        <motion.span
          key="v"
          className={cn("block truncate", className)}
          initial={{ opacity: 0, y: 6, filter: "blur(4px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          exit={{ opacity: 0, y: -4, filter: "blur(4px)" }}
          transition={{ duration: 0.35, ease: EASE_OUT }}
        >
          {value}
        </motion.span>
      ) : (
        <motion.span
          key="p"
          className="block"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
        >
          {placeholder}
        </motion.span>
      )}
    </AnimatePresence>
  );
}

function ProgressRing({ progress, size }: { progress: number; size: number }) {
  const stroke = 4;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} className="absolute inset-0 -rotate-90" aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,.35)" strokeWidth={stroke} />
      <motion.circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="#50C878"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={c}
        animate={{ strokeDashoffset: c * (1 - Math.max(0.02, Math.min(1, progress))) }}
        transition={{ duration: 0.3, ease: "easeOut" }}
      />
    </svg>
  );
}

export function PreviewAvatar({
  preview,
  size = 76,
  className,
}: {
  preview: ProfilePreview;
  size?: number;
  className?: string;
}) {
  const initials = initialsOf(preview.fullName);
  const isSample = !initials;
  const uploading = preview.uploadProgress !== null;
  return (
    <div
      className={cn("relative shrink-0 rounded-full bg-white p-[3px] shadow-lg shadow-sky-900/15 dark:bg-zinc-900", className)}
      style={{ width: size, height: size }}
    >
      <div
        className={cn(
          "relative h-full w-full overflow-hidden rounded-full bg-gradient-to-br from-[#1C73B4] via-[#2a8fd6] to-[#50C878]"
        )}
      >
        <AnimatePresence mode="popLayout" initial={false}>
          {isSample ? (
            <motion.img
              key="sample"
              src={SAMPLE.avatar}
              alt=""
              className="absolute inset-0 h-full w-full object-cover opacity-80"
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.8 }}
              exit={{ opacity: 0, scale: 1.08 }}
              transition={{ duration: 0.45, ease: EASE_OUT }}
            />
          ) : (
            <motion.span
              key={initials}
              className="absolute inset-0 flex items-center justify-center font-display font-semibold text-white"
              style={{ fontSize: size * 0.32 }}
              initial={{ opacity: 0, rotateX: -80, y: 6 }}
              animate={{ opacity: 1, rotateX: 0, y: 0 }}
              exit={{ opacity: 0, rotateX: 80, y: -6 }}
              transition={{ duration: 0.4, ease: EASE_OUT }}
            >
              {initials}
            </motion.span>
          )}
        </AnimatePresence>
        <AnimatePresence>
          {preview.photoUrl ? (
            <motion.img
              key={preview.photoUrl}
              src={preview.photoUrl}
              alt=""
              className="absolute inset-0 h-full w-full object-cover"
              initial={{ clipPath: "circle(0% at 50% 50%)", scale: 1.15 }}
              animate={{ clipPath: "circle(75% at 50% 50%)", scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.75, ease: EASE_OUT }}
            />
          ) : null}
        </AnimatePresence>
        {uploading ? (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950/35 text-[11px] font-semibold text-white">
            {Math.round((preview.uploadProgress ?? 0) * 100)}%
          </div>
        ) : null}
      </div>
      {uploading ? <ProgressRing progress={preview.uploadProgress ?? 0} size={size} /> : null}
      <AnimatePresence>
        {preview.verified ? (
          <motion.span
            className="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-[#50C878] text-white ring-[3px] ring-white dark:ring-zinc-900"
            initial={{ scale: 0, rotate: -45 }}
            animate={{ scale: 1, rotate: 0 }}
            exit={{ scale: 0 }}
            transition={spring}
          >
            <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden />
          </motion.span>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

export function ProfilePreviewCard({
  preview,
  footer,
  className,
  badge = "Preview",
}: {
  preview: ProfilePreview;
  footer?: React.ReactNode;
  className?: string;
  badge?: string;
}) {
  const reduce = useReducedMotion();
  const isSample = !preview.fullName.trim() && !preview.username.trim() && !preview.email.trim();
  const st = SAMPLE.stats;
  const stats = [
    { label: "Posts", value: isSample ? st.posts : 0 },
    { label: "Followers", value: isSample ? st.followers : 0 },
    { label: "Following", value: isSample ? st.following : 0 },
    { label: "TripScore", value: isSample ? st.tripScore : 0 },
  ];

  return (
    <div
      className={cn(
        "w-full overflow-hidden rounded-[22px] bg-white text-left shadow-[0_30px_80px_-20px_rgba(8,47,84,0.55)] ring-1 ring-white/60 dark:bg-zinc-900 dark:ring-white/10",
        className
      )}
    >
      {/* Cover */}
      <div className="relative h-[72px] overflow-hidden bg-gradient-to-r from-[#1C73B4] via-[#2a8fd6] to-[#50C878]">
        <svg className="absolute inset-0 h-full w-full opacity-30" viewBox="0 0 400 72" preserveAspectRatio="none" aria-hidden>
          {[0, 1, 2, 3, 4].map((i) => (
            <path
              key={i}
              d={`M-10 ${18 + i * 12} C 80 ${4 + i * 12}, 160 ${34 + i * 12}, 250 ${16 + i * 12} S 360 ${6 + i * 12}, 420 ${22 + i * 12}`}
              fill="none"
              stroke="#fff"
              strokeWidth="1"
            />
          ))}
        </svg>
        {!reduce ? (
          <motion.span
            aria-hidden
            className="absolute inset-y-0 -left-1/3 w-1/3 bg-gradient-to-r from-transparent via-white/25 to-transparent"
            animate={{ x: ["0%", "420%"] }}
            transition={{ duration: 3.6, repeat: Infinity, repeatDelay: 2.4, ease: "easeInOut" }}
          />
        ) : null}
        <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-white backdrop-blur-md">
          <span className="h-1.5 w-1.5 rounded-full bg-white" aria-hidden />
          {isSample && badge === "Preview" ? "Example" : badge}
        </span>
      </div>

      <div className="px-5 pb-5">
        <PreviewAvatar preview={preview} className="-mt-10" />

        <div className="mt-3 min-h-[1.75rem] font-display text-xl font-semibold leading-tight text-slate-950 dark:text-white">
          <LiveText value={preview.fullName.trim()} placeholder={<Sample>{SAMPLE.fullName}</Sample>} />
        </div>

        <div className="mt-1 flex min-h-[1.25rem] items-center gap-1.5 text-sm text-slate-500 dark:text-slate-400">
          <AtSign className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden />
          <div className="min-w-0 flex-1">
            <LiveText value={preview.username.trim()} placeholder={<Sample>{SAMPLE.username}</Sample>} />
          </div>
          <AnimatePresence mode="wait" initial={false}>
            {preview.usernameStatus === "checking" ? (
              <motion.span key="c" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-500" aria-hidden />
              </motion.span>
            ) : preview.usernameStatus === "ok" ? (
              <motion.span
                key="ok"
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                exit={{ scale: 0 }}
                transition={spring}
                className="flex h-4 w-4 items-center justify-center rounded-full bg-[#50C878] text-white"
              >
                <Check className="h-2.5 w-2.5" strokeWidth={3.5} aria-hidden />
              </motion.span>
            ) : null}
          </AnimatePresence>
        </div>

        <div className="mt-2.5 flex min-h-[1.5rem] items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <Mail className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden />
          <div className="min-w-0 flex-1">
            <LiveText value={preview.email.trim()} placeholder={<Sample>{SAMPLE.email}</Sample>} />
          </div>
          <AnimatePresence initial={false}>
            {preview.verified ? (
              <motion.span
                className="relative inline-flex shrink-0 items-center gap-1 overflow-hidden rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-400/10 dark:text-emerald-300 dark:ring-emerald-400/30"
                initial={{ opacity: 0, scale: 0.6, x: 8 }}
                animate={{ opacity: 1, scale: 1, x: 0 }}
                exit={{ opacity: 0, scale: 0.6 }}
                transition={spring}
              >
                <BadgeCheck className="h-3 w-3" aria-hidden />
                Verified
                <motion.span
                  aria-hidden
                  className="absolute inset-y-0 -left-full w-full bg-gradient-to-r from-transparent via-white/80 to-transparent"
                  initial={{ x: "0%" }}
                  animate={{ x: "200%" }}
                  transition={{ duration: 0.9, delay: 0.25, ease: "easeInOut" }}
                />
              </motion.span>
            ) : (
              <motion.span
                key="pending"
                className="shrink-0 text-[11px] text-slate-500"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                {preview.email.trim() ? "Not verified yet" : ""}
              </motion.span>
            )}
          </AnimatePresence>
        </div>

        <div className="mt-4 grid grid-cols-4 gap-1 border-t border-slate-100 pt-3.5 dark:border-white/10">
          {stats.map((s) => (
            <div key={s.label} className="text-center">
              <p
                className={cn(
                  "text-base font-semibold tabular-nums transition-colors duration-500",
                  isSample ? "text-slate-500 dark:text-slate-500" : "text-slate-900 dark:text-white"
                )}
              >
                <RollingNumber value={s.value} />
              </p>
              <p className="mt-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-500">{s.label}</p>
            </div>
          ))}
        </div>

        {footer ? <div className="mt-4">{footer}</div> : null}
      </div>
    </div>
  );
}
