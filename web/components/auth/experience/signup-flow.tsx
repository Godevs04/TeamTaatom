"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AnimatePresence, motion } from "framer-motion";
import { toast } from "sonner";
import posthog from "posthog-js";
import { AtSign, Camera, Check, Lock, Mail, MailCheck, User2 } from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { api } from "@/lib/axios";
import { authResendOtp, authSignUp, authVerifyOtp, checkUsernameAvailability } from "@/lib/api";
import { getFriendlyAuthErrorMessage } from "@/lib/auth-errors";
import { cn } from "@/lib/utils";
import { OtpInput } from "@/components/auth/otp-input";
import { GoogleSignInButton } from "@/components/auth/google-sign-in-button";
import { TermsPopup } from "@/components/auth/terms-popup";
import type { User } from "@/types/user";
import { AvatarCropDialog } from "./avatar-crop-dialog";
import { EASE_OUT, PRESET_AVATARS, presetAvatarDataUrl, presetAvatarToFile } from "./data";
import type { ProfilePreview, UsernameStatus } from "./profile-preview-card";
import { BodyPortal, Field, PasswordToggle, PrimaryButton, StatusIcon } from "./ui";

export type SignupDraft = {
  fullName: string;
  username: string;
  email: string;
  password: string;
  termsAccepted: boolean;
  /** Email/username the pending (unverified) account was created with. */
  submittedEmail: string | null;
  submittedUsername: string | null;
};

export const EMPTY_DRAFT: SignupDraft = {
  fullName: "",
  username: "",
  email: "",
  password: "",
  termsAccepted: false,
  submittedEmail: null,
  submittedUsername: null,
};

type SetPreview = (patch: Partial<ProfilePreview>) => void;

const stepMotion = {
  initial: (dir: number) => ({ opacity: 0, x: dir * 28, filter: "blur(6px)" }),
  animate: { opacity: 1, x: 0, filter: "blur(0px)" },
  exit: (dir: number) => ({ opacity: 0, x: dir * -28, filter: "blur(6px)" }),
};

/* ───────────────────────────── Step 1 · Details ───────────────────────────── */

const PASSWORD_RULES = [
  { id: "len", label: "6+ characters", test: (v: string) => v.length >= 6 },
  { id: "case", label: "Aa", test: (v: string) => /[A-Z]/.test(v) && /[a-z]/.test(v) },
  { id: "num", label: "Number", test: (v: string) => /[0-9]/.test(v) },
  { id: "sym", label: "Symbol", test: (v: string) => /[^A-Za-z0-9]/.test(v) },
];

const detailsSchema = z.object({
  fullName: z.string().trim().min(2, "Name must be at least 2 characters").max(50, "Name must be under 50 characters"),
  username: z
    .string()
    .trim()
    .min(3, "At least 3 characters")
    .max(20, "Under 20 characters")
    .regex(/^[a-z0-9_.]+$/, "Lowercase letters, numbers, dots and underscores only"),
  email: z.string().trim().email("Enter a valid email address"),
  password: z
    .string()
    .min(6, "At least 6 characters")
    .regex(/[A-Z]/, "Add an uppercase letter")
    .regex(/[a-z]/, "Add a lowercase letter")
    .regex(/[0-9]/, "Add a number")
    .regex(/[^A-Za-z0-9]/, "Add a symbol"),
  termsAccepted: z.boolean().refine((v) => v, "Please accept the Terms & Conditions"),
});
type DetailsValues = z.infer<typeof detailsSchema>;

