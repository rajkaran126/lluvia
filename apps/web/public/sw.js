/*
 * LLUVIA service worker — just enough to open My Journal without a connection (spec §37).
 *
 * - Next.js build assets (/_next/static/…, content-hashed) are cached on first use.
 * - Journal pages (/app/journal…) are fetched from the network first; the last good copy is used offline.
 *   These pages are rendered in the browser, so the cached HTML holds no diary text — entries come
 *   from the API (never cached here) or from the journal's own on-device store.
 * - Nothing else is cached: no API responses, no media, no other pages.
 *
 * Signing out deletes every "lluvia-" cache (see clearJournalDevice in lib/journalSync.ts).
 */
const VERSION = "v1";
const STATIC = `lluvia-static-${VERSION}`;
const PAGES = `lluvia-pages-${VERSION}`;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith("lluvia-") && key !== STATIC && key !== PAGES) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

function isJournalPage(url) {
  return url.pathname === "/app/journal" || url.pathname.startsWith("/app/journal/");
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;  // the API, Supabase and media are never cached

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith((async () => {
      const cache = await caches.open(STATIC);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    })());
    return;
  }

  if (req.mode === "navigate" && isJournalPage(url)) {
    event.respondWith((async () => {
      const cache = await caches.open(PAGES);
      // One copy per page, whatever the query string (?entry=… is read in the browser).
      const key = new Request(url.origin + url.pathname);
      try {
        const res = await fetch(req);
        if (res.ok && res.type === "basic" && !res.redirected) cache.put(key, res.clone());
        return res;
      } catch (err) {
        const hit = (await cache.match(key)) || (await cache.match(new Request(url.origin + "/app/journal")));
        if (hit) return hit;
        throw err;
      }
    })());
  }
});
