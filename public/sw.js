// Meloo service worker. Keeps the app's own files (scripts, styles, logos) so it opens quickly and installs as an app, and shows a
// friendly page when the network is gone. Pages and data are never stored: they belong to a signed-in person and stay on the server.
const CACHE = "meloo-static-v2";
// Tills the person chose to keep for offline use. Only those pages are ever stored, and signing out empties this.
const TILLS = "meloo-tills-v1";
const OFFLINE = "/offline.html";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.add(OFFLINE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== TILLS).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/brand/")) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; })));
    return;
  }
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then(async (res) => {
          // A till kept for offline use is refreshed whenever it loads normally.
          if (res.ok && url.pathname.startsWith("/pos/register/")) {
            const c = await caches.open(TILLS);
            if (await c.match(url.pathname)) await c.put(url.pathname, res.clone());
          }
          return res;
        })
        .catch(async () => (await (await caches.open(TILLS)).match(url.pathname)) || caches.match(OFFLINE)),
    );
  }
});

self.addEventListener("message", (e) => {
  const m = e.data || {};
  if (m.type === "keep-till" && typeof m.url === "string" && m.url.startsWith("/pos/register/")) {
    e.waitUntil(fetch(m.url, { credentials: "include" }).then((res) => (res.ok ? caches.open(TILLS).then((c) => c.put(m.url, res)) : undefined)));
  }
  if (m.type === "forget-tills") e.waitUntil(caches.delete(TILLS));
});
