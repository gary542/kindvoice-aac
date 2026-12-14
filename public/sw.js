/* KindVoice AAC Offline Audio Service Worker */
const AUDIO_CACHE_VERSION = "eve-static-mp3-v2";
const AUDIO_CACHE_NAME = `kindvoice-audio-static-${AUDIO_CACHE_VERSION}`;
const SHELL_CACHE_NAME = "kindvoice-shell-v2";

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    (async () => {
      try {
        const shellCache = await caches.open(SHELL_CACHE_NAME);
        await shellCache.addAll(["/manifest.json", "/icon.svg"]);
      } catch {
        // Non-fatal
      }
      // Background-precache all static `/audio/*.mp3` clips listed in `/audio/manifest.json`
      try {
        const manifestRes = await fetch("/audio/manifest.json", {
          cache: "no-store",
        });
        if (!manifestRes.ok) return;
        const manifest = await manifestRes.json();
        const files = Array.isArray(manifest?.files) ? manifest.files : [];
        if (files.length === 0) return;

        const audioCache = await caches.open(AUDIO_CACHE_NAME);
        // Fetch in small polite batches so initial load stays snappy on iPads
        const BATCH_SIZE = 12;
        for (let i = 0; i < files.length; i += BATCH_SIZE) {
          const batch = files.slice(i, i + BATCH_SIZE);
          await Promise.all(
            batch.map(async (rawUrl) => {
              try {
                const url = `${rawUrl}?v=${encodeURIComponent(AUDIO_CACHE_VERSION)}`;
                const existing = await audioCache.match(url);
                if (!existing) {
                  const res = await fetch(url);
                  if (res.ok) {
                    await audioCache.put(url, res);
                  }
                }
              } catch {
                // Skip individual transient failures; runtime fetch will still cache on demand
              }
            })
          );
        }
      } catch {
        // Offline or manifest unavailable during install
      }
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(
            (key) =>
              key !== AUDIO_CACHE_NAME &&
              key !== SHELL_CACHE_NAME &&
              key !== `kindvoice-static-audio-${AUDIO_CACHE_VERSION}`
          )
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Cache-first for all pre-generated static `/audio/*` clips AND cached custom Eve clips!
  if (
    url.pathname.startsWith("/audio/") ||
    (url.pathname === "/api/audio/custom" && url.searchParams.has("blob"))
  ) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(AUDIO_CACHE_NAME);
        const cached = await cache.match(request);
        if (cached) return cached;

        const networkRes = await fetch(request);
        if (networkRes && networkRes.ok) {
          cache.put(request, networkRes.clone()).catch(() => {});
        }
        return networkRes;
      })()
    );
  }
});
