"use client";

import * as React from "react";
import { motion } from "framer-motion";

const easeOut = [0.22, 1, 0.36, 1] as const;

const containerStagger = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.09, delayChildren: 0.06 },
  },
};

const itemFadeUp = {
  hidden: { opacity: 0, y: 18 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.55, ease: easeOut },
  },
};

const headlineVariant = {
  hidden: { opacity: 0, y: 22 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.65, ease: easeOut },
  },
};

export type AuthPageShellProps = {
  cardEyebrow?: string;
  cardTitle: string;
  cardSubtitle: string;
  children: React.ReactNode;
};

export function AuthPageShell({ cardEyebrow, cardTitle, cardSubtitle, children }: AuthPageShellProps) {
  return (
    <div className="auth-atmosphere relative min-h-[calc(100vh-3.5rem)] w-full overflow-hidden">
      <div className="pointer-events-none absolute -left-24 top-16 h-64 w-64 rounded-full bg-sky-400/10 blur-3xl dark:bg-sky-400/15" />
      <div className="pointer-events-none absolute -right-16 bottom-10 h-56 w-56 rounded-full bg-emerald-400/10 blur-3xl" />

      <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-4 py-10 sm:gap-12 sm:px-6 lg:grid-cols-2 lg:gap-16 lg:px-8 lg:py-16">
        <motion.div
          className="order-2 flex flex-col space-y-6 lg:order-1 lg:max-w-xl"
          variants={containerStagger}
          initial="hidden"
          animate="show"
        >
          <motion.p
            variants={itemFadeUp}
            className="text-[11px] font-semibold uppercase tracking-[0.28em] text-slate-500 dark:text-slate-400"
          >
            Taatom
          </motion.p>
          <motion.h1
            variants={headlineVariant}
            className="font-display text-[1.9rem] font-semibold leading-[1.12] tracking-tight text-slate-950 dark:text-white sm:text-3xl md:text-[2.4rem]"
          >
            Where your journeys become something people feel.
          </motion.h1>
          <motion.p variants={itemFadeUp} className="max-w-lg text-base leading-relaxed text-slate-600 dark:text-slate-300 sm:text-lg">
            A calmer space for trips, places, and the stories that stay with you.
          </motion.p>
          <motion.div variants={itemFadeUp} className="grid max-w-md gap-3 pt-2 text-sm text-slate-500 dark:text-slate-400">
            <p className="rounded-2xl border border-slate-200/70 bg-white/60 px-4 py-3 backdrop-blur-md dark:border-white/10 dark:bg-white/[0.04]">
              Places with context, photographs with care, and a quieter feed.
            </p>
          </motion.div>
        </motion.div>

        <div className="order-1 flex justify-center lg:order-2 lg:justify-end">
          <motion.div
            initial={{ opacity: 0, y: 22, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.6, ease: easeOut, delay: 0.1 }}
            className="w-full max-w-md rounded-[1.75rem] border border-slate-200/80 bg-white/80 p-6 shadow-premium backdrop-blur-xl dark:border-white/10 dark:bg-[#0A1220]/80 sm:p-8"
          >
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.22, duration: 0.45, ease: easeOut }}
            >
              {cardEyebrow ? (
                <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-500">{cardEyebrow}</p>
              ) : null}
              <h2
                className={`font-display text-2xl font-semibold tracking-tight text-slate-950 dark:text-white sm:text-[1.65rem] ${cardEyebrow ? "mt-2" : ""}`}
              >
                {cardTitle}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-500 dark:text-slate-400">{cardSubtitle}</p>
            </motion.div>

            <div className="mt-8">{children}</div>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
