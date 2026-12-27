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
const hash=crypto.createHash('sha256').update(fs.readFileSync(new URL(import.meta.url)));for(const file of files)hash.update(file+'\0').update(fs.readFileSync(path.join(dist,file)));
const version=hash.digest('hex').slice(0,20);
const entryFile=path.join(dist,'index.html');
const template=fs.readFileSync(entryFile,'utf8');
if(!template.includes('__APP_BUILD__'))throw Error('Missing visible app build');
// The old worker cached the unversioned registration script. A normal
// content-versioned filename ensures the direct entry runs the update check.
const registration='register-pwa-'+version+'.js';
fs.copyFileSync(path.join(dist,'register-pwa.js'),path.join(dist,registration));
const page=template.replace('__APP_BUILD__',version.slice(0,10)).replace('src="register-pwa.js"','src="'+registration+'"');
fs.writeFileSync(entryFile,page);
// A direct fresh entry, generated from the same application, bypasses the
// previous cache-first worker which only intercepted / and /index.html.
fs.writeFileSync(path.join(dist,'latest.html'),page);
files.push('latest.html',registration);files.sort();
const shell=files.filter(f=>f==='index.html'||f==='manifest.webmanifest'||f==='register-pwa.js'||f===registration||f.startsWith('icon-')||f==='vendor/jszip.min.js'||/^assets\/index-.*\.(js|css)$/.test(f));
if(!shell.some(x=>x.endsWith('.css'))||!shell.some(x=>x.startsWith('assets/index-')&&x.endsWith('.js')))throw Error('Missing app shell');
const code=`/* Project-scoped PWA cache. Generated from exact static content. */
const base=self.registration.scope;
const prefix='my-collection-pwa:'+new URL(base).pathname+':';
const cacheName=prefix+'${version}';
const allowed=new Set(${JSON.stringify(files)}.map(x=>new URL(x,base).href));
const shell=${JSON.stringify(shell)}.map(x=>new URL(x,base).href);
const entry=new URL('index.html',base).href;
const latest=new URL('latest.html',base).href;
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
   // Online opening/reloading must use the current release rather than the
   // cached previous shell. Offline use still opens the verified local shell.
   if(u.pathname===new URL(base).pathname||u.pathname===new URL(entry).pathname||u.pathname===new URL(latest).pathname){
     event.respondWith((async()=>{
       const cache=await caches.open(cacheName);
       try{const response=await fetch(request,{cache:'no-store'});if(response.ok)return response;}catch(error){}
       return (await cache.match(entry))||Response.error();
     })());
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
