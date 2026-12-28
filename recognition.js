/* Point 5: reusable local recognition result, not a catalog-match decision. */
import {openOCR, readableImage, recognizeLabel} from './ocr.js';
import {suggestLabel, photoDigest} from './label.js';

const asset=path=>new URL(path,document.baseURI).href;
let visualModel;
function loadScript(path){
  return new Promise((resolve,reject)=>{
    const script=document.createElement('script');script.src=asset(path);
    script.onload=resolve;
    script.onerror=()=>{script.remove();reject(new Error('Локальные ресурсы распознавания недоступны.'));};
    document.head.append(script);
  });
}
async function openVisual(){
  if(!visualModel)visualModel=(async()=>{
    if(!globalThis.tf)await loadScript('vendor/tf.min.js');
    if(!globalThis.mobilenet)await loadScript('vendor/mobilenet.min.js');
    // Use the ordinary package preprocessing and the same CPU backend already
    // tested; no custom model and no remote model URL.
    await tf.setBackend('cpu');await tf.ready();
    return mobilenet.load({version:2,alpha:1,modelUrl:asset('models/mobilenet-v2/model.json'),inputRange:[0,1]});
  })().catch(error=>{visualModel=undefined;throw error;});
  return visualModel;
}
function canvasFor(bitmap,size){
  const scale=Math.min(1,size/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(bitmap.width*scale)); canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  return {canvas,ctx};
}
// Lightweight transparent photo-quality hints, not a gate or proof of identity.
function measurePhoto(bitmap){
  const {canvas,ctx}=canvasFor(bitmap,256);
  try{
    const w=canvas.width,h=canvas.height,pixels=ctx.getImageData(0,0,w,h).data,gray=new Float32Array(w*h);
    let sum=0,square=0,lap=0,lapSquare=0,n=0;
    for(let i=0;i<gray.length;i++){
      const l=.299*pixels[4*i]+.587*pixels[4*i+1]+.114*pixels[4*i+2];gray[i]=l;sum+=l;square+=l*l;
    }
    const mean=sum/gray.length,contrast=Math.sqrt(Math.max(0,square/gray.length-mean*mean));
    for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
      const i=y*w+x,v=4*gray[i]-gray[i-1]-gray[i+1]-gray[i-w]-gray[i+w];lap+=v;lapSquare+=v*v;n++;
    }
    const sharpness=n?Math.max(0,lapSquare/n-(lap/n)**2):0;
    const issues=[];
    if(Math.min(bitmap.width,bitmap.height)<180)issues.push('маленькое разрешение');
    if(contrast<12||mean<18||mean>239)issues.push('недостаточный контраст или освещение');
    if(sharpness<12)issues.push('изображение вероятно размыто');
    return {width:bitmap.width,height:bitmap.height,mean,contrast,sharpness,issues};
  }finally{canvas.width=canvas.height=1;}
}
export async function visualFeatures(bitmap){
  const model=await openVisual();
  // Native MobileNet infer(canvas,true) performs standard input scaling and
  // returns the 1280-dimensional feature embedding, not ImageNet label guesses.
  // Limit transient canvas size; resize is still performed by model package.
  const {canvas}=canvasFor(bitmap,1024);
  let tensor;
  try{
    tensor=model.infer(canvas,true);
    const vector=Array.from(await tensor.data());
    const norm=Math.hypot(...vector);
    if(vector.length!==1280||!Number.isFinite(norm)||norm===0)throw new Error('Визуальные признаки не получены.');
    return {model:'mobilenet-v2-1.0-224',backend:tf.getBackend(),dimensions:vector.length,vector:vector.map(n=>n/norm)};
  }finally{tensor?.dispose();canvas.width=canvas.height=1;}
}
let lastResult=null;
export function getLastRecognition(){return lastResult;}
export function clearLastRecognition(){lastResult=null;}
export async function recognizeBottle(photo,{source='gallery',knownBrands=[],onProgress=()=>{}}={}){
  lastResult=null;
  const bitmap=await readableImage(photo);
  try{
    const quality=measurePhoto(bitmap);
    const result={version:1,source,filename:photo.name||null,photoSha256:await photoDigest(photo),
      photo,quality,fields:suggestLabel(null,[]),ocr:null,visual:null,errors:[]};
    onProgress('Распознаём текст этикетки…');
    try{
      const worker=await openOCR();
      const raw=await recognizeLabel(worker,bitmap,knownBrands,{allowRefine:!quality.issues.length,onRefine:()=>onProgress('Уточняем текст этикетки…')});
      result.ocr={model:'PaddleOCR.js 0.4.2 PP-OCRv5 eslav',rawText:raw.text,items:raw.items,image:raw.image,metrics:raw.metrics};
      result.fields=raw.fields;
      result.refinement=raw.refinement;
      if(raw.readings)result.readings=raw.readings;
      const useful=raw.items.some(i=>i.score>=.75&&/\p{L}{3}/u.test(i.text));
      if(!useful||!Object.values(result.fields).some(Boolean))quality.issues.push('этикетка читается недостаточно');
    }catch(error){result.errors.push('Текст этикетки не удалось распознать.');}
    onProgress('Определяем внешние признаки бутылочки…');
    try{result.visual=await visualFeatures(bitmap);}
    catch(error){result.errors.push('Не удалось получить внешние признаки.');}
    quality.needsRetry=Boolean(quality.issues.length||result.errors.length);
    lastResult=result;
    return result;
  }finally{bitmap.close();}
}
