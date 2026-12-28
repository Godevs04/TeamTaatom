"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { z } from "zod";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import posthog from "posthog-js";
import { motion } from "framer-motion";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { OtpInput } from "@/components/auth/otp-input";
import { AuthPageShell } from "@/components/auth/auth-page-shell";
import { authResendOtp, authVerifyOtp } from "@/lib/api";
import { STORAGE_KEYS } from "@/lib/constants";
import { getFriendlyAuthErrorMessage } from "@/lib/auth-errors";

const RESEND_COOLDOWN_SEC = 60;

const schema = z.object({
  otp: z
    .string()
    .length(6, "OTP must be 6 digits")
    .regex(/^\d+$/, "OTP must contain only numbers"),
});
type FormValues = z.infer<typeof schema>;

export default function VerifyOtpClient({ email: emailProp }: { email?: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const emailRaw = emailProp ?? searchParams.get("email") ?? undefined;
  const email = emailRaw ? emailRaw.trim().toLowerCase() : undefined;
  const [resendLoading, setResendLoading] = React.useState(false);
  const [countdown, setCountdown] = React.useState(0);
  const [status, setStatus] = React.useState<"idle" | "checking" | "success" | "error">("idle");
  const [inlineError, setInlineError] = React.useState<string | undefined>();
  const lastSubmitted = React.useRef("");

  React.useEffect(() => {
    if (countdown <= 0) return;
    const timer = window.setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [countdown]);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { otp: "" },
  });

  const finishVerified = React.useCallback(() => {
    const runOnboarding =
      typeof window !== "undefined" && sessionStorage.getItem(STORAGE_KEYS.webOnboardingAfterVerify) === "1";
    if (runOnboarding) {
      sessionStorage.removeItem(STORAGE_KEYS.webOnboardingAfterVerify);
    }

    const next = runOnboarding ? encodeURIComponent("/onboarding/welcome") : encodeURIComponent("/feed");
    const loginQs = email ? `email=${encodeURIComponent(email)}&next=${next}` : `next=${next}`;
    router.replace(`/auth/login?${loginQs}`);
  }, [email, router]);

  const onSubmit = async (values: FormValues) => {
    if (!email) {
      setStatus("error");
      setInlineError("Missing email. Please go back and try again.");
      return;
    }
    if (lastSubmitted.current === values.otp) return;
    lastSubmitted.current = values.otp;
    setStatus("checking");
    setInlineError(undefined);
    try {
      await authVerifyOtp({ email, otp: values.otp });
      setStatus("success");
      posthog.capture("account_verified");
      toast.success("Account verified. Please sign in.");
      window.setTimeout(finishVerified, 900);
    } catch (e: unknown) {
      lastSubmitted.current = "";
      setStatus("error");
      setInlineError(getFriendlyAuthErrorMessage(e));
    }
  };

  const resend = async () => {
    if (countdown > 0 || resendLoading) return;
    try {
      if (!email) throw new Error("Missing email");
      setResendLoading(true);
      await authResendOtp({ email });
      setCountdown(RESEND_COOLDOWN_SEC);
      form.setValue("otp", "");
      lastSubmitted.current = "";
      setStatus("idle");
      setInlineError(undefined);
      toast.success("A new OTP has been sent. Check your inbox and spam folder.");
    } catch (e: unknown) {
      toast.error(getFriendlyAuthErrorMessage(e));
    } finally {
      setResendLoading(false);
    }
  };

  const otpValue = form.watch("otp");

  React.useEffect(() => {
    if (otpValue.length === 6 && status !== "checking" && status !== "success") {
      void form.handleSubmit(onSubmit)();
    }
    // Auto-submit once a complete code is entered.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [otpValue]);

  return (
    <AuthPageShell
      cardEyebrow="Verify account"
      cardTitle={status === "success" ? "You are verified" : "Enter your code"}
      cardSubtitle={
        email
          ? `We sent a 6-digit code to ${email}. If it is not in your inbox, check spam.`
          : "Enter the 6-digit code from your email."
      }
    >
      <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-5">
        <div className="flex justify-center">
          <div
            className={`flex h-14 w-14 items-center justify-center rounded-full ${
              status === "success"
                ? "bg-emerald-500 text-white"
                : "bg-primary/10 text-primary"
            }`}
          >
            <ShieldCheck className="h-7 w-7" aria-hidden />
          </div>
        </div>

        <Controller
          control={form.control}
          name="otp"
          render={({ field }) => (
            <OtpInput
              value={field.value}
              onChange={(value) => {
                if (status === "error") {
                  setStatus("idle");
                  setInlineError(undefined);
                }
                field.onChange(value);
              }}
              error={inlineError || form.formState.errors.otp?.message}
              disabled={status === "checking" || status === "success" || !email}
              success={status === "success"}
            />
          )}
        />

        {status === "checking" ? (
          <p className="text-center text-sm text-primary">Checking your code securely…</p>
        ) : null}
        {status === "success" ? (
          <p className="text-center text-sm text-emerald-600">Verified. Taking you to sign in.</p>
        ) : null}

        <motion.div whileHover={{ scale: 1.01 }} whileTap={{ scale: 0.99 }} transition={{ duration: 0.2 }}>
          <Button
            type="submit"
            disabled={form.formState.isSubmitting || status === "checking" || status === "success" || !email || otpValue.length !== 6}
            className="h-12 w-full rounded-xl text-base font-semibold"
          >
            {status === "checking" || form.formState.isSubmitting ? "Verifying…" : status === "success" ? "Verified" : "Verify account"}
          </Button>
        </motion.div>

        <div className="flex items-center justify-between text-sm">
          <button
            type="button"
            onClick={() => void resend()}
            disabled={resendLoading || countdown > 0 || !email || status === "success"}
            className="font-semibold text-slate-500 transition-colors hover:text-slate-800 disabled:opacity-50 dark:hover:text-slate-200"
          >
            {resendLoading ? "Sending…" : countdown > 0 ? `Resend in ${countdown}s` : "Resend code"}
          </button>
          <Link href="/auth/login" className="font-semibold text-primary hover:underline">
            Back to sign in
          </Link>
        </div>
      </form>
    </AuthPageShell>
  );
}
