/*
 * Dayboard service worker.
 *
 * Three caches with separate jobs:
 * - public: the dependency-free offline fallback, never cleared on sign-out.
 * - shell: navigation HTML for this device, cleared whenever the owner changes.
 * - static: hashed build assets and images, never contains private records.
 *
 * API routes, Supabase responses, exports, AI streams and auth routes are never
 * cached.
 */

const PUBLIC_CACHE = "dayboard-public-v5";
const SHELL_CACHE = "dayboard-shell-v5";
const STATIC_CACHE = "dayboard-static-v5";
// Plain HTML on purpose: the fallback must render without any build assets.
const OFFLINE_URL = "/offline.html";

const PRECACHE = [OFFLINE_URL];

function isNeverCachePath(pathname) {
  if (pathname.startsWith("/api/")) return true;
  if (pathname.startsWith("/auth/")) return true;
  if (pathname === "/login") return true;
  if (pathname.startsWith("/export")) return true;
  if (pathname.endsWith(".csv") || pathname.endsWith("backup.json")) return true;
  return false;
}

function isSameOrigin(url) {
  return url.origin === self.location.origin;
}

function isHtml(response) {
  return (response.headers.get("content-type") ?? "").includes("text/html");
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(PUBLIC_CACHE).then((cache) =>
      Promise.all(
        PRECACHE.map((url) =>
          cache.add(new Request(url, { cache: "reload" })).catch(() => undefined),
        ),
      ),
    ),
  );
});

self.addEventListener("message", (event) => {
  if (!event.data) return;
  if (event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }
  if (event.data.type === "CLEAR_PRIVATE_CACHES") {
    event.waitUntil(
      caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((key) => key.startsWith("dayboard-shell-"))
              .map((key) => caches.delete(key)),
          ),
        )
        .then(() => {
          if (event.ports[0]) event.ports[0].postMessage({ ok: true });
        }),
    );
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([PUBLIC_CACHE, SHELL_CACHE, STATIC_CACHE]);
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith("dayboard-") && !keep.has(key))
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok && !response.redirected) {
    await cache.put(request, response.clone());
  }
  return response;
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response.ok && !response.redirected) {
        void cache.put(request, response.clone());
      }
      return response;
    })
    .catch(() => undefined);
  return hit ?? (await network) ?? Response.error();
}

async function handleNavigation(request, url) {
  try {
    const response = await fetch(request);
    if (
      response.ok &&
      !response.redirected &&
      isHtml(response) &&
      url.pathname !== OFFLINE_URL
    ) {
      const cache = await caches.open(SHELL_CACHE);
      await cache.put(url.pathname, response.clone());
    }
    return response;
  } catch {
    const cached = await caches.match(url.pathname);
    if (cached) return cached;
    const offline = await caches.match(OFFLINE_URL);
    if (offline) return offline;
    return new Response("You are offline.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (!isSameOrigin(url)) return;
  if (isNeverCachePath(url.pathname)) return;

  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(request, url));
    return;
  }

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
    return;
  }

  if (url.pathname.startsWith("/_next/image/")) {
    event.respondWith(staleWhileRevalidate(request, STATIC_CACHE));
    return;
  }

  if (
    url.pathname === "/manifest.webmanifest" ||
    url.pathname.startsWith("/icons/") ||
    /\.(?:css|js|woff2?|png|jpg|jpeg|svg|webp|ico)$/.test(url.pathname)
  ) {
    event.respondWith(staleWhileRevalidate(request, STATIC_CACHE));
  }
});

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }

  const title =
    typeof payload.title === "string" && payload.title ? payload.title : "Dayboard";
  const body = typeof payload.body === "string" ? payload.body : "";

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: typeof payload.tag === "string" ? payload.tag : undefined,
      data: {
        url: typeof payload.url === "string" ? payload.url : "/today",
      },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target =
    event.notification.data && typeof event.notification.data.url === "string"
      ? event.notification.data.url
      : "/today";

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const targetUrl = new URL(target, self.location.origin);
      for (const client of windows) {
        const clientUrl = new URL(client.url);
        if (clientUrl.pathname === targetUrl.pathname) {
          await client.focus();
          return;
        }
      }
      await self.clients.openWindow(targetUrl.href);
    })(),
  );
});