function DetailsStep({
  draft,
  setDraft,
  setPreview,
  usernameStatus,
  onCreated,
}: {
  draft: SignupDraft;
  setDraft: React.Dispatch<React.SetStateAction<SignupDraft>>;
  setPreview: SetPreview;
  usernameStatus: UsernameStatus;
  onCreated: (email: string, username: string) => void;
}) {
  const [showPassword, setShowPassword] = React.useState(false);
  const [termsOpen, setTermsOpen] = React.useState(false);
  const form = useForm<DetailsValues>({
    resolver: zodResolver(detailsSchema),
    defaultValues: {
      fullName: draft.fullName,
      username: draft.username,
      email: draft.email,
      password: draft.password,
      termsAccepted: draft.termsAccepted,
    },
    mode: "onTouched",
  });

  // Mirror every keystroke into the draft (survives mode switches) and the live card.
  React.useEffect(() => {
    const sub = form.watch((v) => {
      const next = {
        fullName: v.fullName ?? "",
        username: (v.username ?? "").toLowerCase(),
        email: v.email ?? "",
        password: v.password ?? "",
        termsAccepted: !!v.termsAccepted,
      };
      setDraft((d) => ({ ...d, ...next }));
      setPreview({ fullName: next.fullName, username: next.username, email: next.email });
    });
    return () => sub.unsubscribe();
  }, [form, setDraft, setPreview]);

  const username = form.watch("username");
  React.useEffect(() => {
    if (username && username !== username.toLowerCase()) {
      form.setValue("username", username.toLowerCase(), { shouldValidate: true });
    }
  }, [username, form]);

  React.useEffect(() => {
    if (usernameStatus === "taken") form.setError("username", { message: "That username is taken" });
    else if (form.formState.errors.username?.message === "That username is taken") form.clearErrors("username");
  }, [usernameStatus, form]);

  const password = form.watch("password") ?? "";
  const terms = form.watch("termsAccepted");

  const onSubmit = async (values: DetailsValues) => {
    if (usernameStatus === "taken") {
      form.setError("username", { message: "That username is taken" });
      return;
    }
    try {
      const created = await authSignUp({
        fullName: values.fullName.trim(),
        username: values.username.trim(),
        email: values.email.trim(),
        password: values.password,
        termsAccepted: true,
      });
      const email = (created?.email || created?.data?.email || values.email).trim().toLowerCase();
      posthog.capture("user_signed_up", { method: "password" });
      onCreated(email, values.username.trim());
    } catch (e: unknown) {
      const msg = getFriendlyAuthErrorMessage(e);
      if (/username/i.test(msg)) form.setError("username", { message: msg });
      else if (/email/i.test(msg)) form.setError("email", { message: msg });
      else toast.error(msg);
    }
  };

  const errors = form.formState.errors;
  const usernameField = form.register("username");

  return (
    <>
      <div className="grid gap-3.5">
        <React.Suspense fallback={null}>
          <GoogleSignInButton from="register" compact />
        </React.Suspense>
        <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-3" noValidate>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Full name"
              placeholder="Kavinkumar K"
              autoComplete="name"
              leading={<User2 className="h-4 w-4" aria-hidden />}
              error={errors.fullName?.message}
              {...form.register("fullName")}
            />
            <Field
              label="Username"
              placeholder="kavin_14_k"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              leading={<AtSign className="h-4 w-4" aria-hidden />}
              trailing={<StatusIcon status={usernameStatus} />}
              state={usernameStatus === "ok" && !errors.username ? "ok" : null}
              error={errors.username?.message}
              {...usernameField}
            />
          </div>
          <Field
            label="Email"
            type="email"
            placeholder="you@example.com"
            autoComplete="email"
            leading={<Mail className="h-4 w-4" aria-hidden />}
            error={errors.email?.message}
            {...form.register("email")}
          />
          <Field
            label="Password"
            type={showPassword ? "text" : "password"}
            placeholder="Create a password"
            autoComplete="new-password"
            leading={<Lock className="h-4 w-4" aria-hidden />}
            trailing={<PasswordToggle shown={showPassword} onToggle={() => setShowPassword((v) => !v)} />}
            error={errors.password && password.length === 0 ? errors.password.message : undefined}
            state={errors.password ? "error" : null}
            {...form.register("password")}
            hint={
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {PASSWORD_RULES.map((r) => {
                  const ok = r.test(password);
                  return (
                    <motion.span
                      key={r.id}
                      animate={{
                        backgroundColor: ok ? "rgba(80,200,120,0.14)" : "rgba(148,163,184,0.12)",
                        color: ok ? "#059669" : "#64748b",
                      }}
                      transition={{ duration: 0.3 }}
                      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
                    >
                      <AnimatePresence initial={false}>
                        {ok ? (
                          <motion.span initial={{ scale: 0, width: 0 }} animate={{ scale: 1, width: 12 }} exit={{ scale: 0, width: 0 }}>
                            <Check className="h-3 w-3" strokeWidth={3} aria-hidden />
                          </motion.span>
                        ) : null}
                      </AnimatePresence>
                      {r.label}
                    </motion.span>
                  );
                })}
              </div>
            }
          />

          <label
            className={cn(
              "flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 text-sm transition-colors duration-300",
              terms
                ? "border-[#1C73B4]/30 bg-[#1C73B4]/[0.05] dark:border-sky-400/30 dark:bg-sky-400/[0.06]"
                : errors.termsAccepted
                  ? "border-red-300 bg-red-50/40 dark:border-red-400/40 dark:bg-red-400/[0.05]"
                  : "border-slate-200/90 bg-slate-50/70 dark:border-white/10 dark:bg-white/[0.03]"
            )}
          >
            <input type="checkbox" className="h-[18px] w-[18px] shrink-0 accent-[#1C73B4]" {...form.register("termsAccepted")} />
            <span className="leading-5 text-slate-600 dark:text-slate-300">
              I agree to the{" "}
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  setTermsOpen(true);
                }}
                className="font-semibold text-[#1C73B4] hover:underline"
              >
                Terms &amp; Conditions
              </button>
              <span className="block text-xs text-slate-500">No abusive, sexual, violent, hateful or illegal content.</span>
            </span>
          </label>

          <PrimaryButton type="submit" loading={form.formState.isSubmitting} disabled={form.formState.isSubmitting || usernameStatus === "checking"}>
            {form.formState.isSubmitting ? "Creating your account…" : "Continue"}
          </PrimaryButton>
          <p className="-mt-1 text-center text-xs text-slate-500">We&apos;ll email you a 6-digit code to confirm it&apos;s you.</p>
        </form>
      </div>
      <BodyPortal>
        <AnimatePresence>{termsOpen ? <TermsPopup key="terms" onClose={() => setTermsOpen(false)} /> : null}</AnimatePresence>
      </BodyPortal>
    </>
  );
}

