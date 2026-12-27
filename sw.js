// Lets the page open without a connection. It keeps only the public page files; the closet's locked files are kept by lock.js.
// The network comes first, so a newly published version is used at once. The kept copy is for when there is no connection.
// Other pages on this address have caches too, so this one touches only its own.
'use strict';
const BOX='digicloset-page',FILES=['./','style.css','crypto.js','sync.js','qrcode.js','lock.js','manifest.webmanifest','favicon.svg','icon-192.png','fonts/karla-latin-wght-normal.woff2','fonts/rokkitt-latin-700-normal.woff2'];
const root=new URL('./',location).href;
addEventListener('install',e=>e.waitUntil((async()=>{await(await caches.open(BOX)).addAll(FILES.map(f=>new Request(f,{cache:'no-cache'})));await skipWaiting()})()));
addEventListener('activate',e=>e.waitUntil(clients.claim()));
addEventListener('fetch',e=>{
 const u=new URL(e.request.url),name=u.href.split(/[?#]/)[0].slice(root.length).replace(/^index\.html$/,'');
 if(e.request.method!=='GET'||!u.href.startsWith(root)||/^(data\/|setup|closet\.bin$|lock\.json$|sw\.js$)/.test(name))return;
 const at=root+name;
 e.respondWith((async()=>{
  const box=await caches.open(BOX),old=await box.match(at);
  // Only the wait for an answer is limited, not the download of a large file.
  const stop=new AbortController,t=old&&setTimeout(()=>stop.abort(),8000);
  try{
   const r=await fetch(at,{cache:'no-cache',signal:stop.signal});clearTimeout(t);
   if(!r.ok)return r.status>=500&&old||r;
   const tag=r.headers.get('etag');if(!old||!tag||tag!==old.headers.get('etag')){const c=r.clone();e.waitUntil(box.put(at,c).catch(()=>{}))}
   return r;
  }catch(x){if(old)return old;throw x}
 })());
});
