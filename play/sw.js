/* Offline app shell only: never cache identities or API responses. */
importScripts('./offline-assets.js','./update-state.js');
const ROOT=new URL('../',self.registration.scope),NAME='game-shelf-offline-'+self.OFFLINE_VERSION;
const FILES=[...self.OFFLINE_ASSETS,{path:'play/offline-assets.js',sha256:'b0790c6cc84466b78379c3edfad525a293c1363a01b21b8fb1696bdcab3f135c'}];
const url=path=>new URL(path,ROOT).href;
async function valid(response,hash){if(!response?.ok)return false;const value=await crypto.subtle.digest('SHA-256',await response.arrayBuffer());return Array.from(new Uint8Array(value),b=>b.toString(16).padStart(2,'0')).join('')===hash;}
async function verified(){
 const cache=await caches.open(NAME);
 // Keep hash verification bounded while shortening the activation check for larger bundles.
 for(let start=0;start<FILES.length;start+=8){
  const results=await Promise.all(FILES.slice(start,start+8).map(async f=>valid(await cache.match(url(f.path)),f.sha256)));
  if(!results.every(Boolean))return false;
 }
 return FILES.length>1;
}
let pendingCheck;
function checkCache(){
 // Several open windows can poll the same worker while an update is waiting.
 // Activation always performs a fresh check of the candidate package.
 pendingCheck??=verified().finally(()=>{pendingCheck=null;});
 return pendingCheck;
}
let downloadTask;
async function download(){
 if(downloadTask)return downloadTask;
 downloadTask=(async()=>{
  const existed=await caches.has(NAME),staging=NAME+'-download';
  try{
   if(!self.OFFLINE_ASSETS.length)throw Error('Offline package missing.');
   const temporary=await caches.open(staging);
   for(const f of FILES){const response=await fetch(url(f.path),{cache:'reload'});if(!await valid(response.clone(),f.sha256))throw Error('Incomplete offline package.');await temporary.put(url(f.path),response);}
   const cache=await caches.open(NAME);
   for(const f of FILES)await cache.put(url(f.path),await temporary.match(url(f.path)));
   if(!await verified())throw Error('Offline verification failed.');
  }catch(error){if(!existed)await caches.delete(NAME);throw error;}
  finally{await caches.delete(staging);}
 })();
 try{await downloadTask;}finally{downloadTask=null;}
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 await download();
 try{await navigator.locks.request('game-shelf-app-lifecycle',{mode:'exclusive'},async()=>{
  if(!await self.GameShelfUpdateState.compatible(self.OFFLINE_ENGINE,{ignoreEnginePins:true}))throw Error('Pending moves block this update');
  await self.GameShelfUpdateState.setFence({schemaVersion:1,version:self.OFFLINE_VERSION,engine:self.OFFLINE_ENGINE});
 });}catch(error){for(const client of await self.clients.matchAll({type:'window',includeUncontrolled:true}))client.postMessage({type:'UPDATE_BLOCKED',engine:self.OFFLINE_ENGINE});throw error;}
})()));
async function removeObsoleteGames(){
 const state=self.GameShelfUpdateState;
 const policies=self.OFFLINE_BOT_POLICIES??null;
 const obsolete=await state.incompatible(self.OFFLINE_ENGINE,policies);
 if(obsolete.length)await state.discardIncompatible(self.OFFLINE_ENGINE,obsolete,policies);
}
// Also handle activation when the browser closes its last app window.
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 if(!await verified())throw Error('Offline verification failed before activation.');
 await removeObsoleteGames();
 await self.GameShelfUpdateState.clearFence(self.OFFLINE_VERSION);
 await self.clients.claim();
 for(const name of await caches.keys())if(name.startsWith('game-shelf-offline-')&&name!==NAME)await caches.delete(name);
})()));
// The requesting window has already fenced its own work. Other open windows
// must confirm that they are idle; suspended/older clients make us wait safely.
async function otherWindowsIdle(sender){
 const scope=new URL('./',self.location.href).href;
 const windows=(await self.clients.matchAll({type:'window',includeUncontrolled:true})).filter(c=>c.id!==sender?.id&&c.url.startsWith(scope));
 const results=await Promise.all(windows.map(client=>new Promise(resolve=>{
  const channel=new MessageChannel(),timer=setTimeout(()=>{channel.port1.close();resolve(false);},1500);
  channel.port1.onmessage=event=>{clearTimeout(timer);channel.port1.close();resolve(event.data?.idle===true);};
  try{client.postMessage({type:'UPDATE_IDLE_QUERY'},[channel.port2]);}catch{clearTimeout(timer);channel.port1.close();resolve(false);}
 })));
 return results.every(Boolean);
}
self.addEventListener('message',event=>{
 event.waitUntil((async()=>{
  const type=event.data?.type;
  if(type==='REPAIR'){try{await download();}catch{/* Keep the current app; report verification failure below. */}}
  let ready=type==='CHECK'?await checkCache():['REPAIR','ACTIVATE'].includes(type)?await verified():false;
  if(type==='ACTIVATE'&&ready){
   try{
    ready=await otherWindowsIdle(event.source)&&await self.GameShelfUpdateState.compatible(self.OFFLINE_ENGINE,{ignoreEnginePins:true});
    if(ready)await removeObsoleteGames();
   }catch{ready=false;}
  }
  event.ports[0]?.postMessage({version:self.OFFLINE_VERSION,engine:self.OFFLINE_ENGINE,breaking:self.OFFLINE_BREAKING===true,releaseVersion:self.OFFLINE_RELEASE||null,ready});
  if(type==='ACTIVATE'&&ready)await self.skipWaiting();
 })());
});
self.addEventListener('fetch',event=>{
 const request=event.request,u=new URL(request.url);if(request.method!=='GET'||u.origin!==ROOT.origin)return;
 const path=u.pathname.slice(ROOT.pathname.length);if(!path.startsWith('play/')&&!path.startsWith('ui/'))return;
 event.respondWith((async()=>{const cache=await caches.open(NAME),key=new URL(u);key.search='';key.hash='';
  if(request.mode==='navigate'&&key.pathname.endsWith('/'))key.pathname+='index.html';
  const cached=await cache.match(key.href);if(cached)return cached;
  const expected=FILES.find(f=>url(f.path)===key.href);
  if(!expected)return fetch(request);
  try{const response=await fetch(request);if(!await valid(response.clone(),expected.sha256))return new Response('Compatible app resources unavailable. Saved games have not been deleted.',{status:503});await cache.put(key.href,response.clone());return response;}
  catch{return new Response('App resource unavailable. Reconnect to restore compatible files.',{status:503});}
 })());
});
