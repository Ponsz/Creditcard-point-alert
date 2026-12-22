self.addEventListener("install", event => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("message", event => {
  if (event.data && event.data.type === "SHOW_LOCAL_NOTIFICATION") {
    const d = event.data;
    event.waitUntil(self.registration.showNotification(d.title, {
      body: d.body, tag: d.tag || "card-point-alert"
    }));
  }
});