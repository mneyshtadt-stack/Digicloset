// Shares added and changed items between devices through one private GitHub repository.
//   const s=Sync({repo:'owner/name', records, apply, get, set, changed})
//     records(): Promise<[{id, data:{...plain JSON}, photo:Blob|null}]>  everything added or changed on this device
//     apply(list): Promise   list of {id, data, photo}, or {id, gone:true}; store them and redraw. Must not call s.soon().
//     get(key), set(key,value): Promise  private storage of this device, for 'key' (the access key: encrypt it where possible) and 'state'
//     changed(status): called with {on, busy, error, last}
//   link(key): optional, Promise<address> that connects another device; seal the key in it with the closet password. Needs qrcode.js beside this file.
//   s.connect(key), s.disconnect(), s.now(), s.soon() after each save, s.panel() for the settings sheet
// In the repository: items/<id>.json and photos/<sha256>.jpg. The key is only ever sent to api.github.com.
'use strict';
{const here=new URL('.',document.currentScript.src).href;
window.Sync=({repo,records,apply,get,set,link=null,changed=()=>{}})=>{
const API='https://api.github.com/repos/'+repo,te=new TextEncoder,td=new TextDecoder;
let key=null,running=null,timer=null,st={on:false,busy:false,error:'',last:null},queued=false;
const status=p=>{st={...st,...p};changed(st);paint()};
const b64=u=>{let s='';for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode(...u.subarray(i,i+32768));return btoa(s)},un64=s=>Uint8Array.from(atob(s.replace(/\s/g,'')),c=>c.charCodeAt(0));
const hex=async u=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',u))].map(x=>x.toString(16).padStart(2,'0')).join('');
// The same content always gives the same text, whatever order the fields are in.
const text=v=>JSON.stringify(v,(k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a<b?-1:1)):x);
const oops=(code,msg)=>Object.assign(new Error(msg),{code});
async function call(path,opt={},k=key){
 let r;try{r=await fetch(API+path,{...opt,cache:'no-store',headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+k,'X-GitHub-Api-Version':'2022-11-28'}})}catch{throw oops(0,'No connection. It will try again later.')}
 if(r.ok)return r.json();
 if(r.status===401)throw oops(401,'GitHub no longer accepts the access key. Enter a new one.');
 if(r.status===429||r.status===403&&(r.headers.get('retry-after')||r.headers.get('x-ratelimit-remaining')==='0'))throw oops(429,'GitHub asks to wait. It will try again later.');
 // The same refusal means something else for each question, so say what to change on the key's page.
 if(r.status===403||r.status===404){const fix=' On GitHub, open the key, press Edit under “Access on”, and ',end='. The key itself stays the same. (GitHub: '+r.status+')',name=repo.split('/')[1];
  throw oops(r.status,opt.method?'The key can read '+name+' but not save to it.'+fix+'set Contents to “Read and write”'+end:path?'The key can see '+name+' but not what is in it.'+fix+'add the permission Contents, set to “Read and write”'+end:'The key can’t see '+name+'.'+fix+'choose that repository under “Repository access”'+end)}
 throw oops(r.status,'GitHub answered with error '+r.status+'. It will try again later.');
}
const put=(path,bytes,sha,message)=>call('/contents/'+path,{method:'PUT',body:JSON.stringify({message,content:b64(bytes),...(sha&&{sha})})});
const blob=async sha=>un64((await call('/git/blobs/'+sha)).content);
const hashes=new WeakMap,hashOf=async p=>{if(!hashes.has(p))hashes.set(p,await hex(new Uint8Array(await p.arrayBuffer())));return hashes.get(p)};
const safe=id=>/^[\w-]{1,60}$/.test(id);
// Three versions of an item: what both sides last agreed on, this device's, and GitHub's. A field changed on one side is taken; if both changed it, this device's wins.
const merge=(was={},here,there)=>{const o={};for(const k of new Set([...Object.keys(here),...Object.keys(there)])){const h=text(here[k]),v=h!==text(was[k])?here[k]:there[k];if(v!==undefined)o[k]=v}return o};
// Everything in the repository. An empty one has no tree yet.
const list=async k=>{try{return(await call('/git/trees/HEAD?recursive=1',{},k)).tree}catch(e){if(e.code!==409&&e.code!==404)throw e;if((await call('',{},k)).private!==true)throw oops(1,repo+' is not private. Nothing was sent.');return[]}};
async function round(){
 const tree=await list();
 const there=new Map,photos=new Map;for(const f of tree){let m;if(m=/^items\/([\w-]+)\.json$/.exec(f.path))there.set(m[1],f.sha);else if(m=/^photos\/([0-9a-f]{64})\.jpg$/.exec(f.path))photos.set(m[1],f.sha)}
 const state={...(await get('state')||{})},local=new Map,pics=new Map;
 const full=async r=>{const d=JSON.parse(text(r.data));if(r.photo){d.photo=await hashOf(r.photo);pics.set(d.photo,r.photo)}return d};
 for(const r of await records())if(safe(r.id))local.set(r.id,await full(r));
 // Saved again while the round was running: start over, so the new save isn't overwritten.
 const still=async(id,mine)=>{const r=(await records()).find(r=>r.id===id);if(text(r?await full(r):null)!==text(mine??null))throw oops(409,'This item is being changed. It will try again.')};
 const remember=async(id,sha,data)=>{state[id]={sha,data};await set('state',state)};
 for(const id of new Set([...local.keys(),...there.keys()])){
  const old=state[id],mine=local.get(id),sha=there.get(id),was=old?.data||undefined;
  const moved=sha&&sha!==old?.sha,edited=mine?text(mine)!==text(was??null):!!was; // !!was without mine: deleted here
  if(!moved&&!edited)continue;
  const remote=moved?JSON.parse(td.decode(await blob(sha))):null,theirs=moved?(remote.gone?null:remote.data):was??null;
  let want;if(!edited)want=theirs;else if(!moved)want=mine??null;else if(!mine)want=text(theirs)===text(was)?null:theirs;else want=theirs?merge(was,mine,theirs):mine;
  // Changes made elsewhere: store them here first, so that a failure later loses nothing.
  if(text(want)!==text(mine??null)){
   if(!want){await still(id,mine);await apply([{id,gone:true}])}
   else{const{photo,...data}=want;let p=null;if(photo){p=pics.get(photo);if(!p){if(!photos.has(photo))throw oops(2,'A photo is still on its way. It will try again later.');const u=await blob(photos.get(photo));if(await hex(u)!==photo)throw oops(2,'A photo did not arrive in one piece. It will try again later.');p=new Blob([u],{type:'image/jpeg'});hashes.set(p,photo)}pics.set(photo,p)}await still(id,mine);await apply([{id,data,photo:p}])}
  }
  if(moved&&text(want)===text(theirs)){await remember(id,sha,want);continue}
  if(!moved&&text(want)===text(was??null))continue;
  if(want?.photo&&!photos.has(want.photo)){const r=await put(`photos/${want.photo}.jpg`,new Uint8Array(await pics.get(want.photo).arrayBuffer()),null,'Add photo');photos.set(want.photo,r.content.sha)}
  const r=await put(`items/${id}.json`,te.encode(JSON.stringify(want?{id,data:want}:{id,gone:true})),sha,want?'Save item':'Delete item');await remember(id,r.content.sha,want);
 }
}
const now=()=>{if(!key)return Promise.resolve(false);if(running){queued=true;return running}clearTimeout(timer);
 return running=(async()=>{status({busy:true,error:''});
  try{for(let n=0;;n++)try{await round();break}catch(e){if(n<2&&(e.code===409||e.code===422))continue;throw e} // another device saved at the same moment
   status({busy:false,last:Date.now()});return true}
  catch(e){status({busy:false,error:e.code===undefined?'Your items could not be shared. '+e.message:e.message});return false}
  finally{running=null;if(queued){queued=false;soon()}}})()};
