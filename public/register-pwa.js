/* Standard local PWA registration. No account, telemetry or network APIs. */
globalThis.collectionPwaReady=(async()=>{
  if(!('serviceWorker' in navigator))return false;
  try{
    await navigator.serviceWorker.register(new URL('sw.js',document.baseURI),{scope:'./'});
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
