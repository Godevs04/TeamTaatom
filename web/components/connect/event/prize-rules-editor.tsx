"use client";

import * as React from "react";
import { Minus, Plus } from "lucide-react";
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

function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn(
        "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors",
        checked ? "bg-sky-500/10" : "bg-transparent"
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold text-slate-900 dark:text-zinc-100">{label}</span>
        <span className="mt-0.5 block text-[11px] text-slate-500 dark:text-zinc-400">{hint}</span>
      </span>
      <span
        className={cn(
          "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors",
          checked ? "bg-sky-500" : "bg-slate-300 dark:bg-zinc-600"
        )}
      >
        <span
          className={cn(
            "inline-block h-5 w-5 rounded-full bg-white shadow transition-transform",
            checked ? "translate-x-[22px]" : "translate-x-0.5"
          )}
        />
      </span>
    </button>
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
      <div className="rounded-xl border border-slate-200 p-1 dark:border-zinc-700">
        <Toggle
          checked={rulesEnabled}
          onChange={onRulesEnabled}
          label="Rules"
          hint="Show host rules on the event page (Prizes | Rules tab)"
        />
        {rulesEnabled ? (
          <textarea
            value={rulesText}
            onChange={(e) => onRulesText(e.target.value)}
            maxLength={4000}
            rows={5}
            placeholder="Type your rules — e.g. no AI-generated content, one entry per person…"
            className="mx-2 mb-2 mt-1 block w-[calc(100%-1rem)] rounded-xl border border-slate-200 bg-transparent p-3 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-sky-400/50 dark:border-zinc-700 dark:text-zinc-100"
          />
        ) : null}
      </div>

      <div className="rounded-xl border border-slate-200 p-1 dark:border-zinc-700">
        <Toggle
          checked={prizesEnabled}
          onChange={onPrizesEnabled}
          label="Prize option"
          hint="Display-only prizes per place — no in-app payouts"
        />
        {prizesEnabled ? (
          <div className="space-y-2.5 px-3 pb-3 pt-1">
            {lockedAmounts?.length ? (
              <p className="text-[11px] leading-4 text-slate-500 dark:text-zinc-400">
                After the event is created you can only add places or increase amounts — existing
                places and amounts can’t be reduced.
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
                      ? "border-sky-500 bg-sky-500/10 text-sky-600 dark:text-sky-300"
                      : "border-slate-200 text-slate-800 dark:border-zinc-700 dark:text-zinc-200"
                  )}
                >
                  {cur}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <span className="flex-1 text-sm font-bold text-slate-900 dark:text-zinc-100">
                Prize places ({places})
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
                  <span className="w-11 text-sm font-bold text-slate-900 dark:text-zinc-100">
                    {ordinal(idx + 1)}
                  </span>
                  <input
                    value={val}
                    inputMode="decimal"
                    placeholder="Amount"
                    onChange={(e) => {
                      const cleaned = e.target.value.replace(/[^\d.]/g, "");
                      onPrizeAmounts(amounts.map((a, i) => (i === idx ? cleaned : a)));
                    }}
                    className="h-9 flex-1 rounded-lg border border-slate-200 bg-transparent px-3 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-sky-400/50 dark:border-zinc-700 dark:text-zinc-100"
                  />
                  {floor != null ? (
                    <span className="text-[10px] text-slate-500 dark:text-zinc-400">min {floor}</span>
                  ) : null}
                </div>
              );
            })}
            <p className="text-[11px] text-slate-500 dark:text-zinc-400">
              Total prize pool: {formatMoney(total, prizeCurrency)}
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
