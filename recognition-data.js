/* Optional derived cache in the existing catalog backup format. */
export const OCR_MODEL='PaddleOCR.js 0.4.2 PP-OCRv5 eslav';
export const VISUAL_MODEL='mobilenet-v2-1.0-224';
export function validRecognition(data){
  if(!data||data.version!==1||!/^([a-f0-9]{64})$/.test(data.sha256??''))return null;
  const visual=data.visual,ocr=data.ocr;
  if(!visual||visual.model!==VISUAL_MODEL||visual.dimensions!==1280||
    !Array.isArray(visual.vector)||visual.vector.length!==1280||
    !visual.vector.every(Number.isFinite)||Math.abs(Math.hypot(...visual.vector)-1)>1e-5)return null;
  if(!ocr||ocr.model!==OCR_MODEL||typeof ocr.rawText!=='string'||!Array.isArray(ocr.items)||
    !ocr.items.every(i=>typeof i.text==='string'&&Number.isFinite(i.score)))return null;
  return data;
}
export function cacheFromRecognition(result){
  return validRecognition({version:1,sha256:result.photoSha256,ocr:result.ocr,visual:result.visual});
}
