// GitHub Pages cannot set headers, so this Service Worker adds the two that isolate the main
// screen: the browser then lets its clock step by 5 µs, not 0.1 ms. It caches nothing.
// Only the page itself and its Workers pass through; the docs and all else are left alone.

const scope = new URL(self.registration.scope).pathname;

/// The pages right under the scope: "", index.html; not docs/
function isPage(url) {
  const { origin, pathname } = new URL(url);
  return origin === self.location.origin && pathname.startsWith(scope) && /^([^/]+\.html)?$/.test(pathname.slice(scope.length));
}

async function isolated(request) {
  const response = await fetch(request);
  if (!response.ok) return response;
  const headers = new Headers(response.headers);
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  headers.set("Cross-Origin-Embedder-Policy", "require-corp");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.destination === "worker" || (request.mode === "navigate" && isPage(request.url))) event.respondWith(isolated(request));
});
