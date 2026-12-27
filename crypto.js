// Shared by the lock page and the password page. Nothing here sends the password anywhere.
'use strict';
const ITER=1000000,S=crypto.subtle,te=new TextEncoder,td=new TextDecoder;
const b64=u=>btoa(String.fromCharCode(...new Uint8Array(u))),un64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const EC={name:'ECDH',namedCurve:'P-256'};
// The same password typed on any keyboard has to give the same bytes.
const clean=p=>te.encode(p.normalize('NFKC').trim());
async function fromPassword(p,salt,iter){
 const k=await S.importKey('raw',clean(p),'PBKDF2',false,['deriveKey']);
 return S.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:iter},k,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
// The password locks a private key. Only the matching public key is needed to add things to the closet.
async function makeLock(p){
 const pair=await S.generateKey(EC,true,['deriveBits']),salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
 const secret=await S.encrypt({name:'AES-GCM',iv},await fromPassword(p,salt,ITER),await S.exportKey('pkcs8',pair.privateKey));
 return{v:1,iter:ITER,salt:b64(salt),iv:b64(iv),secret:b64(secret),pub:b64(await S.exportKey('raw',pair.publicKey))};
}
async function openLock(l,p){
 const raw=await S.decrypt({name:'AES-GCM',iv:un64(l.iv)},await fromPassword(p,un64(l.salt),l.iter),un64(l.secret));
 return S.importKey('pkcs8',raw,EC,false,['deriveBits']);
}
async function contentKey(priv,eph,uses){
 const shared=await S.deriveBits({name:'ECDH',public:await S.importKey('raw',eph,EC,false,[])},priv,256);
 return S.deriveKey({name:'HKDF',hash:'SHA-256',salt:eph,info:te.encode('closet content')},await S.importKey('raw',shared,'HKDF',false,['deriveKey']),{name:'AES-GCM',length:256},false,uses);
}
// A sealed file is: 12 bytes iv, then AES-GCM of [4 bytes length, content, zero padding]. The file's name is bound to it.
async function unseal(key,name,buf){
 const d=new Uint8Array(await S.decrypt({name:'AES-GCM',iv:buf.slice(0,12),additionalData:te.encode(name)},key,buf.slice(12)));
 return d.subarray(4,4+new DataView(d.buffer).getUint32(0));
}
