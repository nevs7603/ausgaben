'use strict';
const $=id=>document.getElementById(id);
const el=(tag,cls,text)=>{const d=document.createElement(tag);if(cls)d.className=cls;if(text!==undefined)d.textContent=text;return d};
const svg=d=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+d+'</svg>';
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const store={get(k){try{return localStorage.getItem(k)||''}catch{return''}},set(k,v){try{localStorage.setItem(k,v)}catch{}}};

/* 1000 Einheiten = 210 mm */
const SIZES={a4:[1000,1414],a4q:[1414,1000],a5:[705,1000],a3:[1414,2000]};
const INKS={ink:['#1b2a4a','#f1f1f4'],blue:['#1d66dc','#74adff'],red:['#d92b35','#ff7c78'],green:['#14804a','#5fd68f'],gray:['#7b8290','#a6adb9']};
const MARKS={yellow:['#ffef6b','#6b5f0c'],lime:['#bff29a','#2f5c1b'],sky:['#b3e0ff','#1c4a69'],pink:['#ffc4dc','#6c2747'],peach:['#ffd6a3','#6b431a']};
const COVERS=['#3b7de0','#e0574f','#e3a11b','#2f9e63','#8a63d2','#2c9db3'];
const blank=(style='kariert',size='a4',bg=null)=>({id:uid(),style,size,bg,images:[],strokes:[]});

/* Dieselbe App läuft an zwei Orten: als Seite/Home-Bildschirm-App (Antworten über API-Schlüssel)
   und als Artifact in Claude (Antworten über das Abo, Notizen im Claude-Konto). */
const inClaude=!!window.claude?.use;
const LINKS={home:'https://nevs7603.github.io/ausgaben/tutor/',claude:'https://claude.ai/artifact/DU1gE2B9iYUuJwe9Vh1uKs'};
const cap=n=>inClaude?Promise.resolve(window.claude.use(n)).catch(()=>null):Promise.resolve(null);
const within=(p,ms)=>Promise.race([p,new Promise(r=>setTimeout(()=>r(undefined),ms))]);

/* ---------- Speicher ---------- */
const dbp=new Promise(res=>{try{const r=indexedDB.open('tutor',1);r.onupgradeneeded=()=>r.result.createObjectStore('s');r.onsuccess=()=>res(r.result);r.onerror=()=>res(null)}catch{res(null)}});
async function tx(mode,fn){
  const db=await dbp;if(!db)return;
  return new Promise((res,rej)=>{const t=db.transaction('s',mode),o=t.objectStore('s'),log=[];
    const w=!inClaude||mode==='readonly'?o:{put:(v,k)=>{log.push([k,1]);return o.put(v,k)},delete:k=>{log.push([k,-1]);return o.delete(k)},clear:()=>{log.push(['*',-1]);return o.clear()}};
    const r=fn(w);t.oncomplete=()=>{if(log.length)changed(log);res(r&&r.result)};t.onerror=t.onabort=()=>rej(t.error)});
}
const rawGet=k=>tx('readonly',s=>s.get(k));
const rawPut=async(k,v)=>{const db=await dbp;if(db)return new Promise(res=>{const t=db.transaction('s','readwrite'),o=t.objectStore('s');v===undefined?o.delete(k):o.put(v,k);t.oncomplete=t.onerror=t.onabort=()=>res()})};
const get=async k=>{if(inClaude)await fetchNew(k);return rawGet(k)};
const write=fn=>tx('readwrite',fn).catch(()=>toast('Speichern hat nicht geklappt. Ist der Speicher voll?'));
const put=(k,v)=>write(s=>{s.put(v,k)});
const del=(...ks)=>write(s=>{ks.forEach(k=>s.delete(k))});

/* ---------- Abgleich mit dem Claude-Konto (nur in Claude) ----------
   Jeder Eintrag hat einen Zeitstempel (negativ = gelöscht). Der neuere Stand gewinnt.
   mine = Stand auf diesem Gerät, theirs = Stand im Konto, seen = Kontostand beim letzten Abgleich */
