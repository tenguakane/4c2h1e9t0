/* «Свой счёт»: работа без сети и быстрый запуск.
   Приложение открывается сразу из сохранённой копии, свежая версия загружается в фоне.
   Если она отличается, страница получает сообщение и предлагает обновиться.
   Менять номер версии при правках index.html не нужно. */
const PREFIX="svoy-schet-";
const C=PREFIX+"v9",EXT=PREFIX+"ext-v1";
const APP=new URL("./",self.registration.scope).href;
const EXTRA=["./manifest-v2.webmanifest","./icon-192.png","./icon-180.png","./icon.svg"];

/* only a full, direct answer is worth keeping */
const good=r=>r&&r.status===200&&!r.redirected;
const isApp=u=>{const p=new URL(APP).pathname;return u.pathname===p||u.pathname===p+"index.html"};
const isExt=u=>u.hostname==="fonts.googleapis.com"||u.hostname==="fonts.gstatic.com"||(u.hostname==="www.gstatic.com"&&u.pathname.startsWith("/firebasejs/"));

/* id — the page being opened right now: on a fast network the answer can come before the page exists, so wait for it */
async function tell(id){
  for(let i=0;id&&i<20&&!await self.clients.get(id);i++)await new Promise(f=>setTimeout(f,250));
  for(const c of await self.clients.matchAll({type:"window",includeUncontrolled:true}))if(c.url.startsWith(APP))c.postMessage({type:"svoy-schet-update"});
}

self.addEventListener("install",e=>{
  self.skipWaiting();
  e.waitUntil((async()=>{
    const c=await caches.open(C);
    const r=await fetch(APP,{cache:"reload"});if(!good(r))throw new Error("app "+r.status);
    await c.put(APP,r);
    /* a missing icon must not leave the app without offline mode */
    await Promise.allSettled(EXTRA.map(async p=>{const u=new URL(p,APP).href,x=await fetch(u,{cache:"reload"});if(good(x))await c.put(u,x)}));
  })());
});

self.addEventListener("activate",e=>{
  e.waitUntil((async()=>{
    let changed=false;const now=await (await caches.open(C)).match(APP),text=now?await now.text():"";
    /* only this app's own caches: other sites on the same address keep theirs */
    for(const k of await caches.keys())if(k.startsWith(PREFIX)&&k!==C&&k!==EXT){
      const old=await (await caches.open(k)).match(APP);
      if(old&&text&&await old.text()!==text)changed=true;
      await caches.delete(k);
    }
    await self.clients.claim();
    if(changed)await tell();
  })());
});

/* load the fresh page in the background; compare with the saved one */
async function refreshApp(id){
  const r=await fetch(APP,{cache:"no-cache"});if(!good(r))return;
  const c=await caches.open(C),old=await c.match(APP),text=await r.clone().text();
  if(old&&await old.text()===text)return;
  await c.put(APP,r);if(old)await tell(id);
}

self.addEventListener("fetch",e=>{
  const q=e.request;if(q.method!=="GET")return;
  const u=new URL(q.url);

  if(q.mode==="navigate"){
    if(u.origin!==location.origin||!isApp(u))return;
    const fresh=refreshApp(e.resultingClientId).catch(()=>{});e.waitUntil(fresh);
    e.respondWith((async()=>{const c=await caches.open(C);return await c.match(APP)||fetch(q)})());
    return;
  }
  /* fonts and the Firebase library; library files and font files never change at the same address */
  if(isExt(u)){
    const load=async()=>{const r=await fetch(u.href,{mode:"cors",credentials:"omit"});if(good(r)){const c=await caches.open(EXT);await c.put(u.href,r.clone())}return r};
    e.respondWith((async()=>{
      const hit=await (await caches.open(EXT)).match(u.href);
      if(hit){if(u.hostname==="fonts.googleapis.com")e.waitUntil(load().catch(()=>{}));return hit}
      try{return await load()}catch(_){return fetch(q)}
    })());
    return;
  }
  /* icons and the manifest: the saved copy at once, a fresh one in the background */
  if(u.origin===location.origin&&EXTRA.some(p=>new URL(p,APP).pathname===u.pathname)){
    const load=async()=>{const r=await fetch(u.href,{cache:"no-cache"});if(good(r)){const c=await caches.open(C);await c.put(u.href,r.clone())}return r};
    const job=load();e.waitUntil(job.catch(()=>{}));
    e.respondWith((async()=>await (await caches.open(C)).match(u.href)||job)());
  }
});
