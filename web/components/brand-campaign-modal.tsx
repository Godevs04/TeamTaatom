"use client";

import { useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import type { BrandCampaignPayload } from "../lib/brand-campaign";

type Theme = {
  label: string;
  layout: string;
  accent: string;
  ink: string;
  paper: string;
  muted: string;
  rule: string;
  ctaBg: string;
  ctaText: string;
  serif: boolean;
  glow: string;
};

const THEMES: Record<string, Theme> = {
  birthday: {
    label: "Birthday",
    layout: "letter",
    accent: "#8B5A2B",
    ink: "#1C1410",
    paper: "#F7F1E8",
    muted: "#6B5E54",
    rule: "#C4A574",
    ctaBg: "#1C1410",
    ctaText: "#F7F1E8",
    serif: true,
    glow: "radial-gradient(circle at 50% 20%, rgba(196,165,116,0.45), rgba(42,33,28,0.82) 70%)",
  },
  celebration: {
    label: "Celebration",
    layout: "editorial",
    accent: "#9A3412",
    ink: "#1C1917",
    paper: "#FFFAF5",
    muted: "#78716C",
    rule: "#EA580C",
    ctaBg: "#9A3412",
    ctaText: "#FFFFFF",
    serif: true,
    glow: "radial-gradient(circle at 50% 20%, rgba(234,88,12,0.4), rgba(28,25,23,0.78) 70%)",
  },
  brand: {
    label: "Product update",
    layout: "product",
    accent: "#00684A",
    ink: "#001E2B",
    paper: "#FFFFFF",
    muted: "#5C6C75",
    rule: "#00684A",
    ctaBg: "#00684A",
    ctaText: "#FFFFFF",
    serif: false,
    glow: "radial-gradient(circle at 50% 20%, rgba(0,104,74,0.4), rgba(0,30,43,0.82) 70%)",
  },
  new_year: {
    label: "New Year",
    layout: "noir",
    accent: "#D4AF37",
    ink: "#F5F5F4",
    paper: "#141210",
    muted: "#A8A29E",
    rule: "#D4AF37",
    ctaBg: "#D4AF37",
    ctaText: "#141210",
    serif: true,
    glow: "radial-gradient(circle at 50% 20%, rgba(212,175,55,0.35), rgba(10,9,8,0.9) 70%)",
  },
  milestone: {
    label: "Milestone",
    layout: "signal",
    accent: "#0F766E",
    ink: "#0F172A",
    paper: "#FFFFFF",
    muted: "#64748B",
    rule: "#14B8A6",
    ctaBg: "#0F172A",
    ctaText: "#FFFFFF",
    serif: false,
    glow: "radial-gradient(circle at 50% 20%, rgba(20,184,166,0.35), rgba(15,23,42,0.78) 70%)",
  },
  custom: {
    label: "Note",
    layout: "minimal",
    accent: "#475569",
    ink: "#0F172A",
    paper: "#FFFFFF",
    muted: "#64748B",
    rule: "#94A3B8",
    ctaBg: "#0F172A",
    ctaText: "#FFFFFF",
    serif: false,
    glow: "radial-gradient(circle at 50% 20%, rgba(148,163,184,0.35), rgba(15,23,42,0.78) 70%)",
  },
};

type Props = {
  campaign: BrandCampaignPayload;
  onDismiss: () => void;
};

export function BrandCampaignModal({ campaign, onDismiss }: Props) {
  const theme = THEMES[campaign.category] || THEMES.custom;
  const isNoir = theme.layout === "noir";
  const isEditorial = theme.layout === "editorial";
  const isProduct = theme.layout === "product";
  const insetHero = theme.layout === "letter" || theme.layout === "signal";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onDismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDismiss]);

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
        <motion.button
          type="button"
          aria-label="Dismiss"
          onClick={onDismiss}
          className="absolute inset-0"
          style={{ background: theme.glow }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.35 }}
        />
        <motion.div
          aria-hidden
          className="pointer-events-none absolute h-56 w-56 rounded-full blur-3xl"
          style={{ background: theme.accent }}
          initial={{ opacity: 0, scale: 0.6 }}
          animate={{ opacity: 0.35, scale: 1.1 }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
        />
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="brand-campaign-title"
          className="relative z-10 w-full max-w-md overflow-hidden shadow-2xl"
          style={{
            background: theme.paper,
            borderRadius: isEditorial ? 14 : 22,
            border: `1px solid ${isNoir ? "#2A2622" : "rgba(255,255,255,0.4)"}`,
            borderLeft: isEditorial ? `4px solid ${theme.rule}` : undefined,
          }}
          initial={{ opacity: 0, y: 36, scale: 0.92 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 20, scale: 0.96 }}
          transition={{ type: "spring", stiffness: 280, damping: 24 }}
        >
          {isProduct ? (
            <div style={{ background: theme.ink }}>
              <div className="px-5 pt-4 pb-3 text-sm font-semibold tracking-wide text-white">Taatom</div>
              <div
                className="h-[3px]"
                style={{
                  background: `linear-gradient(90deg, ${theme.accent}, transparent)`,
                }}
              />
            </div>
          ) : null}

          {campaign.heroImageUrl ? (
            <motion.img
              src={campaign.heroImageUrl}
              alt=""
              initial={{ scale: 1.08, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.55 }}
              className={
                insetHero
                  ? "mx-4 mt-4 h-40 w-[calc(100%-2rem)] rounded-xl object-cover"
                  : "h-44 w-full object-cover"
              }
            />
          ) : !isProduct ? (
            <motion.div
              initial={{ scaleX: 0, opacity: 0 }}
              animate={{ scaleX: 1, opacity: 1 }}
              transition={{ delay: 0.15, duration: 0.4 }}
              className={`mt-6 h-0.5 w-14 origin-left rounded-full ${isNoir ? "mx-auto" : "ml-6"}`}
              style={{ background: theme.rule }}
            />
          ) : (
            <div className="h-16 w-full" style={{ background: `${theme.accent}14` }} />
          )}

          <div className={`px-6 pb-6 pt-5 ${isNoir ? "text-center" : ""}`}>
            {campaign.avatarImageUrl ? (
              <motion.img
                src={campaign.avatarImageUrl}
                alt=""
                initial={{ opacity: 0, y: 10, scale: 0.9 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ delay: 0.12, type: "spring", stiffness: 260, damping: 18 }}
                className={`${
                  campaign.heroImageUrl && !insetHero ? "-mt-10" : ""
                } mb-3 h-14 w-14 rounded-full border-[3px] object-cover shadow-lg ${isNoir ? "mx-auto" : ""}`}
                style={{ borderColor: theme.paper }}
              />
            ) : null}

            <motion.p
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.16 }}
              className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em]"
              style={{ color: theme.accent }}
            >
              {theme.label}
            </motion.p>
            <motion.h2
              id="brand-campaign-title"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.22, duration: 0.4 }}
              className={`mb-3 text-[1.65rem] leading-snug ${
                theme.serif ? "font-serif font-normal" : "font-sans font-semibold tracking-tight"
              }`}
              style={{ color: theme.ink }}
            >
              {campaign.headline}
            </motion.h2>
            <motion.p
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.28, duration: 0.4 }}
              className="mb-6 whitespace-pre-wrap text-[15px] leading-relaxed"
              style={{ color: theme.muted }}
            >
              {campaign.body}
            </motion.p>
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.34, duration: 0.4 }}
              className="flex flex-col gap-2"
            >
              {campaign.ctaLabel && campaign.ctaUrl ? (
                <a
                  href={campaign.ctaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center rounded-xl px-4 py-3 text-sm font-semibold transition-transform duration-200 hover:scale-[1.02] active:scale-[0.99]"
                  style={{ background: theme.ctaBg, color: theme.ctaText }}
                >
                  {campaign.ctaLabel}
                </a>
              ) : null}
              <button
                type="button"
                onClick={onDismiss}
                className="rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors"
                style={{
                  color: theme.ink,
                  borderColor: isNoir ? "#3F3A36" : "rgba(15,23,42,0.12)",
                  background: isNoir ? "rgba(255,255,255,0.05)" : "rgba(255,255,255,0.65)",
                }}
              >
                Dismiss
              </button>
            </motion.div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