/* ───────────────────────────── Step 2 · Verify ───────────────────────────── */

function VerifyStep({
  email,
  password,
  resendIn,
  setResendIn,
  setPreview,
  onBack,
  onVerifiedAndSignedIn,
  beforeSignIn,
}: {
  email: string;
  password: string;
  resendIn: number;
  setResendIn: (n: number) => void;
  setPreview: SetPreview;
  onBack: () => void;
  onVerifiedAndSignedIn: () => void;
  beforeSignIn: () => void;
}) {
  const router = useRouter();
  const { signIn } = useAuth();
  const [otp, setOtp] = React.useState("");
  const [status, setStatus] = React.useState<"idle" | "checking" | "success" | "error">("idle");
  const [error, setError] = React.useState<string | undefined>();
  const [resending, setResending] = React.useState(false);
  const lastTried = React.useRef("");

  const verify = React.useCallback(
    async (code: string) => {
      if (code.length !== 6 || lastTried.current === code) return;
      lastTried.current = code;
      setStatus("checking");
      setError(undefined);
      try {
        await authVerifyOtp({ email, otp: code });
      } catch (e: unknown) {
        lastTried.current = "";
        setStatus("error");
        setError(getFriendlyAuthErrorMessage(e));
        return;
      }
      setStatus("success");
      posthog.capture("account_verified");
      setPreview({ verified: true });
      try {
        beforeSignIn();
        await signIn({ email, password });
        window.setTimeout(onVerifiedAndSignedIn, 900);
      } catch {
        toast.success("Email verified. Please sign in to finish.");
        router.replace(`/auth/login?email=${encodeURIComponent(email)}&next=${encodeURIComponent("/onboarding/welcome")}`);
      }
    },
    [email, password, signIn, setPreview, onVerifiedAndSignedIn, beforeSignIn, router]
  );

  React.useEffect(() => {
    if (otp.length === 6 && status !== "checking" && status !== "success") void verify(otp);
  }, [otp, status, verify]);

  const resend = async () => {
    if (resendIn > 0 || resending) return;
    setResending(true);
    try {
      await authResendOtp({ email });
      setResendIn(60);
      setOtp("");
      lastTried.current = "";
      setStatus("idle");
      setError(undefined);
      toast.success("New code sent. Check your inbox and spam folder.");
    } catch (e: unknown) {
      toast.error(getFriendlyAuthErrorMessage(e));
    } finally {
      setResending(false);
    }
  };

  const mm = Math.floor(resendIn / 60);
  const ss = String(resendIn % 60).padStart(2, "0");

  return (
    <div className="grid gap-5">
      <div className="flex items-start gap-3 rounded-2xl bg-slate-50 px-4 py-3.5 text-sm text-slate-600 ring-1 ring-slate-200/70 dark:bg-white/[0.04] dark:text-slate-300 dark:ring-white/10">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#1C73B4]/10 text-[#1C73B4]">
          <MailCheck className="h-4 w-4" aria-hidden />
        </span>
        <p className="leading-relaxed">
          We sent a 6-digit code to <span className="font-semibold text-slate-900 dark:text-white">{email}</span>. It expires in 10
          minutes. Can&apos;t see it? Check spam.
        </p>
      </div>

      <OtpInput
        value={otp}
        onChange={(v) => {
          if (status === "error") {
            setStatus("idle");
            setError(undefined);
          }
          setOtp(v);
        }}
        error={error}
        disabled={status === "checking" || status === "success"}
        success={status === "success"}
      />

      <div className="flex items-center justify-between text-sm">
        <span className="text-slate-500">Didn&apos;t get it?</span>
        <button
          type="button"
          onClick={() => void resend()}
          disabled={resendIn > 0 || resending || status === "success"}
          className="font-semibold text-[#1C73B4] transition-opacity hover:underline disabled:cursor-default disabled:text-slate-400 disabled:no-underline"
        >
          {resending ? "Sending…" : resendIn > 0 ? `Resend in ${mm}:${ss}` : "Resend code"}
        </button>
      </div>

      <PrimaryButton
        type="button"
        onClick={() => void verify(otp)}
        loading={status === "checking"}
        disabled={otp.length !== 6 || status === "checking" || status === "success"}
        className={status === "success" ? "!from-emerald-500 !to-emerald-500 !opacity-100" : undefined}
      >
        {status === "checking" ? "Verifying…" : status === "success" ? "Verified" : "Verify email"}
      </PrimaryButton>

      <p className="text-center text-sm text-slate-500">
        Wrong address?{" "}
        <button type="button" onClick={onBack} disabled={status === "success"} className="font-semibold text-[#1C73B4] hover:underline">
          Change email
        </button>
      </p>
    </div>
  );
}

