const CACHE_NAME = "ares-shell-v1";
const VOICE_CACHE_NAME = "ares-voice-models-v1";
const APP_SHELL = ["./", "./index.html", "./manifest.json", "./ares-icon.svg"];

function isAresVoiceModel(url) {
  if (url.origin !== "https://huggingface.co") return false;
  return /^\/rhasspy\/piper-voices\/resolve\/main\/ru\/ru_RU\/(?:ruslan|dmitri)\/medium\/ru_RU-(?:ruslan|dmitri)-medium\.onnx(?:\.json)?$/.test(url.pathname);
}

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith("ares-shell-") && key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  // Keep the large Russian Piper model in Cache Storage after its first
  // successful download. The cache is separate from the small app shell,
  // so shell updates never erase the user's downloaded voice.
  if (isAresVoiceModel(url)) {
    let cacheWrite = Promise.resolve();
    const responsePromise = (async () => {
      const cache = await caches.open(VOICE_CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok && (response.type === "cors" || response.type === "basic")) {
        cacheWrite = cache.put(request, response.clone()).catch(error => {
          console.warn("ARES voice model could not be cached:", error);
        });
      }
      return response;
    })();
    // Register the lifetime extension synchronously; do not make the
    // model response wait for the potentially large disk-cache write.
    event.waitUntil(responsePromise.then(() => cacheWrite));
    event.respondWith(responsePromise);
    return;
  }

  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put("./index.html", copy));
          }
          return response;
        })
        .catch(async () => (await caches.match(request)) || (await caches.match("./index.html")))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(cached => {
      if (cached) return cached;
      return fetch(request).then(response => {
        if (response.ok && response.type === "basic") {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});
