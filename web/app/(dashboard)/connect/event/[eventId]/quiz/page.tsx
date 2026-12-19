"use client";

import * as React from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, ChevronLeft, Clock, Loader2, Trophy } from "lucide-react";
import { toast } from "sonner";
import {
  getCommunityEvent,
  startQuizAttempt,
  submitQuizAttempt,
  type CommunityEvent,
  type QuizAttemptSummary,
  type QuizQuestion,
} from "@/lib/community-api";
import { connectEventPath } from "@/lib/connect-routes";
import { getFriendlyErrorMessage } from "@/lib/auth-errors";
import { optimizeMediaUrl } from "@/lib/optimize-media-url";
import { cn } from "@/lib/utils";
import { useConfirm } from "@/context/confirm-context";
import { QuizBannerAds } from "@/components/connect/event/quiz-banner-ads";
import { QuizImageZoom } from "@/components/connect/event/quiz-image-zoom";
import { formatDurationMs } from "@/components/connect/event/event-ui";

/** Submit slightly before endsAt — the server rejects submissions after the window closes. */
const AUTO_SUBMIT_LEAD_MS = 2000;

function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (v: number) => String(v).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** Owns the 1s ticker so the quiz body never re-renders every second. */
const RemainingTimer = React.memo(function RemainingTimer({
  endsAtMs,
  onExpire,
  active,
}: {
  endsAtMs: number | null;
  onExpire: () => void;
  active: boolean;
}) {
  const [now, setNow] = React.useState(() => Date.now());
  const expiredRef = React.useRef(false);
  const onExpireRef = React.useRef(onExpire);
  onExpireRef.current = onExpire;

  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const remaining = endsAtMs != null ? endsAtMs - now : null;

  React.useEffect(() => {
    if (!active || remaining == null || expiredRef.current) return;
    if (remaining <= AUTO_SUBMIT_LEAD_MS) {
      expiredRef.current = true;
      onExpireRef.current();
    }
  }, [active, remaining]);

  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold tabular-nums text-white"
      role="timer"
    >
      <Clock className="h-3.5 w-3.5 text-[#50C878]" />
      {remaining == null ? "No time limit" : `${formatRemaining(remaining)} remaining`}
    </span>
  );
});

type Phase = "loading" | "error" | "running" | "submitting" | "done";