let mine={},theirs={},seen={},col=null,assets=null,linked=false,pushing=false,pushTimer=0;
const todo=new Set(),newer=k=>Math.abs(theirs[k]||0)>Math.abs(mine[k]||0);
const keepStamps=()=>rawPut('sync',{mine,seen});
function changed(log){
  const t=Date.now();
  for(const [k,d] of log){if(k==='*'){for(const x in mine)if(mine[x]>0){mine[x]=-t;todo.add(x)}}else if(k!=='sync'&&k!=='doc'){mine[k]=d*t;todo.add(k)}}
  keepStamps();clearTimeout(pushTimer);pushTimer=setTimeout(push,1500);
}
const pack=async v=>{
  const t=JSON.stringify(v,(k,x)=>{if(!(x instanceof Float32Array))return x;const q=[];for(let i=0;i<x.length;i++){const m=i%3===2?100:10,a=Math.round(x[i]*m);q.push(i<3?a:a-Math.round(x[i-3]*m))}return{q}});
  if(!window.CompressionStream)return'-'+t;
  const b=new Uint8Array(await new Response(new Blob([t]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());let o='';for(let i=0;i<b.length;i+=8192)o+=String.fromCharCode(...b.subarray(i,i+8192));return'z'+btoa(o);
};
const unpack=async s=>{
  let t=s.slice(1);if(s[0]==='z')t=await new Response(new Blob([Uint8Array.from(atob(t),c=>c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  return JSON.parse(t,(k,x)=>{if(!x||!Array.isArray(x.q)||Object.keys(x).length!==1)return x;const o=new Float32Array(x.q.length),c=[0,0,0];x.q.forEach((d,i)=>{c[i%3]+=d;o[i]=c[i%3]/(i%3===2?100:10)});return o});
};
const PART=180000,toUrl=b=>new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=rej;r.readAsDataURL(b)});
const toBlob=u=>{const [h,d]=u.split(','),b=atob(d);return new Blob([Uint8Array.from(b,c=>c.charCodeAt(0))],{type:h.slice(5).split(';')[0]})};
async function cloudGet(k){
  const s=await col.doc(k).get();if(!s.exists)return;const d=s.data();
  if(d.asset)return toUrl(await (await fetch('/_blob/'+d.asset)).blob());
  const rest=await Promise.all(Array.from({length:d.n-1},(_,i)=>col.doc(k+'~'+(i+1)).get()));
  return unpack(d.d+rest.map(x=>x.data().d).join(''));
}
const pulls=new Map();
async function fetchNew(k){
  if(!linked||!newer(k)||theirs[k]<0)return;
  if(!pulls.has(k))pulls.set(k,(async()=>{try{const v=await cloudGet(k);if(v!==undefined){await rawPut(k,v);mine[k]=seen[k]=theirs[k];keepStamps()}}catch{}pulls.delete(k)})());
  return pulls.get(k);
}
async function cloudPut(k,v){
  if(k.startsWith('img:')){if(!assets)throw 0;const a=await assets.upload(toBlob(v));return col.doc(k).set({asset:a.id})}
  const s=await pack(v),n=Math.max(1,Math.ceil(s.length/PART));
  for(let i=1;i<n;i++)await col.doc(k+'~'+i).set({d:s.slice(i*PART,(i+1)*PART)});
  await col.doc(k).set({n,d:s.slice(0,PART)});
}
async function cloudDel(k){const s=await col.doc(k).get();if(!s.exists)return;const d=s.data();if(d.asset)await assets?.delete(d.asset).catch(()=>{});for(let i=1;i<(d.n||1);i++)await col.doc(k+'~'+i).delete();await col.doc(k).delete()}
/* Ordnerliste: wurde auf zwei Geräten geändert, bleiben alle Notizbücher beider Seiten erhalten */
function joinLib(a,b){
  const out={folders:a.folders.map(f=>({...f,books:[...f.books]}))},have=new Set(out.folders.flatMap(f=>f.books.map(x=>x.id)));
  for(const f of b.folders){const extra=f.books.filter(x=>!have.has(x.id)&&!((mine['book:'+x.id]||0)<0)),t=out.folders.find(x=>x.id===f.id);if(t)t.books.push(...extra);else if(extra.length||!f.books.length)out.folders.push({...f,books:extra})}
  return out;
}
let cloudNote='';
async function readIndex(){const s=await col.doc('index').get();if(s.metadata?.fromCache)throw{code:'unavailable'};theirs=s.exists?{...s.data().k}:{}}
async function push(){
  if(!linked||pushing||!todo.size)return;pushing=true;
  try{
    await readIndex();const list=[...todo].sort((a,b)=>(a==='lib')-(b==='lib'));let n=0;
    for(const k of list){
      const at=mine[k];
      if(k==='lib'&&theirs.lib&&theirs.lib!==seen.lib){const other=await cloudGet('lib');if(other){lib=joinLib(lib,other);mine.lib=Date.now();await rawPut('lib',lib);if(!$('lib').hidden)showLib()}}
      else if(newer(k)){todo.delete(k);continue}
      if(at<0){if(theirs[k])await cloudDel(k)}else{const v=await rawGet(k);if(v===undefined){todo.delete(k);continue}await cloudPut(k,v)}
      theirs[k]=seen[k]=mine[k]===at||k==='lib'?mine[k]:at;if(mine[k]===theirs[k])todo.delete(k);
      if(++n%15===0)await col.doc('index').set({k:theirs});
    }
    await col.doc('index').set({k:theirs});keepStamps();cloudNote='';
  }catch(e){cloudNote=e?.code==='quota_exceeded'?'Der Speicher in Claude ist voll. Lösche alte Notizbücher oder sichere sie als Datei.':'Zuletzt nicht mit Claude abgeglichen. Das wird nachgeholt.';if(e?.code==='quota_exceeded')toast(cloudNote);else{clearTimeout(pushTimer);pushTimer=setTimeout(push,20000)}}
  pushing=false;
}
async function link(){
  const old=await rawGet('sync').catch(()=>null);if(old){mine=old.mine||{};seen=old.seen||{}}
  const [db,user,as]=await Promise.all([cap('db'),cap('user'),cap('assets')]);const id=await user?.id?.();
  if(!db||!id){cloudNote='Der Speicher in Claude ist hier nicht erreichbar. Notizen liegen nur auf diesem Gerät, sichere sie als Datei.';return false}
  assets=as;col=db.collection('data/users/'+id);
  for(let i=0;;i++){try{await readIndex();break}catch(e){if(i>4){cloudNote='Claude ist gerade nicht erreichbar. Notizen liegen vorerst nur auf diesem Gerät.';return false}await new Promise(r=>setTimeout(r,1500))}}
  linked=true;
  for(const k in theirs)if(theirs[k]<0&&newer(k)){await rawPut(k);mine[k]=seen[k]=theirs[k]}
  for(const k in mine)if(Math.abs(mine[k])>Math.abs(theirs[k]||0))todo.add(k);
  if(todo.size)setTimeout(push,800);return true;
}

let lib={folders:[]},folder=null,book=null,pages=[],cur=0;
const saveLib=()=>put('lib',lib);
/* Nur geänderte Blätter werden gespeichert, und erst in einer Schreibpause */
const dirty=new Set();let saveTimer=0;
function touch(pg){if(pg)dirty.add(pg);clearTimeout(saveTimer);saveTimer=setTimeout(()=>{activeId===null?flush():touch()},900)}
function flush(){
  clearTimeout(saveTimer);if(!book)return Promise.resolve();
  const list=[...dirty];dirty.clear();const b=book,ids=pages.map(p=>p.id),c=cur;
  b.count=ids.length;b.at=Date.now();
  return write(s=>{for(const p of list)if(ids.includes(p.id))s.put(p,'page:'+p.id);s.put({ids,cur:c},'book:'+b.id);s.put(lib,'lib')});
}
addEventListener('pagehide',()=>flush());
document.addEventListener('visibilitychange',()=>{if(document.hidden){flush();if(live)setLive(false)}});

function bounds(p,w){let a=1e9,b=1e9,c=-1e9,d=-1e9;for(let i=0;i<p.length;i+=3){if(p[i]<a)a=p[i];if(p[i]>c)c=p[i];if(p[i+1]<b)b=p[i+1];if(p[i+1]>d)d=p[i+1]}const m=w+2;return[a-m,b-m,c+m,d+m]}
/* k = Stiftart, d = Linienart, s = Druckempfindlichkeit. Fehlen sie, ist es der normale Füller wie bisher. */
const makeStroke=(t,c,w,p,o={})=>{p=Float32Array.from(p);const x={t,c,w,p,b:bounds(p,t==='marker'?w/2:o.k==='brush'?w*1.9:w)};
  if(o.k&&o.k!=='fountain')x.k=o.k;if(o.d)x.d=o.d;if(o.s!=null&&o.s!==1)x.s=o.s;return x};
/* Notizbücher aus der alten Version übernehmen */
async function convert(id,old){
  const puts=[],ids=[];
  for(const o of old.pages){
    const pg=blank(o.style,o.size);ids.push(pg.id);
    const asset=src=>{const k=uid();puts.push(['img:'+k,src]);return k};
    if(o.bg)pg.bg=asset(o.bg);
    pg.images=(o.images||[]).map(m=>({img:asset(m.src),x:m.x,y:m.y,w:m.w,h:m.h}));
    pg.strokes=(o.strokes||[]).map(s=>Array.isArray(s)?makeStroke('pen','ink',3,s.flat()):s);
    puts.push(['page:'+pg.id,pg]);
  }
  const doc={ids,cur:old.cur||0};
  await tx('readwrite',s=>{puts.forEach(([k,v])=>s.put(v,k));s.put(doc,'book:'+id)});
  return doc;
}
async function bookDoc(id){const d=await get('book:'+id);return d&&d.pages?convert(id,d):d}
async function loadPages(id){
  const d=await bookDoc(id);if(!d||!d.ids||!d.ids.length)return{pages:[blank()],cur:0,fresh:true};
  const list=await Promise.all(d.ids.map(k=>get('page:'+k)));
  const ok=list.filter(Boolean);return{pages:ok.length?ok:[blank()],cur:clamp(d.cur||0,0,Math.max(0,ok.length-1))};
}
async function start(){
  if(inClaude){
    $('empty').hidden=false;$('empty').replaceChildren(el('p','','Notizen werden geladen …'));
    const go=link(),ok=await within(go,9000);if(ok===undefined)go.then(async y=>{if(y&&newer('lib')&&!book){const r=await cloudGet('lib');if(r){lib=joinLib(lib,r);saveLib();showLib()}}});
  }
  const l=await get('lib').catch(()=>null);
  if(l)lib=l;else{
    const old=await get('doc').catch(()=>null);
    if(old&&old.pages){const b={id:uid(),name:'Mein Notizbuch',count:old.pages.length};await convert(b.id,old);lib.folders.push({id:uid(),name:'Meine Unterlagen',books:[b]});await saveLib()}
  }
  if(!await dbp)toast('Dieser Browser speichert nichts. Ist der private Modus an?');
  navigator.storage?.persist?.();
  showLib();resume();
}

/* ---------- Bilder ---------- */
const imgs=new Map();
function getImg(id){
  let e=imgs.get(id);
  if(!e){e={img:new Image(),ok:false};e.ready=get('img:'+id).then(src=>{if(!src)return;e.img.src=src;return e.img.decode().catch(()=>{})}).then(()=>{e.ok=e.img.width>0;if(e.ok)repaintWith(id)});imgs.set(id,e)}
  return e;
}
const imgsOf=pg=>[...(pg.bg?[pg.bg]:[]),...pg.images.map(m=>m.img)];
const loaded=pg=>Promise.all(imgsOf(pg).map(id=>getImg(id).ready));
function repaintWith(id){els.forEach(p=>{if(p.ctx&&imgsOf(p.pg).includes(id))paint(p)})}

/* ---------- Zeichnen ---------- */
const isDark=()=>store.get('paper')==='dunkel';
const colorOf=(s,dark)=>s.c[0]==='#'?s.c:((s.t==='marker'?MARKS:INKS)[s.c]||INKS.ink)[dark?1:0];
const widthAt=(s,p)=>{
  if(s.t==='marker'||s.d||s.k==='ball')return s.w;const g=s.s??1;
  return Math.round(s.w*(s.k==='brush'?1.4*Math.max(.15,1+g*(2*p-1)*.95):1+g*(.9*p-.45))*4)/4;
};
const DASHES=[null,[3.5,2.8],[0,2.6],[5,2.6,0,2.6]];
/* Zeichnet die Abschnitte a bis b-1 eines Strichs. Gleich breite Stücke gehen in einem Zug. */
function ink(c,s,dark,a=1,b=s.p.length/3,last=true){
  const P=s.p,n=P.length/3;
  c.strokeStyle=c.fillStyle=colorOf(s,dark);c.lineCap=c.lineJoin='round';
  c.globalCompositeOperation=s.t==='marker'?(dark?'lighten':'darken'):'source-over';
  if(n===1){c.beginPath();c.arc(P[0],P[1],widthAt(s,P[2])/2,0,7);c.fill();return}
  let x=P[0],y=P[1];if(a>1){const i=3*a;x=(P[i-6]+P[i-3])/2;y=(P[i-5]+P[i-2])/2}
  if(s.d){
    c.setLineDash(DASHES[s.d].map(v=>Math.max(.1,v*s.w)));let len=0;
    for(let i=1;i<a;i++)len+=Math.hypot(P[3*i]-P[3*i-3],P[3*i+1]-P[3*i-2]);
    if(a>1)len-=Math.hypot(P[3*a-3]-x,P[3*a-2]-y);c.lineDashOffset=len;
  }
  let w=widthAt(s,P[3*a-1]);c.lineWidth=w;c.beginPath();c.moveTo(x,y);
  for(let i=a;i<b;i++){
    const j=3*i,q=widthAt(s,P[j+2]);
    if(q!==w){c.stroke();c.beginPath();c.moveTo(x,y);c.lineWidth=w=q}
    x=(P[j-3]+P[j])/2;y=(P[j-2]+P[j+1])/2;c.quadraticCurveTo(P[j-3],P[j-2],x,y);
  }
  if(last)c.lineTo(P[3*n-3],P[3*n-2]);
  c.stroke();if(s.d){c.setLineDash([]);c.lineDashOffset=0}
}
const cross=(a,b)=>a[0]<b[2]&&a[2]>b[0]&&a[1]<b[3]&&a[3]>b[1];
function render(c,pg,k,{dark=false,clip=null,skip=null,strokes=true}={}){
  const [w,h]=SIZES[pg.size];
  c.setTransform(k,0,0,k,0,0);c.save();
  if(clip){c.beginPath();c.rect(clip[0],clip[1],clip[2]-clip[0],clip[3]-clip[1]);c.clip()}
  c.globalCompositeOperation='source-over';c.fillStyle=dark?'#26282e':'#fff';c.fillRect(0,0,w,h);
  if(pg.style!=='leer'){
    const step=(pg.style==='liniert'?8:5)*1000/210;c.strokeStyle=dark?'#3b3f48':'#d3dcea';c.lineWidth=1;c.beginPath();
    if(pg.style==='kariert')for(let x=step;x<w;x+=step){c.moveTo(x,0);c.lineTo(x,h)}
    for(let y=step;y<h;y+=step){c.moveTo(0,y);c.lineTo(w,y)}c.stroke();
  }
  if(pg.bg){const e=getImg(pg.bg);if(e.ok){const q=Math.min(w/e.img.width,h/e.img.height);c.drawImage(e.img,(w-e.img.width*q)/2,0,e.img.width*q,e.img.height*q)}}
  for(const m of pg.images){if(skip&&skip.has(m))continue;const e=getImg(m.img);if(e.ok)c.drawImage(e.img,m.x,m.y,m.w,m.h)}
  if(strokes)for(const s of pg.strokes){if((skip&&skip.has(s))||(clip&&!cross(s.b,clip)))continue;ink(c,s,dark)}
  c.restore();
}

/* ---------- Blattstapel ---------- */
const stage=$('stage'),stack=$('pages');
let els=[],tops=[],paper=null,ctx=null,W=1000,H=1414,zoom=1,activeId=null;
const ov=document.createElement('canvas');ov.id='ov';const octx=ov.getContext('2d');
const density=pg=>{const [w,h]=SIZES[pg.size];return Math.min(Math.max(1.25,devicePixelRatio||1),2,Math.sqrt(5.7e6/(w*h)))};
function paint(p,strokes=true){
  const [w,h]=SIZES[p.pg.size],k=density(p.pg),c=p.canvas;p.todo=null;
  if(c.width!==Math.round(w*k)){c.width=Math.round(w*k);c.height=Math.round(h*k);p.ctx=c.getContext('2d',{alpha:false});p.k=k}
  render(p.ctx,p.pg,k,{dark:isDark(),skip:p===paper&&drag?sel?.set:null,strokes});
}
/* Blätter in kleinen Häppchen zeichnen (wenige ms pro Bild), damit das Scrollen nicht stockt */
const queue=new Set();let pumping=false;
function pump(){
  if(activeId===null){
    let best=null,d=1e9;const mid=stage.scrollTop+stage.clientHeight/2,end=performance.now()+5;
    for(const p of queue){const q=Math.abs(tops[p.i]+p.h/2-mid);if(q<d){d=q;best=p}}
    if(best){
      if(!best.ctx){paint(best,false);best.todo={list:best.pg.strokes,i:0,dark:isDark()}}
      const t=best.todo;
      if(t){best.ctx.setTransform(best.k,0,0,best.k,0,0);while(t.i<t.list.length&&performance.now()<end)ink(best.ctx,t.list[t.i++],t.dark);best.ctx.globalCompositeOperation='source-over';if(t.i>=t.list.length)best.todo=null}
      if(!best.todo)queue.delete(best);
    }
  }
  if(queue.size)requestAnimationFrame(pump);else pumping=false;
}
const io=new IntersectionObserver(list=>{for(const e of list){const p=e.target.p;if(!p)continue;
  if(e.isIntersecting){if(!p.ctx)queue.add(p)}else{queue.delete(p);if(p!==paper&&p.ctx){p.canvas.width=p.canvas.height=0;p.ctx=p.todo=null}}}
  if(queue.size&&!pumping){pumping=true;requestAnimationFrame(pump)}},{root:stage,rootMargin:'70% 0px'});
function build(){
  clearSel();io.disconnect();queue.clear();const old=new Map(els.map(p=>[p.pg,p]));
  els=pages.map((pg,i)=>{let p=old.get(pg);if(!p){const d=el('div','paper'),c=document.createElement('canvas');c.width=c.height=0;d.append(c);p={pg,d,canvas:c,ctx:null};d.p=p}p.i=i;return p});
  stack.replaceChildren(...els.map(p=>p.d));fit();els.forEach(p=>io.observe(p.d));
  if(paper&&!els.includes(paper))paper=null;pullText();
}
function fit(){
  const base=Math.max(220,Math.min(stage.clientWidth-44,920));
  for(const p of els){const [w,h]=SIZES[p.pg.size];p.w=Math.round(Math.min(base*zoom*w/1000,w>1000?base*zoom:1e9));p.h=Math.round(p.w*h/w);p.d.style.width=p.w+'px';p.d.style.height=p.h+'px'}
  let t=16;tops=els.map(p=>{const y=t;t+=p.h+18;return y});
}
function refit(){if(!book||!els.length)return;const p=els[cur],r=(stage.scrollTop-tops[cur])/p.h;fit();stage.scrollTop=tops[cur]+r*p.h}
let lastW=0;new ResizeObserver(()=>{if(stage.clientWidth!==lastW){lastW=stage.clientWidth;refit()}}).observe(stage);
function activate(i){
  cur=i;const p=els[i];pageNo();if(p===paper&&p.ctx&&!p.todo)return;
  clearSel();clearMarks();paper=p;[W,H]=SIZES[p.pg.size];queue.delete(p);if(!p.ctx||p.todo)paint(p);ctx=p.ctx;
  ov.width=p.canvas.width;ov.height=p.canvas.height;octx.setTransform(p.k,0,0,p.k,0,0);p.d.append(ov);
}
const pageNo=()=>{$('pageno').textContent=(cur+1)+' / '+pages.length};
function visible(){const mid=stage.scrollTop+stage.clientHeight/2;let i=0;while(i<els.length-1&&tops[i+1]-9<mid)i++;return i}
stage.addEventListener('scroll',()=>{if(!book||activeId!==null)return;const i=visible();if(i!==cur){cur=i;pageNo()}},{passive:true});
const goTo=(i,smooth)=>stage.scrollTo({top:tops[i]-16,behavior:smooth?'smooth':'auto'});
/* Nur den betroffenen Bereich neu zeichnen */
function redraw(pg,clip,skip){const p=els.find(e=>e.pg===pg);if(p&&p.todo){queue.delete(p);paint(p)}else if(p&&p.ctx)render(p.ctx,pg,p.k,{dark:isDark(),clip,skip})}
function insertPages(at,list){pages.splice(at,0,...list);cur=at;build();pageNo();list.forEach(touch);touch();goTo(at,true)}
function removePage(pg){
  if(pages.length===1){insertPages(0,[blank()]);}
  const i=pages.indexOf(pg);pages.splice(i,1);cur=clamp(cur>i?cur-1:cur,0,pages.length-1);build();pageNo();touch();
  const b=book;
  toast('Blatt gelöscht','Rückgängig',()=>{if(book!==b)return;insertPages(Math.min(i,pages.length),[pg])});
}

/* ---------- Rückgängig ---------- */
let undos=[],redos=[];
const snap=pg=>({pg,strokes:pg.strokes,images:pg.images});
function remember(pg){undos.push(snap(pg));if(undos.length>150)undos.shift();redos=[];undoState()}
const undoState=()=>{$('undo').disabled=!undos.length;$('redo').disabled=!redos.length};
function travel(from,to){
  const s=from.pop();if(!s)return;clearSel();clearMarks();
  if(pages.includes(s.pg)){to.push(snap(s.pg));s.pg.strokes=s.strokes;s.pg.images=s.images;redraw(s.pg);touch(s.pg);const i=pages.indexOf(s.pg),t=tops[i];if(t>stage.scrollTop+stage.clientHeight||t+els[i].h<stage.scrollTop)goTo(i,true)}
  undoState();
}
/* Knöpfe reagieren beim Berühren, nicht erst beim Loslassen. touchstart wird abgefangen,
   weil iPadOS schnelle Tipps sonst als Doppeltipp deutet und den zweiten verschluckt. */
const quiet=b=>{b.dataset.quiet='1';b.addEventListener('touchstart',e=>e.preventDefault(),{passive:false})};
/* Alle übrigen Knöpfe und Schalter (Einstellungen, Menüs, Dialoge, Ablage): Ein Tipp wird beim Abheben sofort
   ausgeführt. Sonst hält iPadOS ihn zurück oder verschluckt den nächsten als Doppeltipp. Wischen zählt nicht. */
{let start=null;
 addEventListener('touchstart',e=>{const t=e.touches[0];start=e.touches.length===1?{x:t.clientX,y:t.clientY,at:e.timeStamp,el:e.target.closest?.('button,label.sw,input[type=checkbox]')}:null},{capture:true,passive:true});
 addEventListener('touchend',e=>{const s=start,t=e.changedTouches[0];start=null;
   if(!s?.el||s.el.disabled||s.el.dataset.quiet||!e.cancelable||e.timeStamp-s.at>700||Math.hypot(t.clientX-s.x,t.clientY-s.y)>12)return;
   e.preventDefault();s.el.click()},{passive:false});}
function fast(b,fn){let at=-1e9;quiet(b);
  b.addEventListener('pointerdown',e=>{if(e.button>0||b.disabled)return;at=performance.now();fn()});
  b.addEventListener('click',e=>{if(e.detail===0||performance.now()-at>700)fn()})}
fast($('undo'),()=>travel(undos,redos));fast($('redo'),()=>travel(redos,undos));

/* ---------- Werkzeuge ---------- */
let tool='pen',prevTool='pen';
let kit={pen:{c:'ink',w:2.6},marker:{c:'yellow',w:22},eraser:{r:11}};
try{kit={...kit,...JSON.parse(store.get('kit'))}}catch{}
const TOOLS=['pen','marker','eraser','lasso','laser'];
function setTool(t){
  backTool=null;
  if(t!==tool&&activeId!==null)finish();
  if(t!==tool&&tool!=='eraser')prevTool=tool;
  if(t!==tool)closeOpt();tool=t;for(const k of TOOLS){$(k).classList.toggle('on',k===t);$(k).setAttribute('aria-pressed',k===t)}
  if(t!=='lasso')clearSel();if(t!=='laser')laserOff();drawOpts();
}
/* Farben und Stärken: Knöpfe bleiben stehen, es wechselt nur die Markierung.
   Die schon gewählte Farbe oder Stärke nochmal antippen ändert diesen Platz. */
const NAMES={ink:'Dunkelblau',blue:'Blau',red:'Rot',green:'Grün',gray:'Grau',yellow:'Gelb',lime:'Hellgrün',sky:'Hellblau',pink:'Rosa',peach:'Orange'};
const WIDTHS={pen:[1.7,2.6,4.6],marker:[12,22,34]};
const palette=k=>kit[k].pal||Object.keys(k==='marker'?MARKS:INKS);
const widths=k=>kit[k].wid||WIDTHS[k];
const mm=v=>(v*.21).toFixed(1).replace('.',',')+' mm';
let optKey='',optBtns=[];
function drawOpts(){
  const dark=isDark(),k=tool==='marker'?'marker':'pen',set=kit[k],pal=palette(k),wid=widths(k),key=k+dark+pal+'|'+wid;
  $('pen').style.setProperty('--c',colorOf({t:'pen',c:kit.pen.c},kit.pen.c==='ink'));$('marker').style.setProperty('--c',colorOf({t:'marker',c:kit.marker.c}));
  if(key!==optKey){
    optKey=key;optBtns=[];
    const add=(cls,label,o,style,edit)=>{const b=el('button',cls),i=el('i');style(i.style);b.append(i);b.setAttribute('aria-label',label);
      fast(b,()=>{if(b.classList.contains('on'))return edit(b);closeOpt();Object.assign(kit[k],o);store.set('kit',JSON.stringify(kit));setTool(k)});optBtns.push({b,o});return b};
    $('opts').replaceChildren(
      ...pal.map((c,n)=>add('col',NAMES[c]||'Eigene Farbe '+(n+1),{c},x=>x.setProperty('--c',colorOf({t:k,c},dark)),b=>openColor(k,n,b))),el('hr'),
      ...wid.map((w,n)=>add('wid',['Dünn','Mittel','Dick'][n],{w},x=>x.height=clamp(k==='marker'?w/4:w*1.5,1.5,14)+'px',b=>openWidth(k,n,b))));
  }
  for(const {b,o} of optBtns){const on=tool===k&&(o.c?set.c===o.c:set.w===o.w);b.classList.toggle('on',on);b.setAttribute('aria-pressed',on)}
}
/* Fenster neben dem angetippten Knopf zeigen */
function popup(id,anchor,rows){
  const box=$('topt'),r=anchor.getBoundingClientRect();box.replaceChildren(...rows);box.dataset.for=id;box.hidden=false;
  const w=box.offsetWidth,h=box.offsetHeight,side=$('desk').dataset.tray;
  box.style.left=clamp(side==='links'?r.right+10:side==='rechts'?r.left-w-10:r.left+r.width/2-w/2,8,innerWidth-w-8)+'px';
  box.style.top=clamp(side==='oben'?r.bottom+10:r.top,8,Math.max(8,innerHeight-h-8))+'px';
}
const isOpen=id=>!$('topt').hidden&&$('topt').dataset.for===id;
const CHOICES={pen:['ink','#000000','blue','#0a9bd6','#7a3ff0','#c026a8','red','#e8590c','#f2a900','green','#0f766e','#8a5a2b','gray','#c4c9d2','#ffffff'],
  marker:['yellow','lime','sky','pink','peach','#c9b6ff','#9ff0e0','#ffb3b3','#d9d9d9','#ffe08a']};
function openColor(k,n,anchor){
  const id='c'+k+n;if(isOpen(id))return closeOpt();keepToggles();
  const grid=el('div','grid'),own=el('input'),row=el('label','row'),now=palette(k)[n];
  const put=(c,done)=>{const pal=[...palette(k)];pal[n]=c;kit[k].pal=pal;kit[k].c=c;saveKit();[...grid.children].forEach(b=>b.classList.toggle('on',b.dataset.c===c));if(done)closeOpt()};
  grid.append(...CHOICES[k].map(c=>{const b=el('button',c===now?'on':''),i=el('i');i.style.setProperty('--c',colorOf({t:k,c}));b.append(i);b.dataset.c=c;b.setAttribute('aria-label',NAMES[c]||c);b.onclick=()=>put(c,true);return b}));
  own.type='color';own.value=colorOf({t:k,c:now});own.oninput=()=>put(own.value);row.append(el('span','','Eigene Farbe'),own);
  popup(id,anchor,[el('div','lab','Farbe für diesen Platz'),grid,row]);
}
function openWidth(k,n,anchor){
  const id='w'+k+n;if(isOpen(id))return closeOpt();keepToggles();
  const r=el('input'),l=el('div','lab'),line=el('div','probe'),max=k==='marker'?56:12;r.type='range';r.min=k==='marker'?6:.6;r.max=max;r.step=k==='marker'?1:.1;r.value=widths(k)[n];r.setAttribute('aria-label','Stärke');
  const show=()=>{l.textContent=['Dünn','Mittel','Dick'][n]+': '+mm(+r.value);line.style.height=Math.max(1,+r.value*(k==='marker'?.6:1.6))+'px'};show();
  r.oninput=()=>{const wid=[...widths(k)];wid[n]=+r.value;kit[k].wid=wid;kit[k].w=+r.value;show();saveKit()};
  popup(id,anchor,[l,r,line]);
}
/* Wie in GoodNotes: Das schon gewählte Werkzeug nochmal antippen öffnet seine Einstellungen */
for(const t of ['lasso','laser'])fast($(t),()=>setTool(t));
for(const t of ['pen','marker'])fast($(t),()=>tool===t?openOpt(t):setTool(t));
const saveKit=()=>{store.set('kit',JSON.stringify(kit));drawOpts()};
function closeOpt(){$('topt').hidden=true;$('topt').dataset.for=''}
function openOpt(t){
  if(isOpen(t))return closeOpt();
  const set=kit[t],rows=[],label=x=>el('div','lab',x);
  const seg=(name,key,def,list)=>{const row=el('div','seg');for(const [v,text] of list){const b=el('button','',text);if((set[key]??def)===v)b.classList.add('on');
    b.onclick=()=>{set[key]=v;saveKit();[...row.children].forEach(x=>x.classList.toggle('on',x===b));if(key==='k'||key==='d'){closeOpt();openOpt(t)}};row.append(b)}rows.push(label(name),row)};
  const slide=(name,key,def,min,max,step,show)=>{const r=el('input'),l=label('');r.type='range';r.min=min;r.max=max;r.step=step;r.value=set[key]??def;r.setAttribute('aria-label',name);
    const text=()=>l.textContent=name+': '+show(+r.value);text();r.oninput=()=>{set[key]=+r.value;text();saveKit()};rows.push(l,r)};
  const own=()=>{const l=el('label','row'),i=el('input');i.type='color';i.value=colorOf({t,c:set.c});i.oninput=()=>{set.c=i.value;saveKit()};l.append(el('span','','Eigene Farbe'),i);rows.push(l)};
  const toggle=id=>rows.push($(id).closest('label'));
  const pct=v=>Math.round(v*100)+' %';
  keepToggles();
  if(t==='pen'){
    seg('Stiftart','k','fountain',[['fountain','Füller'],['ball','Kuli'],['brush','Pinsel']]);
    seg('Linie','d',0,[[0,'───'],[1,'– – –'],[2,'· · · ·'],[3,'– · –']]);
    slide('Stärke','w',2.6,.6,12,.1,mm);
    if(set.k!=='ball'&&!set.d)slide('Druckempfindlichkeit','s',1,0,1,.05,pct);
    slide('Strich glätten','g',0,0,1,.05,pct);own();toggle('scribble');
  }else if(t==='marker'){slide('Breite','w',22,6,56,1,mm);seg('Strich','line',false,[[false,'Freihand'],[true,'Immer gerade']]);own()}
  else{
    seg('Größe','r',11,[[5,'Klein'],[11,'Mittel'],[26,'Groß']]);
    seg('Radiert','part',false,[[false,'Ganze Striche'],[true,'Nur Berührtes']]);
    seg('Was','only',false,[[false,'Alles'],[true,'Nur Textmarker']]);toggle('autoback');
    const wipeBtn=el('button','danger','Alle Striche auf diesem Blatt löschen');
    wipeBtn.onclick=()=>{const pg=pages[cur];closeOpt();if(!pg.strokes.length)return;clearMarks();clearSel();remember(pg);pg.strokes=[];touch(pg);redraw(pg);toast('Blatt geleert','Rückgängig',()=>travel(undos,redos))};rows.push(wipeBtn);
  }
  popup(t,$(t),rows);
}
/* Die Schalter wandern ins Fenster und vorher zurück ins Lager, damit sie nicht verloren gehen */
function keepToggles(){for(const id of ['scribble','autoback'])$('toggles').append($(id).closest('label'))}
document.addEventListener('pointerdown',e=>{if(!$('topt').hidden&&!e.target.closest('#topt,#tray,#toast'))closeOpt()},true);
/* Radierer: antippen schaltet um, gedrückt halten radiert nur solange */
{let at=0,was='pen';quiet($('eraser'));
 $('eraser').addEventListener('pointerdown',e=>{at=performance.now();was=tool;try{$('eraser').setPointerCapture(e.pointerId)}catch{}setTool('eraser')});
 const up=()=>{if(!at)return;const held=performance.now()-at>380;at=0;if(activeId!==null)finish();if(was==='eraser'){if(!held)openOpt('eraser')}else if(held)setTool(was)};
 $('eraser').addEventListener('pointerup',up);$('eraser').addEventListener('pointercancel',up);
 $('eraser').onclick=e=>{if(e.detail===0){if(tool==='eraser')openOpt('eraser');else setTool('eraser')}}}

/* ---------- Eingabe ---------- */
let rect=null,stroke=null,shaped=false,anchor=null,holdTimer=0,eraseFrom=null,eraseClip=null,erased=false,erasePending=false,tail=null,penAt=0,ptype='';
const pos=e=>[(e.clientX-rect.left)*W/rect.width,(e.clientY-rect.top)*H/rect.height,e.pressure||.5];
const fingerDraws=()=>store.get('finger')==='1';
function addPoint(q){const P=stroke.p,n=P.length;if(n){if(stroke.g){const f=1-.8*stroke.g;q[0]=P[n-3]+(q[0]-P[n-3])*f;q[1]=P[n-2]+(q[1]-P[n-2])*f}if(Math.hypot(q[0]-P[n-3],q[1]-P[n-2])<.6)return false;q[2]=P[n-1]*.6+q[2]*.4}P.push(q[0],q[1],q[2]);return true}
function wipe(r){if(r)octx.clearRect(r[0],r[1],r[2]-r[0],r[3]-r[1])}
const wipeAll=()=>octx.clearRect(0,0,W,H);
/* Die Strichspitze eilt auf einer eigenen Ebene voraus, damit die Linie an der Stiftspitze klebt */
function drawTail(e){
  wipe(tail);tail=null;if(stroke.t==='marker'||stroke.d||stroke.g||stroke.p.length<6)return;
  const P=stroke.p,n=P.length,pts=[(P[n-6]+P[n-3])/2,(P[n-5]+P[n-2])/2,P[n-3],P[n-2]];
  const ahead=e.getPredictedEvents?.()||[];for(const q of ahead.slice(0,2)){const a=pos(q);pts.push(a[0],a[1])}
  const w=widthAt(stroke,P[n-1]);octx.strokeStyle=colorOf(stroke,isDark());octx.lineWidth=w;octx.lineCap=octx.lineJoin='round';octx.beginPath();octx.moveTo(pts[0],pts[1]);
  for(let i=2;i<pts.length;i+=2)octx.lineTo(pts[i],pts[i+1]);octx.stroke();
  let a=1e9,b=1e9,c=-1e9,d=-1e9;for(let i=0;i<pts.length;i+=2){a=Math.min(a,pts[i]);c=Math.max(c,pts[i]);b=Math.min(b,pts[i+1]);d=Math.max(d,pts[i+1])}
  const m=w+3;tail=[a-m,b-m,c+m,d+m];
}
function down(e){
  const d=e.target.closest('.paper');if(!d||e.target.closest('.selbox'))return;
  const touchIn=e.pointerType==='touch';
  if(activeId!==null){if(touchIn&&ptype==='touch')cancelStroke();return}
  /* nach dem Bearbeiten eines Bildes: Tipp daneben führt zum vorherigen Werkzeug zurück */
  if(backTool&&tool==='lasso'&&sel&&!onSel(d,e))setTool(backTool);
  if(touchIn&&!fingerDraws()&&!(tool==='lasso'&&onSel(d,e)))return;
  if(e.button>0)return;
  const p=d.p;if(p!==paper||!p.ctx||p.todo)activate(p.i);else if(cur!==p.i){cur=p.i;pageNo()}
  activeId=e.pointerId;ptype=e.pointerType;rect=d.getBoundingClientRect();try{d.setPointerCapture(e.pointerId)}catch{}
  const q=pos(e);if(tool!=='lasso')clearMarks();
  if(tool==='pen'||tool==='marker'){
    stroke={t:tool,...kit[tool],p:[]};shaped=false;addPoint(q);ctx.setTransform(p.k,0,0,p.k,0,0);hold(q);holdImage(q,e.pointerId);
  }else if(tool==='eraser'){erased=false;eraseFrom=q;eraseAt(q,q)}
  else if(tool==='laser')laserDown(q,e.timeStamp)
  else lassoDown(q);
}
/* Auf einem Bild still halten (Stift oder Finger): Bild auswählen und gleich ziehen können */
let backTool=null,imgTimer=0;
function holdImage(q,id){
  const m=[...paper.pg.images].reverse().find(m=>q[0]>m.x&&q[0]<m.x+m.w&&q[1]>m.y&&q[1]<m.y+m.h),mine=stroke;clearTimeout(imgTimer);if(!m)return;
  imgTimer=setTimeout(()=>{
    if(stroke!==mine||activeId!==id||stroke.form)return;const P=stroke.p;
    for(let i=0;i<P.length;i+=3)if(Math.hypot(P[i]-P[0],P[i+1]-P[1])>9)return;
    const was=tool;cancelStroke();setTool('lasso');backTool=was;select([],[m]);activeId=id;drag=newDrag(q,0,0);
  },480);
}
/* Mit dem Finger auf ein Bild tippen: sofort bearbeiten. Wischen scrollt weiterhin. */
{let tap=null;
 stage.addEventListener('pointerdown',e=>{if(e.pointerType==='touch')tap=e.isPrimary&&e.target.closest('.paper')&&!e.target.closest('.selbox')?{id:e.pointerId,x:e.clientX,y:e.clientY,at:e.timeStamp}:null},true);
 stage.addEventListener('pointercancel',e=>{if(tap?.id===e.pointerId)tap=null},true);
 stage.addEventListener('pointerup',e=>{
   const t=tap;if(!t||t.id!==e.pointerId)return;tap=null;
   const d=e.target.closest('.paper');
   if(!d||tool==='lasso'||tool==='laser'||e.timeStamp-t.at>450||Math.hypot(e.clientX-t.x,e.clientY-t.y)>12||performance.now()-penAt<700)return;
   const p=d.p,r=d.getBoundingClientRect(),[w,h]=SIZES[p.pg.size],x=(e.clientX-r.left)*w/r.width,y=(e.clientY-r.top)*h/r.height;
   const m=[...p.pg.images].reverse().find(m=>x>m.x&&x<m.x+m.w&&y>m.y&&y<m.y+m.h);if(!m)return;
   if(activeId!==null)cancelStroke();if(p!==paper||!p.ctx||p.todo)activate(p.i);
   const was=tool;setTool('lasso');backTool=was;select([],[m]);
 },true);}
function move(e){
  if(e.pointerId!==activeId)return;
  let list=e.getCoalescedEvents?.();if(!list||!list.length)list=[e];
  if(stroke){
    if(stroke.line)return straight(pos(list[list.length-1]));
    if(stroke.form)return reshape(pos(list[list.length-1]));
    if(shaped)return;const a=stroke.p.length/3;let moved=false;
    for(const x of list)moved=addPoint(pos(x))||moved;
    if(!moved)return;const b=stroke.p.length/3;
    ink(ctx,stroke,isDark(),Math.max(1,a),b,false);drawTail(e);hold(pos(e));
  }else if(tool==='eraser'){for(const x of list){const q=pos(x);eraseAt(eraseFrom,q);eraseFrom=q}}
  else if(tool==='laser'){if(ray)for(const x of list)laserTo(pos(x),x.timeStamp||e.timeStamp)}
  else lassoMove(pos(e));
}
/* Textmarker „immer gerade“: nur Anfang und Ende, fast Waagrechtes wird waagrecht */
function straight(q){
  const [x0,y0]=stroke.p,dx=q[0]-x0,dy=q[1]-y0;if(Math.abs(dy)<Math.abs(dx)*.09)q[1]=y0;else if(Math.abs(dx)<Math.abs(dy)*.09)q[0]=x0;
  const old=bounds(stroke.p,stroke.w);stroke.p=[x0,y0,.5,q[0],q[1],.5];shaped=true;const now=bounds(stroke.p,stroke.w);
  redraw(paper.pg,[Math.min(old[0],now[0]),Math.min(old[1],now[1]),Math.max(old[2],now[2]),Math.max(old[3],now[3])]);ctx.setTransform(paper.k,0,0,paper.k,0,0);ink(ctx,stroke,isDark());ctx.globalCompositeOperation='source-over';
}
function finish(e){
  if(e&&e.pointerId!==activeId)return;
  activeId=null;if(ptype==='pen')penAt=performance.now();clearTimeout(holdTimer);
  if(stroke){
    wipe(tail);tail=null;const pg=paper.pg;
    if(!shaped){const n=stroke.p.length/3;if(n===1)ink(ctx,stroke,isDark());else ink(ctx,stroke,isDark(),n,n,true)}
    ctx.globalCompositeOperation='source-over';
    const gone=stroke.t==='pen'&&!shaped&&store.get('scribble')!=='aus'?scribbled(stroke.p,pg.strokes):null;
    const made=makeStroke(stroke.t,stroke.c,stroke.w,stroke.p,stroke),mixed=stroke.d;remember(pg);pg.strokes=[...pg.strokes,made];stroke=null;if(mixed)redraw(pg,made.b);
    /* Zwei Schritte im Verlauf: Einmal Rückgängig holt das Gelöschte zurück und lässt das Zickzack stehen (z. B. als Schraffur) */
    if(gone){remember(pg);const g=new Set([...gone,made]);pg.strokes=pg.strokes.filter(s=>!g.has(s));
      redraw(pg,[...g].map(s=>s.b).reduce((a,b)=>[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[2],b[2]),Math.max(a[3],b[3])]))}
    touch(pg);
  }else if(tool==='eraser'){wipeAll();if(erased){touch(paper.pg);if(store.get('autoback')==='1')setTool(prevTool)}}
  else if(tool==='lasso')lassoUp();else if(ray)laserUp();
  if(queue.size&&!pumping){pumping=true;requestAnimationFrame(pump)}
}
function cancelStroke(){
  clearTimeout(holdTimer);if(stroke){wipe(tail);tail=null;const b=bounds(stroke.p,stroke.w);stroke=null;redraw(paper.pg,b)}
  activeId=null;loop=null;if(drag)dropSel();if(ray)laserUp();wipeAll();
}
stack.addEventListener('pointerdown',down);stack.addEventListener('pointermove',move);
stack.addEventListener('pointerup',finish);stack.addEventListener('pointercancel',finish);

/* Wegkritzeln wie in GoodNotes: Ein Zickzack mit dem Stift über Geschriebenem löscht die getroffenen Striche.
   Erkannt wird es nur, wenn mehrfach hin und her gefahren UND vorhandene Schrift dabei gekreuzt wird. */
function zigzag(P){
  if(P.length<30)return false;let len=0;for(let i=3;i<P.length;i+=3)len+=Math.hypot(P[i]-P[i-3],P[i+1]-P[i-2]);
  const [l,t,r,b]=bounds(P,-2);if(len<70||len<2.1*Math.hypot(r-l,b-t))return false;
  for(let a=0;a<12;a++){
    const c=Math.cos(a*Math.PI/12),s=Math.sin(a*Math.PI/12),v=[];for(let i=0;i<P.length;i+=3)v.push(P[i]*c+P[i+1]*s);
    const H=Math.max(9,.45*(Math.max(...v)-Math.min(...v)));let dir=0,ext=v[0],turns=0;
    for(const x of v){
      if(!dir){if(Math.abs(x-v[0])>H){dir=Math.sign(x-v[0]);ext=x}}
      else if((x-ext)*dir>0)ext=x;else if((ext-x)*dir>H){dir=-dir;ext=x;turns++}
    }
    if(turns>=4)return true;
  }
  return false;
}
/* Konvexe Hülle des Gekritzels: Was darin liegt (Punkte, kurze Striche), geht mit */
function hull(P){
  const p=[];for(let i=0;i<P.length;i+=3)p.push([P[i],P[i+1]]);p.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const turn=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);
  const half=list=>{const h=[];for(const q of list){while(h.length>1&&turn(h[h.length-2],h[h.length-1],q)<=0)h.pop();h.push(q)}h.pop();return h};
  return half(p).concat(half([...p].reverse()));
}
const inside=(h,x,y)=>{let c=false;for(let i=0,j=h.length-1;i<h.length;j=i++){const a=h[i],b=h[j];if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])c=!c}return c};
function crosses(ax,ay,bx,by,cx,cy,dx,dy){
  const d=(bx-ax)*(dy-cy)-(by-ay)*(dx-cx);if(!d)return false;
  const t=((cx-ax)*(dy-cy)-(cy-ay)*(dx-cx))/d,u=((cx-ax)*(by-ay)-(cy-ay)*(bx-ax))/d;return t>=0&&t<1&&u>=0&&u<1;
}
function scribbled(P,strokes){
  if(!zigzag(P))return null;
  const box=bounds(P,0),h=hull(P),gone=[];let total=0;
  for(const s of strokes){
    if(!cross(s.b,box))continue;const Q=s.p;let n=0,all=0,within=0;
    for(let j=0;j<Q.length;j+=3){
      const k=j?j-3:j,steps=j?Math.max(1,Math.ceil(Math.hypot(Q[j]-Q[k],Q[j+1]-Q[k+1])/6)):1;
      for(let m=1;m<=steps;m++){all++;if(inside(h,Q[k]+(Q[j]-Q[k])*m/steps,Q[k+1]+(Q[j+1]-Q[k+1])*m/steps))within++}
      if(j)for(let i=3;i<P.length;i+=3)if(crosses(P[i-3],P[i-2],P[i],P[i+1],Q[k],Q[k+1],Q[j],Q[j+1]))n++;
    }
    /* Eine lange Linie, die nur am Rand gestreift wird, bleibt stehen */
    if(within/all>.6||(n&&(n>1||within/all>.25))){gone.push(s);total+=Math.max(n,1)}
  }
  return total>=3?gone:null;
}