const soon=()=>{if(!key)return;clearTimeout(timer);timer=setTimeout(now,1500)};
async function connect(k){k=k.trim();if(!/^(github_pat_|ghp_)\w{20,}$/.test(k))throw oops(3,'That doesn’t look like a GitHub access key. It starts with github_pat_.');
 const r=await call('',{},k);if(r.private!==true)throw oops(1,repo+' is not private, so it can’t be used.'); // Try reading and saving before calling it connected. The trial is a loose piece of data that never shows up as a file.
 await list(k);try{await call('/git/blobs',{method:'POST',body:JSON.stringify({content:'trial',encoding:'utf-8'})},k)}catch(e){if(e.code!==409)throw e} // 409: still empty
 await set('key',k);key=k;status({on:true,error:''});return now()}
async function disconnect(){key=null;clearTimeout(timer);await set('key',null);status({on:false,error:'',last:null})}
let D=null;const $=i=>D.querySelector('#sy-'+i);
function paint(){if(!D)return;$('form').hidden=st.on;$('on').hidden=!st.on;if(!st.on){$('code').hidden=true;$('more').hidden=!link;$('more').disabled=false}$('st').className=st.error?'bad':'';
 $('st').textContent=st.error||(st.busy?'Sharing your items…':st.on?st.last?'Up to date. This device is connected, so changes are saved and shared by themselves.':'Connected.':'Items you add or change here can appear on all your devices, through a private GitHub repository.');$('now').disabled=st.busy}
