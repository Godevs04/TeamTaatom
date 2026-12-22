"use client";

import * as React from "react";
import { motion } from "framer-motion";
import { BookOpen, Check, Lock, Medal, Minus, Plus, Trophy, type LucideIcon } from "lucide-react";
import { cn } from "../../../lib/utils";
import { formatMoney, ordinal } from "./event-ui";

type Props = {
  rulesEnabled: boolean;
  onRulesEnabled: (v: boolean) => void;
  rulesText: string;
  onRulesText: (v: string) => void;
  prizesEnabled: boolean;
  onPrizesEnabled: (v: boolean) => void;
  prizeCurrency: string;
  onPrizeCurrency: (v: string) => void;
  /** One string per place (1st, 2nd, …). */
  prizeAmounts: string[];
  onPrizeAmounts: (v: string[]) => void;
  /** After create: places/amounts may only increase. */
  lockedAmounts?: number[];
};

const CURRENCIES = ["INR", "USD", "EUR", "GBP"];
const MAX_PLACES = 20;

function FeatureTile({
  checked,
  onChange,
  Icon,
  label,
  sub,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  Icon: LucideIcon;
  label: string;
  sub: string;
  hint: string;
}) {
  return (
    <motion.button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={hint}
      whileTap={{ scale: 0.97 }}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative flex flex-1 flex-col items-start rounded-[20px] border-[1.5px] p-3.5 text-left transition-colors",
        checked
          ? "border-emerald-500 bg-emerald-500/10"
          : "border-emerald-500/20 bg-slate-50/60 hover:bg-emerald-500/5 dark:bg-white/[0.03]"
      )}
    >
      <span
        className={cn(
          "flex h-10 w-10 items-center justify-center rounded-[14px] transition-colors",
          checked ? "bg-emerald-500 text-white" : "bg-slate-200/70 text-slate-500 dark:bg-white/10 dark:text-zinc-400"
        )}
      >
        <Icon className="h-5 w-5" />
      </span>
      <span className="mt-2.5 text-[15px] font-extrabold text-slate-900 dark:text-zinc-50">{label}</span>
      <span className="mt-0.5 text-[11.5px] text-slate-500 dark:text-zinc-400">{sub}</span>
      <span
        className={cn(
          "absolute right-3 top-3 flex h-[22px] w-[22px] items-center justify-center rounded-full border-[1.5px] transition-colors",
          checked ? "border-emerald-500 bg-emerald-500" : "border-emerald-500/25"
        )}
      >
        <motion.span
          initial={false}
          animate={{ scale: checked ? 1 : 0, opacity: checked ? 1 : 0 }}
          transition={{ type: "spring", stiffness: 420, damping: 16 }}
          className="text-white"
        >
          <Check className="h-3.5 w-3.5" strokeWidth={3} />
        </motion.span>
      </span>
    </motion.button>
  );
}

const PLACE_STYLE = [
  "bg-amber-400 text-slate-900",
  "bg-slate-300 text-slate-900",
  "bg-orange-400/80 text-slate-900",
];

function Section({ children }: { children: React.ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: "easeOut" }}
      className="space-y-3 rounded-[18px] border border-emerald-500/20 p-3"
    >
      {children}
    </motion.div>
  );
}