/* Stift kurz stillhalten: Linie, Kreis oder Rechteck */
function hold(q){
  if(store.get('shapes')==='aus')return;
  if(anchor&&stroke.p.length>3&&Math.hypot(q[0]-anchor[0],q[1]-anchor[1])<5)return;
  anchor=q;clearTimeout(holdTimer);holdTimer=setTimeout(()=>{
    if(!stroke||shaped||stroke.line)return;const s=shapeOf(stroke.p);if(!s)return;
    const b=bounds(stroke.p,stroke.w*2),n=stroke.p.length;wipe(tail);tail=null;stroke.form={...s,g:[stroke.p[n-3],stroke.p[n-2]]};stroke.p=s.p;shaped=true;
    redraw(paper.pg,b);ctx.setTransform(paper.k,0,0,paper.k,0,0);ink(ctx,stroke,isDark());
  },520);
}
/* Ecken eines geschlossenen Zugs finden (Ramer-Douglas-Peucker) */
function corners(P,eps){
  const p=[];for(let i=0;i<P.length;i+=3)p.push([P[i],P[i+1]]);
  let far=0;p.forEach((q,i)=>{if(Math.hypot(q[0]-p[0][0],q[1]-p[0][1])>Math.hypot(p[far][0]-p[0][0],p[far][1]-p[0][1]))far=i});
  const rdp=(a,b,ring)=>{let d=0,at=-1;for(let i=a+1;i<b;i++){const v=segDist(ring[i][0],ring[i][1],ring[a][0],ring[a][1],ring[b][0],ring[b][1]);if(v>d){d=v;at=i}}return d>eps?[...rdp(a,at,ring),...rdp(at,b,ring)]:[ring[a]]};
  const ring=[...p,p[0]];let c=[...rdp(0,far,ring),...rdp(far,ring.length-1,ring)];
  /* Anfang und Ende liegen oft mitten auf einer Seite: fast gerade „Ecken“ und Doppelte entfernen */
  for(let again=true;again&&c.length>2;){again=false;for(let i=0;i<c.length;i++){const a=c[(i+c.length-1)%c.length],b=c[i],d=c[(i+1)%c.length];
    const turn=Math.abs(Math.atan2((b[0]-a[0])*(d[1]-b[1])-(b[1]-a[1])*(d[0]-b[0]),(b[0]-a[0])*(d[0]-b[0])+(b[1]-a[1])*(d[1]-b[1])));
    if(turn<.5||Math.hypot(b[0]-a[0],b[1]-a[1])<eps*1.5){c.splice(i,1);again=true;break}}}
  return c;
}
/* Geschlossener Zug aus Ecken; jede Ecke doppelt, damit sie spitz bleibt */
const polygon=c=>[...c,c[0]].flatMap(([x,y])=>[x,y,.5,x,y,.5]);
/* Liefert {type,p} oder null */
function shapeOf(P){
  const n=P.length/3;if(n<6)return null;let len=0;for(let i=3;i<P.length;i+=3)len+=Math.hypot(P[i]-P[i-3],P[i+1]-P[i-2]);if(len<50)return null;
  const x0=P[0],y0=P[1],x1=P[3*n-3],y1=P[3*n-2],gap=Math.hypot(x1-x0,y1-y0);
  if(gap/len>.9){
    let a=Math.atan2(y1-y0,x1-x0);const q=Math.round(a/(Math.PI/2))*Math.PI/2;if(Math.abs(a-q)<.09)a=q;
    return{type:'line',p:[x0,y0,.5,x0+gap*Math.cos(a),y0+gap*Math.sin(a),.5]};
  }
  if(gap>.25*len)return null;
  const [l,t,r,b]=bounds(P,-2),cx=(l+r)/2,cy=(t+b)/2;let rx=(r-l)/2,ry=(b-t)/2;if(rx<8||ry<8)return null;
  let round=0;for(let i=0;i<P.length;i+=3)round+=Math.abs(Math.hypot((P[i]-cx)/rx,(P[i+1]-cy)/ry)-1);round/=n;
  const c=corners(P,Math.max(7,.11*Math.min(r-l,b-t)));
  const off=c.length>2?(()=>{let d=0;for(let i=0;i<P.length;i+=3)d+=Math.min(...c.map((a,k)=>{const z=c[(k+1)%c.length];return segDist(P[i],P[i+1],a[0],a[1],z[0],z[1])}));return d/n/Math.min(rx,ry)})():1;
  if((c.length===3||c.length===4)&&off<.09&&(off<round*.8||round>.1)){
    if(c.length===4){
      /* fast rechte Winkel: sauberes Rechteck, auch schräg; fast waagrecht wird waagrecht */
      const ang=c.map((p,i)=>{const a=c[(i+3)%4],d=c[(i+1)%4],u=[a[0]-p[0],a[1]-p[1]],v=[d[0]-p[0],d[1]-p[1]];return Math.acos(clamp((u[0]*v[0]+u[1]*v[1])/(Math.hypot(...u)*Math.hypot(...v)||1),-1,1))});
      if(ang.every(a=>Math.abs(a-Math.PI/2)<.21)){
        let s=0,co=0;c.forEach((p,i)=>{const d=c[(i+1)%4],a=4*Math.atan2(d[1]-p[1],d[0]-p[0]),w=Math.hypot(d[0]-p[0],d[1]-p[1]);s+=Math.sin(a)*w;co+=Math.cos(a)*w});
        let th=Math.atan2(s,co)/4;if(Math.abs(th)<.14)th=0;
        const cs=Math.cos(th),sn=Math.sin(th),U=c.map(p=>p[0]*cs+p[1]*sn),V=c.map(p=>-p[0]*sn+p[1]*cs);
        const mid=a=>{const m=[...a].sort((x,y)=>x-y);return[(m[0]+m[1])/2,(m[2]+m[3])/2]},[u0,u1]=mid(U),[v0,v1]=mid(V);
        return{type:'rect',th,p:polygon([[u0,v0],[u1,v0],[u1,v1],[u0,v1]].map(([u,v])=>[u*cs-v*sn,u*sn+v*cs]))};
      }
    }
    return{type:'poly',p:polygon(c)};
  }
  if(round>.13)return null;
  if(Math.abs(rx-ry)/Math.max(rx,ry)<.14)rx=ry=(rx+ry)/2;const out=[];
  for(let i=0;i<=48;i++){const a=i/48*2*Math.PI;out.push(cx+rx*Math.cos(a),cy+ry*Math.sin(a),.5)}
  return{type:'round',p:out};
}
/* Nach dem Einrasten folgt die Form dem Stift: Linie am Ende, Flächen an der gezogenen Ecke (Gegenecke bleibt fest) */
function reshape(q){
  const {type,p,g,th=0}=stroke.form,old=bounds(stroke.p,stroke.w*2);
  if(type==='line'){
    let dx=q[0]-p[0],dy=q[1]-p[1];if(Math.abs(dy)<Math.abs(dx)*.06)dy=0;else if(Math.abs(dx)<Math.abs(dy)*.06)dx=0;
    stroke.p=[p[0],p[1],.5,p[0]+dx,p[1]+dy,.5];
  }else{
    const c=Math.cos(th),s=Math.sin(th),turn=(x,y)=>[x*c+y*s,-x*s+y*c];let u0=1e9,v0=1e9,u1=-1e9,v1=-1e9;
    for(let i=0;i<p.length;i+=3){const [u,v]=turn(p[i],p[i+1]);u0=Math.min(u0,u);v0=Math.min(v0,v);u1=Math.max(u1,u);v1=Math.max(v1,v)}
    const [gu,gv]=turn(g[0],g[1]),[qu,qv]=turn(q[0],q[1]);
    const au=gu>(u0+u1)/2?u0:u1,av=gv>(v0+v1)/2?v0:v1,hu=au===u0?u1:u0,hv=av===v0?v1:v0;
    let su=(hu+qu-gu-au)/(hu-au||1),sv=(hv+qv-gv-av)/(hv-av||1);
    if(type==='round'&&Math.abs(su-sv)<.1)su=sv=(su+sv)/2;
    stroke.p=p.map((x,i)=>{if(i%3===2)return x;const k=i-i%3,[u,v]=turn(p[k],p[k+1]),U=au+(u-au)*su,V=av+(v-av)*sv;return i%3===0?U*c-V*s:U*s+V*c});
  }
  const now=bounds(stroke.p,stroke.w*2);
  redraw(paper.pg,[Math.min(old[0],now[0]),Math.min(old[1],now[1]),Math.max(old[2],now[2]),Math.max(old[3],now[3])]);
  ctx.setTransform(paper.k,0,0,paper.k,0,0);ink(ctx,stroke,isDark());ctx.globalCompositeOperation='source-over';
}

