const CACHE_NAME = "bhadex-nexus-connection-pages-v8";
const APP_SHELL = ["/", "/styles.css", "/app.js", "/feature-studio.js", "/mesh-client.js", "/manifest.webmanifest", "/qrcode.min.js", "/index.html", "/connect.html", "/tools.html", "/offline.html", "/history.html", "/innovations.html", "/future-lab.html", "/next-dimension.html", "/help.html", "/orbit.html", "/orbit.css", "/orbit.js", "/connection-options.css", "/connection-options.js", "/online-pairing.html", "/qr-pairing.html", "/same-wifi.html", "/phone-hotspot.html", "/ethernet-usb.html", "/bluetooth-discovery.html", "/nfc-pairing.html", "/echoweave.html", "/lightweave.html", "/twinsync.html", "/pulsebridge.html", "/photonlink.html", "/motionkey.html", "/nearfield-map.html", "/portalcast.html", "/synapse-grid.html", "/nexus-engine.html", "/nexus-engine.css", "/nexus-engine.js"];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))
    ))
  );
  self.clients.claim();
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (event.request.mode === "navigate") {
    event.respondWith(fetch(event.request).then(response => {
      if (response && response.ok) caches.open(CACHE_NAME).then(cache => cache.put(event.request, response.clone()));
      return response;
    }).catch(() => caches.match(event.request).then(cached => cached || caches.match("/index.html"))));
    return;
  }
  event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request).then(response => {
    if (response && response.ok) caches.open(CACHE_NAME).then(cache => cache.put(event.request, response.clone()));
    return response;
  })));
});
