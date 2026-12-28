/* Ready local PaddleOCR.js 0.4.2, PP-OCRv5 mobile det/eslav rec. */
import {PaddleOCR} from '@paddleocr/paddleocr-js';
import {suggestLabel,labelNameIsOnlyKind} from './label.js';
import {readingFieldConflicts} from './match.js';
let initialized;
function asset(path){return new URL(path,document.baseURI).href;}
export async function openOCR() {
  // One model allocation per page. Repeated batches and short offline intervals
  // reuse loaded weights; page close releases browser memory.
  if(!initialized)initialized=PaddleOCR.create({
     textDetectionModelName:'PP-OCRv5_mobile_det',
     textDetectionModelAsset:{url:asset('models/det.tar')},
     textRecognitionModelName:'eslav_PP-OCRv5_mobile_rec',
     textRecognitionModelAsset:{url:asset('models/eslav.tar')},
     ortOptions:{backend:'wasm',wasmPaths:asset('ort/'),numThreads:1},
  }).catch(error=>{initialized=undefined;throw error;});
  return initialized;
}
export async function readableImage(file) {
  if (!(file instanceof Blob) || !file.size || !file.type.startsWith('image/'))
    throw new Error('Нужен файл изображения.');
  const bitmap=await createImageBitmap(file);
  if (!bitmap.width || !bitmap.height) {bitmap.close();throw new Error('Фотография не открывается.');}
  return bitmap;
}
export async function recognizePhoto(worker,bitmap) {
  const scale=Math.min(1,2200/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(bitmap.width*scale)); canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const ctx=canvas.getContext('2d',{alpha:false});
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  try{
    const [result]=await worker.predict(canvas);
    const items=result.items.map(i=>({text:String(i.text??''),score:Number(i.score)||0,poly:i.poly}));
    const text=items.map(i=>i.text).join('\n');
    return {text,items,image:result.image,metrics:result.metrics};
  }finally{canvas.width=canvas.height=1;}
}
// A single optional refinement for incomplete readable identity, before any
// catalog search. Missing optional volume, strength or age is not a trigger.
const lineKey=s=>String(s??'').normalize('NFKC').toLocaleLowerCase('ru').replace(/\s+/gu,' ').trim();
const literalKey=s=>lineKey(s).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const reliableItems=raw=>(raw.items??[]).filter(i=>i.score>=.75);
const containsLiteral=(raw,value)=>{
  const wanted=literalKey(value);
  return Boolean(wanted&&(' '+literalKey(reliableItems(raw).map(i=>i.text).join(' '))+' ').includes(' '+wanted+' '));
};
export function needsLabelRefinement(raw,fields,knownBrands=[]){
  // The parsed name and brand must actually occur in reliable OCR; a
  // decorative heading or only a drink type without a brand is insufficient.
  if(!fields.brand||!fields.name||!containsLiteral(raw,fields.brand)||!containsLiteral(raw,fields.name))return true;
  // A guessed unknown logo accompanied only by the generic drink type is
  // also incomplete (a clipped heading can be mistaken for a brand).
  // Brand vocabulary is the existing literal OCR hint, not a match search.
  const explicit=knownBrands.some(b=>literalKey(b)===literalKey(fields.brand))||
    reliableItems(raw).some(i=>/^(?:brand|торговая\s+марка|марка)\s*[:：-]/iu.test(i.text));
  return !explicit&&labelNameIsOnlyKind(fields.name,fields.kind);
}
// OCR logo suggestions are not independent if a new name is assembled
// from juxtaposed fragments of two scans. Preserve a literally read known
// brand, or one independently supported logo; divergent guesses stay blank.
export function mergedLabelFields(merged,readings,knownBrands=[],primaryFields=null){
 const fields=suggestLabel(merged,knownBrands),[a,b]=readings??[];
 if(a&&b){
  const first=a.fields?.brand??primaryFields?.brand,second=b.fields?.brand;
  const literalKnown=[...new Set(knownBrands.filter(Boolean))].filter(brand=>
    literalKey(brand)===literalKey(fields.brand)&&
    (containsLiteral(a.ocr,brand)||containsLiteral(b.ocr,brand)));
  if(!literalKnown.length){
   const x=literalKey(first),y=literalKey(second);
   if(x&&y&&x!==y){
    // Prefix clipping alone is not contradictory. Do not append a
    // separate heading or variant to a guessed brand across two scans.
    const short=x.length<y.length?x:y,long=x.length<y.length?y:x;
    fields.brand=short.length>=3&&(long.startsWith(short+' ')||short.length>=.6*long.length&&long.startsWith(short))?first:null;
   } else fields.brand=first??second??null;
  }
 }
 for(const key of readingFieldConflicts(readings,knownBrands))fields[key]=null;
 return fields;
}
export function mergeLabelReadings(primary,regional,crop,knownBrands=[]){
  const items=primary.items.map(i=>({...i,poly:i.poly?.map(p=>[...p])}));
  const mapPoly=poly=>poly?.map(([x,y])=>[
    (crop.x+x*crop.w/regional.image.width)*primary.image.width/crop.width,
    (crop.y+y*crop.h/regional.image.height)*primary.image.height/crop.height
  ]);
  let added=0;
  for(const item of reliableItems(regional)){
    if(!lineKey(item.text))continue;
    const mapped={...item,poly:mapPoly(item.poly)};
    // Do not turn rereading one line into independent evidence. An exact
    // literal repeat can improve confidence; differing partial/complete
    // readings remain visible, rather than silently erasing original facts.
    const duplicate=items.findIndex(i=>lineKey(i.text)===lineKey(mapped.text));
    if(duplicate>=0){
      if(mapped.score>items[duplicate].score){items[duplicate]=mapped;added++;}
      continue;
    }
    items.push(mapped);added++;
  }
  // Coordinates from both passes are now in the same full-image space.
  // Keep the original reading order for unchanged items; appended new
  // readings use their real positions and the parser's existing geometry.
  const text=items.map(i=>i.text).join('\n');
  const merged={text,items,image:primary.image,metrics:primary.metrics};
  const readings=[primary,regional].map(r=>({fields:suggestLabel({items:reliableItems(r)},knownBrands),ocr:{rawText:r.text,items:reliableItems(r)}}));
  // Both actual OCR texts remain visible and independently veto matching.
  const fields=mergedLabelFields(merged,readings,knownBrands,suggestLabel(primary,knownBrands));
  return {...merged,fields,refinement:{attempted:true,added,metrics:regional.metrics},readings};
}
export async function recognizeLabel(worker,bitmap,knownBrands=[],{onRefine=()=>{},allowRefine=true}={}){
  const primary=await recognizePhoto(worker,bitmap),fields=suggestLabel(primary,knownBrands);
  const ordinary={...primary,fields,refinement:{attempted:false,added:0}};
  if(!allowRefine||bitmap.width<180||bitmap.height<180||!needsLabelRefinement(primary,fields,knownBrands))return ordinary;
  let canvas;
  try{
    onRefine();
    // Exactly the existing label region and bounded enlargement, not a
    // second recognition engine or a product-specific crop.
    const x=Math.floor(bitmap.width*.22),y=Math.floor(bitmap.height*.30),w=Math.floor(bitmap.width*.78)-x,h=Math.floor(bitmap.height*.88)-y,scale=Math.max(1,Math.min(2,1024/Math.max(w,h)));
    canvas=document.createElement('canvas');canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
    canvas.getContext('2d',{alpha:false}).drawImage(bitmap,x,y,w,h,0,0,canvas.width,canvas.height);
    const regional=await recognizePhoto(worker,canvas);
    return mergeLabelReadings(primary,regional,{x,y,w,h,width:bitmap.width,height:bitmap.height},knownBrands);
  }catch(error){return {...ordinary,refinement:{attempted:true,added:0,failed:true}};}
  finally{if(canvas)canvas.width=canvas.height=1;}
}
export async function thumbnailPhoto(bitmap) {
  const scale=Math.min(1,240/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(bitmap.width*scale)); canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const ctx=canvas.getContext('2d',{alpha:false});
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  try{return await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.78));}
  finally{canvas.width=canvas.height=1;}
}
