/**
 * Next.js instrumentation: runs once when the server starts.
 * Use to validate env and bootstrap logging.
 * In production, BACKEND_ORIGIN is required (fail fast if missing).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { validateEnv } = await import("./lib/env");
    const { logger } = await import("./lib/logger");
    if (process.env.NODE_ENV === "production") {
      const origin = process.env.BACKEND_ORIGIN;
      if (!origin || origin === "http://localhost:3000") {
        throw new Error(
          "BACKEND_ORIGIN must be set to your backend URL in production. Do not use localhost."
        );
      }
    }
    const result = validateEnv();
    if (!result.server) {
      logger.warn("Server env validation reported issues. Check .env.local and .env.example.");
    }

    // PostHog Logs: only the lines added here and in app/sitemap.ts are exported (not lib/logger output).
    // Fire-and-forget so a slow PostHog host never delays boot; flush only at shutdown.
    const { emitPosthogLog, flushPosthogLogs } = await import("./lib/posthog-logs");
    void emitPosthogLog("info", "taatom web server started", {
      "app.env": process.env.APP_ENV ?? process.env.NODE_ENV ?? "development",
    });
    if (!result.server) {
      void emitPosthogLog("warn", "server env validation reported issues at startup");
    }
    process.once("SIGTERM", () => {
      void flushPosthogLogs().finally(() => {
        // Our listener replaces Node's default SIGTERM exit; restore it if nothing else handles the signal.
        if (process.listenerCount("SIGTERM") === 0) process.kill(process.pid, "SIGTERM");
      });
    });
  }
}
