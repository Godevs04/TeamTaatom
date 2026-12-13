export function newClientRequestId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    /* ignore */
  }
  return `cr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}
