"use client";

import * as React from "react";
import { motion } from "framer-motion";
import { BarChart3, CheckCircle2, ChevronRight, Clock, Loader2, Trophy } from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../../lib/utils";
import { getFriendlyErrorMessage } from "../../../lib/auth-errors";
import { useConfirm } from "@/context/confirm-context";
import {
  closeLivePoll,
  getCurrentPoll,
  voteLivePoll,
  type LivePoll,
  type LivePollState,
} from "../../../lib/community-api";
import { LivePollComposer } from "./live-poll-composer";

const POLL_LIVE_MS = 4000;
const POLL_IDLE_MS = 10000;

function fmtClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** Applies a vote locally so the bars move the instant someone clicks. */
function withVote(poll: LivePoll, key: string): LivePoll {
  if (poll.myVote === key) return poll;
  const had = poll.myVote != null;
  const total = poll.totalVotes + (had ? 0 : 1);
  const options = poll.options.map((o) => {
    let votes = o.votes;
    if (o.key === poll.myVote) votes -= 1;
    if (o.key === key) votes += 1;
    return { ...o, votes, percent: total ? Math.round((votes / total) * 100) : 0 };
  });
  return { ...poll, options, totalVotes: total, myVote: key };
}

type Props = { eventId: string; eventTitle?: string; className?: string };

