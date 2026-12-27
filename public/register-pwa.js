/* Standard local PWA registration. No account, telemetry or network APIs. */
globalThis.collectionPwaReady=(async()=>{
  if(!('serviceWorker' in navigator))return false;
  try{
    const registration=await navigator.serviceWorker.register(new URL('sw.js',document.baseURI),{scope:'./',updateViaCache:'none'});
    // Explicit, non-blocking check on online opening. Never clear browser
    // storage or interrupt a recognition already in progress.
    if(navigator.onLine)registration.update().catch(()=>{});
    const active=await Promise.race([navigator.serviceWorker.ready,new Promise(resolve=>setTimeout(()=>resolve(null),30000))]);
    if(!active)return false;
    if(!navigator.serviceWorker.controller){
      await new Promise(resolve=>{
        const finish=()=>{clearTimeout(timer);navigator.serviceWorker.removeEventListener('controllerchange',finish);resolve();};
        const timer=setTimeout(finish,8000);navigator.serviceWorker.addEventListener('controllerchange',finish,{once:true});
        if(navigator.serviceWorker.controller)finish();
      });
    }
    return Boolean(navigator.serviceWorker.controller);
  }catch(error){return false;}
})();