/* Radierer: löscht ganze Striche */
function segDist(px,py,ax,ay,bx,by){const dx=bx-ax,dy=by-ay,l=dx*dx+dy*dy,t=l?clamp(((px-ax)*dx+(py-ay)*dy)/l,0,1):0;return Math.hypot(px-ax-t*dx,py-ay-t*dy)}
/* „Nur Berührtes“: den Strich fein unterteilen und die getroffenen Punkte herausnehmen */
function cut(s,a,b,r){
  const P=s.p,out=[];let part=[];
  const end=()=>{if(part.length>=6)out.push(makeStroke(s.t,s.c,s.w,part,s));part=[]};
  for(let j=0;j<P.length;j+=3){
    const k=j?j-3:j,steps=j?Math.max(1,Math.ceil(Math.hypot(P[j]-P[k],P[j+1]-P[k+1])/3)):1;
    for(let m=1;m<=steps;m++){const f=m/steps,x=P[k]+(P[j]-P[k])*f,y=P[k+1]+(P[j+1]-P[k+1])*f;
      if(segDist(x,y,a[0],a[1],b[0],b[1])<r)end();else part.push(x,y,P[k+2]+(P[j+2]-P[k+2])*f)}
  }
  end();return out;
}
function eraseAt(a,b){
  const R=kit.eraser.r||11,box=[Math.min(a[0],b[0])-R,Math.min(a[1],b[1])-R,Math.max(a[0],b[0])+R,Math.max(a[1],b[1])+R],pg=paper.pg;
  const hit=s=>{if(!cross(s.b,box)||(kit.eraser.only&&s.t!=='marker'))return false;const P=s.p,r=R+s.w/2;
    const steps=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/R));
    for(let k=0;k<=steps;k++){const x=a[0]+(b[0]-a[0])*k/steps,y=a[1]+(b[1]-a[1])*k/steps;if(P.length===3){if(Math.hypot(P[0]-x,P[1]-y)<r)return true}else for(let i=3;i<P.length;i+=3)if(segDist(x,y,P[i-3],P[i-2],P[i],P[i+1])<r)return true}
    return false};
  const gone=pg.strokes.filter(hit);
  if(gone.length){
    if(!erased){remember(pg);erased=true}const g=new Set(gone);pg.strokes=kit.eraser.part?pg.strokes.flatMap(s=>g.has(s)?cut(s,a,b,R+s.w/2):[s]):pg.strokes.filter(s=>!g.has(s));
    for(const s of gone)eraseClip=eraseClip?[Math.min(eraseClip[0],s.b[0]),Math.min(eraseClip[1],s.b[1]),Math.max(eraseClip[2],s.b[2]),Math.max(eraseClip[3],s.b[3])]:[...s.b];
  }
  if(!erasePending){erasePending=true;const p=paper;requestAnimationFrame(()=>{erasePending=false;if(eraseClip){redraw(p.pg,eraseClip);eraseClip=null}
    if(p===paper&&activeId!==null&&tool==='eraser'&&eraseFrom){wipeAll();octx.strokeStyle='#8b919c';octx.lineWidth=1.5;octx.beginPath();octx.arc(eraseFrom[0],eraseFrom[1],R,0,7);octx.stroke()}})}
}

/* Laserpointer: weißer Kern, roter Rand, Schein. Langsam = dick, schnell = dünn.
   Drei Ebenen, auf die nur das neue Stück kommt; das Ausblenden macht der Browser. */
const LASER='#ea3323',lz=el('div');lz.id='lz';
const beam=[['glow',.25,1.5],['rim',1.5,1],['core',1.5,.42]].map(([n,k,f])=>{const c=document.createElement('canvas');c.className=n;c.width=c.height=0;lz.append(c);return{c,x:c.getContext('2d'),k,f}});
let ray=null,laserTimer=0,fading=false;
function laserClear(){clearTimeout(laserTimer);fading=false;lz.classList.remove('out');for(const b of beam){b.x.setTransform(1,0,0,1,0,0);b.x.clearRect(0,0,b.c.width,b.c.height)}}
function laserOff(){if(!beam[1].c.width)return;laserClear();ray=null;for(const b of beam)b.c.width=b.c.height=0;lz.remove()}
function laserDown(q,t){
  clearTimeout(laserTimer);if(fading||lz.parentNode!==paper.d)laserClear();
  if(lz.parentNode!==paper.d)paper.d.append(lz);
  for(const b of beam){const w=Math.round(W*b.k),h=Math.round(H*b.k);if(b.c.width!==w||b.c.height!==h){b.c.width=w;b.c.height=h}b.x.setTransform(b.k,0,0,b.k,0,0);b.x.lineCap=b.x.lineJoin='round';b.x.strokeStyle=b.x.fillStyle=b.f<.5?'#fff':LASER}
  ray={x:q[0],y:q[1],mx:q[0],my:q[1],t,w:7};
  for(const b of beam){b.x.beginPath();b.x.arc(q[0],q[1],ray.w*b.f/2,0,7);b.x.fill()}
}
function laserTo(q,t){
  const r=ray,d=Math.hypot(q[0]-r.x,q[1]-r.y);if(d<1)return;
  const v=d/Math.max(1,t-r.t);r.w+=(2.8+10*Math.exp(-v/.9)-r.w)*Math.min(.3,d/40);
  const mx=(r.x+q[0])/2,my=(r.y+q[1])/2;
  for(const b of beam){b.x.lineWidth=r.w*b.f+(b.f>1?5:0);b.x.beginPath();b.x.moveTo(r.mx,r.my);b.x.quadraticCurveTo(r.x,r.y,mx,my);b.x.stroke()}
  r.x=q[0];r.y=q[1];r.mx=mx;r.my=my;r.t=t;
}
function laserUp(){
  const r=ray;ray=null;if(!r)return;
  for(const b of beam){b.x.lineWidth=r.w*b.f+(b.f>1?5:0);b.x.beginPath();b.x.moveTo(r.mx,r.my);b.x.lineTo(r.x,r.y);b.x.stroke()}
  laserTimer=setTimeout(()=>{fading=true;lz.classList.add('out');laserTimer=setTimeout(laserClear,480)},1000);
}

