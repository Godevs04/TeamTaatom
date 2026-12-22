"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

type Parsed = {
  title: string;
  subject: string;
  rows: { label: string; value: string }[];
  notes: string[];
  footer: string;
};

const ROW_RE = /^([A-Za-z][A-Za-z ]{0,22}): (.+)$/;

/** Event/quiz announcements are "Title · Subject" + "Label: value" rows + "— name". Mirrors the app. */
export function parseSystemMessage(text: string): Parsed | null {
  const lines = String(text || "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2 || !lines[0].includes(" · ")) return null;
  const [title, ...rest] = lines[0].split(" · ");
  const out: Parsed = { title: title.trim(), subject: rest.join(" · ").trim(), rows: [], notes: [], footer: "" };
  for (const line of lines.slice(1)) {
    if (line.startsWith("— ")) out.footer = line.slice(2);
    else {
      const m = ROW_RE.exec(line);
      if (m) out.rows.push({ label: m[1], value: m[2] });
      else out.notes.push(line);
    }
  }
  return out;
}

function toneClass(title: string): string {
  if (/cancel/i.test(title)) return "bg-red-500";
  if (/poll/i.test(title)) return "bg-emerald-500";
  if (/live|hold/i.test(title)) return "bg-amber-500";
  return "bg-emerald-500";
}

export function SystemMessageCard({ text }: { text: string }) {
  const parsed = parseSystemMessage(text);
  if (!parsed) {
    return (
      <div className="flex justify-center px-6 py-1">
        <p className="whitespace-pre-line px-3 py-1 text-center text-xs text-slate-500 dark:text-zinc-400">{text}</p>
      </div>
    );
  }
  return (
    <div className="flex justify-center px-5 py-2">
      <div className="w-full max-w-[420px] space-y-2 rounded-2xl border border-slate-200 bg-slate-50/60 px-3.5 py-3 dark:border-white/10 dark:bg-white/[0.03]">
        <div className="flex items-center gap-2">
          <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", toneClass(parsed.title))} />
          <p className="text-[13px] font-bold text-slate-900 dark:text-zinc-100">
            {parsed.title}
            {parsed.subject ? (
              <span className="ml-2 font-medium text-slate-500 dark:text-zinc-500">{parsed.subject}</span>
            ) : null}
          </p>
        </div>
        {parsed.rows.map((row, i) => {
          const parts = row.value.split(" → ");
          return (
            <div key={`${row.label}-${i}`} className="flex gap-2.5 text-xs leading-[18px]">
              <span className="w-24 shrink-0 text-slate-500 dark:text-zinc-500">{row.label}</span>
              <span className="min-w-0 flex-1 text-slate-800 dark:text-zinc-200">
                {parts.length === 2 ? (
                  <>
                    <span className="text-slate-500 line-through dark:text-zinc-500">{parts[0]}</span>
                    <span className="mx-1.5 text-slate-500 dark:text-zinc-500">→</span>
                    <span className="font-bold">{parts[1]}</span>
                  </>
                ) : (
                  row.value
                )}
              </span>
            </div>
          );
        })}
        {parsed.notes.map((n, i) => (
          <p key={`n-${i}`} className="text-xs leading-[17px] text-slate-500 dark:text-zinc-400">
            {n}
          </p>
        ))}
        {parsed.footer ? (
          <p className="pt-0.5 text-[11px] text-slate-500 dark:text-zinc-500">Updated by {parsed.footer}</p>
        ) : null}
      </div>
    </div>
  );
}