const CSS=`#sy,#sy *{box-sizing:border-box}#sy{border:0;padding:0;width:100%;max-width:520px;max-height:92dvh;margin:auto;border-radius:12px;background:var(--bg,#fff);color:var(--ink,#16233d);font:16px/1.45 Karla,system-ui,sans-serif}#sy::backdrop{background:#0b1220a8}#sy>div{padding:20px;display:grid;gap:14px}#sy form,#sy-on,#sy-code{display:grid;gap:14px}#sy canvas{width:min(100%,300px);margin:auto;background:#fff;border-radius:6px}
#sy h2{margin:0;font:700 28px/1.1 Rokkitt,Rockwell,serif}#sy p,#sy ol{margin:0}#sy ol{padding-left:22px;display:grid;gap:8px}#sy a{color:var(--link,#274b7a);font-weight:700}#sy .bad{color:var(--red,#a81f2e);font-weight:700}#sy label{font-weight:700}#sy input{display:block;width:100%;min-height:48px;margin-top:6px;padding:0 14px;border:2px solid var(--link,#274b7a);border-radius:6px;background:var(--bg,#fff);color:inherit;font:inherit}
#sy button{min-height:48px;padding:0 14px;border:2px solid var(--link,#274b7a);border-radius:6px;background:none;color:var(--link,#274b7a);font:inherit;font-weight:700;cursor:pointer}#sy .go{background:var(--denim,#274b7a);border-color:var(--denim,#274b7a);color:#fff}#sy button:disabled{opacity:.5}#sy .tip{margin-top:-8px;font-size:15px;color:var(--mute,inherit)}#sy [hidden]{display:none!important}`;
// Draws the code on this device; nothing is sent to a code-making service.
async function code(){
 $('more').disabled=true;
 try{const a=await link(key);if(!window.qrcode)await new Promise((ok,no)=>{const s=document.createElement('script');s.src=here+'qrcode.js';s.onload=ok;s.onerror=no;document.head.append(s)});if(!D)return;
  const q=qrcode(0,'M');q.addData(a);q.make();const n=q.getModuleCount(),k=8,c=$('qr');c.width=c.height=(n+8)*k;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.fillStyle='#000';for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(q.isDark(y,x))g.fillRect((x+4)*k,(y+4)*k,k,k);
  $('copy').onclick=async()=>{try{await navigator.clipboard.writeText(a);$('copy').textContent='Copied. Open it on the other device.'}catch{$('copy').textContent='Copying isn’t allowed here. Scan the code.'}};$('code').hidden=false;$('more').hidden=true}
 catch{if(D){$('st').className='bad';$('st').textContent='The code could not be made. Close this and try again.';$('more').disabled=false}}
}
function panel(){
 if(D)return;const name=repo.split('/')[1],q=encodeURIComponent;
 if(!document.getElementById('sy-css'))document.head.append(Object.assign(document.createElement('style'),{id:'sy-css',textContent:CSS}));
 D=Object.assign(document.createElement('dialog'),{id:'sy',innerHTML:`<div><h2>Share with my devices</h2><p id="sy-st" role="status"></p>
<form id="sy-form"><ol><li><a target="_blank" rel="noopener" href="https://github.com/settings/personal-access-tokens/new?name=${q('Digicloset sharing')}&expires_in=366&contents=write">Make a key on GitHub</a>. Under “Repository access”, pick “Only select repositories”, then ${name}. Press “Generate token” and copy it.</li><li>Paste it here.${link?' You do this once: your other devices connect by scanning a code.':''}</li></ol>
<label>Key<input id="sy-k" type="password" autocomplete="off" spellcheck="false" required></label><button class="go" id="sy-go">Connect</button><p>Is ${name} not in the list? <a target="_blank" rel="noopener" href="https://github.com/new?name=${q(name)}&visibility=private">Create it first</a>, and keep it private.</p></form>
<div id="sy-on"><button id="sy-more" aria-describedby="sy-t1" title="Needed once for each new phone or computer." class="go"${link?'':' hidden'}>Connect another device</button><div id="sy-code" hidden><canvas id="sy-qr"></canvas><p>Scan this with the other device’s camera, then open the closet with your password. The code is useless without the password.</p><button id="sy-copy">Copy it as a link instead</button></div><p class="tip" id="sy-t1">Each device is connected once. After that, everything is shared without tapping anything.</p><button id="sy-now" aria-describedby="sy-t2" title="Sends and gets changes right away. You don’t need it: this happens by itself."${link?'':' class="go"'}>Share now</button><p class="tip" id="sy-t2">Only if you don’t want to wait: sends and gets changes right away.</p><button id="sy-off">Disconnect this device</button></div><button id="sy-x">Close</button></div>`});
 document.body.append(D);D.onclose=()=>{D.remove();D=null};$('x').onclick=()=>D.close();$('now').onclick=now;$('off').onclick=disconnect;$('more').onclick=code;
 $('form').onsubmit=async e=>{e.preventDefault();$('go').disabled=true;$('st').className='';$('st').textContent='Checking the key…';const k=$('k').value;
  try{await connect(k);if(D)$('k').value=''}catch(x){if(D){$('st').className='bad';$('st').textContent=x.code===undefined?'The key could not be saved on this device.':x.message}}if(D)$('go').disabled=false};
 paint();D.showModal();
}
const ready=(async()=>{key=await get('key')||null;if(key){status({on:true});now()}})().catch(()=>{});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')soon()});addEventListener('online',soon);
return{ready,connect,disconnect,now,soon,panel,status:()=>st};
};}
