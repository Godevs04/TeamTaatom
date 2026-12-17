"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { motion } from "framer-motion";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { AuthPageShell } from "@/components/auth/auth-page-shell";
import { authResetPassword } from "@/lib/api";
import { getFriendlyAuthErrorMessage } from "@/lib/auth-errors";
import { Eye, EyeOff } from "lucide-react";

const schema = z
  .object({
    token: z.string().min(1, "Reset token is required"),
    newPassword: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
      .regex(/[a-z]/, "Password must contain at least one lowercase letter")
      .regex(/[0-9]/, "Password must contain at least one number"),
    confirmPassword: z.string().min(1, "Confirm password is required"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords must match",
    path: ["confirmPassword"],
  });
type FormValues = z.infer<typeof schema>;

export default function ResetPasswordClient({ email: emailProp }: { email?: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const email = emailProp ?? searchParams.get("email") ?? undefined;
  const [showPassword, setShowPassword] = React.useState(false);
  const [showConfirm, setShowConfirm] = React.useState(false);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { token: "", newPassword: "", confirmPassword: "" },
  });

  const onSubmit = async (values: FormValues) => {
    try {
      if (!email) throw new Error("Missing email");
      await authResetPassword({ email, token: values.token, newPassword: values.newPassword });
      toast.success("Password updated. Please sign in.");
      router.replace("/auth/login");
    } catch (e: unknown) {
      toast.error(getFriendlyAuthErrorMessage(e));
    }
  };

  return (
    <AuthPageShell
      cardEyebrow="Account recovery"
      cardTitle="Set a new password"
      cardSubtitle={`Use the reset token sent to ${email || "your email"}.`}
    >
      <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-5">
        <div className="grid gap-2">
          <label className="text-sm font-medium text-slate-600 dark:text-slate-300">Reset token</label>
          <Input
            {...form.register("token")}
            placeholder="123456"
            inputMode="numeric"
            className="h-12 rounded-xl border-slate-200/90 bg-slate-50/80 dark:border-white/10 dark:bg-white/[0.04]"
          />
          {form.formState.errors.token && (
            <p className="text-xs text-red-600">{form.formState.errors.token.message}</p>
          )}
        </div>
        <div className="grid gap-2">
          <label className="text-sm font-medium text-slate-600 dark:text-slate-300">New password</label>
          <div className="relative">
            <Input
              {...form.register("newPassword")}
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              className="h-12 rounded-xl border-slate-200/90 bg-slate-50/80 pr-11 dark:border-white/10 dark:bg-white/[0.04]"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-white/10"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
            </button>
          </div>
          {form.formState.errors.newPassword && (
            <p className="text-xs text-red-600">{form.formState.errors.newPassword.message}</p>
          )}
        </div>
        <div className="grid gap-2">
          <label className="text-sm font-medium text-slate-600 dark:text-slate-300">Confirm password</label>
          <div className="relative">
            <Input
              {...form.register("confirmPassword")}
              type={showConfirm ? "text" : "password"}
              autoComplete="new-password"
              className="h-12 rounded-xl border-slate-200/90 bg-slate-50/80 pr-11 dark:border-white/10 dark:bg-white/[0.04]"
            />
            <button
              type="button"
              onClick={() => setShowConfirm((v) => !v)}
              className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-white/10"
              aria-label={showConfirm ? "Hide password" : "Show password"}
            >
              {showConfirm ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
            </button>
          </div>
          {form.formState.errors.confirmPassword && (
            <p className="text-xs text-red-600">{form.formState.errors.confirmPassword.message}</p>
          )}
        </div>

        <motion.div whileHover={{ scale: 1.01 }} whileTap={{ scale: 0.99 }} transition={{ duration: 0.2 }}>
          <Button type="submit" disabled={form.formState.isSubmitting || !email} className="h-12 w-full rounded-xl text-base font-semibold">
            {form.formState.isSubmitting ? "Updating…" : "Update password"}
          </Button>
        </motion.div>

        <p className="text-center text-sm text-slate-500">
          <Link href="/auth/login" className="font-semibold text-primary hover:underline">
            Back to sign in
          </Link>
        </p>
      </form>
    </AuthPageShell>
  );
}
