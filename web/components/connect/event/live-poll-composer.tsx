"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { ImagePlus, Loader2, Plus, Radio, Trash2, X } from "lucide-react";
import { cn } from "../../../lib/utils";
import { getFriendlyErrorMessage } from "../../../lib/auth-errors";
import { createLivePoll, uploadPollImage, type LivePoll } from "../../../lib/community-api";

const KEYS = ["A", "B", "C", "D"] as const;
const QUESTION_MAX = 140;
const OPTION_MAX = 60;
const TIMERS: { label: string; value: number | null }[] = [
  { label: "No limit", value: null },
  { label: "1 min", value: 60 },
  { label: "3 min", value: 180 },
  { label: "5 min", value: 300 },
  { label: "10 min", value: 600 },
];

type Row = { text: string; imageKey: string; preview: string };
const blank = (): Row => ({ text: "", imageKey: "", preview: "" });

type Props = {
  open: boolean;
  eventId: string;
  eventTitle?: string;
  onClose: () => void;
  onLaunched: (poll: LivePoll) => void;
};

export function LivePollComposer({ open, eventId, eventTitle, onClose, onLaunched }: Props) {
  const [question, setQuestion] = React.useState("");
  const [rows, setRows] = React.useState<Row[]>([blank(), blank()]);
  const [duration, setDuration] = React.useState<number | null>(null);
  const [uploading, setUploading] = React.useState<number | null>(null);
  const [launching, setLaunching] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const pendingRef = React.useRef<number | null>(null);

  const filled = rows.filter((r) => r.text.trim());
  const valid = question.trim().length > 0 && filled.length >= 2 && uploading === null;
  const patch = (i: number, p: Partial<Row>) =>
    setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, ...p } : r)));

  const onFile = async (file: File | undefined) => {
    const i = pendingRef.current;
    pendingRef.current = null;
    if (i == null || !file) return;
    if (!file.type.startsWith("image/")) {
      setError("Choose an image file.");
      return;
    }
    setUploading(i);
    setError(null);
    try {
      const up = await uploadPollImage(eventId, file);
      if (!up?.storageKey) throw new Error("Upload did not return a storage key");
      patch(i, { imageKey: up.storageKey, preview: up.signedUrl || URL.createObjectURL(file) });
    } catch (e) {
      setError(getFriendlyErrorMessage(e) || "Could not upload the image");
    } finally {
      setUploading(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const launch = async () => {
    if (!valid || launching) return;
    setLaunching(true);
    setError(null);
    try {
      const res = await createLivePoll(eventId, {
        question: question.trim(),
        options: filled.map((r) => ({ text: r.text.trim(), imageKey: r.imageKey || undefined })),
        durationSec: duration,
      });
      onLaunched(res.poll);
      setQuestion("");
      setRows([blank(), blank()]);
      setDuration(null);
      onClose();
    } catch (e) {
      setError(getFriendlyErrorMessage(e) || "Could not start the poll");
    } finally {
      setLaunching(false);
    }
  };

  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4 dark:bg-black/70"
      role="dialog"
      aria-modal="true"
      aria-label="Start a live poll"
    >
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#050B0A] dark:text-white sm:rounded-3xl">
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3 dark:border-white/10">
          <button
            type="button"
            onClick={() => !launching && onClose()}
            aria-label="Close"
            className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-white/10"
          >
            <X className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-extrabold">Start a live poll</h3>
            {eventTitle ? <p className="truncate text-xs text-slate-500 dark:text-[#94A9A4]">{eventTitle}</p> : null}
          </div>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => void onFile(e.target.files?.[0])}
        />

        <div className="flex-1 space-y-5 overflow-y-auto p-4">
          <div className="space-y-1.5">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-slate-500 dark:text-zinc-500">Question</p>
            <textarea
              value={question}
              onChange={(e) => setQuestion(e.target.value.slice(0, QUESTION_MAX))}
              placeholder="Which logo do you like more?"
              rows={2}
              className="w-full resize-none rounded-2xl bg-slate-100 px-3.5 py-3 text-base font-semibold outline-none placeholder:text-slate-500 focus:ring-2 focus:ring-emerald-500/50 dark:bg-white/[0.06]"
            />
            <p className="text-right text-[11px] text-slate-500 dark:text-zinc-500">
              {question.length}/{QUESTION_MAX}
            </p>
          </div>

          <div className="space-y-2.5">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-slate-500 dark:text-zinc-500">Options</p>
            {rows.map((r, i) => (
              <div key={i} className="flex items-center gap-3 rounded-2xl bg-slate-100 p-2.5 dark:bg-white/[0.06]">
                <button
                  type="button"
                  onClick={() => {
                    if (uploading !== null) return;
                    pendingRef.current = i;
                    fileRef.current?.click();
                  }}
                  aria-label={`Add image to option ${KEYS[i]}`}
                  className="relative flex h-[52px] w-[52px] shrink-0 items-center justify-center overflow-hidden rounded-xl border border-dashed border-emerald-500/40 text-slate-500"
                >
                  {uploading === i ? (
                    <Loader2 className="h-5 w-5 animate-spin text-emerald-500" />
                  ) : r.preview ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={r.preview} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <ImagePlus className="h-5 w-5" />
                  )}
                </button>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-extrabold text-emerald-600 dark:text-emerald-400">{KEYS[i]}</p>
                  <input
                    value={r.text}
                    onChange={(e) => patch(i, { text: e.target.value.slice(0, OPTION_MAX) })}
                    placeholder={i === 0 ? "Logo A" : i === 1 ? "Logo B" : `Option ${KEYS[i]}`}
                    className="w-full bg-transparent text-[15px] font-semibold outline-none placeholder:text-slate-500"
                  />
                </div>
                {r.preview ? (
                  <button
                    type="button"
                    onClick={() => patch(i, { imageKey: "", preview: "" })}
                    aria-label="Remove image"
                    className="text-slate-500 hover:text-slate-600"
                  >
                    <X className="h-4 w-4" />
                  </button>
                ) : null}
                {rows.length > 2 ? (
                  <button
                    type="button"
                    onClick={() => setRows((rs) => rs.filter((_, idx) => idx !== i))}
                    aria-label={`Remove option ${KEYS[i]}`}
                    className="text-slate-500 hover:text-red-500"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                ) : null}
              </div>
            ))}
            {rows.length < KEYS.length ? (
              <button
                type="button"
                onClick={() => setRows((rs) => [...rs, blank()])}
                className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-emerald-500/40 py-3 text-sm font-bold text-emerald-600 hover:bg-emerald-500/5 dark:text-emerald-400"
              >
                <Plus className="h-4 w-4" />
                Add option
              </button>
            ) : null}
            <p className="text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
              Images are optional — square pictures look best and show as small thumbnails.
            </p>
          </div>

          <div className="space-y-2.5">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-slate-500 dark:text-zinc-500">Open for</p>
            <div className="flex flex-wrap gap-2">
              {TIMERS.map((t) => (
                <button
                  key={t.label}
                  type="button"
                  aria-pressed={duration === t.value}
                  onClick={() => setDuration(t.value)}
                  className={cn(
                    "rounded-full px-3.5 py-2 text-[13px] font-bold transition-colors",
                    duration === t.value
                      ? "bg-emerald-500 text-[#042F2E]"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-white/[0.06] dark:text-zinc-200 dark:hover:bg-white/10"
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <p className="text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
              Everyone in the event chats is notified. You can end the poll any time.
            </p>
          </div>

          {error ? <p className="text-sm font-semibold text-red-500">{error}</p> : null}
        </div>

        <div className="border-t border-slate-200 p-4 dark:border-white/10">
          <button
            type="button"
            disabled={!valid || launching}
            onClick={() => void launch()}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-400 to-emerald-500 text-[15px] font-extrabold text-[#042F2E] disabled:opacity-45"
          >
            {launching ? <Loader2 className="h-5 w-5 animate-spin" /> : <Radio className="h-[18px] w-[18px]" />}
            Launch poll
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