/* ───────────────────────────── Step 3 · Photo ───────────────────────────── */

const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

function PhotoStep({
  preview,
  setPreview,
  onFinish,
}: {
  preview: ProfilePreview;
  setPreview: SetPreview;
  onFinish: () => void;
}) {
  const { user, refresh } = useAuth();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = React.useState(false);
  const [crop, setCrop] = React.useState<{ src: string; name: string } | null>(null);
  const [selectedPreset, setSelectedPreset] = React.useState<string | null>(null);
  const uploading = preview.uploadProgress !== null;
  const hasPhoto = Boolean(preview.photoUrl);

  const upload = async (file: File, displayUrl: string) => {
    if (!user?._id) {
      toast.error("Your session isn't ready yet. Please try again in a moment.");
      return false;
    }
    setPreview({ uploadProgress: 0.02 });
    try {
      const fd = new FormData();
      fd.append("profilePic", file, file.name);
      await api.put(`/profile/${user._id}`, fd, {
        headers: { "Content-Type": undefined } as unknown as Record<string, string>,
        onUploadProgress: (e) => {
          if (e.total) setPreview({ uploadProgress: Math.min(0.96, e.loaded / e.total) });
        },
      });
      setPreview({ uploadProgress: 1 });
      await new Promise((r) => setTimeout(r, 260));
      setPreview({ uploadProgress: null, photoUrl: displayUrl });
      void refresh();
      return true;
    } catch (e: unknown) {
      setPreview({ uploadProgress: null });
      toast.error(getFriendlyAuthErrorMessage(e) || "Upload failed. Please try again.");
      return false;
    }
  };

  const pickFile = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image (JPG, PNG or WebP).");
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      toast.error("That photo is over 10 MB. Please pick a smaller one.");
      return;
    }
    setCrop({ src: URL.createObjectURL(file), name: file.name });
  };

  const pickPreset = async (id: string) => {
    if (uploading) return;
    const p = PRESET_AVATARS.find((x) => x.id === id);
    if (!p) return;
    setSelectedPreset(id);
    try {
      const file = await presetAvatarToFile(p);
      const ok = await upload(file, presetAvatarDataUrl(p));
      if (!ok) setSelectedPreset(null);
    } catch {
      setSelectedPreset(null);
      toast.error("Couldn't use that avatar. Please try another.");
    }
  };

  return (
    <div className="grid gap-5">
      <div className="flex items-center gap-5">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            pickFile(e.dataTransfer.files?.[0]);
          }}
          disabled={uploading}
          className={cn(
            "group relative flex h-[112px] w-[112px] shrink-0 items-center justify-center overflow-hidden rounded-full transition-all duration-300",
            hasPhoto ? "ring-4 ring-emerald-400/30" : "border-2 border-dashed",
            dragOver ? "scale-105 border-[#1C73B4] bg-[#1C73B4]/[0.07]" : "border-slate-300 bg-slate-50 hover:border-[#1C73B4]/60 dark:border-white/20 dark:bg-white/[0.04]"
          )}
          aria-label={hasPhoto ? "Change profile photo" : "Upload a profile photo"}
        >
          <AnimatePresence mode="wait" initial={false}>
            {hasPhoto ? (
              <motion.img
                key={preview.photoUrl ?? "p"}
                src={preview.photoUrl ?? ""}
                alt=""
                className="absolute inset-0 h-full w-full object-cover"
                initial={{ opacity: 0, scale: 1.15 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.6, ease: EASE_OUT }}
              />
            ) : (
              <motion.span key="icon" className="flex flex-col items-center gap-1 text-slate-500" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <motion.span animate={dragOver ? { y: -3 } : { y: 0 }}>
                  <Camera className="h-6 w-6" aria-hidden />
                </motion.span>
                <span className="text-[11px] font-medium">{dragOver ? "Drop it" : "Add photo"}</span>
              </motion.span>
            )}
          </AnimatePresence>
          {uploading ? (
            <span className="absolute inset-0 flex items-center justify-center bg-slate-950/45 text-sm font-semibold text-white">
              {Math.round((preview.uploadProgress ?? 0) * 100)}%
            </span>
          ) : null}
          {hasPhoto && !uploading ? (
            <motion.span
              className="absolute bottom-1 right-1 flex h-7 w-7 items-center justify-center rounded-full bg-[#50C878] text-white ring-[3px] ring-white dark:ring-zinc-900"
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ type: "spring", stiffness: 500, damping: 24, delay: 0.3 }}
            >
              <Check className="h-4 w-4" strokeWidth={3} aria-hidden />
            </motion.span>
          ) : null}
        </button>
        <div className="min-w-0">
          <p className="font-semibold text-slate-900 dark:text-white">
            {uploading ? "Uploading…" : hasPhoto ? "Looking great!" : "Upload a photo"}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
            {hasPhoto ? "This is how people will see you on Taatom." : "Drag one onto the circle, or browse. JPG, PNG or WebP, up to 10 MB."}
          </p>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
            className="mt-2.5 inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-200"
          >
            <Camera className="h-3.5 w-3.5" aria-hidden />
            {hasPhoto ? "Change photo" : "Choose photo"}
          </button>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => {
            pickFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>

      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Or pick an avatar</p>
        <div className="mt-2.5 flex flex-wrap gap-2.5">
          {PRESET_AVATARS.map((p, i) => (
            <motion.button
              key={p.id}
              type="button"
              onClick={() => void pickPreset(p.id)}
              disabled={uploading}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.05 * i, duration: 0.35, ease: EASE_OUT }}
              whileHover={{ y: -3, scale: 1.06 }}
              whileTap={{ scale: 0.95 }}
              className={cn(
                "relative h-11 w-11 overflow-hidden rounded-full ring-offset-2 transition-shadow dark:ring-offset-zinc-900",
                selectedPreset === p.id && hasPhoto ? "ring-2 ring-[#1C73B4]" : "ring-0"
              )}
              aria-label={`Use the ${p.label} avatar`}
              title={p.label}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={presetAvatarDataUrl(p)} alt="" className="h-full w-full" />
            </motion.button>
          ))}
        </div>
      </div>

      <div className="grid gap-2">
        <PrimaryButton type="button" onClick={onFinish} disabled={uploading}>
          {hasPhoto ? "Finish" : "Finish without a photo"}
        </PrimaryButton>
        <p className="text-center text-xs text-slate-500">You can change your photo any time in your profile.</p>
      </div>

      <AvatarCropDialog
        open={Boolean(crop)}
        src={crop?.src ?? null}
        fileName={crop?.name ?? "profile.jpg"}
        displayName={preview.fullName}
        onCancel={() => {
          if (crop?.src) URL.revokeObjectURL(crop.src);
          setCrop(null);
        }}
        onSave={(file, url) => {
          if (crop?.src) URL.revokeObjectURL(crop.src);
          setCrop(null);
          setSelectedPreset(null);
          void upload(file, url);
        }}
      />
    </div>
  );
}

