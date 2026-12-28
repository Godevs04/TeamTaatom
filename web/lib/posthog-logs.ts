/**
 * PostHog log export (server only, Node.js runtime).
 *
 * Only lines emitted through `emitPosthogLog` are sent to PostHog Logs. The app's existing
 * `lib/logger.ts` output is NOT exported. To route it too, call `emitPosthogLog(level, message)`
 * inside `log()` in lib/logger.ts.
 *
 * Config (both optional; with either missing this module is a no-op):
 *   NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN, NEXT_PUBLIC_POSTHOG_HOST
 */
import type { LoggerProvider } from "@opentelemetry/sdk-logs";
import type { Logger } from "@opentelemetry/api-logs";
import { logger as appLogger } from "./logger";

type Level = "info" | "warn" | "error";
type Attributes = Record<string, string | number | boolean>;

type Exporter = { provider: LoggerProvider; logger: Logger } | null;

// Next can bundle instrumentation.ts and app code separately; share one provider via globalThis.
const GLOBAL_KEY = Symbol.for("taatom.posthogLogs");
type GlobalWithState = typeof globalThis & { [GLOBAL_KEY]?: Promise<Exporter> };

const FLUSH_TIMEOUT_MS = 3000;

async function createExporter(): Promise<Exporter> {
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST;
  const missing = [
    !token && "NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN",
    !host && "NEXT_PUBLIC_POSTHOG_HOST",
  ].filter(Boolean) as string[];
  if (missing.length > 0 || !token || !host) {
    if (process.env.NODE_ENV !== "production") {
      for (const name of missing) {
        appLogger.warn(
          `${name} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${name} is configured`
        );
      }
    }
    return null;
  }

  const [{ BatchLogRecordProcessor, LoggerProvider }, { OTLPLogExporter }, { resourceFromAttributes }] =
    await Promise.all([
      import("@opentelemetry/sdk-logs"),
      import("@opentelemetry/exporter-logs-otlp-http"),
      import("@opentelemetry/resources"),
    ]);

  const provider = new LoggerProvider({
    resource: resourceFromAttributes({
      "service.name": "taatom-web",
      "deployment.environment": process.env.APP_ENV ?? process.env.NODE_ENV ?? "development",
    }),
    processors: [
      new BatchLogRecordProcessor({
        exporter: new OTLPLogExporter({
          url: `${host.replace(/\/+$/, "")}/i/v1/logs`,
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
        }),
      }),
    ],
  });
  // Take the logger from the provider we built, not the global `logs` API (which can stay a no-op).
  return { provider, logger: provider.getLogger("taatom-web") };
}

function getExporter(): Promise<Exporter> {
  const g = globalThis as GlobalWithState;
  if (!g[GLOBAL_KEY]) {
    g[GLOBAL_KEY] = createExporter().catch(() => null);
  }
  return g[GLOBAL_KEY] as Promise<Exporter>;
}

/**
 * Emit one log line to PostHog Logs. Never throws and never needs awaiting:
 * the batch processor sends in the background. Do not pass secrets, request bodies or user data.
 */
export async function emitPosthogLog(level: Level, body: string, attributes?: Attributes): Promise<void> {
  try {
    if (process.env.NEXT_RUNTIME === "edge") return;
    const exporter = await getExporter();
    if (!exporter) return;
    const { SeverityNumber } = await import("@opentelemetry/api-logs");
    exporter.logger.emit({
      body,
      severityNumber:
        level === "error" ? SeverityNumber.ERROR : level === "warn" ? SeverityNumber.WARN : SeverityNumber.INFO,
      severityText: level.toUpperCase(),
      attributes,
    });
  } catch {
    // Log export must never affect the app.
  }
}

/** Flush pending lines. Call at shutdown only; bounded so it can't hang the process. */
export async function flushPosthogLogs(): Promise<void> {
  try {
    const g = globalThis as GlobalWithState;
    if (!g[GLOBAL_KEY]) return;
    const exporter = await g[GLOBAL_KEY];
    if (!exporter) return;
    await Promise.race([
      exporter.provider.forceFlush(),
      new Promise<void>((resolve) => setTimeout(resolve, FLUSH_TIMEOUT_MS)),
    ]);
  } catch {
    // ignore
  }
}