/** Live poll on the event screen: host asks one question, members vote, bars move live. */
export function LivePollCard({ eventId, eventTitle, className }: Props) {
  const confirm = useConfirm();
  const [state, setState] = React.useState<LivePollState | null>(null);
  const [composer, setComposer] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [now, setNow] = React.useState(() => Date.now());
  const skew = React.useRef(0);
  const mounted = React.useRef(true);
  const voting = React.useRef(false);

  const refresh = React.useCallback(async () => {
    if (voting.current) return;
    try {
      const next = await getCurrentPoll(eventId);
      if (!mounted.current) return;
      if (next.poll?.serverNow) skew.current = new Date(next.poll.serverNow).getTime() - Date.now();
      setState(next);
    } catch {
      /* keep the last good state */
    }
  }, [eventId]);

  React.useEffect(() => {
    mounted.current = true;
    setState(null);
    void refresh();
    return () => {
      mounted.current = false;
    };
  }, [eventId, refresh]);

  const liveNow = state?.poll?.status === "live";
  const everyMs = liveNow ? POLL_LIVE_MS : state?.eventLive ? POLL_IDLE_MS : 0;
  React.useEffect(() => {
    if (!everyMs) return undefined;
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, everyMs);
    return () => window.clearInterval(t);
  }, [everyMs, refresh]);

  const closesAtMs = state?.poll?.closesAt ? new Date(state.poll.closesAt).getTime() : null;
  React.useEffect(() => {
    if (!liveNow || closesAtMs == null) return undefined;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [liveNow, closesAtMs]);

  const vote = async (key: string) => {
    const poll = state?.poll;
    if (!poll || poll.status !== "live" || !state?.canVote || voting.current || poll.myVote === key) return;
    voting.current = true;
    const before = state;
    setState({ ...state, poll: withVote(poll, key) });
    try {
      const res = await voteLivePoll(eventId, poll._id, key);
      if (mounted.current) setState((s) => (s ? { ...s, poll: res.poll } : s));
    } catch (e) {
      if (mounted.current) setState(before);
      toast.error(getFriendlyErrorMessage(e));
    } finally {
      voting.current = false;
      void refresh();
    }
  };

  const endPoll = async () => {
    const poll = state?.poll;
    if (!poll) return;
    const ok = await confirm({
      title: "End this poll?",
      description: "Voting stops and the result is posted to the event chats.",
      confirmText: "End poll",
      cancelText: "Keep open",
      variant: "destructive",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await closeLivePoll(eventId, poll._id);
      setState((s) => (s ? { ...s, poll: res.poll } : s));
    } catch (e) {
      toast.error(getFriendlyErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const poll = state?.poll || null;
  const showResult = React.useMemo(() => {
    if (!poll || poll.status !== "closed") return false;
    if (state?.eventLive) return true;
    const closed = poll.closedAt ? new Date(poll.closedAt).getTime() : 0;
    return Date.now() - closed < 12 * 3600 * 1000;
  }, [poll, state?.eventLive]);

  if (!state) return null;

  const composerEl = (
    <LivePollComposer
      open={composer}
      eventId={eventId}
      eventTitle={eventTitle}
      onClose={() => setComposer(false)}
      onLaunched={(p) => setState((s) => (s ? { ...s, poll: p } : s))}
    />
  );

  if ((!poll || (poll.status === "closed" && !showResult)) && state.canHost && state.eventLive) {
    return (
      <>
        <button
          type="button"
          onClick={() => setComposer(true)}
          className={cn(
            "flex w-full items-center gap-3 rounded-2xl border border-emerald-300/50 bg-white p-3.5 text-left transition-colors hover:bg-emerald-50/60 dark:border-emerald-700/40 dark:bg-white/[0.04] dark:hover:bg-white/[0.07]",
            className
          )}
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
            <BarChart3 className="h-[18px] w-[18px]" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-extrabold text-slate-900 dark:text-zinc-100">Start a live poll</span>
            <span className="block text-xs text-slate-500 dark:text-zinc-400">Ask one question — votes update live.</span>
          </span>
          <ChevronRight className="h-[18px] w-[18px] text-slate-400" />
        </button>
        {composerEl}
      </>
    );
  }

  if (!poll || (poll.status === "closed" && !showResult)) return null;

  const closed = poll.status === "closed";
  const remaining = closesAtMs != null ? closesAtMs - (now + skew.current) : null;
  const canVoteNow = !closed && state.canVote;

  return (
    <>
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28 }}
        aria-label="Live poll"
        className={cn(
          "space-y-3.5 rounded-[22px] border border-emerald-300/50 bg-white p-4 shadow-[0_8px_30px_rgba(22,163,74,0.08)] dark:border-emerald-700/40 dark:bg-white/[0.04]",
          className
        )}
      >
        <div className="flex items-center">
          {closed ? (
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10.5px] font-extrabold tracking-[0.1em] text-slate-500 dark:bg-white/10 dark:text-zinc-400">
              FINAL RESULT
            </span>
          ) : (
            <span className="flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[10.5px] font-extrabold tracking-[0.1em] text-emerald-600 dark:text-emerald-400">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
              LIVE POLL
            </span>
          )}
          <span className="flex-1" />
          {!closed && remaining != null ? (
            <span
              className={cn(
                "flex items-center gap-1 text-[13px] font-bold tabular-nums",
                remaining < 15000 ? "text-red-500" : "text-slate-500 dark:text-zinc-400"
              )}
            >
              <Clock className="h-3.5 w-3.5" />
              {fmtClock(remaining)}
            </span>
          ) : null}
        </div>

        <h3 className="text-lg font-extrabold leading-snug tracking-tight text-slate-900 dark:text-zinc-50">
          {poll.question}
        </h3>

        <div className="space-y-2">
          {poll.options.map((o) => {
            const selected = poll.myVote === o.key;
            const winner = closed && poll.winnerKeys.includes(o.key);
            return (
              <button
                key={o.key}
                type="button"
                disabled={!canVoteNow || busy}
                onClick={() => void vote(o.key)}
                aria-pressed={selected}
                className={cn(
                  "relative flex min-h-[56px] w-full items-center gap-3 overflow-hidden rounded-2xl border-[1.5px] bg-slate-50 px-3 py-2.5 text-left transition-colors dark:bg-white/[0.05]",
                  selected || winner
                    ? winner
                      ? "border-amber-400"
                      : "border-emerald-500"
                    : "border-transparent",
                  canVoteNow && !busy ? "hover:bg-slate-100 dark:hover:bg-white/[0.08]" : "cursor-default"
                )}
              >
                <motion.span
                  aria-hidden
                  className={cn(
                    "absolute inset-y-0 left-0",
                    winner
                      ? "bg-amber-400/20"
                      : selected
                        ? "bg-emerald-500/25"
                        : "bg-slate-200/70 dark:bg-white/[0.09]"
                  )}
                  initial={false}
                  animate={{ width: `${o.percent}%` }}
                  transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                />
                <span className="relative flex w-full items-center gap-3">
                  {o.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={o.imageUrl} alt="" className="h-11 w-11 shrink-0 rounded-xl object-cover" />
                  ) : (
                    <span
                      className={cn(
                        "flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[10px] text-[13px] font-extrabold",
                        selected
                          ? "bg-emerald-500 text-[#042F2E]"
                          : "bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-zinc-200"
                      )}
                    >
                      {o.key}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold text-slate-900 dark:text-zinc-100">{o.text}</span>
                    {selected && !closed ? (
                      <span className="block text-[11px] font-bold text-emerald-600 dark:text-emerald-400">Your vote</span>
                    ) : null}
                  </span>
                  {winner ? <Trophy className="h-4 w-4 text-amber-500" /> : null}
                  {selected && !winner ? <CheckCircle2 className="h-[18px] w-[18px] text-emerald-500" /> : null}
                  <span className="min-w-[44px] text-right">
                    <span className="block text-base font-extrabold tabular-nums text-slate-900 dark:text-zinc-100">
                      {o.percent}%
                    </span>
                    <span className="block text-[11px] tabular-nums text-slate-400 dark:text-zinc-500">{o.votes}</span>
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-3">
          <p className="flex-1 text-xs text-slate-500 dark:text-zinc-400">
            {poll.totalVotes} {poll.totalVotes === 1 ? "vote" : "votes"}
            {closed
              ? poll.closeReason === "timer"
                ? " · time is up"
                : poll.closeReason === "event_ended"
                  ? " · event ended"
                  : " · poll ended"
              : canVoteNow
                ? poll.myVote
                  ? " · you can change your vote"
                  : " · click an option to vote"
                : state.canVote
                  ? ""
                  : " · join the community to vote"}
          </p>
          {state.canHost ? (
            closed ? (
              state.eventLive ? (
                <button
                  type="button"
                  onClick={() => setComposer(true)}
                  className="text-[13px] font-extrabold text-emerald-600 hover:underline dark:text-emerald-400"
                >
                  New poll
                </button>
              ) : null
            ) : (
              <button
                type="button"
                onClick={() => void endPoll()}
                disabled={busy}
                className="flex items-center gap-1 text-[13px] font-extrabold text-red-500 hover:underline"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                End poll
              </button>
            )
          ) : null}
        </div>
      </motion.section>
      {composerEl}
    </>
  );
}