export default function ConnectEventQuizPage() {
  const params = useParams<{ eventId: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const confirm = useConfirm();
  const eventId = String(params?.eventId || "");
  const pageIdParam = String(search.get("pageId") || "");

  const [phase, setPhase] = React.useState<Phase>("loading");
  const [error, setError] = React.useState<string | null>(null);
  const [event, setEvent] = React.useState<CommunityEvent | null>(null);
  const [attempt, setAttempt] = React.useState<QuizAttemptSummary | null>(null);
  const [questions, setQuestions] = React.useState<QuizQuestion[]>([]);
  const [index, setIndex] = React.useState(0);
  const [answers, setAnswers] = React.useState<Record<string, string>>({});
  const [result, setResult] = React.useState<QuizAttemptSummary | null>(null);
  const [zoomSrc, setZoomSrc] = React.useState("");

  const submittingRef = React.useRef(false);
  const answersRef = React.useRef(answers);
  answersRef.current = answers;
  const questionsRef = React.useRef(questions);
  questionsRef.current = questions;

  const storageKey = attempt?._id ? `quiz-answers:${eventId}:${attempt._id}` : null;

  React.useEffect(() => {
    setZoomSrc("");
  }, [index]);

  const load = React.useCallback(async () => {
    if (!eventId) {
      setError("Event not found");
      setPhase("error");
      return;
    }
    setPhase("loading");
    setError(null);
    try {
      const [evRes, startRes] = await Promise.all([
        getCommunityEvent(eventId).catch(() => null),
        startQuizAttempt(eventId),
      ]);
      if (evRes?.event) setEvent(evRes.event);
      if (startRes.alreadyCompleted || startRes.attempt?.status === "completed") {
        setResult(startRes.attempt);
        setPhase("done");
        return;
      }
      const qs = startRes.questions || [];
      setAttempt(startRes.attempt);
      setQuestions(qs);
      // Restore locally saved answers if the tab was closed mid-quiz.
      if (startRes.attempt?._id) {
        try {
          const raw = window.localStorage.getItem(
            `quiz-answers:${eventId}:${startRes.attempt._id}`
          );
          if (raw) {
            const saved = JSON.parse(raw) as { answers?: Record<string, string>; index?: number };
            if (saved?.answers) setAnswers(saved.answers);
            if (typeof saved?.index === "number") {
              setIndex(Math.max(0, Math.min(qs.length - 1, saved.index)));
            }
          }
        } catch {
          /* ignore */
        }
      }
      setPhase("running");
    } catch (e) {
      setError(getFriendlyErrorMessage(e) || "Could not start the quiz");
      setPhase("error");
    }
  }, [eventId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  // Persist progress locally so a refresh doesn't lose answers.
  React.useEffect(() => {
    if (!storageKey || phase !== "running") return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify({ answers, index }));
    } catch {
      /* storage unavailable */
    }
  }, [answers, index, storageKey, phase]);

  // Warn before closing the tab while the quiz is running.
  React.useEffect(() => {
    if (phase !== "running") return undefined;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [phase]);

  const submit = React.useCallback(
    async (opts?: { auto?: boolean }) => {
      if (submittingRef.current) return;
      submittingRef.current = true;
      setPhase("submitting");
      try {
        const payload = questionsRef.current
          .map((q) => ({
            questionId: String(q._id || ""),
            selectedKey: answersRef.current[String(q._id || "")] || "",
          }))
          .filter((a) => a.questionId && a.selectedKey);
        const res = await submitQuizAttempt(eventId, payload);
        setResult(res.attempt);
        setPhase("done");
        if (storageKey) {
          try {
            window.localStorage.removeItem(storageKey);
          } catch {
            /* ignore */
          }
        }
        if (opts?.auto) toast.message("Time’s up — your answers were submitted automatically.");
      } catch (e) {
        submittingRef.current = false;
        setPhase("running");
        toast.error(getFriendlyErrorMessage(e) || "Could not submit — try again in a moment.");
      }
    },
    [eventId, storageKey]
  );

  const autoSubmit = React.useCallback(() => void submit({ auto: true }), [submit]);

  const pageId = pageIdParam || String(event?.connectPageId || event?.page?._id || "");

  const goToEvent = React.useCallback(
    () => router.replace(connectEventPath(eventId, { pageId: pageId || null })),
    [router, eventId, pageId]
  );

  const confirmExit = async () => {
    if (phase !== "running") {
      router.back();
      return;
    }
    const leave = await confirm({
      title: "Leave the quiz?",
      description:
        "Your timer keeps running while you’re away. Your answers are saved on this device — you can come back before the event ends.",
      confirmText: "Leave",
      cancelText: "Keep going",
      variant: "warning",
    });
    if (leave) router.back();
  };

  const endsAtMs = React.useMemo(() => {
    const ms = event?.endsAt ? new Date(event.endsAt).getTime() : NaN;
    return Number.isFinite(ms) ? ms : null;
  }, [event?.endsAt]);

  const total = questions.length;
  const current = questions[index];
  const selected = current ? answers[String(current._id || "")] : undefined;
  const isLast = index >= total - 1;

  const onNext = async () => {
    if (!current || !selected) return;
    if (isLast) {
      const ok = await confirm({
        title: "Finish quiz?",
        description: "You can’t change your answers after submitting.",
        confirmText: "Submit",
        cancelText: "Review",
        variant: "warning",
      });
      if (ok) void submit();
      return;
    }
    setIndex((i) => Math.min(total - 1, i + 1));
  };

  const header = (
    <div className="flex items-center gap-3 px-4 pb-3 pt-4">
      <button
        type="button"
        onClick={() => void confirmExit()}
        aria-label="Back"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-white"
      >
        <ChevronLeft className="h-5 w-5" />
      </button>
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-base font-extrabold text-white">{event?.title || "Quiz"}</h1>
        {event?.page?.name ? (
          <p className="truncate text-xs text-[#94A9A4]">{event.page.name}</p>
        ) : null}
      </div>
    </div>
  );

  const shell = (children: React.ReactNode) => (
    <div className="mx-auto flex min-h-[calc(100vh-6rem)] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-emerald-500/20 bg-white text-slate-900 shadow-sm dark:border-white/10 dark:bg-zinc-950 dark:text-zinc-100">
      {header}
      {children}
    </div>
  );

  if (phase === "loading") {
    return shell(
      <div className="flex flex-1 flex-col items-center justify-center gap-3 py-20 text-sm text-[#94A9A4]">
        <Loader2 className="h-6 w-6 animate-spin text-[#50C878]" />
        Getting your questions ready…
      </div>
    );
  }

  if (phase === "error") {
    return shell(
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-white/5 p-6 text-center">
          <AlertCircle className="mx-auto h-9 w-9 text-amber-400" />
          <h2 className="mt-3 text-lg font-extrabold text-white">Can’t open the quiz</h2>
          <p className="mt-2 text-sm text-[#94A9A4]">{error}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="mt-5 h-11 w-full rounded-full bg-white text-sm font-extrabold text-[#042F2E]"
          >
            Try again
          </button>
          <button
            type="button"
            onClick={() => router.back()}
            className="mt-3 text-sm font-bold text-[#50C878]"
          >
            Go back
          </button>
        </div>
      </div>
    );
  }

  if (phase === "done") {
    const correct = Number(result?.correctCount) || 0;
    const totalQ = Number(result?.totalQuestions) || total;
    return shell(
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-white/5 p-6 text-center">
          <Trophy className="mx-auto h-11 w-11 text-[#F5C84B]" />
          <h2 className="mt-3 text-xl font-extrabold text-white">Quiz completed</h2>
          <p className="mt-2 text-5xl font-black text-white">
            {correct}
            <span className="text-2xl font-bold text-[#94A9A4]"> / {totalQ}</span>
          </p>
          <p className="mt-3 text-sm text-[#94A9A4]">
            Time taken: {result?.durationMs != null ? formatDurationMs(result.durationMs) : "—"}
          </p>
          <p className="mt-1 text-xs text-[#94A9A4]">Ranked by correct answers, then fastest finish.</p>
          <button
            type="button"
            onClick={goToEvent}
            className="mt-5 h-11 w-full rounded-full bg-white text-sm font-extrabold text-[#042F2E]"
          >
            View leaderboard
          </button>
        </div>
      </div>
    );
  }

  const imageUri =
    current?.imageUrl && /^https?:\/\//i.test(current.imageUrl)
      ? optimizeMediaUrl(current.imageUrl, { width: 900, quality: 80 })
      : "";
  const progress = total ? ((index + (selected ? 1 : 0)) / total) * 100 : 0;

  return shell(
    <>
      <QuizImageZoom open={!!zoomSrc} src={zoomSrc} onClose={() => setZoomSrc("")} />
      <div className="space-y-2.5 px-4 pb-3">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-extrabold text-white">
            Quiz – Question {Math.min(index + 1, Math.max(total, 1))} of {total}
          </span>
          <RemainingTimer endsAtMs={endsAtMs} onExpire={autoSubmit} active={phase === "running"} />
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-[#50C878] transition-all"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-4 pb-4">
        {current ? (
          <>
            {imageUri ? (
              <button
                type="button"
                onClick={() => setZoomSrc(current.imageUrl || imageUri)}
                className="relative block w-full overflow-hidden rounded-2xl bg-black/30"
                aria-label="Zoom question image"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imageUri}
                  alt=""
                  className="max-h-64 w-full object-contain"
                />
                <span className="absolute bottom-2 right-2 rounded-full bg-black/60 px-2 py-1 text-[11px] font-bold text-white">
                  Tap to zoom
                </span>
              </button>
            ) : null}
            <p className="text-lg font-bold leading-snug text-white">{current.prompt}</p>
            <div className="space-y-2.5" role="radiogroup" aria-label="Answer options">
              {(current.options || []).map((opt) => {
                const on = selected === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    disabled={phase === "submitting"}
                    onClick={() =>
                      setAnswers((prev) => ({ ...prev, [String(current._id || "")]: opt.key }))
                    }
                    className={cn(
                      "flex w-full items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition-colors",
                      on
                        ? "border-[#50C878] bg-[#50C878]/15"
                        : "border-white/10 bg-white/5 hover:bg-white/10"
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-extrabold",
                        on ? "bg-[#50C878] text-[#042F2E]" : "bg-white/10 text-white"
                      )}
                    >
                      {opt.key}
                    </span>
                    <span className="min-w-0 flex-1 text-sm font-semibold text-white">{opt.text}</span>
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <p className="py-10 text-center text-sm text-[#94A9A4]">
            This quiz has no questions yet.
          </p>
        )}
      </div>

      <div className="space-y-3 border-t border-white/10 px-4 pb-4 pt-3">
        <button
          type="button"
          onClick={() => void onNext()}
          disabled={!selected || phase === "submitting"}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-white text-sm font-extrabold text-[#042F2E] disabled:opacity-50"
        >
          {phase === "submitting" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {isLast ? "Finish Quiz" : "Next"}
        </button>
        {/* Isolated + memoised: rotating banners never re-render the quiz above. */}
        <QuizBannerAds />
      </div>
    </>
  );
}