/* Lasso: auswählen, verschieben, Größe ändern */
let sel=null,drag=null,loop=null;
function clearSel(){if(drag)dropSel();if(sel){sel.box.remove();sel=null}}
function onSel(d,e){const p=d.p,r=d.getBoundingClientRect(),[w,h]=SIZES[p.pg.size],x=(e.clientX-r.left)*w/r.width,y=(e.clientY-r.top)*h/r.height;
  if(sel&&p===paper&&x>sel.b[0]-25&&x<sel.b[2]+25&&y>sel.b[1]-25&&y<sel.b[3]+25)return true;
  return p.pg.images.some(m=>x>m.x&&x<m.x+m.w&&y>m.y&&y<m.y+m.h)}
const HANDLES=[[1,1],[-1,1],[1,-1],[-1,-1],[1,0],[-1,0],[0,1],[0,-1]];
function select(strokes,images){
  clearSel();if(!strokes.length&&!images.length)return;
  const bs=[...strokes.map(s=>s.b),...images.map(m=>[m.x,m.y,m.x+m.w,m.y+m.h])];
  const b=[Math.min(...bs.map(x=>x[0])),Math.min(...bs.map(x=>x[1])),Math.max(...bs.map(x=>x[2])),Math.max(...bs.map(x=>x[3]))];
  const box=el('div','selbox'),bar=el('div'),dup=el('button','','Duplizieren'),rm=el('button','','Löschen');
  dup.onclick=duplicate;rm.onclick=removeSel;bar.append(dup,rm);/* acht Griffe: Ecken ändern die Größe, Seiten verziehen in eine Richtung */
  for(const [hx,hy] of HANDLES){const h=el('i');h.style.left=(hx+1)*50+'%';h.style.top=(hy+1)*50+'%';if(hx&&hy)h.className='corner';box.append(h)}box.append(bar);paper.d.append(box);
  sel={strokes,images,set:new Set([...strokes,...images]),b,box};placeSel(b[0],b[1],b[2]-b[0],b[3]-b[1]);
}
function placeSel(x,y,w,h){const s=sel.box.style;s.left=x/W*100+'%';s.top=y/H*100+'%';s.width=w/W*100+'%';s.height=h/H*100+'%';sel.box.classList.toggle('low',y/H*paper.h<60)}
function lassoDown(q){
  clearMarks();
  if(sel){const b=sel.b,g=28*W/rect.width;
    const h=HANDLES.find(([hx,hy])=>Math.hypot(q[0]-(b[0]+(hx+1)/2*(b[2]-b[0])),q[1]-(b[1]+(hy+1)/2*(b[3]-b[1])))<g);
    if(h)drag=newDrag(q,h[0],h[1]);
    else if(q[0]>b[0]&&q[0]<b[2]&&q[1]>b[1]&&q[1]<b[3])drag=newDrag(q,0,0);
    if(drag){return}clearSel()}
  loop=[q[0],q[1]];
}
/* hx/hy: gezogener Griff (0/0 = verschieben); ax/ay: Punkt, der beim Ändern der Größe stehen bleibt */
const newDrag=(q,hx,hy)=>({q,hx,hy,dx:0,dy:0,sx:1,sy:1,ax:sel.b[hx<0?2:0],ay:sel.b[hy<0?3:1]});
function liftSel(){drag.lifted=true;wipeAll();
  for(const m of sel.images){const e=getImg(m.img);if(e.ok)octx.drawImage(e.img,m.x,m.y,m.w,m.h)}for(const s of sel.strokes)ink(octx,s,isDark());octx.globalCompositeOperation='source-over';
  redraw(paper.pg,sel.b.map((v,i)=>v+(i<2?-2:2)),sel.set)}
function lassoMove(q){
  if(drag){
    const b=sel.b;let dx=q[0]-drag.q[0],dy=q[1]-drag.q[1];if(!drag.lifted){if(Math.hypot(dx,dy)<3)return;liftSel()}
    const d=drag,w=b[2]-b[0]||1,h=b[3]-b[1]||1,{hx,hy}=d;
    if(hx||hy){
      const maxx=Math.max(1,(hx<0?d.ax:W-d.ax)/w),maxy=Math.max(1,(hy<0?d.ay:H-d.ay)/h),fx=(w+hx*dx)/w,fy=(h+hy*dy)/h;
      if(hx&&hy)d.sx=d.sy=clamp(Math.max(fx,fy),Math.min(1,40/Math.max(w,h)),Math.min(maxx,maxy));
      else if(hx)d.sx=clamp(fx,Math.min(1,30/w),maxx);else d.sy=clamp(fy,Math.min(1,30/h),maxy);
    }else{d.dx=clamp(dx,Math.min(0,-b[0]),Math.max(0,W-b[2]));d.dy=clamp(dy,Math.min(0,-b[1]),Math.max(0,H-b[3]))}
    const tx=d.dx+d.ax*(1-d.sx),ty=d.dy+d.ay*(1-d.sy);placeSel(tx+b[0]*d.sx,ty+b[1]*d.sy,w*d.sx,h*d.sy);
    ov.style.transform=`translate(${tx/W*100}%,${ty/H*100}%) scale(${d.sx},${d.sy})`;return;
  }
  if(!loop)return;loop.push(q[0],q[1]);const n=loop.length;
  octx.strokeStyle='#2f7bf0';octx.lineWidth=2.5;octx.setLineDash([]);octx.lineCap='round';octx.beginPath();octx.moveTo(loop[n-4],loop[n-3]);octx.lineTo(loop[n-2],loop[n-1]);octx.stroke();
}
function dropSel(){
  const d=drag,pg=paper.pg;drag=null;ov.style.transform='';wipeAll();if(!d.lifted)return;
  const mx=x=>d.ax+d.dx+(x-d.ax)*d.sx,my=y=>d.ay+d.dy+(y-d.ay)*d.sy,map=new Map();
  for(const m of sel.images)map.set(m,{...m,x:mx(m.x),y:my(m.y),w:m.w*d.sx,h:m.h*d.sy});
  for(const s of sel.strokes){const p=Array.from(s.p);for(let i=0;i<p.length;i+=3){p[i]=mx(p[i]);p[i+1]=my(p[i+1])}map.set(s,makeStroke(s.t,s.c,s.w*Math.sqrt(d.sx*d.sy),p,s))}
  remember(pg);pg.strokes=pg.strokes.map(s=>map.get(s)||s);pg.images=pg.images.map(m=>map.get(m)||m);
  const s=sel.strokes.map(x=>map.get(x)),m=sel.images.map(x=>map.get(x));sel.box.remove();sel=null;redraw(pg);touch(pg);select(s,m);
}
function lassoUp(){
  if(drag){dropSel();return}if(!loop)return;const L=loop,pg=paper.pg;loop=null;wipeAll();
  const b=[1e9,1e9,-1e9,-1e9];for(let i=0;i<L.length;i+=2){b[0]=Math.min(b[0],L[i]);b[1]=Math.min(b[1],L[i+1]);b[2]=Math.max(b[2],L[i]);b[3]=Math.max(b[3],L[i+1])}
  if(Math.max(b[2]-b[0],b[3]-b[1])<12){const m=[...pg.images].reverse().find(m=>L[0]>m.x&&L[0]<m.x+m.w&&L[1]>m.y&&L[1]<m.y+m.h);if(m)select([],[m]);return}
  const inside=(x,y)=>{let r=false;for(let i=0,j=L.length-2;i<L.length;j=i,i+=2)if((L[i+1]>y)!==(L[j+1]>y)&&x<(L[j]-L[i])*(y-L[i+1])/(L[j+1]-L[i+1])+L[i])r=!r;return r};
  select(pg.strokes.filter(s=>{if(!cross(s.b,b))return false;let k=0,n=s.p.length/3;for(let i=0;i<s.p.length;i+=3)if(inside(s.p[i],s.p[i+1]))k++;return k>=n*.6}),pg.images.filter(m=>inside(m.x+m.w/2,m.y+m.h/2)));
}
function removeSel(){const pg=paper.pg,set=sel.set;remember(pg);pg.strokes=pg.strokes.filter(s=>!set.has(s));pg.images=pg.images.filter(m=>!set.has(m));clearSel();redraw(pg);touch(pg)}
function duplicate(){
  const pg=paper.pg,o=24,s=sel.strokes.map(x=>{const p=Array.from(x.p);for(let i=0;i<p.length;i+=3){p[i]+=o;p[i+1]+=o}return makeStroke(x.t,x.c,x.w,p,x)}),m=sel.images.map(x=>({...x,x:x.x+o,y:x.y+o}));
  remember(pg);pg.strokes=[...pg.strokes,...s];pg.images=[...pg.images,...m];redraw(pg);touch(pg);select(s,m);
}

/* ---------- Finger: scrollen, zoomen, neues Blatt ziehen ---------- */
let pinch=null,tap2=null,pull=null;
const pencil=t=>t.touchType==='stylus',atEnd=()=>stage.scrollTop+stage.clientHeight>=stage.scrollHeight-4;
const centre=t=>({x:(t[0].clientX+t[1].clientX)/2,y:(t[0].clientY+t[1].clientY)/2,d:Math.hypot(t[0].clientX-t[1].clientX,t[0].clientY-t[1].clientY)});
const pullText=(on)=>{$('pull').classList.toggle('ready',!!on);$('pull').firstChild.textContent=on?'Loslassen für ein neues Blatt':'Weiterziehen für ein neues Blatt'};
stage.addEventListener('touchstart',e=>{
  const t=[...e.touches],c=e.changedTouches[0];
  const palm=!pencil(c)&&(c.radiusX>38||(penAt&&performance.now()-penAt<250));
  if(activeId!==null||pencil(c)||palm||(fingerDraws()&&t.length===1)||(tool==='lasso'&&e.target.closest?.('.paper')&&onSel(e.target.closest('.paper'),c))){if(e.target.closest?.('.paper')&&!e.target.closest('button'))e.preventDefault();pull=tap2=null;if(t.length<2||activeId!==null)return}
  if(t.length===2&&!t.some(pencil)){
    e.preventDefault();pull=null;const a=centre(t),d=document.elementsFromPoint(a.x,a.y).map(x=>x.closest&&x.closest('.paper')).find(Boolean)||els[cur]?.d;if(!d)return;
    const r=d.getBoundingClientRect(),s=stack.getBoundingClientRect();
    tap2=performance.now();pinch={a,p:d.p,u:(a.x-r.left)/r.width,v:(a.y-r.top)/r.height,ox:a.x-s.left,oy:a.y-s.top,k:1,b:a};
  }else if(t.length===1&&atEnd())pull={y:c.clientY};else if(t.length>2)tap2=null;
},{passive:false});
stage.addEventListener('touchmove',e=>{
  if(activeId!==null){if(e.cancelable)e.preventDefault();return}
  if(pinch&&e.touches.length>=2){
    if(e.cancelable)e.preventDefault();const b=centre(e.touches);
    if(tap2&&Math.hypot(b.x-pinch.a.x,b.y-pinch.a.y)+Math.abs(b.d-pinch.a.d)>16)tap2=null;if(tap2)return;
    pinch.b=b;pinch.k=clamp(b.d/pinch.a.d,.6/zoom,4/zoom);const {ox,oy,k,a}=pinch;
    stack.style.transform=`translate(${b.x-a.x+ox*(1-k)}px,${b.y-a.y+oy*(1-k)}px) scale(${k})`;
  }else if(pull){const d=pull.y-e.touches[0].clientY,on=d>130;if(on!==!!pull.on){pull.on=on;pullText(on)}}
},{passive:false});
const lift=e=>{
  if(pinch&&e.touches.length<2){
    const P=pinch;pinch=null;stack.style.transform='';
    if(tap2&&performance.now()-tap2<320&&e.type==='touchend')setTool(tool==='eraser'?prevTool:'eraser');
    else if(!tap2){let z=zoom*P.k;if(Math.abs(z-1)<.06)z=1;zoom=z;fit();const r=P.p.d.getBoundingClientRect();stage.scrollLeft+=r.left+P.u*r.width-P.b.x;stage.scrollTop+=r.top+P.v*r.height-P.b.y}
    tap2=null;
  }
  if(pull&&!e.touches.length){const on=pull.on&&e.type==='touchend';pull=null;pullText(false);if(on)insertPages(pages.length,[blank()])}
};
stage.addEventListener('touchend',lift);stage.addEventListener('touchcancel',lift);
for(const n of ['gesturestart','gesturechange'])document.addEventListener(n,e=>e.preventDefault(),{passive:false});

/* ---------- Einfügen ---------- */
async function insertImage(blob){
  const url=URL.createObjectURL(blob),i=new Image();i.src=url;
  try{await i.decode()}catch{URL.revokeObjectURL(url);return toast('Dieses Bild lässt sich nicht lesen.')}
  const q=Math.min(1,1800/Math.max(i.width,i.height)),c=document.createElement('canvas');c.width=Math.round(i.width*q);c.height=Math.round(i.height*q);
  const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(i,0,0,c.width,c.height);URL.revokeObjectURL(url);
  const src=c.toDataURL('image/jpeg',.92),id=uid();await put('img:'+id,src);await getImg(id).ready;
  activate(cur);const k=Math.min(W*.8/c.width,H*.5/c.height,1.2),w=c.width*k,h=c.height*k;
  const top=clamp((stage.scrollTop-tops[cur])/paper.h*H+70,20,H-h-10),m={img:id,x:(W-w)/2,y:top,w,h},pg=paper.pg;
  remember(pg);pg.images=[...pg.images,m];redraw(pg);touch(pg);setTool('lasso');select([],[m]);
}
async function paste(){
  if(!inClaude)try{for(const it of await navigator.clipboard.read()){const t=it.types.find(t=>t.startsWith('image/'));if(t)return insertImage(await it.getType(t))}return toast('In der Zwischenablage ist kein Bild.')}catch{}
  $('pastebox').textContent='';$('pastedlg').showModal();$('pastebox').focus();
}
addEventListener('paste',e=>{if(!book)return;const f=[...e.clipboardData.files].find(f=>f.type.startsWith('image/'));if(f){e.preventDefault();if($('pastedlg').open)$('pastedlg').close();insertImage(f)}else if($('pastedlg').open){e.preventDefault();toast('In der Zwischenablage ist kein Bild.')}});
const script=src=>new Promise((res,rej)=>{if(document.querySelector(`script[src="${src}"]`))return res();const s=document.createElement('script');s.src=src;s.onload=res;s.onerror=rej;document.head.append(s)});
async function insertPdf(f){
  try{
    toast('PDF wird geladen …');await script('lib/pdf.min.js');pdfjsLib.GlobalWorkerOptions.workerSrc='lib/pdf.worker.min.js';
    const pdf=await pdfjsLib.getDocument({data:await f.arrayBuffer()}).promise,out=[],n=Math.min(pdf.numPages,80);
    for(let i=1;i<=n;i++){
      toast(`Seite ${i} von ${n} …`);const p=await pdf.getPage(i),v1=p.getViewport({scale:1}),v=p.getViewport({scale:1700/Math.max(v1.width,v1.height)}),c=document.createElement('canvas');c.width=v.width;c.height=v.height;
      await p.render({canvasContext:c.getContext('2d'),viewport:v}).promise;const id=uid();await put('img:'+id,c.toDataURL('image/jpeg',.88));c.width=0;out.push(blank('leer',v.width>v.height?'a4q':'a4',id));
    }
    insertPages(cur+1,out);toast(pdf.numPages>n?`Die ersten ${n} Seiten sind eingefügt.`:n===1?'1 Seite eingefügt':n+' Seiten eingefügt');
  }catch{toast('Dieses PDF lässt sich nicht öffnen.')}
}
const pick=(id,fn)=>{$(id).onchange=()=>{const f=$(id).files[0];$(id).value='';if(f)fn(f)}};
pick('imgfile',insertImage);pick('pdffile',insertPdf);

