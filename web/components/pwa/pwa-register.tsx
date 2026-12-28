"use client";

import { useEffect } from "react";

export function PwaRegister() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

    if (process.env.NODE_ENV === "development") {
      // Update existing workers to the development worker, which removes old
      // caches and unregisters itself. Do not install new workers in development.
      navigator.serviceWorker
        .getRegistrations()
        .then((registrations) =>
          Promise.all(
            registrations.map((registration) => {
              const worker =
                registration.active ||
                registration.waiting ||
                registration.installing;
              if (!worker) return undefined;
              const url = new URL(worker.scriptURL);
              if (
                url.origin === window.location.origin &&
                url.pathname === "/sw.js"
              ) {
                return registration.update();
              }
              return undefined;
            })
          )
        )
        .catch(() => {
          // Silent failure; app behavior should remain unchanged.
        });
      return;
    }

    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .catch(() => {
        // Silent failure; app behavior should remain unchanged.
      });
  }, []);

  return null;
}
