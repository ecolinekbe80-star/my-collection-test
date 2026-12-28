/* Direct label detail comparison. Existing local OpenCV (PaddleOCR dependency).
   This disposable cache is keyed by original image SHA; no catalog writes. */
import {compareRecognition, directLabelEvidence, visualCandidates, geometryLabelEvidence, relatedBrandCards} from './match.js';
import {openOCR,recognizePhoto} from './ocr.js';
import {suggestLabel} from './label.js';
import cv from '@techstark/opencv-js';
let orb;
const refs=new Map();
function cleanup(...objects){for(const x of objects)x?.delete?.();}
// Same initialized module binding as the verified browser experiment.
const ready=new Promise(resolve=>{if(cv.Mat)resolve();else if(typeof cv.then==='function')cv.then(()=>resolve());else cv.onRuntimeInitialized=()=>resolve();});
async function extract(file,cv){
 orb??=new cv.ORB(1200);const bmp=await createImageBitmap(file),canvas=document.createElement('canvas');
 const x=Math.floor(bmp.width*.22),y=Math.floor(bmp.height*.30),w=Math.floor(bmp.width*.78)-x,h=Math.floor(bmp.height*.88)-y,scale=Math.min(1,800/Math.max(w,h));
 canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
 try{canvas.getContext('2d',{alpha:false}).drawImage(bmp,x,y,w,h,0,0,canvas.width,canvas.height);}finally{bmp.close();}
 const src=cv.imread(canvas),gray=new cv.Mat(),mask=new cv.Mat(),keypoints=new cv.KeyPointVector(),desc=new cv.Mat();
 try{cv.cvtColor(src,gray,cv.COLOR_RGBA2GRAY);orb.detectAndCompute(gray,mask,keypoints,desc);const points=[];for(let i=0;i<keypoints.size();i++){const k=keypoints.get(i);points.push([k.pt.x,k.pt.y]);cleanup(k);}return {points,desc,wh:[canvas.width,canvas.height]};}
 catch(error){cleanup(desc);throw error;}
 finally{cleanup(src,gray,mask,keypoints);canvas.width=canvas.height=1;}
}
async function reference(entry,cv){
 let f=refs.get(entry.photoSha256);if(f)return f;
 f=await extract(entry.row.photo,cv);refs.set(entry.photoSha256,f);return f;
}
export function pruneLabelCache(entries){
 const needed=new Set(entries.map(e=>e.photoSha256));
 for(const [sha,f] of refs)if(!needed.has(sha)){cleanup(f.desc);refs.delete(sha);}
}
function coverage(points,width,height,cv){if(points.length<3)return 0;const m=cv.matFromArray(points.length,1,cv.CV_32FC2,points.flat()),hull=new cv.Mat();try{cv.convexHull(m,hull,false,true);return cv.contourArea(hull)/(width*height);}finally{cleanup(m,hull);}}
function compare(a,b,cv){
 if(a.points.length<4||b.points.length<4)return [0,0,0,0,0];
 const matcher=new cv.BFMatcher(cv.NORM_HAMMING,false),ms=new cv.DMatchVectorVector();let s,d,mask,h;
 try{matcher.knnMatch(a.desc,b.desc,ms,2);const good=[];
  for(let i=0;i<ms.size();i++){const v=ms.get(i);if(v.size()===2){const x=v.get(0),y=v.get(1);if(x.distance<.8*y.distance)good.push({q:x.queryIdx,r:x.trainIdx,d:x.distance});cleanup(x,y);}cleanup(v);}
  good.sort((x,y)=>x.d-y.d);const seen=new Set(),unique=good.filter(x=>!seen.has(x.r)&&(seen.add(x.r),true));if(unique.length<4)return [0,unique.length,0,0,0];
  const q=unique.map(x=>a.points[x.q]),r=unique.map(x=>b.points[x.r]);s=cv.matFromArray(q.length,1,cv.CV_32FC2,q.flat());d=cv.matFromArray(r.length,1,cv.CV_32FC2,r.flat());mask=new cv.Mat();h=cv.findHomography(s,d,cv.RANSAC,4,mask,1000,.995);if(h.empty()||mask.empty())return [0,unique.length,0,0,0];const pi=[],ri=[];for(let i=0;i<unique.length;i++)if(mask.data[i]){pi.push(q[i]);ri.push(r[i]);}return [pi.length,unique.length,pi.length/unique.length,coverage(pi,...a.wh,cv),coverage(ri,...b.wh,cv)];
 }finally{cleanup(s,d,mask,h,ms,matcher);}
}
function sort(a,b){return b.inliers-a.inliers||Math.min(b.queryCoverage,b.catalogCoverage)-Math.min(a.queryCoverage,a.catalogCoverage)||b.inlierRatio-a.inlierRatio||b.ratioMatches-a.ratioMatches;}
function hasLead(ranked){const [a,b]=ranked;return !!a&&a.inliers>=15&&a.inliers>=(b?.inliers??0)+5&&a.inliers>=1.5*(b?.inliers??0);}
function strong(ranked){const a=ranked[0];return hasLead(ranked)&&a.inlierRatio>=.5&&Math.min(a.queryCoverage,a.catalogCoverage)>=.035;}
export async function compareCollection(query,entries,{onProgress=()=>{}}={}){
 const prior=compareRecognition(query,entries);pruneLabelCache(entries);
 // The previously established reliable match remains sufficient.
 if(prior.status==='present'||!query.photo||!query.visual||!query.ocr||!entries.some(e=>e.row.photo))return prior;
 let q;
 try{
  onProgress('Подготавливаем сравнение деталей этикетки…');await ready;
  onProgress('Получаем детали снимка…');q=await extract(query.photo,cv);
  const candidates=visualCandidates(query,entries).filter(e=>e.row.photo&&e.photoSha256), ranked=[];
  async function add(group){for(let i=0;i<group.length;i++){const e=group[i];onProgress('Сравниваем детали этикеток… '+(ranked.length+1)+' из '+candidates.length);const f=await reference(e,cv);const [inliers,ratioMatches,inlierRatio,queryCoverage,catalogCoverage]=compare(q,f,cv);ranked.push({entry:e,inliers,ratioMatches,inlierRatio,queryCoverage,catalogCoverage});}ranked.sort(sort);}
  function exact(){if(query.quality?.needsRetry||!strong(ranked))return null;const top=ranked[0].entry;return directLabelEvidence(query,entries,top)?{status:'present',items:[top.row],reason:'Совпали детали этикетки и её различающие надписи.'}:null;}
  // Whole catalog required for the geometric lead; raw MobileNet only orders work.
  await add(candidates);const confirmed=exact();if(confirmed)return confirmed;
  const geometric=strong(ranked)&&!query.quality?.needsRetry?ranked[0].entry:null;
  if(geometric){
   let distinctDesigns=false;
   {
    const peers=relatedBrandCards(geometric,entries);distinctDesigns=peers.length>0;
    // Reuse cached ORB descriptors to ensure equally described bottles have
    // distinguishable photographs, not just a favorable query ranking.
    if(distinctDesigns){const a=await reference(geometric,cv);for(const e of peers){
     if(!e.row.photo||!e.photoSha256||e.photoSha256===geometric.photoSha256){distinctDesigns=false;break;}
     const b=await reference(e,cv);
     if(compare(a,b,cv)[0]>=15||compare(b,a,cv)[0]>=15){distinctDesigns=false;break;}
    }}
    if(geometryLabelEvidence(query,entries,geometric,{distinctDesigns}))return {status:'present',items:[geometric.row],reason:'Совпали различимые детали оформления и прочитанные надписи этикетки.'};
   }
   // One existing PaddleOCR pass on the same generic region as ORB, only
   // after a strong but unresolved image match. Preserve contradictions in the first
   // reading; use reliable regional lines only, never infer an OCR typo.
   let bitmap,canvas;
   try{
    onProgress('Уточняем текст этикетки…');bitmap=await createImageBitmap(query.photo);
    const x=Math.floor(bitmap.width*.22),y=Math.floor(bitmap.height*.30),w=Math.floor(bitmap.width*.78)-x,h=Math.floor(bitmap.height*.88)-y,scale=Math.max(1,Math.min(2,1024/Math.max(w,h)));
    canvas=document.createElement('canvas');canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
    canvas.getContext('2d',{alpha:false}).drawImage(bitmap,x,y,w,h,0,0,canvas.width,canvas.height);
    const raw=await recognizePhoto(await openOCR(),canvas),reliable=raw.items.filter(x=>x.score>=.75);
    const regional={...query,fields:suggestLabel({items:reliable},entries.map(e=>e.row.brand)),ocr:{...query.ocr,rawText:raw.text,items:reliable,image:raw.image,metrics:raw.metrics}};
    if(geometryLabelEvidence(query,entries,geometric,{distinctDesigns,regional}))return {status:'present',items:[geometric.row],reason:'Совпали детали оформления и уточнённые надписи этикетки.'};
   }catch(error){/* An unsuccessful refinement does not change the result. */}
   finally{bitmap?.close();if(canvas)canvas.width=canvas.height=1;}
  }
  // Geometric evidence is useful for ranking, never for a conclusion of absence.
  if(hasLead(ranked)){
   const top=ranked[0].entry.row,others=prior.items.filter(r=>r.id!==top.id);
   if(prior.status!=='absent'||strong(ranked))return {status:'similar',items:[top,...others].slice(0,5),reason:'Детали этикетки похожи, но точное различие экземпляров пока не подтверждено.'};
  }
  return prior;
 }catch(error){return prior;}finally{if(q)cleanup(q.desc);}
}
