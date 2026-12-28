/* Literal, confidence- and geometry-based suggestions from ready PaddleOCR.
   No product/brand dictionary, photo-number table or generative inference.
   Only user-confirmed catalog values are written by the ordinary batch UI. */
import {TEXT_FIELDS} from './catalog.js';
const empty=()=>Object.fromEntries(TEXT_FIELDS.map(k=>[k,null]));
const clean=s=>String(s??'').trim().normalize('NFKC').replace(/\s+/gu,' ').replace(/^[\s:;|•«»]+|[\s:;|•«»]+$/gu,'');
const norm=s=>(s??'').normalize('NFKC').toLocaleLowerCase('ru').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const word=(text,expression)=>new RegExp('(^|[^\\p{L}])(?:'+expression+')(?=$|[^\\p{L}])','iu').test(text);
const types=[
  ['Напиток на основе виски','whisk(?:e)?y\\s*infus(?:ion)?|напиток\\s+на\\s+основе\\s+виски'],
  ['Спиртной напиток','spirit\\s*drink|спиртн(?:ой|ый)\\s+напиток'],
  ['Игристое вино','sparkling\\s*wine|игрист(?:ое|ый)'],
  ['Коктейль','cocktail|коктейль'],
  ['Настойка','настойка|tincture'],
  ['Аперитив','aperitif|apéritif|аперитив'],
  ['Бальзам','бальзам|balsam'],
  ['Виски','whisk(?:e)?y|виски|бурбон|bourbon'],
  ['Водка','vodka|водка'],
  ['Джин','gin|джин'],
  ['Ром','rum|ром'],
  ['Коньяк','cognac|коньяк'],
  ['Бренди','brandy|бренди'],
  ['Ликёр','liqueur|лик[её]р|licor|[\\p{L}]*lik[öo]r'],
  ['Текила','tequila|текила'],
  ['Мескаль','mezcal|мескаль'],
  ['Вино','wine|вино'],
  ['Вермут','vermouth|вермут'],
  ['Пиво','beer|пиво'],
  ['Абсент','absinthe|абсент'],
  ['Кальвадос','calvados|кальвадос']
];
// Generic flavor/style words only, no known collection names.
const descriptors=[
  'blended\\s*scotch|single\\s*malt|small\\s*batch|triple\\s*filtration|craft\\s*reserve',
  '(?:flavou?r\\s*[:：-]?\\s*)?(?:blackcurrant|black\\s*currant|cranberry|raspberry|strawberry|blueberry|grapefruit|orange|lemon|lime|peach|apple|cherry|plum|vanilla|honey|ginger|citrus\\s*mix|citrus|pepper|mint)',
  'with\\s+rum|с\\s+ромом|black\\s*añejo|black\\s*anejo|añejo|anejo',
  'grain|blended|spiced|dry|organic|premium|dessert|brut|reserve|original|classic',
  'малинов(?:ая|ый|ое)|лимонн(?:ая|ый|ое)|яблочн(?:ая|ый|ое)|сливов(?:ая|ый|ое)|персиков(?:ая|ый|ое)|апельсинов(?:ая|ый|ое)|вишн[её]в(?:ая|ый|ое)|смородинов(?:ая|ый|ое)|ч[её]рная\\s+смородина|грейпфрут|ваниль|м[её]д|перцов(?:ая|ый|ое)|травян(?:ая|ый|ое)|степные\\s+травы|горьк(?:ая|ий|ое)|сладк(?:ая|ий|ое)|солодов(?:ая|ый|ое)|зернов(?:ая|ой|ое)|купажированн(?:ая|ый|ое)|десертн(?:ая|ый|ое)|брют'
];
const prompts={
  brand:/^(?:brand|торговая\s+марка|марка)\s*[:：-]\s*(.+)$/iu,
  name:/^(?:name|product\s+name|название|наименование)\s*[:：-]\s*(.+)$/iu,
  kind:/^(?:type|kind|вид\s+напитка|вид)\s*[:：-]\s*(.+)$/iu,
  variant:/^(?:variety|variant|flavou?r|разновидность|вкус)\s*[:：-]\s*(.+)$/iu,
  age:/^(?:age|aged|выдержка)\s*[:：-]\s*(.+)$/iu,
};
// Explicitly labelled fields provide stronger evidence than guessed logo
// geometry; reuse the existing prompt patterns for independent reads.
export function explicitLabelFields(result){
  const found={};
  for(const [key,pattern] of Object.entries(prompts)){
    const match=(result?.items??[]).filter(i=>i.score>=.75).map(i=>clean(i.text).match(pattern)).find(Boolean);
    if(match)found[key]=clean(match[1])||null;
  }
  return found;
}
function descriptor(text){
  for(const p of descriptors){
    const m=text.match(new RegExp('(?:^|[^\\p{L}])('+p+')(?=$|[^\\p{L}])','iu'));
    if(m)return clean(m[1].replace(/^flavou?r\s*[:：-]?\s*/iu,''));
  }
  return null;
}
function typeMatches(text){return types.filter(([,p])=>word(text,p));}
function specificKind(text){
  const found=typeMatches(text);
  // A compound kind takes precedence over its constituent keywords (e.g.
  // "spirit drink with rum" is not automatically a bottle of rum).
  const specific=found.find(([kind])=>types.slice(0,7).some(([k])=>k===kind));
  return specific?.[0]??(found.length===1?found[0][0]:null);
}
// Adequacy check reuses the established drink-kind vocabulary: a bare
// generic type does not establish an unknown brand's product name.
export function labelNameIsOnlyKind(name,kind){
  if(!name||!kind)return false;
  return types.some(([value,pattern])=>value===kind&&new RegExp('^(?:'+pattern+')$','iu').test(clean(name)));
}
function geometry(item,index){
  const text=clean(item.text),score=Number(item.score)||0;
  if(!text||score<.62||!Array.isArray(item.poly)||item.poly.length<4) return null;
  const x=item.poly.map(p=>p[0]),y=item.poly.map(p=>p[1]);
  if(![...x,...y].every(Number.isFinite))return null;
  const x1=Math.min(...x),x2=Math.max(...x),y1=Math.min(...y),y2=Math.max(...y);
  return {text,score,index,x1,x2,y1,y2,w:x2-x1,h:y2-y1,cx:(x1+x2)/2,cy:(y1+y2)/2};
}
function plausibleText(line){
  return line.length<=70 && /\p{L}.*\p{L}/u.test(line) &&
    !/(?:\d+(?:[.,]\d+)?\s*(?:%|ml|мл|cl|сл|years?|лет|года)|\b(?:alc\.?|a\.?b\.?v\.?|vol\.?|imported|product\s+of|distilled|bottled|since|established|warning)\b)/iu.test(line) &&
    !/(?:made\s*(?:with|from)|quality|finest\s*oak|matured\s*in|special\s*recipe|special\s*reserve|trademark|original\s*recipe|производ|изготов|состав|условия|россия|france|collection)/iu.test(norm(line)) &&
    !Object.values(prompts).some(rx=>rx.test(line)) &&
    !/^[\d]/u.test(line) && !/[:：]/u.test(line) &&
    !/^(?:flavou?r|вкус|special|selected|quality|recipe|reserve|original|collection|spirit|drink|alcohol|напиток)$/iu.test(line) &&
    !/^\p{L}{1,2}$/u.test(line) &&
    !(line.match(/\p{Script=Cyrillic}/gu)?.length>1&&line.match(/\p{Script=Latin}/gu)?.length>1);
}
function descriptionLine(text){
  return Boolean(specificKind(text)||descriptor(text)||titleWord(text)||
    /^(?:vsop|xo|vs|imperial|ecological|superior|extra|special|finest|aged|reserve)\b/iu.test(text)||
    /(?:\p{L}+летн(?:ий|яя|ее)|\b(?:year|years)\b)/iu.test(text));
}
function nearLines(a,b){
  // Separate consecutive words of a large logo can be stacked. Do not join
  // distant ornaments or different-scale captions by reading-order alone.
  const gap=b.y1-a.y2;
  return gap>=-.35*Math.max(a.h,b.h) && gap<=.85*Math.max(a.h,b.h) &&
    Math.abs(a.cx-b.cx)<=.32*Math.max(a.w,b.w) &&
    (Math.min(a.h,b.h)>=.5*Math.max(a.h,b.h) ||
       (gap<=.1*Math.max(a.h,b.h)&&Math.min(a.h,b.h)>=.30*Math.max(a.h,b.h)));
}
function normalizedNumber(s){
  // Common OCR-glyph confusion *only* in an explicitly numeric unit token.
  // Keep the raw OCR text shown in the draft; no guessed unit or missing digit.
  const n=s.replace(/[OoОо]/gu,'0').replace(/[IlІі]/gu,'1').replace(',','.');
  return /^\d+(?:\.\d+)?$/u.test(n)?Number(n):NaN;
}
function sameRow(a,b){
  const gap=b.x1-a.x2, h=Math.max(a.h,b.h);
  return gap>=-.15*Math.max(a.w,b.w)&&gap<=.65*h&&
    Math.abs(a.cy-b.cy)<=.42*h&&Math.min(a.h,b.h)>=.55*h;
}
function readingOrder(a,b){return Math.abs(a.cy-b.cy)<=.4*Math.max(a.h,b.h)?a.x1-b.x1:a.y1-b.y1;}
const commonModifier = /^(?:black|white|dark|gold(?:en)?|red|silver|dry|sweet|spiced|light|ч[её]рн(?:ый|ая|ое)|бел(?:ый|ая|ое)|т[её]мн(?:ый|ая|ое)|золот(?:ой|ая|ое)|сух(?:ой|ая|ое)|сладк(?:ий|ая|ое))$/iu;
function joinedTypeName(lines,kindLine){
  if(!kindLine || !specificKind(kindLine.text)) return null;
  const before=lines.filter(x=>x.index!==kindLine.index&&x.score>=.85&&commonModifier.test(x.text)&&
    (nearLines(x,kindLine)||sameRow(x,kindLine)||
       (x.cy<kindLine.cy&&kindLine.y1-x.y2>=-.60*Math.max(x.h,kindLine.h)&&
        kindLine.y1-x.y2<=.85*Math.max(x.h,kindLine.h)&&Math.abs(x.cx-kindLine.cx)<=.22*Math.max(x.w,kindLine.w)))&&
    x.h>=.60*kindLine.h)
    .sort((a,b)=>Math.abs(a.cy-kindLine.cy)-Math.abs(b.cy-kindLine.cy));
  return before.length===1?before[0].text+' '+kindLine.text:null;
}
function titleWord(text){return /^(?:vsop|xo|vs|imperial|ecological)\b/iu.test(text.replace(/(?<=\p{L})\.(?=\p{L})/gu,''));}
function variantRank(text){
  const i=descriptors.findIndex(p=>word(text,p));
  if(i<0)return 0;
  if(/^(?:premium|reserve|original|classic|сладк(?:ая|ий|ое)|горьк(?:ая|ий|ое))$/iu.test(text))return 1;
  return i===3?2:3;
}
export function suggestLabel(result,knownBrands=[]){
  const fields=empty();
  const lines=(result?.items??[]).map(geometry).filter(Boolean);
  if(!lines.length)return fields;
  const text=lines.map(r=>r.text).join(' ');
  for(const [key,pattern] of Object.entries(prompts)){
    const match=lines.filter(x=>x.score>=.73).map(x=>x.text.match(pattern)).find(Boolean);
    if(match)fields[key]=clean(match[1])||null;
  }
  // Numbers are accepted only with visible units (never bottle size or brand
  // assumption). Reject conflicting readings rather than choose one.
  const volumes=new Map(),strengths=new Map(),ages=new Map();
  for(const line of lines.filter(x=>x.score>=.70)){
    const value=line.text;
    for(const m of value.matchAll(/(?:^|[^\p{L}\p{N}])([0-9OoОоIlІі]{1,4}(?:[.,][0-9OoОоIlІі]{1,3})?)\s*(ml|мл|cl|сл|l|л)(?=$|[^\p{L}\p{N}])/giu)){
      const n=normalizedNumber(m[1]),unit=m[2].toLocaleLowerCase('ru');
      const ml=n*(['cl','сл'].includes(unit)?10:['l','л'].includes(unit)?1000:1);
      if(Number.isFinite(ml)&&ml>0&&ml<=2000)volumes.set(ml,Number.isInteger(ml)?ml+' мл':String(ml)+' мл');
    }
    for(const m of value.matchAll(/(?:^|[^\d])([0-9]{1,2}(?:[.,][0-9]{1,2})?)\s*%/gu)){
      const n=Number(m[1].replace(',','.'));
      const marked=/(?:alc\.?|a\.?b\.?v\.?|vol\.?|alcohol|об\.?|крепость|спирт)/iu.test(value);
      if(n>0&&n<=99.99&&(marked||/^\s*(?:\d+\s+)?\d+(?:[.,]\d+)?\s*%\s*$/u.test(value)))strengths.set(n,String(n).replace('.',',')+'%');
    }
    for(const m of value.matchAll(/(?:^|[^\d])([0-9]{1,2})\s*(years?\s*(?:old)?|лет|года|год)(?=$|[^\p{L}])/giu)){
      if(Number(m[1])>0)ages.set(Number(m[1]),m[1]+' '+m[2]);
    }
    const ageWord=value.match(/(?:^|[^\p{L}])(тр[её]х|четыр[её]х|пяти|шести|семи|восьми|девяти|десяти|двенадцати)летн(?:ий|яя|ее)(?=$|[^\p{L}])/iu);
    if(ageWord){
      const key=ageWord[1].toLocaleLowerCase('ru').replaceAll('ё','е');
      const n=({'трех':3,'четырех':4,'пяти':5,'шести':6,'семи':7,'восьми':8,'девяти':9,'десяти':10,'двенадцати':12})[key];
      if(n)ages.set(n,n+(n===3||n===4?' года':' лет'));
    }
  }
  if(volumes.size===1)fields.volume=volumes.values().next().value;
  if(strengths.size===1)fields.strength=strengths.values().next().value;
  if(!fields.age&&ages.size===1)fields.age=ages.values().next().value;
  fields.kind=specificKind(fields.kind??text)??fields.kind;
  if(!fields.variant){
    const candidates=lines.filter(x=>x.score>=.77).map(x=>({line:x,value:descriptor(x.text)})).filter(x=>x.value)
      .sort((a,b)=>variantRank(b.value)-variantRank(a.value)||b.line.h-a.line.h);
    // OCR may split a printed multiword descriptor into adjacent text boxes.
    // Consider a joined descriptor only when both high-confidence regions
    // are physically adjacent and neither contains that full descriptor.
    const strong=lines.filter(x=>x.score>=.85);
    for(const a of strong)for(const b of strong){
      if(a.index===b.index||!(nearLines(a,b)||sameRow(a,b)))continue;
      const joined=descriptor(a.text+' '+b.text);
      if(joined&&joined.includes(' ')&&norm(joined)!==norm(descriptor(a.text))&&norm(joined)!==norm(descriptor(b.text)))
        candidates.push({line:{h:Math.max(a.h,b.h)},value:joined});
    }
    candidates.sort((a,b)=>variantRank(b.value)-variantRank(a.value)||b.line.h-a.line.h);
    if(candidates.length)fields.variant=candidates[0].value;
  }
  // A known brand can only be proposed when literally present in the OCR.
  if(!fields.brand){
    const matching=[...new Set(knownBrands.filter(Boolean))].filter(brand=>norm(brand).length>=3&&(' '+norm(text)+' ').includes(' '+norm(brand)+' '));
    if(matching.length===1)fields.brand=matching[0];
  }
  // No semantic guessing of an unknown logo: require a prominent, coherent
  // literal text region, distinct from generic product-kind and descriptors.
  let brandParts=[];
  if(!fields.brand){
    const logos=lines.filter(x=>x.score>=.70&&plausibleText(x.text)&&!descriptionLine(x.text)&&
      x.h>=12&&x.text.length>=3&&x.text.length<=36&&x.text.split(/\s+/u).length<=4&&
      !/[,.;!?]/u.test(x.text)&&!/^[A-ZА-ЯЁ]{3}\s*\d+$/u.test(x.text));
    const ranked=logos.map(x=>({...x,rank:x.h*Math.sqrt(Math.max(1,x.w))*x.score}))
      .sort((a,b)=>b.rank-a.rank);
    const top=ranked[0];
    const maxH=Math.max(...lines.filter(x=>x.score>=.70).map(x=>x.h),0);
    if(top&&top.h>=.44*maxH){
      brandParts=[top];
      const neighbors=logos.filter(x=>x.index!==top.index).sort((a,b)=>a.y1-b.y1);
      for(const row of neighbors){
        if(nearLines(row,brandParts[0])||sameRow(row,brandParts[0]))brandParts.unshift(row);
        else if(Math.min(row.h,brandParts.at(-1).h)>=.50*Math.max(row.h,brandParts.at(-1).h)&&(nearLines(brandParts.at(-1),row)||sameRow(brandParts.at(-1),row)))brandParts.push(row);
      }
      fields.brand=brandParts.sort(readingOrder).map(x=>x.text).join(' ');
    }
  }
  if(!fields.name){
    const used=new Set(brandParts.map(x=>x.index));
    const brand=norm(fields.brand);
    const descriptive=lines.filter(x=>x.score>=.75&&!used.has(x.index)&&plausibleText(x.text)&&
      norm(x.text)!==brand&&!(brand&&(' '+brand+' ').includes(' '+norm(x.text)+' '))&&descriptionLine(x.text));
    // Prefer actual product-kind lines over stand-alone generic flavor text.
    const kinds=descriptive.filter(x=>specificKind(x.text)).sort((a,b)=>b.h-a.h);
    const titles=descriptive.filter(x=>titleWord(x.text)).sort((a,b)=>b.h-a.h);
    const chosen=(titles[0]&&(!kinds[0]||titles[0].h>=1.2*kinds[0].h)?titles[0]:kinds[0])??
      descriptive.filter(x=>descriptor(x.text)).sort((a,b)=>b.h-a.h)[0];
    if(chosen){
      // A printed qualifier aligned immediately with the kind is the distinct
      // name; prefer the literal combination to the bare generic drink type.
      const qualified=kinds.map(k=>({line:k,text:joinedTypeName(lines,k)})).filter(x=>x.text)
        .sort((a,b)=>b.line.h-a.line.h);
      if(qualified.length===1&&(!titles[0]||qualified[0].line.h>=titles[0].h)){
        fields.name=qualified[0].text;
        if(!fields.variant)fields.variant=qualified[0].text;
      }else{
      const neighbors=descriptive.filter(x=>x.index!==chosen.index&&
        (nearLines(x,chosen)||nearLines(chosen,x)||sameRow(x,chosen)||sameRow(chosen,x)))
        .filter(x=>x.h>=.45*chosen.h&&!specificKind(x.text));
      const parts=[chosen,...neighbors].sort(readingOrder);
      fields.name=parts.map(x=>x.text).join(' ').split(/\s+[«“]/u,1)[0].trim();
      }
    }
  }
  return fields;
}
export async function photoDigest(photo) {
  if (!photo) return null;
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',await photo.arrayBuffer()));
  return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
}
function sameName(a,b) {
  const x=norm(a.name),y=norm(b.name);
  if(!x||!y||x.length<3||x!==y)return false;
  const ab=norm(a.brand),bb=norm(b.brand);
  // A similar name is a reason for review, not proof of duplicate identity.
  return !ab||!bb||ab===bb;
}
export function duplicateWarnings(drafts,existing) {
  const seen=existing.map(row=>({row,source:'в каталоге'}));
  return drafts.map(draft=>{
    const warnings=new Set();
    if(draft.photoHash&&seen.some(x=>x.row.photoHash===draft.photoHash&&x.source==='в каталоге'))warnings.add('Такая же фотография уже есть в каталоге');
    if(draft.photoHash&&seen.some(x=>x.row.photoHash===draft.photoHash&&x.source==='в этой загрузке'))warnings.add('Такая же фотография уже выбрана в этой загрузке');
    if(seen.some(x=>sameName(draft,x.row)&&x.source==='в каталоге'))warnings.add('Совпадает название с карточкой в каталоге — проверьте разновидность');
    if(seen.some(x=>sameName(draft,x.row)&&x.source==='в этой загрузке'))warnings.add('Совпадает название в этой загрузке');
    if(draft.valid!==false)seen.push({row:draft,source:'в этой загрузке'});
    return [...warnings];
  });
}
