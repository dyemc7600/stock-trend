// 앱 파일만 보관해 오프라인에서도 열리게 한다. 늘 새 파일을 먼저 받고, 안 되면 보관본을 쓴다.
const CACHE = "jagyeok-2";
const FILES = ["./", "app.js", "logic.js", "data-logistics.js", "data-realtor.js", "data-architect.js", "concepts-logistics.js", "concepts-realtor.js", "concepts-architect.js", "style.css", "manifest.webmanifest", "icon-192.png"];
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); });
self.addEventListener("activate", e => e.waitUntil((async () => {
  // 같은 주소(github.io)를 쓰는 다른 앱의 캐시는 건드리지 않는다
  for (const k of await caches.keys()) if (k.startsWith("jagyeok-") && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // 화면은 한 이름으로만 보관한다
    const key = e.request.mode === "navigate" ? "./" : e.request;
    try {
      const r = await fetch(e.request);
      if (r.ok) e.waitUntil(cache.put(key, r.clone()));
      return r;
    } catch (err) {
      const hit = await cache.match(key);
      if (hit) return hit;
      throw err;
    }
  })());
});
