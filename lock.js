'use strict';
{const $=i=>document.getElementById(i),say=(t,bad)=>{$('m').textContent=t;$('m').className=bad?'bad':''};
// "Keep it open" stores a key the browser won't reveal, not the password.
const store=(mode,f)=>new Promise((ok,no)=>{const o=indexedDB.open('closet-lock',1);o.onupgradeneeded=()=>o.result.createObjectStore('k');o.onerror=()=>no(o.error);o.onsuccess=()=>{const t=o.result.transaction('k',mode),r=f(t.objectStore('k'));t.oncomplete=()=>{o.result.close();ok(r.result)};t.onerror=()=>no(t.error)}});
const get=async(n,o)=>{const r=await fetch(n,{cache:'no-cache',...o});if(!r.ok)throw Object.assign(new Error(n),{status:r.status});return new Uint8Array(await r.arrayBuffer())};
let lock,sealed,offline=false;
// A copy for opening without a connection: the same locked files as on the site, still encrypted. closet.bin is written last, with lock.json in a header, so a half-finished copy is never used.
const BOX='digicloset-data',copy=async()=>{try{return await caches.open(BOX)}catch{return null}};
const lastCopy=async()=>{try{const r=await(await copy())?.match('closet.bin');return r&&{lock:JSON.parse(r.headers.get('x-lock')),sealed:new Uint8Array(await r.arrayBuffer())}}catch{return null}};
const remember=async files=>{const c=await copy();if(!c)return;for(const f of files)if(!await c.match(f))return;
 await c.put('closet.bin',new Response(sealed,{headers:{'x-lock':JSON.stringify(lock)}}));const own=new Set([...files,'closet.bin'].map(f=>new URL(f,location).href));for(const r of await c.keys())if(!own.has(r.url))await c.delete(r)};
const same65=(a,b)=>a.slice(0,65).every((x,i)=>x===b[i]);
// Chrome offers installing once. The offer is kept for the button at the foot of the page.
let offer=null;const offers=()=>{addEventListener('beforeinstallprompt',e=>{e.preventDefault();offer=e;window.myCloset?.changed?.()});addEventListener('appinstalled',()=>{offer=null;window.myCloset?.changed?.()})};offers();
navigator.serviceWorker?.register('sw.js').catch(()=>{});
async function show(priv,kept){
 const key=await contentKey(priv,sealed.slice(0,65),['decrypt']),box=JSON.parse(td.decode(await unseal(key,'closet',sealed.slice(65))));
 const todo=Object.entries(box.photos),files=todo.map(([,[f]])=>f),urls={},pics={},box2=await copy();let done=0;
 const work=async()=>{for(let x;x=todo.shift();){const[p,[f,type]]=x,had=await box2?.match(f).catch(()=>null),d=had?new Uint8Array(await had.arrayBuffer()):await get(f,{cache:'default'});
  pics[p]=new Blob([await unseal(key,f,d)],{type});if(!had)await box2?.put(f,new Response(d)).catch(()=>{});urls[p]=URL.createObjectURL(pics[p])+'#'+p;say(`Opening, ${++done} of ${Object.keys(box.photos).length} photos`)}};
 await Promise.all(Array.from({length:8},work));
 // The closet page asks for items.json; it gets the unlocked list, with photos that exist only in this tab.
 // Changes made on the page stay in this browser, sealed with a key that only the password's private key gives.
 const mine=await contentKey(priv,un64(lock.pub),['encrypt','decrypt']),at=n=>n+':'+lock.pub;
 const seal=async(k,d)=>{const iv=crypto.getRandomValues(new Uint8Array(12));return{iv,data:await S.encrypt({name:'AES-GCM',iv,additionalData:te.encode(k)},mine,d)}};
 const open=async(k,e)=>new Uint8Array(await S.decrypt({name:'AES-GCM',iv:e.iv,additionalData:te.encode(k)},mine,e.data));
 const note={get:async n=>{const e=await store('readonly',s=>s.get(at(n)));return e?JSON.parse(td.decode(await open(at(n),e))):null},
  set:async(n,v)=>{if(v===null)return store('readwrite',s=>s.delete(at(n)));const e=await seal(at(n),te.encode(JSON.stringify(v)));await store('readwrite',s=>s.put(e,at(n)))}};
 // Items and photos added on the page: one sealed record each, [4 bytes length, item as JSON, JPEG].
 const spots='item:'+lock.pub+':';
 const keep={
  all:async()=>{const ks=(await store('readonly',s=>s.getAllKeys())).filter(k=>String(k).startsWith(spots));
   return(await Promise.all(ks.map(async k=>{try{const d=await open(k,await store('readonly',s=>s.get(k))),n=new DataView(d.buffer).getUint32(0);return{item:JSON.parse(td.decode(d.subarray(4,4+n))),photo:new Blob([d.subarray(4+n)],{type:'image/jpeg'})}}catch{return null}}))).filter(Boolean)},
  put:async({item,photo})=>{const k=spots+item.id,j=te.encode(JSON.stringify(item)),p=new Uint8Array(await photo.arrayBuffer()),d=new Uint8Array(4+j.length+p.length);
   new DataView(d.buffer).setUint32(0,j.length);d.set(j,4);d.set(p,4+j.length);const e=await seal(k,d);await store('readwrite',s=>s.put(e,k))},
  remove:id=>store('readwrite',s=>s.delete(spots+id))};
 const base=new Map(box.items.map(i=>[String(i.id),i])),val=(id,k)=>base.get(id)?.[k]||'';
 const flat=v=>JSON.stringify(v,(k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort()):x),same=(a,b)=>flat(a)===flat(b);
 const EMPTY='data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 1 1%22%3E%3Cpath fill=%22%23e4e5e6%22 d=%22M0 0h1v1H0z%22/%3E%3C/svg%3E#photos/none-needed.svg';
 // raw: every changed field of a catalog item. added: new items, and photos for catalog items that had none. rev tells another open tab that they changed.
 let raw={},rev=null,sync=null;const added=new Map(),hold=r=>added.set(r.item.id,{...r,url:r.photo.size?URL.createObjectURL(r.photo)+'#photos/'+r.item.id+'.jpg':EMPTY});
 const bump=()=>{rev=Math.random();return store('readwrite',s=>s.put(rev,at('rev')))};
 const load=async()=>{const e=await store('readonly',s=>s.get(at('edits')));
  // Changes saved before sharing existed were sealed without their name.
  raw=!e?{}:await open(at('edits'),e).catch(()=>S.decrypt({name:'AES-GCM',iv:e.iv},mine,e.data)).then(d=>JSON.parse(td.decode(d)));
  added.clear();for(const r of await keep.all())hold(r);rev=await store('readonly',s=>s.get(at('rev')))};
 await load();
 // Once the catalog has had a changed value and then gets another one, the catalog wins.
 const seen=await note.get('seen')||{};let old=false;
 for(const[id,x]of Object.entries(raw))if(base.has(id)){for(const[k,v]of Object.entries(x))if(k==='deleted')continue;else if(same(v,val(id,k)))(seen[id]||={})[k]=v;else if(seen[id]&&k in seen[id]&&same(seen[id][k],v)){delete x[k];delete seen[id][k];old=true}if(!Object.keys(x).length)delete raw[id]}
 await note.set('seen',seen);if(old){await note.set('edits',raw);await bump()}
 // A photo shared for a catalog item is shown instead of the catalog's, until the catalog's own photo changes. noted: {id:{own, cat}}, hashes of both photos.
 const hash=async b=>b64(await S.digest('SHA-256',await b.arrayBuffer())),noted=await note.get('photos')||{};
 const settle=async()=>{let drop=false;for(const[id,r]of[...added]){const p=pics[base.get(id)?.photo];if(!p||r.item.isNew)continue;const own=await hash(r.photo),cat=await hash(p),x=noted[id];
   if(x?.own===own&&x.cat!==cat){await keep.remove(id);added.delete(id);delete noted[id];drop=true}else noted[id]={own,cat}}
  await note.set('photos',noted);return drop};
 if(await settle())await bump();
 // What still differs from the catalog.
 const edits=()=>Object.fromEntries(Object.entries(raw).map(([id,x])=>[id,Object.fromEntries(Object.entries(x).filter(([k,v])=>k==='deleted'?v===true:!same(v,val(id,k))))]).filter(([id,x])=>base.has(id)&&Object.keys(x).length));
 const fresh=()=>[...added.values()].filter(r=>r.item.isNew||!base.has(r.item.id)).sort((a,b)=>a.item.id<b.item.id?-1:1),gone=i=>raw[i.id]?.deleted===true;
 const current=async()=>{if(await store('readonly',s=>s.get(at('rev')))!==rev)await load()};
 const saved=async()=>{await bump();navigator.storage?.persist?.();window.myCloset.changed?.();sync?.soon()};
 // An item, or with only an id, a photo for an item that has none yet.
 const add=async({item,photo})=>{const id=item.id||'n'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),r={item:{...item,id,...(!item.id&&{isNew:true,added:new Date().toLocaleDateString('sv')})},photo};await current();await keep.put(r);hold(r);await settle();await saved();return id};
 // Another photo for any item. Without a photo, a catalog item goes back to the catalog's.
 const photo=async(id,p)=>{await current();const r=added.get(id);if(p){const x={item:r?.item||{id},photo:p};await keep.put(x);hold(x);await settle()}else if(base.has(id)&&r){await keep.remove(id);added.delete(id);delete noted[id];await note.set('photos',noted)}await saved()};
 const save=async(id,patch)=>{await current();
  if(!base.has(id)){const r=added.get(id);if(patch.deleted){await keep.remove(id);added.delete(id)}else{const x={...r,item:{...r.item,...patch}};await keep.put(x);added.set(id,x)}return saved()}
  const x={...raw[id]};for(const[k,v]of Object.entries(patch))if(k==='deleted'){if(v)x.deleted=true;else delete x.deleted}else if(k in x||!same(v,val(id,k)))x[k]=v;
  const e={...raw,[id]:x};if(!Object.keys(x).length)delete e[id];await note.set('edits',e);raw=e;return saved()};
 const list=()=>[...box.items.filter(i=>!gone(i)).map(i=>{const own=added.get(String(i.id));return{...i,...raw[i.id],photo:own?.url||urls[i.photo]||i.photo,...(i.more?{more:own?[]:i.more.map(p=>urls[p]||p)}:{})}}),...fresh().map(r=>({...r.item,photo:r.url}))],real=window.fetch.bind(window);
 // The closet page asks for items.json; it gets the unlocked list, with photos that exist only in this tab.
 window.fetch=(u,o)=>u==='items.json'?Promise.resolve(new Response(JSON.stringify(list()))):real(u,o);
 // The closet page saves brands with claude.use('db'); here they go to the same place as the other changes.
 const db={doc:p=>({set:d=>save(p.split('/')[1],{brand:d.brand})}),collection:()=>({onSnapshot:f=>f({docs:Object.entries(raw).filter(([,x])=>'brand'in x).map(([id,x])=>({id,data:()=>({brand:x.brand})}))})})};
 window.claude={use:async n=>n==='db'?db:null};
 // Opened from a code that another device showed. The result shows in the sharing sheet.
 const scanned=async()=>{takeShare();const c=window.shareCode;if(!c||!sync)return;window.shareCode='';let k;
  try{const d=un64(c.replace(/-/g,'+').replace(/_/g,'/'));k=td.decode(await open('share',{iv:d.slice(0,12),data:d.slice(12)}))}catch{return alert('This code belongs to a closet with a different password, or it was not read completely. Scan it again.')}
  await sync.ready;try{await sync.connect(k)}catch(e){return alert('This device is not connected. '+(e.code===undefined?'Check your connection and scan the code again.':e.message))}
  if(!busy())sync.panel()};
 // Connected in another window of this browser, for example by a scan while the installed app was open.
 const joined=async()=>{if(!sync||sync.status().on)return;const k=await note.get('sync-key').catch(()=>null);if(k)sync.connect(k).catch(()=>{})};
 // Drawing the page anew drops its listeners, so they are added again each time.
 let due=false,newer=false,looked=Date.now();const busy=()=>document.querySelector('dialog[open]')||/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName||''),later=()=>setTimeout(()=>{if(busy())return;if(newer)look();else if(due)refresh()},50);
 // A newly published version: load it when the page comes back into view and nothing is open. That needs the kept key; without it the new version comes with the next opening.
 const look=async()=>{if(!newer){if(Date.now()-looked<6e4)return;looked=Date.now();try{newer=!same65(await get('closet.bin'),sealed);if(offline){offline=false;window.myCloset.changed?.()}}catch{return}}
  if(!newer)return;const k=await store('readonly',s=>s.get('key')).catch(()=>null);if(k?.pub!==lock.pub)return window.myCloset.changed?.();if(!busy()&&!sync?.status().busy)location.reload()};
 const render=()=>{due=false;document.open();document.write(box.html);document.close();document.addEventListener('close',later,true);document.addEventListener('focusout',later);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){sync?.soon();joined();look()}});addEventListener('hashchange',scanned);addEventListener('online',()=>{sync?.soon();if(offline)looked=0;look()});offers()};
 // Something arrived from another device: redraw when no form is open, and keep the search, filters and place.
 const refresh=()=>{if(busy()){due=true;return}
  const g=i=>document.getElementById(i),on=(i,k)=>[...g(i)?.querySelectorAll('[aria-pressed=true]')||[]].map(b=>b.dataset[k]),was={y:scrollY,q:g('q')?.value,c:on('cats','c'),b:on('brands','b'),k:on('cols','k')},closet=!/^#(item-|to-fix)/.test(location.hash);
  render();let n=0;const back=()=>{if(!g('grid')?.children.length&&n++<100)return requestAnimationFrame(back);if(closet){for(const[i,k]of[['cats','c'],['brands','b'],['cols','k']])for(const v of was[k])if(v)[...g(i).querySelectorAll('button')].find(b=>b.dataset[k]===v)?.click();if(was.q){g('q').value=was.q;g('q').oninput()}}scrollTo(0,was.y)};back()};
 window.myCloset={offline:()=>offline,newer:()=>newer,installable:()=>!!offer,install:async()=>{const o=offer;offer=null;await o?.prompt();window.myCloset.changed?.()},list,add,photo,hasOwn:id=>base.has(id)&&added.has(id),added:()=>fresh().length,photos:()=>box.items.filter(i=>!gone(i)&&added.has(String(i.id))).length,isNew:id=>!base.has(String(id)),deleted:()=>box.items.filter(gone).map(i=>({id:String(i.id),name:raw[i.id].name||i.name})),save,render,edits,
  share:()=>sync.panel(),shared:()=>sync?.status()||{on:false},lock:async()=>{try{await store('readwrite',s=>s.delete('key'))}catch{}location.reload()}};
 render();if(!offline)remember(files).catch(()=>{});
 // Sharing between devices, through a private repository of the person's own. The access key is sealed like everything else here.
 const records=async()=>{const r0=rev;await current();if(rev!==r0)refresh();const m=new Map;
  for(const[id,x]of Object.entries(raw))m.set(id,{id,data:x,photo:null});
  for(const{item:{id,...x},photo}of added.values()){const p=photo.size?photo:null;if(base.has(id)&&!x.isNew)m.set(id,{id,data:raw[id]||{},photo:p});else m.set(id,{id,data:{...x,isNew:true},photo:p})}return[...m.values()]};
 const apply=async l=>{await current();const e={...raw};
  for(const{id,data,photo,gone}of l){
   if(!gone&&(data.isNew||photo)){delete e[id];if(!data.isNew&&Object.keys(data).length)e[id]=data;const r={item:data.isNew?{...data,id}:{id},photo:photo||new Blob([])};await keep.put(r);hold(r)}
   else{if(added.has(id)){await keep.remove(id);added.delete(id)}if(gone||!Object.keys(data).length)delete e[id];else e[id]=data}}
  await note.set('edits',e);raw=e;await settle();await bump();window.myCloset.changed?.();refresh()};
 sync=window.Sync({repo:'mneyshtadt-stack/Digicloset-items-private',records,apply,get:n=>note.get('sync-'+n),set:(n,v)=>note.set('sync-'+n,v),changed:()=>window.myCloset.changed?.(),
  // The access key for another device, sealed with the key pair behind the closet's password.
  link:async k=>{const e=await seal('share',te.encode(k)),d=new Uint8Array(12+e.data.byteLength);d.set(e.iv);d.set(new Uint8Array(e.data),12);return location.origin+location.pathname+'#share='+b64(d).replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,'')}});
 scanned();
}
// If the newest version doesn't load completely, the copy opens instead.
const start=async priv=>{try{await show(priv)}catch(e){const c=!offline&&await lastCopy();if(!c||c.lock.pub!==lock.pub)throw e;({lock,sealed}=c);offline=true;await show(priv)}};
$('f').onsubmit=async e=>{
 e.preventDefault();$('b').disabled=true;say('Checking the password…');
 let priv;try{priv=await openLock(lock,$('p').value)}catch{say('That password is not right.',1);$('b').disabled=false;$('p').select();return}
 $('p').value='';
 if($('k').checked)try{await store('readwrite',s=>s.put({pub:lock.pub,priv},'key'))}catch{}
 try{await start(priv)}catch{say('The closet did not load. Check your connection and try again.',1);$('b').disabled=false}
};
(async()=>{
 const had=await lastCopy(),quick=had&&{signal:AbortSignal.timeout(8000)};
 try{[lock,sealed]=await Promise.all([get('lock.json',quick).then(b=>JSON.parse(td.decode(b))),get('closet.bin',quick)])}
 catch(e){if(had){({lock,sealed}=had);offline=true}else return e.status===404?say('This closet is not open yet.'):say('The closet did not load. Reload the page.',1)}
 let k;try{k=await store('readonly',s=>s.get('key'))}catch{}
 if(k&&k.pub===lock.pub)try{return await start(k.priv)}catch{}
 $('f').hidden=false;const hint=()=>{takeShare();say(window.shareCode?'Type your closet password to connect this device.':'')};hint();addEventListener('hashchange',hint);$('p').focus();
})();}
