"use client";

import * as React from "react";
import { motion } from "framer-motion";
import { Hourglass, Loader2, PauseCircle, PlayCircle, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { QuizAvailability, QuizHostAction } from "@/lib/community-api";

export type QuizStatusInfo = {
  availability: QuizAvailability;
  isHost: boolean;
  hostAction: QuizHostAction;
};

type Copy = {
  icon: React.ComponentType<{ className?: string }>;
  tone: "warn" | "ready" | "info";
  title: string;
  body: string;
  primary?: { label: string; action: "add" | "release" };
  secondary?: { label: string; action: "add" };
};

/** Words for the host and the participant, per quiz state. Mirrors the app. */
export function describeQuizStatus(status: QuizStatusInfo | null | undefined): Copy | null {
  if (!status) return null;
  const { availability: a, isHost } = status;
  if (a.state === "live") return null;

  if (isHost) {
    if (a.state === "scheduled") {
      if (a.hasQuestions) return null;
      return {
        icon: AlertCircle,
        tone: "warn",
        title: "Your quiz has no questions yet",
        body: "Add the questions before the start time so participants can begin right away. If the quiz starts empty it goes on hold after 10 minutes.",
        primary: { label: "Add questions", action: "add" },
      };
    }
    if (a.state === "preparing") {
      return {
        icon: Hourglass,
        tone: "warn",
        title: "Quiz started — questions missing",
        body: "Participants are waiting. Add your questions within a few minutes, or the quiz goes on hold.",
        primary: { label: "Add questions", action: "add" },
      };
    }
    if (a.readyToRelease) {
      return {
        icon: PlayCircle,
        tone: "ready",
        title: "Questions ready — release the quiz",
        body: "Participants are waiting. Releasing opens the quiz for everyone, and the end time moves out by the delay so nobody loses time.",
        primary: { label: "Release quiz", action: "release" },
        secondary: { label: "Edit questions", action: "add" },
      };
    }
    return {
      icon: PauseCircle,
      tone: "warn",
      title: "Quiz on hold — add the questions",
      body: "Participants are waiting. Add the questions, save, then release the quiz. The end time moves out by the delay so nobody loses time.",
      primary: { label: "Add questions", action: "add" },
    };
  }

  if (a.state === "preparing") {
    return { icon: Hourglass, tone: "info", title: "Quiz starting soon", body: a.message };
  }
  if (a.state === "on_hold") {
    return { icon: PauseCircle, tone: "info", title: "Quiz on hold", body: a.message };
  }
  return null;
}

type Props = {
  status: QuizStatusInfo | null | undefined;
  onAddQuestions: () => void;
  onRelease: () => void;
  releasing?: boolean;
  className?: string;
};

export function QuizStatusBanner({ status, onAddQuestions, onRelease, releasing, className }: Props) {
  const copy = describeQuizStatus(status);
  if (!copy) return null;
  const warn = copy.tone === "warn";
  const Icon = copy.icon;
  const run = (action: "add" | "release") => (action === "release" ? onRelease() : onAddQuestions());

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      role="status"
      className={cn(
        "space-y-3 rounded-2xl border p-3.5",
        warn
          ? "border-amber-300/70 bg-amber-50 dark:border-amber-500/30 dark:bg-amber-500/10"
          : "border-emerald-300/60 bg-emerald-50 dark:border-emerald-700/50 dark:bg-emerald-950/30",
        className
      )}
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
            warn
              ? "bg-amber-400/20 text-amber-600 dark:text-amber-400"
              : "bg-emerald-500/20 text-emerald-600 dark:text-emerald-400"
          )}
        >
          <motion.span
            animate={{ scale: [1, 1.12, 1] }}
            transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
            className="flex"
          >
            <Icon className="h-5 w-5" />
          </motion.span>
        </span>
        <div className="min-w-0">
          <p className="text-sm font-extrabold text-slate-900 dark:text-zinc-100">{copy.title}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-zinc-400">{copy.body}</p>
        </div>
      </div>
      {copy.primary || copy.secondary ? (
        <div className="flex flex-wrap gap-2">
          {copy.primary ? (
            <Button
              size="sm"
              disabled={releasing}
              className="rounded-full bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700"
              onClick={() => run(copy.primary!.action)}
            >
              {releasing && copy.primary.action === "release" ? (
                <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
              ) : null}
              {copy.primary.label}
            </Button>
          ) : null}
          {copy.secondary ? (
            <Button
              size="sm"
              variant="outline"
              className="rounded-full text-xs font-bold"
              onClick={() => run(copy.secondary!.action)}
            >
              {copy.secondary.label}
            </Button>
          ) : null}
        </div>
      ) : null}
    </motion.div>
  );
}
