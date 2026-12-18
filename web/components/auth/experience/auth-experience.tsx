"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useAuth } from "@/context/auth-context";
import { getPostSignInPath } from "@/lib/auth-routing";
import { cn } from "@/lib/utils";
import { EASE_OUT, EASE_PREMIUM } from "./data";
import { LoginPanel } from "./login-panel";
import { EMPTY_PREVIEW, type ProfilePreview } from "./profile-preview-card";
import { ShowcasePanel, type WelcomeInfo } from "./showcase-panel";
import { EMPTY_DRAFT, STEP_COPY, SignupFlow, useUsernameStatus, type SignupDraft } from "./signup-flow";
import { ModeSwitch, StepBar } from "./ui";

export type AuthMode = "login" | "signup";

function useIsDesktop() {
  const [desktop, setDesktop] = React.useState(true);
  React.useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const update = () => setDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return desktop;
}

function Brand({ className }: { className?: string }) {
  return (
    <Link href="/" className={cn("inline-flex items-center gap-2.5", className)} aria-label="Taatom home">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon.png?v=2" alt="" className="h-8 w-8 rounded-xl object-contain" />
      <span className="font-display text-lg font-semibold tracking-tight text-slate-900 dark:text-white">Taatom</span>
    </Link>
  );
}

export function AuthExperience({
  initialMode,
  nextUrl,
  initialEmail,
}: {
  initialMode: AuthMode;
  nextUrl?: string;
  initialEmail?: string;
}) {
  const router = useRouter();
  const reduce = useReducedMotion();
  const { user, isLoading } = useAuth();
  const isDesktop = useIsDesktop();

  const [mode, setMode] = React.useState<AuthMode>(initialMode);
  const [step, setStep] = React.useState(0);
  const [direction, setDirection] = React.useState(1);
  const [draft, setDraft] = React.useState<SignupDraft>(EMPTY_DRAFT);
  const [preview, setPreviewState] = React.useState<ProfilePreview>(EMPTY_PREVIEW);
  const [resendIn, setResendIn] = React.useState(0);
  const [welcome, setWelcome] = React.useState(false);
  const signedInHere = React.useRef(false);

  const setPreview = React.useCallback((patch: Partial<ProfilePreview>) => {
    setPreviewState((p) => ({ ...p, ...patch }));
  }, []);

  const usernameStatus = useUsernameStatus(draft.username, draft.submittedUsername);
  React.useEffect(() => setPreview({ usernameStatus }), [usernameStatus, setPreview]);

  React.useEffect(() => {
    if (resendIn <= 0) return;
    const t = window.setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => window.clearTimeout(t);
  }, [resendIn]);

  // Already signed in when the page opened: go straight on.
  React.useEffect(() => {
    if (!isLoading && user && !signedInHere.current) {
      router.replace(getPostSignInPath(user, nextUrl));
    }
  }, [isLoading, user, nextUrl, router]);

  const locked = welcome || (mode === "signup" && step >= 2);

  const switchMode = React.useCallback(
    (m: AuthMode) => {
      if (locked || m === mode) return;
      setMode(m);
      const path = m === "login" ? "/auth/login" : "/auth/register";
      window.history.replaceState(window.history.state, "", path + window.location.search);
    },
    [locked, mode]
  );

  const goTo = React.useCallback(
    (n: number) => {
      setDirection(n > step ? 1 : -1);
      setStep(n);
    },
    [step]
  );

  const welcomeInfo: WelcomeInfo | null = welcome
    ? {
        firstName: (draft.fullName.trim().split(/\s+/)[0] || "traveller").replace(/^./, (c) => c.toUpperCase()),
        username: draft.submittedUsername ?? draft.username,
        joined: new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" }),
        onExplore: () => router.replace(getPostSignInPath(user ?? null)),
        onEditProfile: () => router.push("/settings/account"),
      }
    : null;

  const showcaseMode = welcome ? "welcome" : mode;

  if (isLoading || (user && !signedInHere.current)) {
    return (
      <div className="auth-atmosphere flex min-h-[calc(100vh-3.5rem)] items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#1C73B4] border-t-transparent" />
      </div>
    );
  }

  const formBody = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between">
        <Brand className={isDesktop ? undefined : "invisible"} />
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={mode === "signup" ? `s${step}` : "l"}
            className="text-xs font-medium text-slate-400"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.25 }}
          >
            {mode === "signup" ? `Step ${step + 1} of 3` : "Welcome back"}
          </motion.span>
        </AnimatePresence>
      </div>

      <div className="mx-auto mt-6 w-full max-w-[440px] flex-1">
        <AnimatePresence initial={false}>
          {!locked ? (
            <motion.div
              key="switch"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0, marginBottom: 0 }}
              transition={{ duration: 0.35, ease: EASE_OUT }}
              className="mb-5 overflow-hidden"
            >
              <ModeSwitch mode={mode} onChange={switchMode} />
            </motion.div>
          ) : null}
        </AnimatePresence>

        <AnimatePresence mode="wait" initial={false}>
          {mode === "login" ? (
            <motion.div
              key="login"
              initial={{ opacity: 0, y: 14, filter: "blur(8px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              exit={{ opacity: 0, y: -10, filter: "blur(8px)" }}
              transition={{ duration: 0.45, ease: EASE_OUT }}
            >
              <LoginPanel
                nextUrl={nextUrl}
                initialEmail={initialEmail}
                onSwitchToSignup={() => switchMode("signup")}
                onSignedIn={() => {
                  signedInHere.current = true;
                }}
              />
            </motion.div>
          ) : (
            <motion.div
              key="signup"
              initial={{ opacity: 0, y: 14, filter: "blur(8px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              exit={{ opacity: 0, y: -10, filter: "blur(8px)" }}
              transition={{ duration: 0.45, ease: EASE_OUT }}
              className="grid gap-4"
            >
              <StepBar step={step} />
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={step}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.3, ease: EASE_OUT }}
                >
                  <h1 className="font-display text-[1.75rem] font-semibold leading-tight tracking-tight text-slate-950 dark:text-white">
                    {STEP_COPY[step].title}
                  </h1>
                  <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">{STEP_COPY[step].subtitle}</p>
                </motion.div>
              </AnimatePresence>
              <SignupFlow
                step={step}
                direction={direction}
                goTo={goTo}
                draft={draft}
                setDraft={setDraft}
                preview={preview}
                setPreview={setPreview}
                usernameStatus={usernameStatus}
                resendIn={resendIn}
                setResendIn={setResendIn}
                beforeSignIn={() => {
                  signedInHere.current = true;
                }}
                onFinished={() => setWelcome(true)}
              />
              {step === 0 ? (
                <p className="text-center text-sm text-slate-500">
                  Already have an account?{" "}
                  <button type="button" onClick={() => switchMode("login")} className="font-semibold text-[#1C73B4] hover:underline">
                    Log in
                  </button>
                </p>
              ) : null}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );

  // ── Phones and small tablets: stacked, no side swap ──
  if (!isDesktop) {
    return (
      <div className="auth-atmosphere min-h-[calc(100vh-3.5rem)] px-3 py-4 sm:px-6 sm:py-8">
        <motion.div
          className="mx-auto w-full max-w-xl rounded-[26px] bg-white/90 p-2.5 shadow-premium ring-1 ring-slate-200/70 backdrop-blur-xl dark:bg-zinc-950/85 dark:ring-white/10"
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: EASE_OUT }}
        >
          <ShowcasePanel compact mode={showcaseMode} preview={preview} welcome={welcomeInfo} />
          <AnimatePresence initial={false}>
            {!welcome ? (
              <motion.div
                key="form"
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.45, ease: EASE_OUT }}
                className="overflow-hidden px-3 pb-5 pt-6 sm:px-6"
              >
                {formBody}
              </motion.div>
            ) : null}
          </AnimatePresence>
        </motion.div>
      </div>
    );
  }

  // ── Desktop: two halves that trade places ──
  const swap = { layout: { duration: reduce ? 0 : 0.95, ease: EASE_PREMIUM } };
  return (
    <div className="auth-atmosphere relative flex min-h-[calc(100vh-3.5rem)] items-center px-6 py-5">
      <div className="pointer-events-none absolute -left-32 top-10 h-96 w-96 rounded-full bg-sky-400/10 blur-3xl" />
      <div className="pointer-events-none absolute -right-24 bottom-0 h-96 w-96 rounded-full bg-emerald-400/10 blur-3xl" />

      <motion.div
        className="relative mx-auto w-full max-w-[1180px] rounded-[32px] bg-white/85 p-3 shadow-[0_40px_120px_-40px_rgba(8,47,84,0.35)] ring-1 ring-slate-200/70 backdrop-blur-xl dark:bg-zinc-950/80 dark:ring-white/10"
        initial={{ opacity: 0, y: 26, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.8, ease: EASE_OUT }}
      >
        <div className={cn("flex min-h-[660px] transition-[gap] duration-700", welcome ? "gap-0" : "gap-3", mode === "login" ? "flex-row" : "flex-row-reverse")}>
          <motion.div layout transition={swap} className="relative z-10 min-w-0 flex-1">
            <ShowcasePanel mode={showcaseMode} preview={preview} welcome={welcomeInfo} />
          </motion.div>
          <motion.div
            layout
            className="relative z-0 shrink-0 overflow-hidden"
            initial={false}
            animate={{ flexBasis: welcome ? "0%" : "50%", opacity: welcome ? 0 : 1 }}
            transition={{ ...swap, flexBasis: { duration: 0.9, ease: EASE_PREMIUM }, opacity: { duration: 0.4 } }}
            aria-hidden={welcome || undefined}
          >
            <div className="h-full min-w-[520px] px-10 py-6">{formBody}</div>
          </motion.div>
        </div>
      </motion.div>
    </div>
  );
}
