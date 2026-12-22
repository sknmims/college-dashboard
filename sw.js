// Network first, so an update shows up on the next open. The saved copy is for when you're offline or the network is slow.
// The PDF and Excel readers in vendor/ are 80% of the download, so they are saved the first time a file needs them.
const V = "college-4", SHELL = ["./", "index.html", "style.css", "look.js", "app.js", "lib/parse.js", "lib/plan.js", "lib/sync.js", "lib/folders.js", "manifest.webmanifest", "fonts/anybody.woff2", "fonts/manrope.woff2", "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png"];
const HOME = new URL("./", location).pathname; let slow = false;
self.addEventListener("install", e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V && k.startsWith("college-")).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url); if (u.origin !== location.origin) return;
  if (e.request.method === "POST" && u.pathname.endsWith("/share")) return e.respondWith((async () => {
    const c = await caches.open("inbox"); let n = 0;
    for (const f of (await e.request.formData()).getAll("files")) if (f.size) await c.put(`inbox/${Date.now()}-${n++}`, new Response(f, { headers: { "x-name": encodeURIComponent(f.name) } }));
    return Response.redirect("./?shared", 303);
  })());
  if (e.request.method !== "GET" || u.pathname.includes("/private/")) return;
  e.respondWith((async () => {
    const page = e.request.mode === "navigate" && [HOME, HOME + "index.html"].includes(u.pathname), key = page ? "index.html" : e.request;
    const c = await caches.open(V), had = await c.match(key, { ignoreSearch: true });
    // Readers, fonts and icons only change when V does. After a slow or failed page, its other files come from the saved copy too, so old and new never mix.
    if (had && (slow && !page || /\/(vendor|fonts|icons)\//.test(u.pathname))) return had;
    try {
      const get = fetch(e.request, { cache: "no-cache" }), r = await (page && had ? Promise.race([get, new Promise((_, no) => setTimeout(no, 3000))]) : get);
      if (page) slow = false; if (r.ok && !u.search) c.put(key, r.clone()); return r;
    } catch (x) { if (page) slow = true; if (had) return had; throw x; }
  })());
});
