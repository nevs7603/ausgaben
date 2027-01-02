/* Die ganze App liegt auf dem Gerät. Gestartet wird immer von dort, auch ohne Netz
   oder wenn die Webseite abgeschaltet ist. Bei jeder Änderung V hochzählen. */
const V='tutor-v11';
const F=['./','index.html','app.css','app.js','manifest.webmanifest','icon-180.png','icon-192.png','icon-512.png',
 'lib/katex.min.css','lib/katex.min.js','lib/auto-render.min.js','lib/pdf.min.js','lib/pdf.worker.min.js','lib/jspdf.umd.min.js',
 ...["KaTeX_AMS-Regular","KaTeX_Caligraphic-Bold","KaTeX_Caligraphic-Regular","KaTeX_Fraktur-Bold","KaTeX_Fraktur-Regular","KaTeX_Main-Bold","KaTeX_Main-BoldItalic","KaTeX_Main-Italic","KaTeX_Main-Regular","KaTeX_Math-BoldItalic","KaTeX_Math-Italic","KaTeX_SansSerif-Bold","KaTeX_SansSerif-Italic","KaTeX_SansSerif-Regular","KaTeX_Script-Regular","KaTeX_Size1-Regular","KaTeX_Size2-Regular","KaTeX_Size3-Regular","KaTeX_Size4-Regular","KaTeX_Typewriter-Regular"].map(f=>'lib/fonts/'+f+'.woff2')];
self.addEventListener('install',e=>e.waitUntil((async()=>{
  const c=await caches.open(V);
  await c.addAll(F.map(u=>new Request(u,{cache:'reload'})));
  await self.skipWaiting();
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const k of await caches.keys())if(k.startsWith('tutor-')&&k!==V)await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET'||!e.request.url.startsWith(self.registration.scope))return;
  e.respondWith((async()=>{
    const c=await caches.open(V);
    const hit=await c.match(e.request,{ignoreSearch:true})||(e.request.mode==='navigate'&&await c.match('index.html'));
    return hit||fetch(e.request);
  })());
});
