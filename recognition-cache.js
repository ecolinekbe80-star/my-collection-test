/* Derived data, bound to photo SHA-256, never identity or user fields. */
import {photoDigest} from './label.js';
import {openOCR, readableImage, recognizeLabel} from './ocr.js';
import {visualFeatures} from './recognition.js';
import {OCR_MODEL, validRecognition} from './recognition-data.js';
const localCache=new Map();
export async function catalogEntries(rows,{onProgress=()=>{},remember=()=>{}}={}){
  const entries=[];
  // Current records are the source of truth. No prior index can resurrect a
  // deleted card, or override edited brand/size/variant information.
  for(let i=0;i<rows.length;i++){
    const row=rows[i];let sha256=null,recognition=null;
    if(row.photo){
      sha256=await photoDigest(row.photo);
      const saved=validRecognition(row.recognition);
      if(saved?.sha256===sha256){recognition=saved;localCache.set(sha256,saved);}
      else if(localCache.has(sha256))recognition=localCache.get(sha256);
      else {
        onProgress('Подготавливаем признаки новой фотографии '+(i+1)+' из '+rows.length+'…');
        let bitmap;
        try{
          bitmap=await readableImage(row.photo);
          const worker=await openOCR(),raw=await recognizeLabel(worker,bitmap,rows.map(r=>r.brand));
          const visual=await visualFeatures(bitmap);
          recognition=validRecognition({version:1,sha256,visual,ocr:{model:OCR_MODEL,rawText:raw.text,items:raw.items,image:raw.image,metrics:raw.metrics}});
          if(recognition)localCache.set(sha256,recognition);
        }catch(error){/* A failed derived cache never blocks catalog reads. */}
        finally{bitmap?.close();}
      }
      if(recognition&&saved?.sha256!==sha256)await remember(row.id,recognition).catch(()=>{});
    }
    entries.push({row,photoSha256:sha256,recognition});
  }
  // Release derived values for photos no longer used by the current catalog.
  const needed=new Set(entries.map(e=>e.photoSha256));
  for(const sha of localCache.keys())if(!needed.has(sha))localCache.delete(sha);
  return entries;
}
