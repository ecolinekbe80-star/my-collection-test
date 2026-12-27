/* Generate ordinary service worker from the exact Vite static assets.
   Shell is preloaded; models are cached on their normal first fetch. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const dist='dist';
function walk(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{
 const p=path.join(dir,e.name);return e.isDirectory()?walk(p):[p];
});}
const files=walk(dist).map(f=>path.relative(dist,f).replaceAll(path.sep,'/')).filter(f=>!f.startsWith('licenses/')&&f!=='sw.js'&&f!=='.nojekyll'&&f!=='vendor/JSZip-LICENSE.markdown').sort();
const hash=crypto.createHash('sha256');for(const file of files)hash.update(file+'\0').update(fs.readFileSync(path.join(dist,file)));
const version=hash.digest('hex').slice(0,20);
const shell=files.filter(f=>f==='index.html'||f==='manifest.webmanifest'||f==='register-pwa.js'||f.startsWith('icon-')||f==='vendor/jszip.min.js'||/^assets\/index-.*\.(js|css)$/.test(f));
if(!shell.some(x=>x.endsWith('.css'))||!shell.some(x=>x.startsWith('assets/index-')&&x.endsWith('.js')))throw Error('Missing app shell');
const code=`/* Project-scoped PWA cache. Generated from exact static content. */
const base=self.registration.scope;
const prefix='my-collection-pwa:'+new URL(base).pathname+':';
const cacheName=prefix+'${version}';
const allowed=new Set(${JSON.stringify(files)}.map(x=>new URL(x,base).href));
const shell=${JSON.stringify(shell)}.map(x=>new URL(x,base).href);
const entry=new URL('index.html',base).href;
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(cacheName);await cache.addAll(shell);await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==cacheName)await caches.delete(key);
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 const request=event.request,u=new URL(request.url);
 if(request.method!=='GET'||u.origin!==self.location.origin||!u.href.startsWith(base))return;
 if(request.mode==='navigate'){
   // Only the project root and index are application navigation entries.
   if(u.pathname===new URL(base).pathname||u.pathname===new URL(entry).pathname){
     event.respondWith((async()=>{const cache=await caches.open(cacheName);return (await cache.match(entry))||fetch(request);})());
   }
   return;
 }
 if(!allowed.has(u.href))return;
 event.respondWith((async()=>{
   const cache=await caches.open(cacheName),stored=await cache.match(request);
   if(stored)return stored;
   const response=await fetch(request);
   if(response.status===200&&response.type!=='opaque'){try{await cache.put(request,response.clone());}catch(error){/* online response remains usable if storage is full */}}
   return response;
 })());
});
`;
fs.writeFileSync(path.join(dist,'sw.js'),code);
console.log('PWA shell',shell.length,'assets, scoped version',version);
