"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { motion } from "framer-motion";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/auth-context";
import { getFriendlyAuthErrorMessage, isVerifyRequiredError } from "@/lib/auth-errors";
import { getPostSignInPath } from "@/lib/auth-routing";
import { AuthPageShell } from "@/components/auth/auth-page-shell";
import { Suspense } from "react";
import { GoogleSignInButton } from "@/components/auth/google-sign-in-button";
import { Eye, EyeOff } from "lucide-react";
import { useConfirm } from "@/context/confirm-context";

const schema = z.object({
  email: z.string().min(1, "Email is required"),
  password: z.string().min(6, "Password is required"),
});
type FormValues = z.infer<typeof schema>;

export default function LoginClient({ nextUrl, initialEmail }: { nextUrl?: string; initialEmail?: string }) {
  const router = useRouter();
  const confirm = useConfirm();
  const next = nextUrl || "/feed";
  const { user, isLoading: authLoading, signIn } = useAuth();
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    if (authLoading) return;
    if (user) {
      router.replace(getPostSignInPath(user, next));
    }
  }, [user, authLoading, next, router]);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: initialEmail || "", password: "" },
  });

  useEffect(() => {
    if (initialEmail) {
      form.setValue("email", initialEmail, { shouldValidate: true });
    }
  }, [initialEmail, form]);

  const onSubmit = async (values: FormValues) => {
    try {
      const signedInUser = await signIn(values);
      toast.success("Welcome back", { duration: 1200 });
      router.replace(getPostSignInPath(signedInUser, next));
    } catch (e: unknown) {
      if (isVerifyRequiredError(e)) {
        const msg = getFriendlyAuthErrorMessage(e);
        const ok = await confirm({
          title: "Verification Required",
          description: `${msg}. Would you like to go to email verification now?`,
          confirmText: "Verify Now",
          cancelText: "Cancel",
          variant: "default",
        });
        if (ok) {
          router.push(`/auth/verify-otp?email=${encodeURIComponent(values.email.trim().toLowerCase())}`);
        }
        return;
      }
      toast.error(getFriendlyAuthErrorMessage(e));
    }
  };

  if (authLoading) {
    return (
      <div className="auth-atmosphere flex min-h-[calc(100vh-3.5rem)] items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  if (user) return null;

  return (
    <AuthPageShell
      cardEyebrow="Welcome back"
      cardTitle="Sign in to Taatom"
      cardSubtitle="Pick up where you left off."
    >
      <Suspense fallback={null}>
        <GoogleSignInButton from="login" next={nextUrl} className="mb-5" />
      </Suspense>
      <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-5">
        <div className="grid gap-2">
          <label className="text-sm font-medium text-slate-600 dark:text-slate-300">Email or username</label>
          <Input
            {...form.register("email")}
            placeholder="you@example.com"
            autoComplete="email"
            className="h-12 rounded-xl border-slate-200/90 bg-slate-50/80 dark:border-white/10 dark:bg-white/[0.04]"
          />
          {form.formState.errors.email && (
            <p className="text-xs text-red-600">{form.formState.errors.email.message}</p>
          )}
        </div>
        <div className="grid gap-2">
          <label className="text-sm font-medium text-slate-600 dark:text-slate-300">Password</label>
          <div className="relative">
            <Input
              {...form.register("password")}
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              className="h-12 rounded-xl border-slate-200/90 bg-slate-50/80 pr-11 dark:border-white/10 dark:bg-white/[0.04]"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
            </button>
          </div>
          {form.formState.errors.password && (
            <p className="text-xs text-red-600">{form.formState.errors.password.message}</p>
          )}
        </div>
        <div className="flex items-center justify-between text-sm">
          <Link href="/auth/forgot" className="font-medium text-slate-500 hover:text-primary">
            Forgot password?
          </Link>
        </div>
        <motion.div whileHover={{ scale: 1.01 }} whileTap={{ scale: 0.99 }} transition={{ duration: 0.2 }}>
          <Button
            type="submit"
            disabled={form.formState.isSubmitting}
            className="h-12 w-full rounded-xl text-base font-semibold shadow-lg shadow-primary/25"
          >
            {form.formState.isSubmitting ? "Signing in…" : "Sign in"}
          </Button>
        </motion.div>
        <p className="text-center text-sm text-slate-500">
          Don&apos;t have an account?{" "}
          <Link href="/auth/register" className="font-semibold text-primary hover:underline">
            Create account
          </Link>
        </p>
      </form>
    </AuthPageShell>
  );
}
