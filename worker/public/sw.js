"use strict";
// Service worker for push in the installed dashboard (src/webpush.ts sends the messages).
// It only shows notifications and opens the dashboard when one is tapped; it does not cache
// or intercept any request, so the page loads exactly as without it.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { body: event.data ? event.data.text() : "" }; }
  // Every push must show a notification (iOS stops delivering to a page that shows none).
  event.waitUntil(self.registration.showNotification(d.title || "Lejebolig agent", {
    body: d.body || "",
    tag: d.tag || undefined,
    renotify: !!d.tag, // a newer push about the same listing replaces the older one, and still alerts
    silent: !!d.silent, // quiet hours
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    data: { url: d.url || "/" },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of windows) {
      if (new URL(w.url).origin !== url.origin) continue;
      await w.focus();
      w.postMessage({ type: "open", url: url.pathname + url.search }); // the open page shows the listing itself
      return;
    }
    await self.clients.openWindow(url.href);
  })());
});