/* ---------- Menüs, Hinweise, Dialoge ---------- */
const I={page:'<path d="M14 3H6a1 1 0 00-1 1v16a1 1 0 001 1h12a1 1 0 001-1V8z"/><path d="M14 3v5h5"/>',img:'<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M4 18l5-5 4 4 3-3 4 4"/>',clip:'<rect x="5" y="5" width="14" height="16" rx="2"/><rect x="9" y="3" width="6" height="4" rx="1"/>',grid:'<path d="M4 4h16v16H4zM4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16"/>',lines:'<path d="M4 7h16M4 12h16M4 17h16"/>',blank:'<rect x="5" y="3" width="14" height="18" rx="1.5"/>',size:'<path d="M4 9V4h5M20 15v5h-5M4 4l6 6M20 20l-6-6"/>',out:'<path d="M12 15V4M8 7l4-4 4 4M5 12v8h14v-8"/>',bin:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',gear:'<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',fit:'<path d="M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4"/>',save:'<path d="M5 3h11l4 4v13a1 1 0 01-1 1H5a1 1 0 01-1-1V4a1 1 0 011-1z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/>'};
function menu(btn,items){
  menuBtn=btn;
  const m=$('menu');m.replaceChildren(...items.map(it=>{if(!it)return el('hr');const b=el('button',it[3]||'');b.innerHTML=svg(I[it[0]]);b.append(it[1]);b.onclick=()=>{m.hidden=true;it[2]()};return b}));
  m.hidden=false;const r=btn.getBoundingClientRect();m.style.top=r.bottom+8+'px';m.style.left=clamp(r.left-20,8,innerWidth-m.offsetWidth-8)+'px';
}
/* Tipp daneben schließt das Menü. Nur der Knopf, der es geöffnet hat, öffnet es dabei nicht gleich wieder. */
let menuShut=false,menuBtn=null;
addEventListener('pointerdown',e=>{menuShut=false;if(!$('menu').hidden&&!e.target.closest('#menu')){$('menu').hidden=true;menuShut=e.target.closest('#add,#more')===menuBtn}},true);
let toastTimer;
function toast(text,label,fn){const t=$('toast');t.firstChild.textContent=text;const b=t.lastChild;b.hidden=!label;if(label){b.textContent=label;b.onclick=()=>{t.hidden=true;fn()}}t.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.hidden=true,label?7000:3500)}
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
/* Fragt nach und liefert den Index der gewählten Antwort, -1 bei Abbruch */
function choose(title,text,labels){return new Promise(res=>{const d=$('choose');d.children[0].textContent=title;d.children[1].textContent=text;let r=-1;
  d.children[2].replaceChildren(el('span','gap'),...labels.map((l,i)=>{const b=el('button',i===labels.length-1?'solid':'',l);b.onclick=()=>{r=i;d.close()};return b}));d.onclose=()=>res(r);d.showModal()})}
function fullscreen(){
  const d=document,r=d.documentElement;
  Promise.resolve(d.fullscreenElement||d.webkitFullscreenElement?(d.exitFullscreen||d.webkitExitFullscreen).call(d):(r.requestFullscreen||r.webkitRequestFullscreen).call(r)).catch(()=>toast('Vollbild geht hier nicht.'));
}
const again=()=>{const x=menuShut;menuShut=false;return x};
$('add').onclick=()=>{if(again())return;const n=(s)=>insertPages(cur+1,[blank(s)]);menu($('add'),[['grid','Kariertes Blatt',()=>n('kariert')],['lines','Liniertes Blatt',()=>n('liniert')],['blank','Leeres Blatt',()=>n('leer')],['size','Anderes Format …',sheetDlg],null,['img','Bild',()=>$('imgfile').click()],['clip','Aus der Zwischenablage',paste],['page','PDF',()=>$('pdffile').click()]])};
$('more').onclick=()=>{if(again())return;menu($('more'),[...(zoom!==1?[['fit','Auf Breite einpassen',()=>{zoom=1;refit()}]]:[]),...(document.fullscreenEnabled||document.webkitFullscreenEnabled?[['fit',document.fullscreenElement||document.webkitFullscreenElement?'Vollbild beenden':'Vollbild',fullscreen]]:[]),...(folder?[['page','Wissen für den Tutor',wissenDlg]]:[]),['out','Als PDF ausgeben',exportPdf],['save','Alles sichern',backup],['gear','Einstellungen',settings],null,['bin','Dieses Blatt löschen',()=>removePage(pages[cur]),'danger']])};
const choice={papers:'kariert',sizes:'a4'};
for(const id of ['papers','sizes'])$(id).querySelectorAll('button').forEach(b=>b.onclick=()=>mark(id,b.dataset.v));
function mark(id,v){choice[id]=v;$(id).querySelectorAll('button').forEach(b=>{b.classList.toggle('on',b.dataset.v===v);b.setAttribute('aria-pressed',b.dataset.v===v)})}
function sheetDlg(){mark('papers','kariert');mark('sizes','a4');$('sheet').showModal()}
$('create').onclick=()=>{$('sheet').close();insertPages(cur+1,[blank(choice.papers,choice.sizes)])};
/* Übersicht */
function miniature(pg,px,c=document.createElement('canvas')){const [w,h]=SIZES[pg.size],k=px/w;c.width=px;c.height=Math.round(h*k);render(c.getContext('2d'),pg,k,{dark:isDark()});return c}
$('pageno').onclick=()=>{
  const draw=[];$('thumbs').replaceChildren(...pages.map((pg,i)=>{
    const d=el('div',i===cur?'on':''),go=el('button','go'),c=document.createElement('canvas'),x=el('button','x');const [w,h]=SIZES[pg.size];c.width=256;c.height=Math.round(256*h/w);
    draw.push(()=>loaded(pg).then(()=>miniature(pg,256,c)));go.append(c,String(i+1));go.setAttribute('aria-label','Zu Blatt '+(i+1));go.onclick=()=>{$('over').close();goTo(i)};
    x.innerHTML=svg(I.bin);x.setAttribute('aria-label',`Blatt ${i+1} löschen`);x.onclick=()=>{$('over').close();removePage(pg)};d.append(go,x);return d}));
  $('over').showModal();(async()=>{for(const f of draw){if(!$('over').open)return;await f();await new Promise(requestAnimationFrame)}})();
};

/* ---------- Dateien ausgeben und sichern ---------- */
function download(file){const a=el('a');a.href=URL.createObjectURL(file);a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)}
async function hand(file,title,text){
  if(inClaude){const d=await cap('downloads');if(!d){toast('Dateien lassen sich hier nicht sichern.');return false}
    try{await d.save({filename:file.name,data:file});return true}catch(e){if(e?.code!=='declined')toast('Dateien lassen sich hier nicht sichern. Öffne den Tutor im Browser.');return false}}
  const can=navigator.canShare?.({files:[file]});if(!can){download(file);return true}
  try{await navigator.share({files:[file]});return true}catch(e){if(e.name==='AbortError')return false}
  if(await choose(title,text,['Schließen','Sichern oder teilen'])!==1)return false;
  try{await navigator.share({files:[file]});return true}catch(e){if(e.name==='AbortError')return false;download(file);return true}
}
const clean=s=>s.replace(/[\\/:*?"<>|]/g,' ').trim()||'Notizbuch';
async function exportPdf(){
  try{
    toast('PDF wird erstellt …');await script('lib/jspdf.umd.min.js');let doc=null;const name=book.name;
    for(const pg of [...pages]){
      await loaded(pg);const [w,h]=SIZES[pg.size],k=Math.min(2,2400/Math.max(w,h)),c=document.createElement('canvas');c.width=w*k;c.height=h*k;render(c.getContext('2d'),pg,k);
      const mm=[w*.21,h*.21],o=w>h?'l':'p';if(doc)doc.addPage(mm,o);else doc=new jspdf.jsPDF({unit:'mm',format:mm,orientation:o});doc.addImage(c.toDataURL('image/jpeg',.9),'JPEG',0,0,...mm);c.width=0;
    }
    $('toast').hidden=true;await hand(new File([doc.output('blob')],clean(name)+'.pdf',{type:'application/pdf'}),'PDF ist fertig','Wähle im nächsten Schritt „In Dateien sichern“ oder eine App.');
  }catch{toast('Das PDF konnte nicht erstellt werden.')}
}
const SETTINGS=['model','voice','voicename','shapes','scribble','autoback','tray','finger','paper','chat','kit'];
async function backup(){
  try{
    await flush();await saveLib();for(const fo of lib.folders)for(const b of fo.books){const d=await bookDoc(b.id);if(inClaude&&d)for(const id of d.ids){const pg=await get('page:'+id);if(pg)await Promise.all(imgsOf(pg).map(x=>get('img:'+x)))}}const keys=await tx('readonly',s=>s.getAllKeys()),vals=await tx('readonly',s=>s.getAll()),rec={};
    const all=new Map(keys.map((k,i)=>[k,vals[i]])),keep=k=>{if(all.has(k))rec[k]=all.get(k)};keep('lib');
    for(const fo of lib.folders)for(const b of fo.books){keep('book:'+b.id);for(const id of rec['book:'+b.id]?.ids||[]){keep('page:'+id);const pg=rec['page:'+id];if(pg)imgsOf(pg).forEach(x=>keep('img:'+x))}}
    const settings={};for(const k of [...SETTINGS,...(store.get('bakkey')==='1'?['key']:[])])settings[k]=store.get(k);
    const json=JSON.stringify({app:'tutor',v:1,at:Date.now(),settings,rec},(k,v)=>v instanceof Float32Array?{f:Array.from(v,x=>Math.round(x*100)/100)}:v);
    const d=new Date(),day=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    if(await hand(new File([json],`Tutor-Sicherung ${day}.json`,{type:'application/json'}),'Sicherung ist fertig','Wähle im nächsten Schritt „In Dateien sichern“.')){store.set('bak',String(Date.now()));toast('Gesichert')}bakInfo();
  }catch{toast('Die Sicherung konnte nicht erstellt werden.')}
}
async function restoreFile(f){
  let d;try{d=JSON.parse(await f.text(),(k,v)=>v&&Array.isArray(v.f)&&Object.keys(v).length===1?Float32Array.from(v.f):v)}catch{}
  if(!d||d.app!=='tutor'||!d.rec||!d.rec.lib||!Array.isArray(d.rec.lib.folders))return toast('Das ist keine Tutor-Sicherung.');
  const books=d.rec.lib.folders.reduce((n,x)=>n+x.books.length,0),when=new Date(d.at).toLocaleDateString('de-DE');
  let mode=1;if(lib.folders.length){mode=await choose('Sicherung einspielen',`Vom ${when}, ${books===1?'1 Notizbuch':books+' Notizbücher'}. „Alles ersetzen“ stellt genau diesen Stand her und entfernt, was jetzt in der App liegt. „Dazulegen“ behält beides.`,['Abbrechen','Alles ersetzen','Dazulegen']);if(mode<1)return}
  if($('dlg').open)$('dlg').close();await flush();leave();
  if(mode===2){
    const rec={},names=new Map();for(const fo of d.rec.lib.folders){fo.id=uid();for(const b of fo.books){const id=uid();const doc=d.rec['book:'+b.id];if(doc&&doc.ids){doc.ids=doc.ids.map(p=>{const n=uid(),pg=d.rec['page:'+p];if(pg)rec['page:'+n]={...pg,id:n};return n});rec['book:'+id]=doc}b.id=id}const same=lib.folders.find(x=>x.name===fo.name);if(same)same.books.push(...fo.books);else lib.folders.push(fo)}
    for(const k in d.rec)if(k.startsWith('img:'))rec[k]=d.rec[k];rec.lib=lib;
    await write(s=>{for(const k in rec)s.put(rec[k],k)});
  }else{
    await write(s=>{s.clear();for(const k in d.rec)s.put(d.rec[k],k)});lib=d.rec.lib;
    for(const k in d.settings||{})if(SETTINGS.includes(k)||k==='key')store.set(k,d.settings[k]);
    try{kit={...kit,...JSON.parse(store.get('kit'))}}catch{}applySettings();
  }
  imgs.clear();folder=null;showLib();toast('Alles wieder da');
}
pick('bakfile',restoreFile);$('backup').onclick=backup;$('save').onclick=backup;$('restore').onclick=()=>$('bakfile').click();
function bakInfo(){const t=+store.get('bak');$('lastbak').textContent=t?'Zuletzt gesichert am '+new Date(t).toLocaleString('de-DE',{dateStyle:'medium',timeStyle:'short'}):'Noch keine Sicherung erstellt.'}

/* ---------- Ablage ---------- */
function folderArt(c,n){return `<svg viewBox="0 0 150 118"><path d="M4 20a8 8 0 018-8h38l12 12h76a8 8 0 018 8v76a8 8 0 01-8 8H12a8 8 0 01-8-8z" fill="${c}" style="filter:brightness(.68)"/>${n>1?'<rect x="20" y="25" width="104" height="60" rx="3" fill="#cfd6e1" transform="rotate(-2 72 55)"/>':''}${n?'<rect x="16" y="31" width="116" height="60" rx="3" fill="#fff"/><path d="M26 42h60M26 50h84" stroke="#b9c4d6" stroke-width="2.4"/>':''}<path d="M4 52a7 7 0 017-7h128a7 7 0 017 7v56a8 8 0 01-8 8H12a8 8 0 01-8-8z" fill="${c}"/></svg>`}
const tintOf=it=>COVERS[[...it.id].reduce((n,c)=>(n*31+c.charCodeAt(0))%997,7)%6];
const count=(n,a,b)=>n+' '+(n===1?a:b);
function card(it,i,isBook,home){
  const d=el('div','it'+(isBook?'':' folder')),o=el('button','open'),c=it.color||tintOf(it);
  const art=el('span','art'+(isBook?' cover':''));art.style.setProperty('--c',c);
  if(!isBook)art.innerHTML=folderArt(c,it.books.length);else if(it.thumb)art.style.backgroundImage=`url(${it.thumb})`;else art.classList.add('blank');
  o.append(art,el('b','',it.name),el('small','',home?home.name:isBook?count(it.count||1,'Blatt','Blätter'):count(it.books.length,'Notizbuch','Notizbücher')));
  o.onclick=()=>{if(isBook){if(home)folder=home;openBook(it)}else{folder=it;showLib()}};d.append(o);
  if(!home){const m=el('button','dots','•••');m.style.fontSize='13px';m.setAttribute('aria-label',it.name+' bearbeiten');m.onclick=()=>edit(it);d.append(m)}
  return d;
}
function showLib(){
  $('lib').hidden=false;$('desk').hidden=true;const list=folder?folder.books:lib.folders;
  $('libtitle').textContent=folder?folder.name:'Ablage';$('up').hidden=!folder;$('save').hidden=!!folder||!lib.folders.length;$('new').textContent=folder?'Neues Notizbuch':'Neuer Ordner';
  const rec=folder?[]:lib.folders.flatMap(f=>f.books.map((b,i)=>({b,i,f}))).filter(x=>x.b.at).sort((a,b)=>b.b.at-a.b.at).slice(0,6);
  $('recent').hidden=!rec.length;document.querySelector('.shelf').replaceChildren(...rec.map(x=>card(x.b,x.i,true,x.f)));
  $('foldhead').hidden=!!folder||!rec.length;$('items').replaceChildren(...list.map((it,i)=>card(it,i,!!folder)));
  const e=$('empty');e.hidden=!!list.length;
  if(!list.length){const p=el('p','',folder?'In diesem Ordner liegt noch nichts. Leg ein Notizbuch an, dann kannst du losrechnen.':'Leg für jedes Fach einen Ordner an. Darin sammelst du deine Notizbücher.'),row=el('div');
    if(!folder){for(const n of ['Thermodynamik','Maschinenelemente','Mathe']){const b=el('button','soft',n);b.onclick=async()=>{folder={id:uid(),name:n,books:[]};lib.folders.push(folder);await saveLib();showLib()};row.append(b)}const b=el('button','soft','Sicherung einspielen');b.onclick=()=>$('bakfile').click();row.append(b)}e.replaceChildren(p,row)}
}
$('up').onclick=()=>{folder=null;showLib()};
let editing=null,sure=false,tint='';
function edit(item){
  editing=item;sure=false;const list=folder?folder.books:lib.folders;tint=item?item.color||tintOf(item):COVERS[list.length%6];
  $('nametitle').textContent=item?'Bearbeiten':folder?'Neues Notizbuch':'Neuer Ordner';$('name').value=item?item.name:'';$('remove').hidden=!item;$('remove').textContent='Löschen';
  const paintColors=()=>$('colors').replaceChildren(...COVERS.map((c,i)=>{const b=el('button',c===tint?'on':''),x=el('i');x.style.setProperty('--c',c);b.append(x);b.setAttribute('aria-label','Farbe '+(i+1));b.onclick=()=>{tint=c;paintColors()};return b}));paintColors();
  $('namedlg').showModal();$('name').focus();
}
$('new').onclick=()=>edit(null);$('nocancel').onclick=()=>$('namedlg').close();
$('ok').onclick=async()=>{
  const name=$('name').value.trim();if(!name)return $('name').focus();$('namedlg').close();
  if(editing){editing.name=name;editing.color=tint}else if(!folder){folder={id:uid(),name,color:tint,books:[]};lib.folders.push(folder)}
  else{const b={id:uid(),name,color:tint,count:1};folder.books.push(b);await saveLib();return openBook(b)}
  await saveLib();showLib();
};
$('name').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('ok').click()}};
$('remove').onclick=async()=>{
  if(!sure){sure=true;$('remove').textContent=folder?'Wirklich löschen?':'Samt Inhalt löschen?';return}$('namedlg').close();
  for(const b of folder?[editing]:editing.books){const d=await bookDoc(b.id),ks=['book:'+b.id];if(d)for(const id of d.ids){const pg=await get('page:'+id);ks.push('page:'+id);if(pg)ks.push(...imgsOf(pg).map(x=>'img:'+x))}await del(...ks)}
  const list=folder?folder.books:lib.folders;list.splice(list.indexOf(editing),1);await saveLib();showLib();
};
async function openBook(b){
  const d=await loadPages(b.id);book=b;pages=d.pages;cur=d.cur;undos=[];redos=[];undoState();history=[];zoom=1;paper=null;els=[];dirty.clear();
  $('log').replaceChildren();$('title').textContent=b.name;$('lib').hidden=true;$('desk').hidden=false;lastW=stage.clientWidth;
  build();pageNo();setTool('pen');goTo(cur);status();if(d.fresh)pages.forEach(touch);else touch();
}
function leave(){setLive(false);stopAll();clearSel();laserOff();if(!book)return;const b=book;const pg=pages[0];try{b.thumb=miniature(pg,300).toDataURL('image/jpeg',.7)}catch{}const done=flush();book=null;paper=null;io.disconnect();queue.clear();els=[];pages=[];stack.replaceChildren();imgs.clear();return done}
$('home').onclick=()=>{micCancel();leave();showLib()};

