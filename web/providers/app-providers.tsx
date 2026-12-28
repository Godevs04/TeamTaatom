"use client";

import * as React from "react";
import QueryProvider from "./query-provider";
import ThemeProvider from "./theme-provider";
import { AuthProvider } from "../context/auth-context";
import { ConfirmProvider } from "../context/confirm-context";
import { ForceLightTheme } from "../components/force-light-theme";
import { Toaster } from "sonner";
import { MotionConfig } from "framer-motion";
import PostHogInit from "./posthog-init";

function ToasterAfterMount() {
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  return <Toaster richColors position="top-center" offset={{ top: "4.25rem" }} />;
}

export default function AppProviders({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <PostHogInit />
      <ThemeProvider>
        <ForceLightTheme />
        <QueryProvider>
          <AuthProvider>
            <ConfirmProvider>
              {children}
              <ToasterAfterMount />
            </ConfirmProvider>
          </AuthProvider>
        </QueryProvider>
      </ThemeProvider>
    </MotionConfig>
  );
}

