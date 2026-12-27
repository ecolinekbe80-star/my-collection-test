/* Ready local PaddleOCR.js 0.4.2, PP-OCRv5 mobile det/eslav rec. */
import {PaddleOCR} from '@paddleocr/paddleocr-js';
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
export async function thumbnailPhoto(bitmap) {
  const scale=Math.min(1,240/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(bitmap.width*scale)); canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const ctx=canvas.getContext('2d',{alpha:false});
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  try{return await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.78));}
  finally{canvas.width=canvas.height=1;}
}