/* ---------- Claude zeigt auf dem Blatt ---------- */
let run=0;
function clearMarks(){run++;if(paper){wipeAll();paper.d.querySelectorAll('.note').forEach(n=>n.remove())}if(talking)hush()}
const KIND={fehler:'#d92b35',richtig:'#177a45',hinweis:'#2463c4'};
function ring(e,c){octx.beginPath();octx.ellipse(e.cx,e.cy,e.rx,e.ry,0,0,7);octx.strokeStyle=c;octx.lineWidth=3.5;octx.stroke()}
/* Hinweis dorthin setzen, wo er am wenigsten verdeckt */
function placeNote(m,e){
  const n=el('div','note '+(m.art||''),m.text);n.style.left=0;paper.d.append(n);const k=W/paper.w,w=n.offsetWidth*k,h=n.offsetHeight*k,pg=paper.pg;
  const busyAt=(x,y)=>{const r=[x-6,y-6,x+w+6,y+h+6];let c=0;for(const s of pg.strokes)if(cross(s.b,r))c++;for(const i of pg.images)if(cross([i.x,i.y,i.x+i.w,i.y+i.h],r))c+=4;return c};
  const X=clamp(e.cx-e.rx,10,W-w-10),opts=[[e.cx+e.rx+14,e.cy-h/2],[X,e.cy+e.ry+12],[X,e.cy-e.ry-h-12],[e.cx-e.rx-w-14,e.cy-h/2],[clamp(W-w-14,10,W),e.cy+e.ry+12]].filter(([x,y])=>x>=6&&x+w<=W-6&&y>=6&&y+h<=H-6);
  const best=opts.map(o=>[busyAt(...o),o]).sort((a,b)=>a[0]-b[0])[0];const [x,y]=best?best[1]:[X,clamp(e.cy+e.ry+12,6,H-h-6)];n.style.left=x/W*100+'%';n.style.top=y/H*100+'%';
}
async function present(marks,spoken){
  const my=++run,done=[];let speaking=true;say(spoken).finally(()=>speaking=false);
  for(const m of marks){
    if(my!==run)return;const b=m.b,e={cx:(b[0]+b[2])/2,cy:(b[1]+b[3])/2,rx:(b[2]-b[0])/2*1.12+14,ry:(b[3]-b[1])/2*1.15+12},c=KIND[m.art]||KIND.fehler;
    const y=tops[paper.i]+e.cy/H*paper.h;if(y<stage.scrollTop+80||y>stage.scrollTop+stage.clientHeight-120)stage.scrollTo({top:Math.max(0,y-stage.clientHeight/2),behavior:'smooth'});
    if(m.text)placeNote(m,e);
    const t0=performance.now(),last=m===marks[marks.length-1];
    await new Promise(res=>{(function frame(){
      if(my!==run)return res();const t=performance.now()-t0,a=t/330;wipeAll();done.forEach(d=>ring(d.e,d.c));ring(e,c);
      octx.lineCap='round';for(const [w,col] of [[20,'rgba(234,51,35,.14)'],[15,'rgba(234,51,35,.2)'],[10,LASER],[4,'#fff']]){octx.beginPath();octx.ellipse(e.cx,e.cy,e.rx,e.ry,0,a-.8,a);octx.lineWidth=w;octx.strokeStyle=col;octx.stroke()}
      if(t<2200||last&&speaking)requestAnimationFrame(frame);else res()})()});
    done.push({e,c});
  }
  if(my===run){wipeAll();done.forEach(d=>ring(d.e,d.c))}
}
/* Striche zu Schriftblöcken zusammenfassen: damit trifft Claude die Stelle genau */
function blocks(pg){
  const s=pg.strokes.filter(x=>x.t==='pen'),root=s.map((_,i)=>i),find=i=>{while(root[i]!==i)i=root[i]=root[root[i]];return i};
  if(s.length>2500)return[];
  for(let i=0;i<s.length;i++)for(let j=Math.max(0,i-400);j<i;j++){const a=s[i].b,b=s[j].b;if(a[0]-9<b[2]&&a[2]+9>b[0]&&a[1]-1<b[3]&&a[3]+1>b[1])root[find(i)]=find(j)}
  const g=new Map();s.forEach((x,i)=>{const r=find(i),b=g.get(r);g.set(r,b?[Math.min(b[0],x.b[0]),Math.min(b[1],x.b[1]),Math.max(b[2],x.b[2]),Math.max(b[3],x.b[3])]:[...x.b])});
  return[...g.values()].sort((a,b)=>Math.round((a[1]+a[3])/90)-Math.round((b[1]+b[3])/90)||a[0]-b[0]).slice(0,220);
}
/* Wissen zum Fach (Ordner): selbst eingefügt, oder von einem Claude-Chat in die Datenbank der App geschrieben.
   Die KI im Tutor kennt den Chat nicht, dieser Text ist die Brücke. */
const fachId=name=>(name||'').toLowerCase().replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue').replace(/ß/g,'ss').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'allgemein';
async function chatWissen(){
  if(!inClaude||!folder)return'';
  try{const db=await cap('db'),d=db&&await within(db.collection('wissen').doc(fachId(folder.name)).get(),4000);return d&&d.exists?String(d.data().text||''):''}catch{return''}
}
async function wissenBlock(){
  const t=[folder?.wissen,await chatWissen()].filter(Boolean).join('\n\n').slice(0,16000);
  return t?'\n\nHintergrundwissen aus seinem Lern-Chat zu diesem Fach (Stand, Stoff, Fehler, Lernregeln). Nutze es und halte dich an seine Lernregeln, die Antwortform oben bleibt:\n<wissen>\n'+t.replace(/<\/?wissen>/g,'')+'\n</wissen>':'';
}
const auftrag=()=>`Schreib alles, was mein Tutor zum Fach „${folder.name}“ aus diesem Chat wissen soll (Lernstand, behandelter Stoff, meine typischen Fehler, wichtige Formeln und Werte, Unterrichtsregeln, Prüfungstermin), in die Datenbank meines Artefakts ${LINKS.claude}: Dokument wissen/${fachId(folder.name)}, Feld "text", höchstens 12000 Zeichen. Wenn es das Dokument schon gibt, ergänze und aktualisiere es. Kannst du nicht in die Datenbank schreiben, gib mir den Text zum Einfügen.`;
async function wissenDlg(){
  if(!folder)return;$('wtitle').textContent='Wissen: '+folder.name;$('wown').value=folder.wissen||'';$('wcmd').hidden=true;$('wchat').textContent='';$('wcopy').hidden=$('whint').hidden=!inClaude;
  $('wdlg').showModal();const t=await chatWissen();
  $('wchat').textContent=!inClaude?'':t?'Aus dem Chat angekommen ('+t.length+' Zeichen): '+t.slice(0,300)+(t.length>300?' …':''):'Aus einem Chat ist noch nichts angekommen.';
}
$('wown').oninput=()=>{folder.wissen=$('wown').value.slice(0,12000);clearTimeout(wissenTimer);wissenTimer=setTimeout(saveLib,600)};let wissenTimer=0;
$('wdlg').addEventListener('close',()=>{clearTimeout(wissenTimer);saveLib()});
$('wcopy').onclick=async()=>{
  const t=auftrag();try{await navigator.clipboard.writeText(t);toast('Kopiert. Jetzt in deinen Lern-Chat einfügen.')}
  catch{const c=$('wcmd');c.hidden=false;c.value=t;c.focus();c.select()}
};
const SYSTEM=(w,h,ort)=>`Du bist persönlicher Tutor eines Ingenieurstudenten (Maschinenbau/Motorsport). Du siehst sein Blatt mit Aufgabe und handschriftlicher Rechnung und redest mit ihm auf Deutsch, per Du, kurz und direkt.
Notizbuch: ${ort}

So arbeitest du:
- Rechne jeden Schritt selbst nach, auch Einheiten und Vorzeichen, bevor du etwas beurteilst. Der erste Fehler zählt, Folgefehler nur erwähnen.
- Gib zuerst einen Hinweis, damit er selbst weiterkommt. Die ganze Lösung nur, wenn er ausdrücklich danach fragt.
- Ist alles richtig, sag das klar.
- Kannst du etwas nicht sicher lesen, zeig die Stelle und frag nach, statt zu raten.
- Erfinde keine Norm-, Tabellen- oder Stoffwerte. Fehlt einer, sag welcher, und bitte ihn, die Tabelle als Bild einzufügen.
- Er redet oft per Sprache. Die Spracherkennung kann Wörter verfälschen.

Antworte genau in dieser Form, nichts davor oder danach:
<pruefung>deine eigene knappe Nachrechnung, er sieht sie nicht</pruefung>
<zeigen>[{"bloecke":["b3","b4"],"art":"fehler","text":"höchstens 10 Wörter, ohne LaTeX","sagen":"ein Satz zum Vorlesen"}]</zeigen>
<antwort>Erklärung in wenigen Sätzen, Formeln in LaTeX zwischen $...$, kein Markdown</antwort>
<sprache>dieselbe Aussage zum Vorlesen in ein bis drei Sätzen, Formeln ausgesprochen</sprache>

"art" ist fehler, richtig oder hinweis. Höchstens 3 Einträge, [] wenn es nichts zu zeigen gibt. "bloecke" nennt die Schriftblöcke aus der mitgeschickten Liste, die zur gemeinten Stelle gehören, und nur diese. Liegt die Stelle in einem eingefügten Bild, gib statt "bloecke" ein "box":[x1,y1,x2,y2] in Pixeln des aktuellen Blatts (${w}x${h}) an.`;
const part=(t,n)=>{const i=t.indexOf('<'+n+'>');if(i<0)return null;const a=i+n.length+2,j=t.indexOf('</'+n+'>',a);return j<0?t.slice(a).replace(/<\/?[a-z]*$/,''):t.slice(a,j)};
function add(text,cls){const d=el('div','msg '+(cls||''),text);$('log').append(d);$('log').scrollTop=1e9;return d}
const tex=d=>window.renderMathInElement?.(d,{delimiters:[{left:'$$',right:'$$',display:true},{left:'\\[',right:'\\]',display:true},{left:'$',right:'$',display:false},{left:'\\(',right:'\\)',display:false}],throwOnError:false});
function problem(code,msg){
  if(!navigator.onLine)return'Kein Internet. Schreiben geht weiter, ich selbst brauche eine Verbindung.';
  if(code===401)return'Der API-Schlüssel stimmt nicht. Trag ihn in den Einstellungen neu ein.';
  if(code===429)return'Zu viele Anfragen in kurzer Zeit. Warte eine Minute und frag noch einmal.';
  if(code===529||code>=500)return'Claude ist gerade überlastet. Versuch es gleich noch einmal.';
  if(/credit/i.test(msg||''))return'Dein API-Guthaben ist leer. Lade es auf console.anthropic.com auf.';
  return'Das hat nicht geklappt: '+(msg||code||'keine Verbindung');
}
const shot=(pg,max)=>{const [w,h]=SIZES[pg.size],k=Math.min(max/Math.max(w,h),inClaude?Math.sqrt(1.12e6/(w*h)):9),c=document.createElement('canvas');c.width=Math.round(w*k);c.height=Math.round(h*k);render(c.getContext('2d'),pg,k);return{w:c.width,h:c.height,k,url:c.toDataURL('image/jpeg',.88)}};
const imgPart=s=>({type:'image',source:{type:'base64',media_type:'image/jpeg',data:s.url.split(',')[1]}});
let busy=false,abort=null,history=[],talking=0;
/* Weg 1: API-Schlüssel (Home-Bildschirm und Safari) */
async function viaKey({system,turns,prev,cur,text},signal,onText){
  const content=[];if(prev)content.push({type:'text',text:'Vorheriges Blatt, nur zum Nachlesen:'},imgPart(prev));content.push({type:'text',text:'Aktuelles Blatt:'},imgPart(cur),{type:'text',text});
  const r=await fetch('https://api.anthropic.com/v1/messages',{method:'POST',signal,headers:{'content-type':'application/json','x-api-key':store.get('key'),'anthropic-version':'2023-06-01','anthropic-dangerous-direct-browser-access':'true'},
    body:JSON.stringify({model:$('model').value,max_tokens:8000,stream:true,system,messages:[...turns,{role:'user',content}]})});
  const fail=(code,m)=>Object.assign(new Error(m||''),{code});
  if(!r.ok)throw fail(r.status,(await r.json().catch(()=>({}))).error?.message);
  const rd=r.body.getReader(),dec=new TextDecoder();let buf='',out='';
  for(;;){const {done,value}=await rd.read();if(done)return out;buf+=dec.decode(value,{stream:true});let i;
    while((i=buf.indexOf('\n'))>=0){const line=buf.slice(0,i).trim();buf=buf.slice(i+1);if(!line.startsWith('data:'))continue;const ev=JSON.parse(line.slice(5));
      if(ev.type==='error')throw fail(529,ev.error?.message);if(ev.type==='content_block_delta'&&ev.delta.type==='text_delta')onText(out+=ev.delta.text)}}
}
/* Weg 2: das Abo (Artifact in Claude) */
async function viaPlan({system,turns,prev,cur,text},signal,onText){
  const sample=await cap('sample');if(!sample)throw{code:'not_granted'};
  const r=await sample([{role:'user',content:system},...turns,{role:'user',content:(prev?'Bild 1 ist das vorherige Blatt, nur zum Nachlesen. Bild 2 ist das aktuelle Blatt.':'Das Bild ist das aktuelle Blatt.')+'\n'+text}],
    {images:[...(prev?[toBlob(prev.url)]:[]),toBlob(cur.url)],cache:false,signal,modelTier:$('model').value.includes('opus')?'complex':'default',onText:e=>onText(e.text)});
  return r.text;
}
const PLAN={not_granted:'Erlaube dem Tutor, Claude zu benutzen. Lade die Seite neu, falls die Frage nicht mehr kommt.',sampling_disabled:'Claude ist für dieses Konto hier nicht verfügbar.',rate_limited:'Dein Abo-Limit ist gerade erreicht, oder es kamen zu viele Fragen auf einmal. Versuch es später noch einmal.',session_expired:'Melde dich bei Claude neu an.',images_unavailable:'Hier kann ich dein Blatt nicht sehen. Öffne den Tutor in claude.ai oder in der Claude-App.',refused:'Darauf kann ich nicht antworten.'};
async function ask(question){
  if(busy||!book)return;
  if(!inClaude&&!store.get('key')){toast('Trag zuerst deinen API-Schlüssel ein.');return settings()}
  busy=true;rec?.abort();activate(cur);clearSel();clearMarks();$('check').disabled=$('tip').disabled=true;
  const pg=paper.pg,b=book,ctl=abort=new AbortController();add(question,'me');const out=add('');status();let text='';
  try{
    const prev=pages[cur-1],use=prev&&(prev.strokes.length||prev.images.length||prev.bg)?prev:null;await loaded(pg);if(use)await loaded(use);
    const s=shot(pg,1500),bl=blocks(pg);
    const q={system:SYSTEM(s.w,s.h,(folder?folder.name+' / ':'')+b.name)+await wissenBlock(),turns:history,prev:use&&shot(use,1100),cur:s,
      text:(bl.length?'Schriftblöcke auf dem aktuellen Blatt als x1,y1,x2,y2 in Pixeln: '+bl.map((r,i)=>'b'+(i+1)+' '+r.map(v=>Math.round(v*s.k)).join(',')).join('; ')+'\n\n':'')+'Frage: '+question};
    text=await (inClaude?viaPlan:viaKey)(q,ctl.signal,t=>{const a=part(t,'antwort');if(a){out.textContent=a.trim();$('log').scrollTop=1e9}});
    if(book!==b)return;
    const answer=(part(text,'antwort')??text.replace(/<(pruefung|zeigen|sprache)>[\s\S]*?(<\/\1>|$)/g,'')).trim();if(!answer)throw new Error('leere Antwort');
    out.textContent=answer;tex(out);$('log').scrollTop=1e9;history.push({role:'user',content:question},{role:'assistant',content:answer});history=history.slice(-10);
    let marks=[];try{marks=JSON.parse(part(text,'zeigen')||'[]')}catch{}
    marks=(Array.isArray(marks)?marks:[]).slice(0,3).map(m=>{
      const q=(m.bloecke||[]).map(x=>bl[parseInt(String(x).replace(/\D/g,''))-1]).filter(Boolean);
      const r=q.length?[Math.min(...q.map(x=>x[0])),Math.min(...q.map(x=>x[1])),Math.max(...q.map(x=>x[2])),Math.max(...q.map(x=>x[3]))]:Array.isArray(m.box)&&m.box.length===4&&m.box.every(Number.isFinite)?m.box.map(v=>v/s.k):null;
      return r&&{b:r,art:m.art,text:m.text,sagen:m.sagen}}).filter(Boolean);
    const at=pages.indexOf(pg);if(at<0)return;if(marks.length&&els[at]!==paper)activate(at);
    talking++;const spoken=part(text,'sprache')||answer.replace(/\$[^$]*\$/g,'');
    (marks.length?present(marks,spoken):say(spoken)).finally(()=>{talking--;status();listen()});
  }catch(err){
    if(err?.name==='AbortError'||err?.code==='cancelled'){if(!out.textContent)out.remove()}
    else{const c=err?.code,m=err?.message||'';out.textContent=inClaude?PLAN[c]||'Claude hat gerade nicht geantwortet. Versuch es gleich noch einmal.':problem(c,m==='Failed to fetch'||m==='Load failed'?'':m);out.classList.add('err');if($('panel').hidden)toast(out.textContent)}
  }
  finally{busy=false;abort=null;$('check').disabled=$('tip').disabled=false;status();listen()}
}
/* In Safari und in der Claude-App gehört der Lautsprecherknopf Claude: Er liegt über unserem und muss nach jedem Laden
   einmal angetippt werden, sonst bleibt alles stumm. */
