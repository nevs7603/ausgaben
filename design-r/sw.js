const C='ausgaben-r';
const F=['./','index.html','en.html','ru.html','manifest.webmanifest','manifest.en.webmanifest','manifest.ru.webmanifest','icon.png','fonts/fredoka-latin-500-normal.woff2','fonts/fredoka-latin-700-normal.woff2','fonts/nunito-cyrillic-700-normal.woff2','fonts/pangolin-latin-400-normal.woff2','fonts/pangolin-cyrillic-400-normal.woff2'];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(F)))});
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
/* Netz zuerst; ohne Netz ODER bei Fehlerseite (z. B. Seite abgeschaltet) die gespeicherte App */
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const saved=()=>caches.open(C).then(c=>c.match(e.request,{ignoreSearch:true}));
  e.respondWith(fetch(e.request).then(async r=>{
    if(r.ok){const k=r.clone();caches.open(C).then(c=>c.put(e.request,k));return r}
    return await saved()||r;
  },async()=>await saved()||Response.error()));
});
