/* RALPH service worker — keeps the app shell available offline.
   Never caches Supabase traffic: the database is the source of truth. */
const VERSION = "ralph-v2"; // bump to drop cached icons and shell
const SCOPE = new URL(self.registration.scope).pathname; // e.g. /ralph/
const SHELL = [SCOPE, `${SCOPE}offline.html`, `${SCOPE}manifest.webmanifest`, `${SCOPE}icons/icon-192.png`];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Reminder notifications (sent by the ralph-push Edge Function). iPhone requires every push to show
// a notification, so this always shows one, even if the message can't be read.
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "RALPH", {
      body: data.body || "",
      tag: data.tag,
      icon: `${SCOPE}icons/icon-192.png`,
      data: { url: new URL(data.url || "", self.registration.scope).href },
    }),
  );
});

// Tapping a notification opens the app on the right page (reusing an open window if there is one).
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || self.registration.scope;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (windows) => {
      const open = windows.find((w) => w.url.startsWith(self.registration.scope));
      if (open) {
        await open.focus();
        if ("navigate" in open) return open.navigate(url).catch(() => undefined);
        return undefined;
      }
      return self.clients.openWindow(url);
    }),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE)) return;

  // Hashed build assets never change: cache-first.
  if (url.pathname.includes("/_next/static/") || url.pathname.includes("/icons/") || url.pathname.endsWith(".woff2")) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(VERSION).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }

  // Pages: network first, fall back to the cached page, then the app shell, then the offline page.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(async () => (await caches.match(req)) || (await caches.match(SCOPE)) || caches.match(`${SCOPE}offline.html`)),
    );
  }
});
