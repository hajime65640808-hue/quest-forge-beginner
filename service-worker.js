const CACHE = "quest-forge-v3-static-v1";
const ASSETS = ["/", "/index.html", "/styles.css", "/app.js", "/cloud.js", "/vendor/supabase.js", "/manifest.webmanifest", "/icon.svg"];
self.addEventListener("install", event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting())));
self.addEventListener("activate", event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  event.respondWith(fetch(event.request).then(response => { const copy=response.clone(); caches.open(CACHE).then(cache=>cache.put(event.request,copy)); return response; }).catch(()=>caches.match(event.request).then(r=>r||caches.match("/index.html"))));
});
self.addEventListener("push", event => {
  const data = event.data?.json?.() || { title:"QUEST FORGE 3", body:event.data?.text?.() || "次のクエストを確認しましょう。", url:"/" };
  event.waitUntil(self.registration.showNotification(data.title, { body:data.body, icon:"/icon.svg", badge:"/icon.svg", tag:data.tag||"quest-forge", data:{url:data.url||"/"}, renotify:true }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const url = event.notification.data?.url || "/";
  event.waitUntil(self.clients.matchAll({type:"window",includeUncontrolled:true}).then(clients => { for (const client of clients) { if ("focus" in client) { client.navigate(url); return client.focus(); } } return self.clients.openWindow(url); }));
});
