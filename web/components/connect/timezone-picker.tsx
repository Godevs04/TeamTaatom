"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { Search, Globe2, Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  buildTimeZoneOption,
  getDeviceTimeZone,
  normalizeTimeZone,
  searchTimeZoneOptions,
  type TimeZoneOption,
} from "@/lib/time-zones";

type Props = {
  value?: string | null;
  onChange: (timeZone: string) => void;
  className?: string;
};

export function TimeZonePicker({ value, onChange, className }: Props) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [mounted, setMounted] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const [panelStyle, setPanelStyle] = React.useState<React.CSSProperties>({});
  const selected = normalizeTimeZone(value || getDeviceTimeZone());
  const filtered = React.useMemo(
    () => searchTimeZoneOptions(query, new Date(), 80),
    [query]
  );
  const current = React.useMemo(() => buildTimeZoneOption(selected), [selected]);

  React.useEffect(() => setMounted(true), []);

  React.useEffect(() => {
    if (!open || !triggerRef.current) return;
    const place = () => {
      const rect = triggerRef.current!.getBoundingClientRect();
      const width = Math.max(rect.width, 300);
      const left = Math.min(rect.left, window.innerWidth - width - 12);
      const spaceBelow = window.innerHeight - rect.bottom;
      const openUp = spaceBelow < 320 && rect.top > spaceBelow;
      setPanelStyle({
        position: "fixed",
        left: Math.max(12, left),
        width,
        zIndex: 80,
        ...(openUp
          ? { bottom: window.innerHeight - rect.top + 8, maxHeight: Math.min(360, rect.top - 16) }
          : { top: rect.bottom + 8, maxHeight: Math.min(360, spaceBelow - 16) }),
      });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  const pick = (tz: string) => {
    onChange(tz);
    setOpen(false);
    setQuery("");
  };

  const panel =
    open && mounted
      ? createPortal(
          <>
            <div
              className="fixed inset-0 z-[70]"
              aria-hidden
              onClick={() => {
                setOpen(false);
                setQuery("");
              }}
            />
            <div
              style={panelStyle}
              className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_12px_40px_rgba(15,23,42,0.12)] dark:border-zinc-700 dark:bg-zinc-900"
            >
              <div className="border-b border-slate-100 p-3 dark:border-zinc-800">
                <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 dark:border-zinc-700 dark:bg-zinc-800/50">
                  <Search className="h-4 w-4 shrink-0 text-slate-400" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search city or country"
                    className="w-full bg-transparent text-sm outline-none placeholder:text-slate-400 dark:text-zinc-100"
                    autoFocus
                  />
                </div>
                <button
                  type="button"
                  className="mt-2 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-sky-700 hover:bg-sky-50 dark:text-sky-300 dark:hover:bg-sky-950/40"
                  onClick={() => pick(getDeviceTimeZone())}
                >
                  <Globe2 className="h-3.5 w-3.5" />
                  Current device · {getDeviceTimeZone()}
                </button>
              </div>
              <ul className="overflow-y-auto overscroll-contain py-1" style={{ maxHeight: 280 }}>
                {filtered.map((item: TimeZoneOption) => {
                  const active = item.id === selected;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => pick(item.id)}
                        className={cn(
                          "flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-sm transition",
                          active
                            ? "bg-sky-50/90 text-sky-900 dark:bg-sky-950/40 dark:text-sky-100"
                            : "hover:bg-slate-50 dark:hover:bg-zinc-800/60"
                        )}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{item.label}</span>
                          <span className="block truncate text-[11px] text-slate-500 dark:text-zinc-400">
                            {item.short} · {item.offset}
                          </span>
                        </span>
                        <span className="shrink-0 text-[11px] font-medium text-slate-400">
                          {item.offset.replace("UTC", "")}
                        </span>
                        {active ? <Check className="h-4 w-4 shrink-0 text-sky-600" /> : null}
                      </button>
                    </li>
                  );
                })}
                {filtered.length === 0 ? (
                  <li className="px-3 py-6 text-center text-sm text-slate-500">No matches</li>
                ) : null}
              </ul>
            </div>
          </>,
          document.body
        )
      : null;

  return (
    <div className={cn("block", className)}>
      <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
        Timezone
      </span>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "flex w-full items-center gap-3 rounded-xl border bg-white px-3 py-2.5 text-left transition dark:bg-zinc-900",
          open
            ? "border-sky-400 ring-2 ring-sky-100 dark:border-sky-500 dark:ring-sky-950/50"
            : "border-slate-200 hover:border-slate-300 dark:border-zinc-700 dark:hover:border-zinc-600"
        )}
      >
        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500/10 text-sky-700 dark:text-sky-300">
          <Globe2 className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-slate-900 dark:text-zinc-50">
            {current.label} · {current.short} · {current.offset}
          </span>
          <span className="block truncate text-[11px] text-slate-500 dark:text-zinc-400">
            {current.id}
          </span>
        </span>
        <ChevronDown
          className={cn("h-4 w-4 shrink-0 text-slate-400 transition", open && "rotate-180")}
        />
      </button>
      {panel}
    </div>
  );
}
