// Keeps Lucid's own page files so the page and the sample still open when offline.
// It caches same-origin GET requests only, and never anything with an Authorization header.
// The agreement text is never in a request, so it is never cached.
const CACHE = "lucid-shell-v2";
const SHELL = [
  "./", "index.html", "settings.html", "site-owners.html", "about.html", "styles.css", "favicon.svg",
  "app.js", "settings.js", "owners.js", "site.js", "consent-card.js", "findings.js", "model-test.js",
  "agreement-store.js", "agreement-reads.js", "verify-quotes.js", "sample-agreement.js", "recorded-sample.js", "site-actions.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin || request.headers.has("Authorization")) {
    return;
  }
  event.respondWith(
    fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(request, copy));
      }
      return response;
    }).catch(() => caches.match(request, { ignoreSearch: true })),
  );
});
