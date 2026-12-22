"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { Expand, ImagePlus, Info, Loader2, Lock, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../../lib/utils";
import { getFriendlyErrorMessage } from "../../../lib/auth-errors";
import {
  listQuizQuestions,
  upsertQuizQuestions,
  uploadQuizImage,
  type QuizAvailability,
  type QuizQuestionInput,
} from "../../../lib/community-api";
import { QuizImageZoom } from "./quiz-image-zoom";

/** Shown to hosts next to the image upload. */
const QUIZ_IMAGE_TIP =
  "Tip: use a landscape image, 16:10 (for example 1600 × 1000). Participants then see the whole picture without zooming.";

const OPTION_KEYS = ["A", "B", "C", "D"] as const;

type Draft = {
  _id?: string;
  prompt: string;
  imageKey: string;
  imagePreview: string;
  options: string[];
  /** Host must tap a letter — null until explicitly chosen. */
  correctKey: string | null;
};

const emptyDraft = (): Draft => ({
  prompt: "",
  imageKey: "",
  imagePreview: "",
  options: ["", "", "", ""],
  correctKey: null,
});

type Props = {
  open: boolean;
  eventId: string | null;
  eventTitle?: string;
  onClose: () => void;
  /** Called after questions were saved successfully. */
  onSaved?: (count: number, availability?: QuizAvailability) => void;
};

const inputCls =
  "w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 outline-none focus:ring-2 focus:ring-emerald-400/40 disabled:opacity-60 dark:border-white/10 dark:bg-white/5 dark:text-white dark:placeholder:text-[#94A9A4]";

