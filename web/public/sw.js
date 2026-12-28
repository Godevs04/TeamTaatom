/* Service worker for Taatom PWA installability and offline support */
const CACHE_NAME = "taatom-cache-v2";
const STATIC_ASSETS = [
  "/",
  "/feed",
  "/icon.png",
  "/manifest.webmanifest",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch(() => {
        // Continue even if some individual asset fetch fails
      });
    })
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

async function saveResponse(req, res) {
  if (res.status !== 200 || res.type !== "basic") return;
  const cacheControl = res.headers.get("Cache-Control") || "";
  if (/\b(no-store|private)\b/i.test(cacheControl)) return;
  try {
    const copy = res.clone();
    const cache = await caches.open(CACHE_NAME);
    await cache.put(req, copy);
  } catch {
    // Caching is optional; still return the network response.
  }
}

async function matchCache(req) {
  try {
    const cache = await caches.open(CACHE_NAME);
    return await cache.match(req);
  } catch {
    return undefined;
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  // Browser extensions inject chrome-extension:// (and similar) requests.
  // Cache Storage only accepts http(s); putting those URLs throws.
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return;
  }

  // Don't intercept API requests or socket streams
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/socket.io/")) {
    return;
  }

  // Network-First for HTML navigation, Cache-First for versioned static assets
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(() => {
        return caches.match(req).then((cached) => {
          return cached || caches.match("/feed") || caches.match("/");
        });
      })
    );
    return;
  }

  // Next.js navigation data and development requests must always be fresh.
  if (
    url.origin === self.location.origin &&
    (url.searchParams.has("_rsc") ||
      req.headers.has("RSC") ||
      req.headers.has("Next-Router-State-Tree") ||
      req.headers.has("Next-Router-Prefetch") ||
      url.pathname.startsWith("/_next/data/") ||
      url.pathname.startsWith("/_next/webpack-hmr") ||
      url.pathname.startsWith("/__nextjs") ||
      url.pathname === "/sw.js" ||
      url.pathname === "/sw-dev.js")
  ) {
    return;
  }

  if (req.headers.has("Range")) return;

  const immutable =
    url.origin === self.location.origin &&
    url.pathname.startsWith("/_next/static/");

  event.respondWith(
    (async () => {
      if (immutable) {
        const cached = await matchCache(req);
        if (cached) return cached;
      }

      try {
        const res = await fetch(req);
        // Store a clone before returning the response to the page.
        const saving = saveResponse(req, res);
        try {
          event.waitUntil(saving);
        } catch {
          // The fetch event may already have finished.
        }
        return res;
      } catch {
        return (await matchCache(req)) || Response.error();
      }
    })()
  );
});
