"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Eye, EyeOff, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { EASE_OUT } from "./data";

/** Label + input with an animated focus ring, optional leading/trailing adornments and an error line. */
export const Field = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement> & {
    label: string;
    error?: string;
    hint?: React.ReactNode;
    leading?: React.ReactNode;
    trailing?: React.ReactNode;
    state?: "ok" | "error" | null;
  }
>(function Field({ label, error, hint, leading, trailing, state, className, id, ...props }, ref) {
  const autoId = React.useId();
  const inputId = id ?? autoId;
  const showError = Boolean(error);
  return (
    <div className="grid gap-1.5">
      <label htmlFor={inputId} className="text-[13px] font-medium text-slate-600 dark:text-slate-300">
        {label}
      </label>
      <div
        className={cn(
          "group relative flex h-11 items-center rounded-xl border bg-slate-50/80 transition-[border-color,box-shadow,background-color] duration-300",
          "focus-within:bg-white focus-within:shadow-[0_0_0_4px_rgba(28,115,180,0.12)] dark:bg-white/[0.04] dark:focus-within:bg-white/[0.06]",
          showError || state === "error"
            ? "border-red-400/80 focus-within:border-red-400 focus-within:shadow-[0_0_0_4px_rgba(239,68,68,0.12)]"
            : state === "ok"
              ? "border-emerald-400/80 focus-within:border-emerald-500"
              : "border-slate-200/90 focus-within:border-[#1C73B4]/70 dark:border-white/10"
        )}
      >
        {leading ? <span className="pl-3.5 text-slate-400">{leading}</span> : null}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={showError || undefined}
          className={cn(
            "h-full w-full min-w-0 flex-1 bg-transparent px-3.5 text-[15px] text-slate-900 outline-none placeholder:text-slate-400 dark:text-white",
            leading ? "pl-1.5" : "",
            className
          )}
          {...props}
        />
        {trailing ? <span className="pr-2">{trailing}</span> : null}
      </div>
      <AnimatePresence initial={false}>
        {showError ? (
          <motion.p
            key="e"
            className="text-xs text-red-600 dark:text-red-400"
            initial={{ opacity: 0, height: 0, y: -4 }}
            animate={{ opacity: 1, height: "auto", y: 0 }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.25, ease: EASE_OUT }}
            role="alert"
          >
            {error}
          </motion.p>
        ) : hint ? (
          <motion.div key="h" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="text-xs text-slate-500">
            {hint}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
});

export function PasswordToggle({ shown, onToggle }: { shown: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10"
      aria-label={shown ? "Hide password" : "Show password"}
    >
      {shown ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
    </button>
  );
}

export function StatusIcon({ status }: { status: "idle" | "checking" | "ok" | "taken" }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      {status === "checking" ? (
        <motion.span key="c" className="flex h-9 w-9 items-center justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <Loader2 className="h-4 w-4 animate-spin text-slate-400" aria-hidden />
        </motion.span>
      ) : status === "ok" ? (
        <motion.span
          key="ok"
          className="flex h-9 w-9 items-center justify-center"
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          exit={{ scale: 0 }}
          transition={{ type: "spring", stiffness: 500, damping: 24 }}
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#50C878] text-white">
            <Check className="h-3 w-3" strokeWidth={3.5} aria-hidden />
          </span>
        </motion.span>
      ) : null}
    </AnimatePresence>
  );
}

export function PrimaryButton({
  children,
  loading,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean }) {
  return (
    <motion.button
      whileHover={props.disabled ? undefined : { y: -1 }}
      whileTap={props.disabled ? undefined : { scale: 0.985 }}
      transition={{ duration: 0.2 }}
      className={cn(
        "group relative flex h-11 w-full items-center justify-center gap-2 overflow-hidden rounded-xl text-[15px] font-semibold text-white",
        "bg-gradient-to-r from-[#1C73B4] to-[#2384c9] shadow-[0_12px_30px_-10px_rgba(28,115,180,0.7)]",
        "disabled:cursor-not-allowed disabled:opacity-55 disabled:shadow-none",
        className
      )}
      {...(props as React.ComponentProps<typeof motion.button>)}
    >
      <span
        aria-hidden
        className="absolute inset-y-0 -left-1/3 w-1/3 -skew-x-12 bg-white/20 transition-transform duration-[900ms] ease-out group-hover:translate-x-[420%] group-disabled:hidden"
      />
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
      <span className="relative">{children}</span>
    </motion.button>
  );
}

/** "Log in | Sign up" pill switch with a sliding thumb. */
export function ModeSwitch({
  mode,
  onChange,
  disabled,
}: {
  mode: "login" | "signup";
  onChange: (m: "login" | "signup") => void;
  disabled?: boolean;
}) {
  return (
    <div className="relative grid grid-cols-2 rounded-xl bg-slate-100 p-1 dark:bg-white/[0.06]" role="tablist" aria-label="Choose sign in or sign up">
      {(["login", "signup"] as const).map((m) => (
        <button
          key={m}
          type="button"
          role="tab"
          aria-selected={mode === m}
          disabled={disabled}
          onClick={() => onChange(m)}
          className={cn(
            "relative z-10 h-9 rounded-lg text-sm font-semibold transition-colors duration-300 disabled:cursor-not-allowed",
            mode === m ? "text-slate-900 dark:text-white" : "text-slate-500 hover:text-slate-700 dark:text-slate-400"
          )}
        >
          {mode === m ? (
            <motion.span
              layoutId="auth-mode-thumb"
              className="absolute inset-0 -z-10 rounded-lg bg-white shadow-sm ring-1 ring-slate-200/80 dark:bg-white/10 dark:ring-white/10"
              transition={{ type: "spring", stiffness: 380, damping: 32 }}
            />
          ) : null}
          {m === "login" ? "Log in" : "Sign up"}
        </button>
      ))}
    </div>
  );
}

export const SIGNUP_STEPS = ["Details", "Verify", "Photo"] as const;

export function StepBar({ step }: { step: number }) {
  return (
    <div className="grid grid-cols-3 gap-3" aria-label={`Step ${step + 1} of ${SIGNUP_STEPS.length}`}>
      {SIGNUP_STEPS.map((label, i) => {
        const done = i < step;
        const active = i === step;
        return (
          <div key={label} className="min-w-0">
            <div className="h-1 overflow-hidden rounded-full bg-slate-200/90 dark:bg-white/10">
              <motion.div
                className="h-full rounded-full bg-gradient-to-r from-[#1C73B4] to-[#50C878]"
                initial={false}
                animate={{ width: done ? "100%" : active ? "45%" : "0%" }}
                transition={{ duration: 0.7, ease: EASE_OUT }}
              />
            </div>
            <div className="mt-2 flex items-center gap-1.5 text-xs font-medium">
              <AnimatePresence initial={false}>
                {done ? (
                  <motion.span
                    className="flex h-4 w-4 items-center justify-center rounded-full bg-[#50C878] text-white"
                    initial={{ scale: 0, width: 0 }}
                    animate={{ scale: 1, width: 16 }}
                    exit={{ scale: 0, width: 0 }}
                    transition={{ type: "spring", stiffness: 500, damping: 26 }}
                  >
                    <Check className="h-2.5 w-2.5" strokeWidth={3.5} aria-hidden />
                  </motion.span>
                ) : null}
              </AnimatePresence>
              <span className={cn(active ? "text-slate-900 dark:text-white" : done ? "text-emerald-600 dark:text-emerald-400" : "text-slate-400")}>
                {label}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function Divider({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 text-[11px] font-medium uppercase tracking-[0.18em] text-slate-400">
      <span className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
      {children}
      <span className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
    </div>
  );
}

/** Renders children on document.body, so fixed overlays escape transformed/clipped ancestors. */
export function BodyPortal({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  return mounted ? createPortal(children, document.body) : null;
}
