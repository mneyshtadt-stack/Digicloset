// Cleans up a clothing photo on the device itself: removes the background, centers the item on the closet's grey, reads its colors.
//   const r=await CleanPhoto.open(file,{palette:[{name,hex}]})  ->  {photo:Blob (JPEG, 1200 x 1200), colors:[{name,hex}], cleaned:true|false} or null if cancelled
// Nothing is sent anywhere. The files in lib/ (about 16 MB) load the first time a photo is opened. Needs script-src 'self' 'wasm-unsafe-eval'.
'use strict';
window.CleanPhoto=(()=>{
const SIZE=1200,GREY='#e4e5e6',N=320,here=new URL('.',document.currentScript.src).href;
const canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h}),ctx=c=>c.getContext('2d',{willReadFrequently:true});
let engine;
const start=()=>engine||=(async()=>{
 if(!window.ort)await new Promise((ok,no)=>{const s=document.createElement('script');s.src=here+'lib/ort.wasm.min.js';s.onload=ok;s.onerror=()=>no(new Error('ort'));document.head.append(s)});
 ort.env.wasm.numThreads=1;ort.env.wasm.wasmPaths=here+'lib/';
 const r=await fetch(here+'lib/u2netp.onnx');if(!r.ok)throw new Error('model');
 return ort.InferenceSession.create(new Uint8Array(await r.arrayBuffer()),{executionProviders:['wasm']});
})().catch(e=>{engine=null;throw e});
// One pass of the model over a part of the photo. Gives N x N values from 0 to 1.
async function pass(src,[x,y,w,h]){
 const s=await start(),c=canvas(N,N),g=ctx(c);g.imageSmoothingQuality='high';g.drawImage(src,x,y,w,h,0,0,N,N);
 const d=g.getImageData(0,0,N,N).data,t=new Float32Array(3*N*N);let top=1;for(let i=0;i<d.length;i++)if(i%4<3&&d[i]>top)top=d[i];
 for(let i=0;i<N*N;i++)for(let k=0;k<3;k++)t[k*N*N+i]=(d[i*4+k]/top-[.485,.456,.406][k])/[.229,.224,.225][k];
 const o=await s.run({[s.inputNames[0]]:new ort.Tensor('float32',t,[1,3,N,N])}),v=o[s.outputNames[0]].data;
 let a=1,b=0;for(const q of v){if(q<a)a=q;if(q>b)b=q}return Float32Array.from(v,q=>(q-a)/(b-a||1));
}
// Keeps the largest piece and others at least a tenth as big, so stray bits of the room go.
function pieces(v){
 const lab=new Int32Array(N*N),size=[0];
 for(let i=0;i<N*N;i++)if(v[i]>.4&&!lab[i]){const id=size.length,st=[i];size.push(0);lab[i]=id;
  while(st.length){const p=st.pop(),x=p%N;size[id]++;for(const q of[x?p-1:-1,x<N-1?p+1:-1,p-N,p+N])if(q>=0&&q<N*N&&!lab[q]&&v[q]>.4){lab[q]=id;st.push(q)}}}
 const big=Math.max(...size),keep=new Uint8Array(N*N);for(let i=0;i<N*N;i++)if(lab[i]&&size[lab[i]]>=big/10)keep[i]=1;
 return v.map((q,i)=>{const x=i%N;for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const p=i+dy*N+dx;if(x+dx>=0&&x+dx<N&&p>=0&&p<N*N&&keep[p])return q}return 0});
}
const alpha=v=>{const c=canvas(N,N),g=ctx(c),d=g.createImageData(N,N);for(let i=0;i<N*N;i++)d.data[i*4+3]=v[i]*255;g.putImageData(d,0,0);return c};
const box=(c,min=128)=>{const w=c.width,h=c.height,d=ctx(c).getImageData(0,0,w,h).data;let a=w,b=h,x=-1,y=-1;for(let i=0;i<w*h;i++)if(d[i*4+3]>min){const p=i%w,q=(i/w)|0;if(p<a)a=p;if(p>x)x=p;if(q<b)b=q;if(q>y)y=q}return x<0?null:[a,b,x-a+1,y-b+1]};
// The mask, as a canvas of the photo's size whose alpha says what belongs to the item.
async function findItem(src){
 const W=src.width,H=src.height,first=alpha(pieces(await pass(src,[0,0,W,H]))),m=canvas(W,H),g=ctx(m);
 const b=box(first,100);if(!b||b[2]*b[3]<N*N*.01)return null;
 // Look again, closer, when the item fills only part of the photo.
 const mx=b[2]*.08+4,my=b[3]*.08+4,x0=Math.max(0,b[0]-mx)/N*W,y0=Math.max(0,b[1]-my)/N*H,x1=Math.min(N,b[0]+b[2]+mx)/N*W,y1=Math.min(N,b[1]+b[3]+my)/N*H,r=[x0,y0,x1-x0,y1-y0];
 g.imageSmoothingQuality='high';
 if(r[2]*r[3]<W*H*.8)g.drawImage(alpha(pieces(await pass(src,r))),...r);else g.drawImage(first,0,0,W,H);
 const d=g.getImageData(0,0,W,H);for(let i=3;i<d.data.length;i+=4)d.data[i]=Math.max(0,Math.min(255,(d.data[i]-90)*255/90));g.putImageData(d,0,0);return m;
}
function compose(src,mask,turn,flip){
 const W=src.width,H=src.height,cut=canvas(W,H),g=ctx(cut);g.drawImage(src,0,0);g.globalCompositeOperation='destination-in';g.drawImage(mask,0,0);
 const R=Math.ceil(Math.hypot(W,H)),t=canvas(R,R),q=ctx(t);q.translate(R/2,R/2);if(flip)q.scale(-1,1);q.rotate((flip?-1:1)*turn*Math.PI/180);q.drawImage(cut,-W/2,-H/2);
 const o=canvas(SIZE,SIZE),p=ctx(o);p.fillStyle=GREY;p.fillRect(0,0,SIZE,SIZE);const b=box(t);if(!b)return o;
 const k=Math.min(SIZE*.86/b[2],SIZE*.86/b[3]),w=b[2]*k,h=b[3]*k;p.imageSmoothingQuality='high';p.shadowColor='#1b1d2240';p.shadowBlur=22;p.shadowOffsetY=10;p.drawImage(t,...b,(SIZE-w)/2,(SIZE-h)/2,w,h);return o;
}
const plain=src=>{const o=canvas(SIZE,SIZE),p=ctx(o),k=Math.min(SIZE/src.width,SIZE/src.height),w=src.width*k,h=src.height*k;p.fillStyle=GREY;p.fillRect(0,0,SIZE,SIZE);p.imageSmoothingQuality='high';p.drawImage(src,(SIZE-w)/2,(SIZE-h)/2,w,h);return o};
const lab=([r,g,b])=>{const f=v=>{v/=255;return v>.04045?((v+.055)/1.055)**2.4:v/12.92},R=f(r),G=f(g),B=f(b),h=t=>t>.008856?Math.cbrt(t):7.787*t+16/116,x=h((.4124*R+.3576*G+.1805*B)/.9505),y=h(.2126*R+.7152*G+.0722*B),z=h((.0193*R+.1192*G+.9505*B)/1.089);return[116*y-16,500*(x-y),200*(y-z)]};
const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
const NAMES={Black:['#202024'],'Dark grey':['#4a4b4e'],Grey:['#8b8c8a','#b4b2ae'],White:['#f2f0ec','#dcd8d0'],Cream:['#e8dfc8','#d6c8a8'],Beige:['#c4ad8a'],Tan:['#ad8450'],Brown:['#6f4226'],'Dark brown':['#3f2a22'],Navy:['#1b2140','#262f4c'],Blue:['#4d6f99','#34506e','#5d7488','#2a3f58','#8093a4'],'Light blue':['#a9c0d8'],Green:['#33403a','#2f6b45','#7fae86','#6b7a4a'],Red:['#a3202f','#c4343c'],Burgundy:['#5c1c2a'],Pink:['#dba3ac'],Lilac:['#b69bae','#b283a8'],Purple:['#5b3f78'],Orange:['#c8702e'],Yellow:['#d9b440']};
// Up to three color names, by how much of the item is nearest to each. With a palette, only its names are used, with its own shades.
function colors(src,mask,palette){
 const n=80,c=canvas(n,n),g=ctx(c);g.drawImage(src,0,0,n,n);const d=g.getImageData(0,0,n,n).data;g.clearRect(0,0,n,n);g.drawImage(mask,0,0,n,n);const a=g.getImageData(0,0,n,n).data;
 const mine=new Map(palette.map(p=>[p.name,p])),pal=Object.entries(NAMES).filter(([k])=>!palette.length||mine.has(k)).map(([name,hs])=>({name,ls:hs.map(h=>lab(rgb(h))),k:0,hex:mine.get(name)?.hex||hs[0]}));if(!pal.length)return[];let all=0;
 for(let i=0;i<n*n;i++)if(a[i*4+3]>200){const l=lab(d.slice(i*4,i*4+3));let best,m=1e9;for(const q of pal)for(const t of q.ls){const e=((l[0]-t[0])*.6)**2+(l[1]-t[1])**2+(l[2]-t[2])**2;if(e<m){m=e;best=q}}best.k++;all++}
 return pal.sort((x,y)=>y.k-x.k).filter((q,i)=>q.k&&(!i||q.k>all*.2)).slice(0,3).map(({name,hex})=>({name,hex}));
}
const CSS=`#cp,#cp *{box-sizing:border-box}#cp{border:0;padding:0;width:100%;height:100%;max-width:none;max-height:none;background:var(--bg,#fff);color:var(--ink,#16233d);font:16px/1.45 Karla,system-ui,sans-serif}#cp::backdrop{background:#0b1220a8}
#cp>div{max-width:560px;min-height:100%;margin:auto;padding:max(14px,env(safe-area-inset-top)) 16px 16px;display:flex;flex-direction:column;gap:12px}
#cp h2{margin:0;font:700 28px/1.1 Rokkitt,Rockwell,serif}#cp p{margin:0;min-height:24px}#cp canvas{display:block;width:100%;max-height:62vh;object-fit:contain;background:${GREY};border-radius:6px}#cp canvas.edit{touch-action:none;cursor:crosshair}
#cp .r{display:flex;flex-wrap:wrap;gap:8px}#cp .r>*{flex:1 1 auto}#cp button{min-height:48px;padding:0 12px;border:2px solid var(--link,#274b7a);border-radius:6px;background:none;color:var(--link,#274b7a);font:inherit;font-weight:700;cursor:pointer}
#cp button[aria-pressed=true],#cp .go{background:var(--denim,#274b7a);border-color:var(--denim,#274b7a);color:#fff}#cp button:disabled{opacity:.5;cursor:default}#cp label{display:flex;align-items:center;gap:10px;min-height:44px}#cp input{flex:1;accent-color:var(--denim,#274b7a)}#cp [hidden]{display:none!important}#cp .last{margin-top:auto}`;
const HTML=`<div><h2>Your photo</h2><p id="cp-m" role="status"></p><canvas id="cp-c"></canvas>
<div class="r" id="cp-view"><button id="cp-fix">Fix the edges</button><button id="cp-l" aria-label="Turn left">Turn left</button><button id="cp-r" aria-label="Turn right">Turn right</button><button id="cp-f">Mirror</button></div>
<div id="cp-edit" hidden><div class="r"><button id="cp-e" aria-pressed="true">Erase</button><button id="cp-b" aria-pressed="false">Bring back</button><button id="cp-u">Undo</button><button id="cp-d" class="go">Done</button></div><label>Brush size<input id="cp-s" type="range" min="8" max="120" value="40"></label></div>
<div class="r last"><button id="cp-x">Cancel</button><button id="cp-o">Keep it as taken</button><button id="cp-ok" class="go">Use this photo</button></div></div>`;
async function open(file,{palette=[]}={}){
 const b=await createImageBitmap(file,{imageOrientation:'from-image'}),k=Math.min(1,1600/Math.max(b.width,b.height)),src=canvas(Math.round(b.width*k),Math.round(b.height*k));ctx(src).drawImage(b,0,0,src.width,src.height);b.close();
 if(!document.getElementById('cp-css'))document.head.append(Object.assign(document.createElement('style'),{id:'cp-css',textContent:CSS}));
 const D=Object.assign(document.createElement('dialog'),{id:'cp',innerHTML:HTML});D.setAttribute('aria-label','Clean up the photo');document.body.append(D);
 const $=i=>D.querySelector('#cp-'+i),show=$('c'),undo=[];let mask=null,turn=0,flip=false,editing=false,erase=true,closed=false,finish;
 const result=new Promise(r=>finish=r),end=v=>{if(closed)return;closed=true;D.close();D.remove();finish(v)};
 const paint=c=>{show.width=c.width;show.height=c.height;ctx(show).drawImage(c,0,0)};
 const draw=()=>{ // while fixing the edges, what is left out stays visible, but faint
  if(!mask)return paint(src);if(!editing)return paint(compose(src,mask,turn,flip));
  const c=canvas(src.width,src.height),g=ctx(c);g.drawImage(src,0,0);g.globalCompositeOperation='destination-in';g.drawImage(mask,0,0);show.width=c.width;show.height=c.height;const s=ctx(show);s.fillStyle=GREY;s.fillRect(0,0,c.width,c.height);s.globalAlpha=.3;s.drawImage(src,0,0);s.globalAlpha=1;s.drawImage(c,0,0)};
 const mode=()=>{$('view').hidden=editing||!mask;$('edit').hidden=!editing;$('ok').hidden=editing||!mask;$('x').hidden=$('o').hidden=editing;$('u').disabled=!undo.length;show.classList.toggle('edit',editing);draw()};
 const at=e=>{const r=show.getBoundingClientRect(),q=Math.min(r.width/show.width,r.height/show.height);return[(e.clientX-r.left-(r.width-show.width*q)/2)/q,(e.clientY-r.top-(r.height-show.height*q)/2)/q,q]};
 let last=null;const stroke=e=>{const[x,y,q]=at(e),g=ctx(mask);g.save();g.globalCompositeOperation=erase?'destination-out':'source-over';g.lineCap='round';g.lineWidth=$('s').value/q;g.beginPath();g.moveTo(...(last||[x,y]));g.lineTo(x+.01,y);g.stroke();g.restore();last=[x,y];draw()};
 show.onpointerdown=e=>{if(!editing||last)return;e.preventDefault();show.setPointerCapture(e.pointerId);const c=canvas(mask.width,mask.height);ctx(c).drawImage(mask,0,0);undo.push(c);if(undo.length>8)undo.shift();$('u').disabled=false;stroke(e)};
 show.onpointermove=e=>{if(last&&e.isPrimary)stroke(e)};show.onpointerup=show.onpointercancel=()=>{last=null};
 $('fix').onclick=()=>{editing=true;$('m').textContent='Drag over the photo. Faint parts are left out.';mode()};$('d').onclick=()=>{editing=false;$('m').textContent='';mode()};
 $('e').onclick=$('b').onclick=e=>{erase=e.target===$('e');$('e').setAttribute('aria-pressed',erase);$('b').setAttribute('aria-pressed',!erase)};
 $('u').onclick=()=>{const c=undo.pop();if(c){mask=c;mode()}};$('l').onclick=()=>{turn-=flip?-5:5;draw()};$('r').onclick=()=>{turn+=flip?-5:5;draw()};$('f').onclick=()=>{flip=!flip;draw()};
 const give=async cleaned=>{for(const x of D.querySelectorAll('button'))x.disabled=true;const c=cleaned?compose(src,mask,turn,flip):plain(src),photo=await new Promise(r=>c.toBlob(r,'image/jpeg',.88));if(!photo){for(const x of D.querySelectorAll('button'))x.disabled=false;$('m').textContent='The photo could not be made. Try again.';return}end({photo,colors:mask?colors(src,mask,palette):[],cleaned})};
 $('ok').onclick=()=>give(true);$('o').onclick=()=>give(false);$('x').onclick=()=>end(null);D.oncancel=e=>{e.preventDefault();if(editing)$('d').onclick();else end(null)};D.onclose=()=>end(null);
 D.showModal();mode();$('m').textContent=engine?'Removing the background…':'Removing the background… The first time takes a little longer.';
 await new Promise(r=>setTimeout(r,60)); // lets the photo appear before the heavy work
 try{const m=await findItem(src);if(closed)return result;mask=m;$('m').textContent=m?'':'No item was found. Take the photo again with the whole item in view, or keep it as taken.'}
 catch{if(closed)return result;$('m').textContent='The background could not be removed here. You can keep the photo as taken.'}
 mode();return result;
}
return{open,ready:start,_find:findItem,_compose:compose,_colors:colors};
})();
