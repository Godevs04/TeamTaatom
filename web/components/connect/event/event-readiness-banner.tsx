"use client";

import * as React from "react";
import { motion } from "framer-motion";
import { AlertCircle, Info, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { EventReadinessIssue } from "@/lib/community-api";

const ACTION_LABEL: Record<string, string> = { start_competition: "Turn scoring on" };

type Props = {
  issues: EventReadinessIssue[] | null | undefined;
  busyCode?: string | null;
  onAction: (issue: EventReadinessIssue) => void;
  className?: string;
};

/** Host-only: setup gaps that would leave participants stuck (scoring off, nobody joined). */
export function EventReadinessBanner({ issues, busyCode, onAction, className }: Props) {
  if (!issues?.length) return null;
  return (
    <div className={cn("space-y-2.5", className)}>
      {issues.map((issue) => {
        const warn = issue.severity === "warn";
        const Icon = warn ? AlertCircle : Info;
        const label = issue.action ? ACTION_LABEL[issue.action] : null;
        return (
          <motion.div
            key={issue.code}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25 }}
            role="status"
            className={cn(
              "space-y-3 rounded-2xl border p-3.5",
              warn
                ? "border-amber-300/70 bg-amber-50 dark:border-amber-500/30 dark:bg-amber-500/10"
                : "border-slate-200 bg-slate-50 dark:border-white/10 dark:bg-white/[0.04]"
            )}
          >
            <div className="flex items-start gap-3">
              <Icon
                className={cn(
                  "mt-0.5 h-5 w-5 shrink-0",
                  warn ? "text-amber-600 dark:text-amber-400" : "text-slate-500 dark:text-zinc-500"
                )}
              />
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-slate-900 dark:text-zinc-100">{issue.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-zinc-400">{issue.message}</p>
              </div>
            </div>
            {label ? (
              <Button
                size="sm"
                disabled={busyCode === issue.code}
                className="rounded-full bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700"
                onClick={() => onAction(issue)}
              >
                {busyCode === issue.code ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
                {label}
              </Button>
            ) : null}
          </motion.div>
        );
      })}
    </div>
  );
}
