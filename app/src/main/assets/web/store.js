// What was added or changed on this phone: one record per item id, photos as Blobs. Built-in items stay in items.json.
const Store=(()=>{
 let db;
 const open=()=>db||=new Promise((ok,no)=>{const r=indexedDB.open('digicloset',1);r.onupgradeneeded=()=>r.result.createObjectStore('items',{keyPath:'id'});r.onsuccess=()=>ok(r.result);r.onerror=()=>{db=null;no(r.error)}});
 const run=async(mode,f)=>{const t=(await open()).transaction('items',mode),q=f(t.objectStore('items'));return new Promise((ok,no)=>{t.oncomplete=()=>ok(q.result);t.onerror=t.onabort=()=>no(t.error)})};
 return{all:()=>run('readonly',s=>s.getAll()),put:e=>run('readwrite',s=>s.put(e)),del:id=>run('readwrite',s=>s.delete(id))};
})();