export function PrizeRulesEditor({
  rulesEnabled,
  onRulesEnabled,
  rulesText,
  onRulesText,
  prizesEnabled,
  onPrizesEnabled,
  prizeCurrency,
  onPrizeCurrency,
  prizeAmounts,
  onPrizeAmounts,
  lockedAmounts,
}: Props) {
  const minPlaces = Math.max(1, lockedAmounts?.length || 1);
  const places = Math.max(minPlaces, prizeAmounts.length || 1);
  const amounts = Array.from({ length: places }, (_, i) => prizeAmounts[i] ?? "");
  const total = amounts.reduce((sum, v) => sum + (Number(v) || 0), 0);

  const setPlaces = (n: number) => {
    const next = Math.max(minPlaces, Math.min(MAX_PLACES, n));
    onPrizeAmounts(Array.from({ length: next }, (_, i) => amounts[i] ?? ""));
  };

  return (
    <div className="space-y-3">
      <div className="flex gap-2.5">
        <FeatureTile
          checked={rulesEnabled}
          onChange={onRulesEnabled}
          Icon={BookOpen}
          label="Rules"
          sub="Host rules tab"
          hint="Show host rules on the event page (Prizes | Rules tab)"
        />
        <FeatureTile
          checked={prizesEnabled}
          onChange={onPrizesEnabled}
          Icon={Trophy}
          label="Prizes"
          sub="Display only"
          hint="Display-only prizes per place, no in-app payouts"
        />
      </div>

      {rulesEnabled ? (
        <Section>
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <p className="text-sm font-extrabold text-slate-900 dark:text-zinc-50">Host rules</p>
          </div>
          <textarea
            value={rulesText}
            onChange={(e) => onRulesText(e.target.value)}
            maxLength={4000}
            rows={5}
            placeholder="e.g. no AI-generated content, one entry per person…"
            className="block w-full rounded-xl border border-slate-200 bg-transparent p-3 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-emerald-400/50 dark:border-zinc-700 dark:text-zinc-100"
          />
        </Section>
      ) : null}

      {prizesEnabled ? (
        <Section>
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-amber-500" />
            <p className="flex-1 text-sm font-extrabold text-slate-900 dark:text-zinc-50">Prize pool</p>
            <span className="rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
              {formatMoney(total, prizeCurrency)}
            </span>
          </div>
          {lockedAmounts?.length ? (
            <p className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-zinc-400">
              <Lock className="h-3 w-3" />
              Places and amounts can only go up now
            </p>
          ) : null}
          <div className="flex flex-wrap gap-1.5">
            {CURRENCIES.map((cur) => (
              <button
                key={cur}
                type="button"
                onClick={() => onPrizeCurrency(cur)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-bold",
                  prizeCurrency === cur
                    ? "border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "border-slate-200 text-slate-800 dark:border-zinc-700 dark:text-zinc-200"
                )}
              >
                {cur}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <Medal className="h-4 w-4 text-slate-500" />
            <span className="flex-1 text-sm font-bold text-slate-900 dark:text-zinc-100">
              {places} {places === 1 ? "place" : "places"}
            </span>
            <button
              type="button"
              aria-label="Fewer prize places"
              disabled={places <= minPlaces}
              onClick={() => setPlaces(places - 1)}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-800 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-100"
            >
              <Minus className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="More prize places"
              disabled={places >= MAX_PLACES}
              onClick={() => setPlaces(places + 1)}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-800 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-100"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
          {amounts.map((val, idx) => {
            const floor = lockedAmounts?.[idx];
            return (
              <div key={idx} className="flex items-center gap-2">
                <span
                  className={cn(
                    "flex h-[30px] w-11 shrink-0 items-center justify-center rounded-[10px] text-[11px] font-black",
                    PLACE_STYLE[idx] ?? "border border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  )}
                >
                  {ordinal(idx + 1)}
                </span>
                <input
                  value={val}
                  inputMode="decimal"
                  placeholder="Amount"
                  onChange={(e) => {
                    const cleaned = e.target.value.replace(/[^\d.]/g, "").replace(/^(\d*\.?\d*).*$/, "$1").slice(0, 12);
                    onPrizeAmounts(amounts.map((a, i) => (i === idx ? cleaned : a)));
                  }}
                  className="h-9 flex-1 rounded-lg border border-slate-200 bg-transparent px-3 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-emerald-400/50 dark:border-zinc-700 dark:text-zinc-100"
                />
                {floor != null ? (
                  <span className="text-[10px] text-slate-500 dark:text-zinc-400">min {floor}</span>
                ) : null}
              </div>
            );
          })}
        </Section>
      ) : null}
    </div>
  );
}
