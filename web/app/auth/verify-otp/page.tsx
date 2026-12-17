import { Suspense } from "react";
import VerifyOtpClient from "./verify-otp-client";

function VerifyOtpFallback() {
  return (
    <div className="auth-atmosphere flex min-h-[calc(100vh-3.5rem)] items-center justify-center">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
    </div>
  );
}

export default function VerifyOtpPage() {
  return (
    <Suspense fallback={<VerifyOtpFallback />}>
      <VerifyOtpClient />
    </Suspense>
  );
}