/* ───────────────────────────── Flow ───────────────────────────── */

export const STEP_COPY = [
  { title: "Create your account", subtitle: "Join travellers sharing the places they love." },
  { title: "Verify your email", subtitle: "One quick check, so your account stays yours." },
  { title: "Add a profile photo", subtitle: "Put a face to your journeys, or pick an avatar." },
] as const;

export function SignupFlow({
  step,
  direction,
  goTo,
  draft,
  setDraft,
  preview,
  setPreview,
  usernameStatus,
  resendIn,
  setResendIn,
  beforeSignIn,
  onFinished,
}: {
  step: number;
  direction: number;
  goTo: (step: number) => void;
  draft: SignupDraft;
  setDraft: React.Dispatch<React.SetStateAction<SignupDraft>>;
  preview: ProfilePreview;
  setPreview: SetPreview;
  usernameStatus: UsernameStatus;
  resendIn: number;
  setResendIn: (n: number) => void;
  beforeSignIn: () => void;
  onFinished: (user?: User | null) => void;
}) {
  return (
    <AnimatePresence mode="wait" custom={direction} initial={false}>
      <motion.div
        key={step}
        custom={direction}
        variants={stepMotion}
        initial="initial"
        animate="animate"
        exit="exit"
        transition={{ duration: 0.42, ease: EASE_OUT }}
      >
        {step === 0 ? (
          <DetailsStep
            draft={draft}
            setDraft={setDraft}
            setPreview={setPreview}
            usernameStatus={usernameStatus}
            onCreated={(email, username) => {
              setDraft((d) => ({ ...d, submittedEmail: email, submittedUsername: username }));
              setResendIn(60);
              toast.success("Code sent. Check your inbox.");
              goTo(1);
            }}
          />
        ) : step === 1 ? (
          <VerifyStep
            email={draft.submittedEmail ?? draft.email.trim().toLowerCase()}
            password={draft.password}
            resendIn={resendIn}
            setResendIn={setResendIn}
            setPreview={setPreview}
            beforeSignIn={beforeSignIn}
            onBack={() => {
              setPreview({ verified: false });
              goTo(0);
            }}
            onVerifiedAndSignedIn={() => goTo(2)}
          />
        ) : (
          <PhotoStep preview={preview} setPreview={setPreview} onFinish={() => onFinished()} />
        )}
      </motion.div>
    </AnimatePresence>
  );
}

/** Debounced username availability, treating the user's own pending signup as available. */
export function useUsernameStatus(username: string, ownPending: string | null): UsernameStatus {
  const [status, setStatus] = React.useState<UsernameStatus>("idle");
  React.useEffect(() => {
    const u = username.trim().toLowerCase();
    if (u.length < 3 || !/^[a-z0-9_.]+$/.test(u)) {
      setStatus("idle");
      return;
    }
    if (ownPending && u === ownPending.toLowerCase()) {
      setStatus("ok");
      return;
    }
    setStatus("checking");
    let cancelled = false;
    const t = window.setTimeout(async () => {
      try {
        const r = await checkUsernameAvailability(u);
        if (!cancelled) setStatus(r.available === false ? "taken" : r.available === true ? "ok" : "idle");
      } catch {
        if (!cancelled) setStatus("idle");
      }
    }, 550);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [username, ownPending]);
  return status;
}
