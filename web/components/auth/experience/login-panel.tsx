"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import posthog from "posthog-js";
import { Lock, Mail } from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { useConfirm } from "@/context/confirm-context";
import { getFriendlyAuthErrorMessage, isVerifyRequiredError } from "@/lib/auth-errors";
import { getPostSignInPath } from "@/lib/auth-routing";
import { GoogleSignInButton } from "@/components/auth/google-sign-in-button";
import { Field, PasswordToggle, PrimaryButton } from "./ui";

const schema = z.object({
  email: z.string().trim().min(1, "Enter your email or username"),
  password: z.string().min(1, "Enter your password"),
});
type Values = z.infer<typeof schema>;

export function LoginPanel({
  nextUrl,
  initialEmail,
  onSwitchToSignup,
  onSignedIn,
}: {
  nextUrl?: string;
  initialEmail?: string;
  onSwitchToSignup: () => void;
  onSignedIn: () => void;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const { signIn } = useAuth();
  const [showPassword, setShowPassword] = React.useState(false);

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { email: initialEmail ?? "", password: "" },
  });

  const onSubmit = async (values: Values) => {
    try {
      onSignedIn();
      const user = await signIn({ email: values.email.trim(), password: values.password });
      posthog.capture("user_signed_in", { method: "password" });
      toast.success("Welcome back", { duration: 1200 });
      router.replace(getPostSignInPath(user, nextUrl));
    } catch (e: unknown) {
      if (isVerifyRequiredError(e)) {
        const ok = await confirm({
          title: "Verify your email first",
          description: `${getFriendlyAuthErrorMessage(e)}. Go to email verification now?`,
          confirmText: "Verify now",
          cancelText: "Not now",
          variant: "default",
        });
        if (ok) router.push(`/auth/verify-otp?email=${encodeURIComponent(values.email.trim().toLowerCase())}`);
        return;
      }
      toast.error(getFriendlyAuthErrorMessage(e));
    }
  };

  const errors = form.formState.errors;

  return (
    <div className="grid gap-5">
      <div>
        <h1 className="font-display text-[1.75rem] font-semibold leading-tight tracking-tight text-slate-950 dark:text-white">
          Welcome back
        </h1>
        <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">Sign in to pick up your journeys where you left off.</p>
      </div>

      <React.Suspense fallback={null}>
        <GoogleSignInButton from="login" next={nextUrl} compact />
      </React.Suspense>

      <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4" noValidate>
        <Field
          label="Email or username"
          placeholder="you@example.com"
          autoComplete="username"
          leading={<Mail className="h-4 w-4" aria-hidden />}
          error={errors.email?.message}
          {...form.register("email")}
        />
        <Field
          label="Password"
          type={showPassword ? "text" : "password"}
          autoComplete="current-password"
          placeholder="Your password"
          leading={<Lock className="h-4 w-4" aria-hidden />}
          trailing={<PasswordToggle shown={showPassword} onToggle={() => setShowPassword((v) => !v)} />}
          error={errors.password?.message}
          {...form.register("password")}
        />
        <div className="-mt-1 flex justify-end">
          <Link href="/auth/forgot" className="text-sm font-medium text-slate-500 transition-colors hover:text-[#1C73B4]">
            Forgot password?
          </Link>
        </div>
        <PrimaryButton type="submit" loading={form.formState.isSubmitting} disabled={form.formState.isSubmitting}>
          {form.formState.isSubmitting ? "Signing in…" : "Sign in"}
        </PrimaryButton>
      </form>

      <p className="text-center text-sm text-slate-500">
        New to Taatom?{" "}
        <button type="button" onClick={onSwitchToSignup} className="font-semibold text-[#1C73B4] hover:underline">
          Create an account
        </button>
      </p>
    </div>
  );
}