export function QuizQuestionEditor({ open, eventId, eventTitle, onClose, onSaved }: Props) {
  const [drafts, setDrafts] = React.useState<Draft[]>([emptyDraft()]);
  const [loading, setLoading] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [uploadingIdx, setUploadingIdx] = React.useState<number | null>(null);
  const [canEdit, setCanEdit] = React.useState(true);
  const [availability, setAvailability] = React.useState<QuizAvailability | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = React.useState(false);
  const [zoomSrc, setZoomSrc] = React.useState("");
  const fileRef = React.useRef<HTMLInputElement>(null);
  const pendingIdxRef = React.useRef<number | null>(null);
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  const load = React.useCallback(async () => {
    if (!eventId) return;
    setLoading(true);
    setError(null);
    setPreviewOpen(false);
    setZoomSrc("");
    try {
      const res = await listQuizQuestions(eventId);
      setCanEdit(res.canEdit !== false);
      setAvailability(res.availability || null);
      const mapped: Draft[] = (res.questions || []).map((q) => {
        const correctKey =
          q.correctKey && (OPTION_KEYS as readonly string[]).includes(q.correctKey)
            ? q.correctKey
            : null;
        return {
          _id: q._id,
          prompt: q.prompt || "",
          imageKey: q.imageKey || "",
          imagePreview: q.imageUrl || "",
          options: OPTION_KEYS.map((k) => q.options?.find((o) => o.key === k)?.text || ""),
          correctKey,
        };
      });
      setDrafts(mapped.length ? mapped : [emptyDraft()]);
    } catch (e) {
      setError(getFriendlyErrorMessage(e) || "Could not load questions");
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  React.useEffect(() => {
    if (open && eventId) void load();
    if (!open) {
      setPreviewOpen(false);
      setZoomSrc("");
    }
  }, [open, eventId, load]);

  if (!open || !mounted) return null;

  const patch = (idx: number, next: Partial<Draft>) =>
    setDrafts((prev) =>
      prev.map((d, i) => {
        if (i !== idx) return d;
        const merged = { ...d, ...next };
        if (next.options) {
          const marked = merged.correctKey;
          if (marked) {
            const oi = (OPTION_KEYS as readonly string[]).indexOf(marked);
            if (oi >= 0 && !String(next.options[oi] || "").trim()) {
              merged.correctKey = null;
            }
          }
        }
        return merged;
      })
    );

  const buildPayload = (): QuizQuestionInput[] | null => {
    const payload: QuizQuestionInput[] = [];
    for (let i = 0; i < drafts.length; i += 1) {
      const d = drafts[i];
      const options = OPTION_KEYS.map((key, oi) => ({ key, text: d.options[oi].trim() })).filter(
        (o) => o.text
      );
      if (!d.prompt.trim()) {
        setError(`Question ${i + 1}: add the question text.`);
        return null;
      }
      if (options.length < 2) {
        setError(`Question ${i + 1}: fill at least two options.`);
        return null;
      }
      if (!d.correctKey) {
        setError(`Question ${i + 1}: tap a letter (A–D) to mark the correct answer.`);
        return null;
      }
      if (!options.some((o) => o.key === d.correctKey)) {
        setError(`Question ${i + 1}: the correct answer must have text.`);
        return null;
      }
      payload.push({
        ...(d._id ? { _id: d._id } : {}),
        prompt: d.prompt.trim(),
        imageKey: d.imageKey.trim(),
        imageUrl: d.imageKey.trim(),
        options,
        correctKey: d.correctKey,
      });
    }
    return payload;
  };

  const openPreview = () => {
    setError(null);
    if (canEdit) {
      const payload = buildPayload();
      if (!payload) return;
    }
    setPreviewOpen(true);
  };

  const save = async () => {
    if (!eventId || saving) return;
    const payload = buildPayload();
    if (!payload) {
      setPreviewOpen(false);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await upsertQuizQuestions(eventId, payload);
      const count = res?.count ?? payload.length;
      toast.success(`${count} question${count === 1 ? "" : "s"} saved`);
      onSaved?.(count, res?.availability);
      onClose();
    } catch (e) {
      setError(getFriendlyErrorMessage(e) || "Could not save questions");
      setPreviewOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const pickImage = (idx: number) => {
    if (!canEdit || uploadingIdx !== null) return;
    pendingIdxRef.current = idx;
    fileRef.current?.click();
  };

  const onFile = async (file: File | undefined) => {
    const idx = pendingIdxRef.current;
    pendingIdxRef.current = null;
    if (!eventId || idx == null || !file) return;
    if (!file.type.startsWith("image/")) {
      setError(`Question ${idx + 1}: choose an image file.`);
      return;
    }
    setUploadingIdx(idx);
    setError(null);
    try {
      const up = await uploadQuizImage(eventId, file);
      if (!up?.storageKey) throw new Error("Upload did not return a storage key");
      patch(idx, {
        imageKey: up.storageKey,
        imagePreview: up.signedUrl || URL.createObjectURL(file),
      });
    } catch (e) {
      setError(getFriendlyErrorMessage(e) || "Could not upload image");
    } finally {
      setUploadingIdx(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4 dark:bg-black/70"
      role="dialog"
      aria-modal="true"
      aria-label={previewOpen ? "Quiz preview" : "Quiz questions"}
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#050B0A] dark:text-white sm:rounded-3xl">
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3 dark:border-white/10">
          <button
            type="button"
            onClick={previewOpen ? () => setPreviewOpen(false) : onClose}
            aria-label={previewOpen ? "Back to edit" : "Close"}
            className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-white/10"
          >
            <X className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-extrabold">{previewOpen ? "Quiz preview" : "Quiz questions"}</h3>
            {eventTitle ? (
              <p className="truncate text-xs text-slate-500 dark:text-[#94A9A4]">{eventTitle}</p>
            ) : null}
          </div>
          <span className="rounded-full bg-emerald-500 px-2.5 py-0.5 text-xs font-bold text-[#042F2E]">
            {drafts.length}
          </span>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => void onFile(e.target.files?.[0])}
        />

        <div className="flex-1 space-y-3.5 overflow-y-auto p-4">
          {loading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="h-6 w-6 animate-spin text-emerald-500" />
            </div>
          ) : (
            <>
              {!canEdit ? (
                <div className="flex items-center gap-2 rounded-xl border border-amber-400/40 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-200">
                  <Lock className="h-4 w-4 shrink-0" />
                  The quiz is live — questions can no longer be edited.
                </div>
              ) : null}
              {canEdit && availability && (availability.state === "on_hold" || availability.state === "preparing") ? (
                <div className="flex items-center gap-2 rounded-xl border border-amber-400/40 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-200">
                  <Info className="h-4 w-4 shrink-0" />
                  Participants are waiting. Add your questions and save, then release the quiz.
                </div>
              ) : null}
              {canEdit ? (
                <p className="text-xs leading-5 text-slate-500 dark:text-[#94A9A4]">
                  {previewOpen
                    ? "This is how participants will see the quiz. Tap an image to zoom, then save when it looks right."
                    : "Add an image to a question if you like (optional). Tap A–D to mark the correct answer, then preview the quiz before saving. You can edit until the quiz goes live."}
                </p>
              ) : null}
              {previewOpen
                ? drafts.map((d, idx) => (
                    <div
                      key={d._id || `preview-${idx}`}
                      className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-white/10 dark:bg-white/[0.04]"
                    >
                      <p className="text-sm font-extrabold">
                        Question {idx + 1} of {drafts.length}
                      </p>
                      {d.imagePreview ? (
                        <button
                          type="button"
                          onClick={() => setZoomSrc(d.imagePreview)}
                          className="relative block w-full overflow-hidden rounded-2xl bg-slate-200/70 dark:bg-black/30"
                          aria-label={`Zoom question ${idx + 1} image`}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={d.imagePreview}
                            alt=""
                            className="max-h-80 w-full object-contain"
                          />
                          <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-1 text-[11px] font-bold text-white">
                            <Expand className="h-3 w-3" /> Tap to zoom
                          </span>
                        </button>
                      ) : null}
                      <p className="text-lg font-extrabold leading-snug">{d.prompt.trim()}</p>
                      {OPTION_KEYS.map((key, oi) => {
                        const text = d.options[oi].trim();
                        if (!text) return null;
                        const correct = d.correctKey === key;
                        return (
                          <div
                            key={key}
                            className={cn(
                              "flex items-center gap-2 rounded-xl border px-3 py-2.5",
                              correct
                                ? "border-emerald-400 bg-emerald-50 dark:bg-emerald-400/10"
                                : "border-slate-200 dark:border-white/10"
                            )}
                          >
                            <span
                              className={cn(
                                "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-extrabold",
                                correct
                                  ? "bg-emerald-400 text-[#042F2E]"
                                  : "bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-white"
                              )}
                            >
                              {key}
                            </span>
                            <span className="min-w-0 flex-1 text-sm font-semibold">{text}</span>
                            {correct ? (
                              <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400" aria-hidden>
                                ✓
                              </span>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  ))
                : drafts.map((d, idx) => (
                    <div
                      key={d._id || idx}
                      className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-white/10 dark:bg-white/[0.04]"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-extrabold">Question {idx + 1}</span>
                        {canEdit ? (
                          <button
                            type="button"
                            aria-label={`Remove question ${idx + 1}`}
                            onClick={() =>
                              setDrafts((prev) =>
                                prev.length <= 1 ? [emptyDraft()] : prev.filter((_, i) => i !== idx)
                              )
                            }
                            className="rounded-lg p-1 text-red-500 hover:bg-slate-200/80 dark:text-red-400 dark:hover:bg-white/10"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        ) : null}
                      </div>
                      <textarea
                        value={d.prompt}
                        onChange={(e) => patch(idx, { prompt: e.target.value })}
                        disabled={!canEdit}
                        maxLength={2000}
                        rows={3}
                        placeholder="Type the question"
                        className={inputCls}
                      />
                      {d.imagePreview || d.imageKey ? (
                        <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-white/10">
                          {d.imagePreview ? (
                            <button
                              type="button"
                              onClick={() => setZoomSrc(d.imagePreview)}
                              className="block w-full"
                              aria-label={`Zoom question ${idx + 1} image`}
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={d.imagePreview}
                                alt=""
                                className="max-h-72 w-full bg-slate-100 object-contain dark:bg-black/30"
                              />
                            </button>
                          ) : (
                            <div className="flex h-40 items-center justify-center text-xs font-semibold text-slate-500 dark:text-[#94A9A4]">
                              Image saved
                            </div>
                          )}
                          <div className="flex items-center justify-between px-3 py-2 text-xs font-bold">
                            <button
                              type="button"
                              onClick={() => d.imagePreview && setZoomSrc(d.imagePreview)}
                              disabled={!d.imagePreview}
                              className="inline-flex items-center gap-1 text-slate-700 disabled:opacity-50 dark:text-white"
                            >
                              <Expand className="h-3.5 w-3.5" /> Zoom
                            </button>
                            {canEdit ? (
                              <button
                                type="button"
                                onClick={() => pickImage(idx)}
                                disabled={uploadingIdx !== null}
                                className="inline-flex items-center gap-1 text-emerald-600 disabled:opacity-60 dark:text-emerald-400"
                              >
                                {uploadingIdx === idx ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <ImagePlus className="h-3.5 w-3.5" />
                                )}
                                {uploadingIdx === idx ? "Uploading…" : "Replace"}
                              </button>
                            ) : null}
                            {canEdit ? (
                              <button
                                type="button"
                                onClick={() => patch(idx, { imageKey: "", imagePreview: "" })}
                                disabled={uploadingIdx !== null}
                                className="inline-flex items-center gap-1 text-red-500 disabled:opacity-60"
                              >
                                <Trash2 className="h-3.5 w-3.5" /> Remove
                              </button>
                            ) : null}
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={!canEdit || uploadingIdx !== null}
                          onClick={() => pickImage(idx)}
                          className="flex min-h-[112px] w-full flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-slate-300 bg-slate-50 text-sm font-bold text-slate-700 disabled:opacity-60 dark:border-white/15 dark:bg-white/5 dark:text-white"
                        >
                          {uploadingIdx === idx ? (
                            <Loader2 className="h-5 w-5 animate-spin text-emerald-500" />
                          ) : (
                            <ImagePlus className="h-5 w-5 text-emerald-500" />
                          )}
                          {uploadingIdx === idx ? "Uploading image…" : "Upload question image"}
                          <span className="text-[11px] font-semibold text-slate-500 dark:text-[#94A9A4]">
                            Optional
                          </span>
                          <span className="max-w-xs px-3 text-center text-[11px] font-medium text-slate-500 dark:text-[#94A9A4]">
                            {QUIZ_IMAGE_TIP}
                          </span>
                        </button>
                      )}
                      {OPTION_KEYS.map((key, oi) => {
                        const correct = d.correctKey === key;
                        return (
                          <div key={key} className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={!canEdit}
                              onClick={() => patch(idx, { correctKey: key })}
                              aria-label={`Mark option ${key} correct`}
                              aria-pressed={correct}
                              className={cn(
                                "flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-xs font-extrabold",
                                correct
                                  ? "border-emerald-400 bg-emerald-400 text-[#042F2E]"
                                  : "border-slate-300 text-slate-700 dark:border-white/20 dark:text-white"
                              )}
                            >
                              {key}
                            </button>
                            <input
                              value={d.options[oi]}
                              onChange={(e) =>
                                patch(idx, {
                                  options: d.options.map((o, i) => (i === oi ? e.target.value : o)),
                                })
                              }
                              disabled={!canEdit}
                              maxLength={500}
                              placeholder={`Option ${key}`}
                              className={inputCls}
                            />
                            {correct ? (
                              <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400" aria-hidden>
                                ✓
                              </span>
                            ) : null}
                          </div>
                        );
                      })}
                      <p className="text-[11px] text-slate-500 dark:text-[#94A9A4]">
                        {d.correctKey
                          ? `Correct answer: ${d.correctKey} — tap another letter to change.`
                          : "Tap a letter (A–D) to mark the correct answer."}
                      </p>
                    </div>
                  ))}
              {canEdit && !previewOpen ? (
                <button
                  type="button"
                  onClick={() => setDrafts((prev) => [...prev, emptyDraft()])}
                  className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-emerald-500/50 py-3 text-sm font-bold text-emerald-600 dark:border-emerald-400/50 dark:text-emerald-400"
                >
                  <Plus className="h-4 w-4" /> Add question
                </button>
              ) : null}
            </>
          )}
          {error ? <p className="text-sm font-semibold text-red-500 dark:text-red-400">{error}</p> : null}
        </div>

        {!loading ? (
          <div className="border-t border-slate-200 p-4 dark:border-white/10">
            {previewOpen ? (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewOpen(false)}
                  className="h-12 rounded-full border border-slate-200 px-4 text-sm font-extrabold dark:border-white/10"
                >
                  {canEdit ? "Back to edit" : "Close preview"}
                </button>
                {canEdit ? (
                  <button
                    type="button"
                    onClick={() => void save()}
                    disabled={saving || uploadingIdx !== null}
                    className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-[#50C878] text-sm font-extrabold text-[#042F2E] disabled:opacity-60"
                  >
                    {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Save questions
                  </button>
                ) : null}
              </div>
            ) : (
              <button
                type="button"
                onClick={openPreview}
                disabled={uploadingIdx !== null}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#50C878] text-sm font-extrabold text-[#042F2E] disabled:opacity-60"
              >
                Preview quiz
              </button>
            )}
          </div>
        ) : null}
      </div>
      <QuizImageZoom open={!!zoomSrc} src={zoomSrc} onClose={() => setZoomSrc("")} />
    </div>,
    document.body
  );
}