let tts=null,ownSound=false,soundOn=false,unheard='',soundHint=false;
async function useTts(t){
  tts=t;if(!t?.soundButton)return;
  try{t.onSound(e=>{soundOn=e.on;store.set('voice',e.on?'':'aus');sndUI();if(e.on&&unheard){const u=unheard;unheard='';say(u)}});
    ownSound=await t.soundButton($('snd'),{tone:'dark'});$('snd').classList.toggle('fremd',ownSound);
    if(ownSound&&!soundOn){store.set('voice','aus');sndUI()}}catch{ownSound=false}
}
cap('tts').then(useTts);
function hush(){window.speechSynthesis?.cancel();try{Promise.resolve(tts?.stop()).catch(()=>{})}catch{}}
function stopAll(){abort?.abort();clearMarks();hush()}
$('stop').onclick=stopAll;
/* Stimme */
const voices=()=>(window.speechSynthesis?.getVoices()||[]).filter(v=>v.lang.startsWith('de'));
const voice=()=>{const v=voices();return v.find(x=>x.name===store.get('voicename'))||v.find(x=>/premium|enhanced|erweitert|verbessert/i.test(x.name))||v.find(x=>/anna|petra|siri/i.test(x.name))||v[0]};
function sayHere(text){return new Promise(res=>{
  if(!window.speechSynthesis)return res();
  const u=new SpeechSynthesisUtterance(text);u.lang='de-DE';const v=voice();if(v)u.voice=v;u.onend=u.onerror=res;speechSynthesis.speak(u);setTimeout(res,2500+text.length*110)})}
async function say(text){
  if(!text||mic)return;
  if(ownSound&&!soundOn){unheard=text;if(!soundHint){soundHint=true;toast('Für Ton einmal oben auf den Lautsprecher tippen.')}return}
  if(store.get('voice')==='aus')return;
  if(!tts)return sayHere(text);
  try{await tts.speak(text.slice(0,1900),{language:'de'})}catch(e){
    if(e?.code==='stopped'||e?.code==='busy')return;
    if(e?.code==='not_granted')return toast('Vorlesen ist für den Tutor ausgeschaltet. Schalte es im Menü „Berechtigungen“ des Artefakts ein.');
    return sayHere(text);
  }
}
/* iOS lässt die Gerätestimme nur sprechen, wenn sie einmal direkt aus einem Tippen gestartet wurde. */
function unlock(){if(!window.speechSynthesis||tts)return;const u=new SpeechSynthesisUtterance('a');u.volume=0;u.lang='de-DE';speechSynthesis.resume?.();speechSynthesis.speak(u)}
$('check').onclick=()=>{unlock();ask('Prüf meine Rechnung und zeig mir den ersten Fehler.')};
$('tip').onclick=()=>{unlock();ask('Ich hänge. Gib mir nur einen Tipp für den nächsten Schritt.')};
$('ask').onsubmit=e=>{e.preventDefault();if(mic)return micStop();const q=$('q').value.trim();if(q&&!busy){unlock();$('q').value='';$('q').blur();ask(q)}};
$('q').onblur=()=>scrollTo(0,0);
/* Live: zuhören und antworten */
/* In der Claude-App gibt es für Seiten kein Mikrofon, auf claude.ai in Safari schon. Nach dem ersten Erlauben lädt die Seite neu. */
function noMic(){if(inClaude){showChat(true);$('q').focus();toast('Kein Mikrofon. Hast du es gerade erlaubt? Dann tipp nochmal auf Live. In der Claude-App geht es nicht: Öffne den Tutor in Safari oder diktiere mit der Tastatur.')}else toast('Das Mikrofon geht hier nicht. Erlaube es, oder öffne die Seite in Safari.')}
const SR=window.SpeechRecognition||window.webkitSpeechRecognition;let live=false,rec=null;
function status(){$('status').firstChild.textContent=mic?'Ich nehme auf. Nochmal aufs Mikro zum Senden.':busy?'Ich rechne nach …':talking?'Ich erkläre …':live?'Ich höre zu.':inClaude||store.get('key')?'Tippe auf Live, um mit mir zu reden.':'Für Antworten fehlt noch der API-Schlüssel.';$('stop').hidden=!busy&&!talking}
function listen(){
  if(!live||rec||busy||talking)return;status();const r=new SR();let text='',pause;r.lang='de-DE';r.interimResults=true;r.continuous=true;
  r.onresult=e=>{text=[...e.results].map(x=>x[0].transcript).join(' ').trim();$('status').firstChild.textContent=text;clearTimeout(pause);pause=setTimeout(()=>r.stop(),1400)};
  r.onerror=e=>{if(['not-allowed','service-not-allowed','audio-capture','language-not-supported'].includes(e.error)){setLive(false);noMic()}if(e.error==='aborted')text=''};
  r.onend=()=>{clearTimeout(pause);rec=null;if(live&&text&&!busy&&!talking)ask(text);else setTimeout(listen,400)};
  rec=r;try{r.start()}catch{rec=null;setLive(false)}
}
function setLive(on){live=on;$('live').classList.toggle('on',on);$('live').setAttribute('aria-pressed',on);if(on)listen();else rec?.abort();status()}
$('live').onclick=()=>{micCancel();if(live){stopAll();return setLive(false)}if(!SR)return noMic();if(!inClaude&&!store.get('key')){toast('Trag zuerst deinen API-Schlüssel ein.');return settings()}unlock();setLive(true)};

/* Mikrofon-Knopf: antippen nimmt auf, nochmal antippen sendet. Wo Seiten nicht aufnehmen dürfen (Claude-App),
   öffnet er die Tastatur zum Diktieren, und derselbe Knopf sendet den Text. */
let mic=null,micOff=false;
const joined=m=>[m.base,m.part].filter(Boolean).join(' ');
function micUI(){for(const id of ['mic','mic2']){$(id).classList.toggle('rec',!!mic);$(id).setAttribute('aria-pressed',!!mic)}$('q').placeholder=mic?'Ich höre zu …':'Frag zu deinem Blatt';status()}
function micKeys(){
  if($('q').value.trim())return $('ask').requestSubmit();
  showChat(true);$('q').focus();toast('Diktier mit dem Mikrofon der Tastatur. Dann nochmal auf diesen Knopf: senden.');
}
function micRun(m){
  const r=m.r=new SR();m.idle=false;r.lang='de-DE';r.interimResults=true;r.continuous=true;
  r.onresult=e=>{if(mic!==m)return;m.part=[...e.results].map(x=>x[0].transcript).join(' ').trim();$('q').value=joined(m);$('q').scrollLeft=1e6};
  r.onerror=e=>{if(['not-allowed','service-not-allowed','audio-capture','language-not-supported'].includes(e.error))m.dead=true};
  r.onend=()=>{if(mic!==m||m.r!==r)return;m.base=joined(m);m.part='';m.idle=true;
    if(m.dead)return micFail(m);if(m.end)return micSend(m);setTimeout(()=>{if(mic===m&&!m.end)micRun(m)},250)};
  try{r.start()}catch{micFail(m)}
}
function micFail(m){mic=null;micOff=true;$('q').value=joined(m);micUI();toast('Hier kann ich nicht aufnehmen. Tipp nochmal aufs Mikro: Dann diktierst du mit der Tastatur.')}
function micSend(m){clearTimeout(m.timer);mic=null;micUI();try{m.r.abort()}catch{}const q=joined(m).trim();$('q').value='';if(q)ask(q);else toast('Ich habe nichts verstanden.')}
function micStop(){const m=mic;if(m.end)return;m.end=true;unlock();if(m.idle)return micSend(m);m.timer=setTimeout(()=>{if(mic===m)micSend(m)},1500);try{m.r.stop()}catch{}}
function micCancel(){const m=mic;if(!m)return;mic=null;clearTimeout(m.timer);try{m.r.abort()}catch{}$('q').value='';micUI()}
function micTap(){
  if(mic)return micStop();
  if(!inClaude&&!store.get('key')){toast('Trag zuerst deinen API-Schlüssel ein.');return settings()}
  if(busy)return toast('Moment, ich antworte noch.');
  if(live)setLive(false);hush();
  if(!SR||micOff){unlock();return micKeys()}
  showChat(true);$('q').blur();mic={base:$('q').value.trim(),part:''};micUI();micRun(mic);
}
$('mic').onclick=$('mic2').onclick=micTap;
/* Vorlesen stumm schalten */
function sndUI(){const off=store.get('voice')==='aus';$('snd').classList.toggle('stumm',off);$('snd').setAttribute('aria-pressed',!off);$('voice').checked=!off}
$('snd').onclick=()=>{const off=store.get('voice')!=='aus';store.set('voice',off?'aus':'');if(off)hush();else unlock();sndUI();toast(off?'Vorlesen ist aus.':'Vorlesen ist an.')};

/* ---------- Einstellungen ---------- */
function showChat(on){$('panel').hidden=!on;$('desk').classList.toggle('chat',on);$('chat').classList.toggle('on',on);$('chat').setAttribute('aria-pressed',on);store.set('chat',on?'':'zu')}
$('chat').onclick=()=>showChat($('panel').hidden);
const SW={voice:['aus',false],shapes:['aus',false],scribble:['aus',false],autoback:['1',true],finger:['1',true],darkpaper:['dunkel',true,'paper'],bakkey:['1',true]};
function applySettings(){
  for(const id in SW){const [v,on,k]=SW[id];$(id).checked=(store.get(k||id)===v)===on}
  $('key').value=store.get('key');if(store.get('model'))$('model').value=store.get('model');
  const at=store.get('tray')||'oben';$('traypos').value=at;$('desk').dataset.tray=at;document.body.classList.toggle('darkpaper',isDark());showChat(store.get('chat')!=='zu');drawOpts();sndUI();status();
}
for(const id in SW)$(id).onchange=()=>{const [v,on,k]=SW[id];store.set(k||id,$(id).checked===on?v:'');applySettings();if(id==='voice'&&!$('voice').checked){hush();tts?.mute?.()}if(id==='darkpaper')requestAnimationFrame(()=>setTimeout(()=>els.forEach(p=>{if(p.ctx)paint(p)})))};
$('key').oninput=()=>{store.set('key',$('key').value.trim());status()};$('traypos').onchange=()=>{store.set('tray',$('traypos').value);applySettings()};$('model').onchange=()=>store.set('model',$('model').value);
$('voicesel').onchange=()=>{store.set('voicename',$('voicesel').value);speechSynthesis.cancel();say('So klinge ich.')};
async function settings(){
  const v=voices(),now=voice();$('voicesel').replaceChildren(...(v.length?v.map(x=>{const o=el('option','',x.name);o.value=x.name;o.selected=x===now;return o}):[el('option','','Standard')]));bakInfo();
  if(inClaude){$('offline').textContent=cloudNote||'Deine Notizen liegen in deinem Claude-Konto und sind auf jedem Gerät da, auf dem du den Tutor in Claude öffnest.';return $('dlg').showModal()}
  let ready=false;try{ready=!!navigator.serviceWorker?.controller&&!!await caches.match('app.js')}catch{}
  const home=navigator.standalone||matchMedia('(display-mode: standalone)').matches;
  $('offline').textContent=(ready?'Die App ist auf diesem Gerät gespeichert und startet auch ohne Internet.':'Die App ist noch nicht für offline gespeichert. Lass sie mit Internet kurz offen und öffne sie dann neu.')+(home?'':' Leg sie über „Teilen“ und „Zum Home-Bildschirm“ ab, damit das iPad deine Notizen nicht aufräumt.');
  $('dlg').showModal();
}
$('libset').onclick=settings;
if(!inClaude&&'serviceWorker' in navigator&&location.protocol!=='file:'){
  const had=!!navigator.serviceWorker.controller;navigator.serviceWorker.register('sw.js').catch(()=>{});
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(had)toast('Neue Version ist da','Laden',async()=>{await flush();location.reload()})});
}
document.body.classList.toggle('inclaude',inClaude);
$('plansw').href=LINKS.claude;$('keysw').href=LINKS.home;$(inClaude?'plansw':'keysw').classList.add('on');$(inClaude?'plansw':'keysw').removeAttribute('href');
/* Nach dem Neuladen durch eine neue Version da weitermachen, wo du warst */
let was=null;
function resume(){if(!was?.b)return;for(const f of lib.folders){const b=f.books.find(x=>x.id===was.b);if(b){folder=f;openBook(b).then(()=>$('q').value=was.q||'')}}was=null}
try{window.claude?.hot?.snapshot?.(()=>({b:book?.id,q:$('q').value}));window.claude?.hot?.ready?.(d=>{was=d;if(lib.folders.length&&!book)resume()})}catch{}
applySettings();setTool('pen');undoState();start();
