/* Development: remove old offline caches and let every request reach the server. */
self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith("taatom-cache-"))
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
      await self.registration.unregister();

      // Pages that already loaded stale bundles need a fresh document.
      const clients = await self.clients.matchAll({ type: "window" });
      for (const client of clients) {
        client.navigate(client.url).catch(() => {});
      }
    })()
  );
});
