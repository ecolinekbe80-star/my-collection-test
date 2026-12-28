import {suggestLabel,explicitLabelFields} from './label.js';
/* Point 6: explainable conservative identity decision. Visual vectors rank
   candidates, never establish identity by themselves. No brand-specific rules. */
const textNorm=s=>String(s??'').normalize('NFKD').replace(/\p{M}/gu,'').toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const compact=s=>textNorm(s).replace(/ /g,'');
const aliases={
  'персик':'peach','персиковая':'peach','персиковый':'peach','яблоко':'apple','яблочная':'apple','яблочный':'apple',
  'апельсин':'orange','апельсиновая':'orange','апельсиновый':'orange','лимон':'lemon','лимонная':'lemon','лимонный':'lemon',
  'малина':'raspberry','малиновая':'raspberry','малиновый':'raspberry','слива':'plum','сливовая':'plum','сливовый':'plum',
  'вишня':'cherry','вишневая':'cherry','грейпфрут':'grapefruit','ваниль':'vanilla','мед':'honey','перец':'pepper','перцовая':'pepper',
  'черная':'black','черный':'black','черное':'black','белый':'white','белая':'white','темный':'dark','темная':'dark',
  'смородина':'currant','смородиновая':'currant','blackcurrant':'currant','зерновой':'grain','зерновая':'grain',
  'солодовая':'malt','солодовый':'malt','купажированный':'blended','десертный':'dessert','сладкая':'sweet','горькая':'bitter',
  'травяной':'herbal','брют':'brut','сухой':'dry','сухая':'dry','ромом':'rum','роме':'rum',
};
const tokens=s=>textNorm(s).split(/\s+/).filter(Boolean).map(t=>aliases[t]??t);
const kinds=new Set(['cocktail','коктейль','rum','ром','gin','джин','vodka','водка','whisky','whiskey','виски','cognac','коньяк','brandy','бренди','liqueur','ликер','wine','вино','напиток','спиртной','spirit','drink','настойка','tincture','aperitif','аперитив','бальзам','balsam','tequila','текила','виски','игристое','sparkling','beer','пиво','вермут','vermouth','whisky','infusion','основе','на','of','with','с','и','the','a','an','product','made','flavor','flavour','вкус','type','вид','special','original','reserve','quality','premium']);
const distinct=s=>[...new Set(tokens(s).filter(t=>t.length>=3&&!kinds.has(t)&&!/^\d+$/.test(t)))];
const flavorSet=new Set(['peach','apple','orange','lemon','raspberry','plum','cherry','grapefruit','vanilla','honey','pepper','currant','cranberry','strawberry','blueberry','lime','mint','ginger','citrus','black','white','dark','gold','silver','dry','sweet','bitter','spiced','brut','herbal','grain','malt','blended','dessert','anejo','organic']);
const intersection=(a,b)=>a.filter(t=>b.includes(t));
const same=(a,b)=>Boolean(a&&b&&compact(a)===compact(b));
function amount(field,v){
  if(v==null)return null;
  const text=String(v).toLocaleLowerCase('ru').replace(',','.');
  if(field==='volume'){
    const m=text.match(/(\d+(?:\.\d+)?)\s*(мл|ml|сл|cl|л|l)/iu);
    if(!m)return null;return +m[1]*(['сл','cl'].includes(m[2])?10:['л','l'].includes(m[2])?1000:1);
  }
  if(field==='strength'){const m=text.match(/(\d+(?:\.\d+)?)\s*%/);return m?+m[1]:null;}
  const m=text.match(/(\d+)\s*(лет|год(?:а)?|years?)/iu);return m?+m[1]:null;
}
function sameKind(a,b){return same(a,b);}
function rawRows(query,minimum=.75){return (query.ocr?.items??[]).filter(r=>r.score>=minimum&&typeof r.text==='string').map(r=>r.text);}
function hasLiteral(rows,value){
  const wanted=compact(value);if(wanted.length<3)return false;
  const texts=rows.map(textNorm);
  const containsWholeWords=text=>{
    const words=text.split(/\s+/).filter(Boolean);
    for(let i=0;i<words.length;i++){let joined='';
      for(let j=i;j<Math.min(words.length,i+5);j++){
        joined+=compact(words[j]);if(joined===wanted)return true;if(joined.length>wanted.length)break;
      }
    }
    return false;
  };
  return texts.some(containsWholeWords)||texts.some((t,i)=>i+1<texts.length&&containsWholeWords(t+' '+texts[i+1]));
}
// A clipped or slightly misread brand is useful ONLY to put plausible
// cards in the human-review list. It never proves exact identity.
function closeBrandToken(a,b){
  if(a.length<5||b.length<5)return false;
  if((a.includes(b)||b.includes(a))&&Math.min(a.length,b.length)>=Math.ceil(Math.max(a.length,b.length)*.6))return true;
  if(Math.min(a.length,b.length)<6||Math.abs(a.length-b.length)>1)return false;
  let previous=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){
    const next=[i];for(let j=1;j<=b.length;j++)next[j]=Math.min(next[j-1]+1,previous[j]+1,previous[j-1]+Number(a[i-1]!==b[j-1]));previous=next;
  }
  return previous[b.length]<=1;
}
function rawBrandHint(rawWords,brand){
  const known=distinct(brand);
  return known.some(w=>rawWords.some(t=>!kinds.has(t)&&closeBrandToken(t,w)));
}
const kindAliases=new Map([
  ['cocktail','cocktail'],['коктейль','cocktail'],['rum','rum'],['ром','rum'],
  ['gin','gin'],['джин','gin'],['vodka','vodka'],['водка','vodka'],
  ['whisky','whisky'],['whiskey','whisky'],['виски','whisky'],['cognac','cognac'],['коньяк','cognac'],
  ['brandy','brandy'],['бренди','brandy'],['liqueur','liqueur'],['ликер','liqueur'],
  ['tincture','tincture'],['настойка','tincture'],['aperitif','aperitif'],['аперитив','aperitif'],
  ['wine','wine'],['вино','wine'],['sparklingwine','sparkling'],['игристоевино','sparkling'],
  ['spiritdrink','spirit'],['спиртнойнапиток','spirit'],['напитокнаосновевиски','whiskyinfusion'],
  ['whiskyinfusion','whiskyinfusion'],['tequila','tequila'],['текила','tequila'],['balsam','balsam'],['бальзам','balsam'],
  ['beer','beer'],['пиво','beer'],['vermouth','vermouth'],['вермут','vermouth'],
  ['absinthe','absinthe'],['абсент','absinthe'],['mezcal','mezcal'],['мескаль','mezcal'],
  ['calvados','calvados'],['кальвадос','calvados']
]);
const kindCode=value=>kindAliases.get(compact(value))??null;
const modifierGroups=[
 new Set(['peach','apple','orange','lemon','raspberry','plum','cherry','grapefruit','vanilla','honey','pepper','currant','cranberry','strawberry','blueberry','lime','mint','ginger','citrus']),
 new Set(['black','white','dark','gold','silver']),
 new Set(['dry','sweet','bitter','brut']),
 new Set(['grain','malt'])
];
function conflictingModifiers(row,query){
 return modifierGroups.some(group=>{
   const a=row.filter(t=>group.has(t)),b=query.filter(t=>group.has(t));
   return a.length>0&&b.length>0&&!intersection(a,b).length;
 });
}
// A short final Roman/Arabic designation is a literal product marking,
// never an inferred age. Recognize ordinary I..XXX and numeric suffixes,
// not arbitrary Roman-looking words such as MIX.
const romanMarks=['','I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII','XIII','XIV','XV','XVI','XVII','XVIII','XIX','XX','XXI','XXII','XXIII','XXIV','XXV','XXVI','XXVII','XXVIII','XXIX','XXX'];
function nameMark(value){
  const match=String(value??'').normalize('NFKC').trim().match(/(?:^|\s)([IVX]{1,6}|\d{1,3})$/iu);
  if(!match)return null;
  const literal=match[1].toUpperCase();
  return /^\d+$/.test(literal)?Number(literal):romanMarks.indexOf(literal)>0?romanMarks.indexOf(literal):null;
}
function productLine(value){
  const marking=nameMark(value);
  const base=marking===null?String(value??''):String(value??'').replace(/(?:^|\s)(?:[IVX]{1,6}|\d{1,3})$/iu,'');
  return distinct(base).filter(t=>!flavorSet.has(t));
}
function explicitDifferentMark(rowName,queryName,raw){
  const mark=nameMark(rowName),line=productLine(rowName);
  if(mark===null||!line.length)return false;
  const qMark=nameMark(queryName);
  if(qMark!==null&&line.every(t=>tokens(queryName).includes(t))&&qMark!==mark&&
    raw.some(text=>nameMark(text)===qMark))return true;
  // OCR often puts the short marking on a separate line; accept only exact
  // confidently read marks. A conflicting mark prevents an exact decision.
  return raw.some((text,index)=>{
    const value=nameMark(text);if(value===null||value===mark)return false;
    const nearLine=raw.slice(Math.max(0,index-2),index+3).some(value=>line.every(t=>tokens(value).includes(t)));
    const adjacentLine=raw[index-1]&&line.every(t=>tokens(raw[index-1]).includes(t));
    const followingUnit=/^\s*(?:%|мл|ml|cl|сл|л|l|лет|год(?:а)?|years?)(?=$|[^\p{L}])/iu.test(raw[index+1]??'');
    const detachedArabic=/^\s*\d{1,3}\s*$/u.test(text)&&adjacentLine&&!followingUnit;
    return (/^\s*[IVX]{1,6}\s*$/iu.test(text)&&nearLine)||detachedArabic||line.every(t=>tokens(text).includes(t));
  });
}
// Compare literal, product-defining words in the parsed designation, not a
// closed list of flavors. Ignore brand and generic drink words. The ordinary
// printed prefix FLAVOR/FLAVOUR/ВКУС may be joined to its value by OCR.
const splitQualifier=t=>t.replace(/^(?:flavou?r|вкус)(?=.{3,})/u,'');
function designationWords(fields,brand){
  const brandWords=new Set(distinct(brand));
  return [...new Set(distinct([fields.name,fields.variant].filter(Boolean).join(' ')).map(splitQualifier).filter(t=>t&&!brandWords.has(t)))];
}
// Only a substantial *prefix* can be the incomplete reading of a word.
// This is not a fuzzy match between two different complete designations.
// A known complete modifier is a separate designation, not a truncated word.
const possibleWord=(read,full)=>read===full||(!flavorSet.has(read)&&read.length>=4&&read.length<full.length&&full.startsWith(read));
const agreesWord=(read,full)=>possibleWord(read,full)&&read.length>=.6*full.length;
function differentDesignation(query,entry,raw){
  const row=entry.row,q=query.fields??{};
  const seen=new Set(raw.flatMap(tokens).map(splitQualifier));
  const expected=designationWords(row,row.brand);
  const observed=designationWords(q,q.brand).filter(t=>seen.has(t));
  if(!observed.length)return false; // missing/incomplete text is not conflict
  // A new readable qualifier must be accounted for. A partial reading of
  // the existing name is fine; a different or additional designation is not.
  const reference=new Set(rawRows({ocr:entry.recognition?.ocr}).flatMap(tokens).map(splitQualifier));
  if(expected.length&&!observed.some(t=>expected.some(w=>possibleWord(t,w))))return true;
  return observed.some(t=>!expected.some(w=>possibleWord(t,w))&&![...reference].some(w=>possibleWord(t,w)));
}
function scoreVisual(query,entry){
  const a=query.visual?.vector,b=entry.recognition?.visual?.vector;
  if(query.visual?.model!==entry.recognition?.visual?.model||!a||!b||a.length!==1280||b.length!==1280)return null;
  let dot=0;for(let i=0;i<a.length;i++){dot+=a[i]*b[i];}return Number.isFinite(dot)?dot:null;
}
function assess(query,entry,raw,rawWords,claimBrand){
  const row=entry.row,q=query.fields??{};
  const brandHit=Boolean(row.brand&&(hasLiteral(raw,row.brand)||same(q.brand,row.brand)&&claimBrand));
  const partialBrand=Boolean(q.brand&&row.brand&&(
    compact(row.brand).includes(compact(q.brand))||compact(q.brand).includes(compact(row.brand))));
  const rawBrandApproximation=Boolean(row.brand&&rawBrandHint(rawWords,row.brand));
  const brandConflict=Boolean(claimBrand&&row.brand&&!brandHit&&!same(q.brand,row.brand)&&!partialBrand);
  const qKind=kindCode(q.kind),rKind=kindCode(row.kind);
  const broaderKind=(qKind==='whisky'&&rKind==='whiskyinfusion')||(qKind==='rum'&&rKind==='spirit');
  const differentKind=Boolean(qKind&&rKind&&qKind!==rKind&&!broaderKind);
  const numericMatches=[],numericConflicts=[];
  for(const k of ['age','volume','strength']){
    const a=amount(k,q[k]),b=amount(k,row[k]);if(a===null||b===null)continue;
    (a===b?numericMatches:numericConflicts).push(k);
  }
  const name=distinct(row.name),variant=distinct(row.variant);
  const designationConflict=differentDesignation(query,entry,raw);
  const line=productLine(row.name),markConflict=explicitDifferentMark(row.name,q.name,raw);
  const lineHit=line.length>0&&line.every(t=>rawWords.includes(t)&&tokens(q.name).includes(t))&&
    !productLine(q.name).some(t=>!line.includes(t));
  const nameHit=name.length>0&&name.every(w=>rawWords.includes(w));
  const variantHit=variant.length>0&&variant.every(w=>rawWords.includes(w));
  const rowFlavor=[...new Set([...name,...variant].filter(t=>flavorSet.has(t)))];
  const queryFlavor=distinct([q.name,q.variant].filter(Boolean).join(' ')).filter(t=>flavorSet.has(t)&&rawWords.includes(t));
  // Disjoint explicitly recognized flavors are evidence of different variants,
  // but a partial reading (e.g. ANEJO vs Black Añejo) is not a conflict.
  const lineFlavorCompatible=queryFlavor.every(t=>rowFlavor.includes(t));
  const lineNumericCompatible=['age','volume','strength'].every(k=>amount(k,q[k])===null||amount(k,row[k])!==null);
  const queryMark=nameMark(q.name);
  const lineMarkCompatible=queryMark===null||queryMark===nameMark(row.name);
  const flavorConflict=conflictingModifiers(rowFlavor,queryFlavor)||
    Boolean(rowFlavor.length&&queryFlavor.length&&!intersection(rowFlavor,queryFlavor).length);
  // A contradictory derived kind with otherwise literal name/variant evidence
  // is uncertain, not proof either of absence or identity.
  const uncertainKind=differentKind&&(nameHit||variantHit);
  const kindConflict=differentKind&&!uncertainKind;
  const conflict=brandConflict||kindConflict||flavorConflict||numericConflicts.length>0;
  const additionalVariant=variant.filter(t=>!name.includes(t));
  const distinctHit=name.length?nameHit&&(!additionalVariant.length||additionalVariant.every(t=>rawWords.includes(t))):
    variant.length?variantHit:numericMatches.includes('age');
  const relevant=brandHit||partialBrand||variantHit||nameHit;
  return {entry,brandHit,partialBrand,rawBrandApproximation,brandConflict,kindConflict,uncertainKind,flavorConflict,numericMatches,numericConflicts,
    distinctHit,nameHit,variantHit,conflict,relevant,line,lineHit,markConflict,designationConflict,lineFlavorCompatible,lineNumericCompatible,lineMarkCompatible,additionalVariant,visual:scoreVisual(query,entry)};
}
function order(a,b){
  return Number(b.brandHit)-Number(a.brandHit)||Number(b.partialBrand)-Number(a.partialBrand)||Number(b.rawBrandApproximation)-Number(a.rawBrandApproximation)||Number(a.conflict)-Number(b.conflict)||
    Number(b.distinctHit)-Number(a.distinctHit)||Number(b.nameHit)-Number(a.nameHit)||
    (b.visual??-2)-(a.visual??-2);
}
function compareCombinedRecognition(query,entries){
  const raw=rawRows(query),rawWords=[...new Set(raw.flatMap(tokens))],q=query.fields??{};
  const claimLineBrand=Boolean(q.brand&&hasLiteral(rawRows(query,.70),q.brand));
  const claimBrand=Boolean(q.brand&&hasLiteral(raw,q.brand));
  const evaluated=entries.map(e=>assess(query,e,raw,rawWords,claimBrand));
  const exact=evaluated.filter(x=>query.photoSha256&&x.entry.photoSha256===query.photoSha256);
  const informative=raw.length>0&&!query.quality?.needsRetry&&query.ocr&&query.visual;
  if(exact.length===1&&informative&&!exact[0].conflict&&!exact[0].uncertainKind&&!exact[0].markConflict&&exact[0].lineMarkCompatible)
    return {status:'present',items:[exact[0].entry.row],reason:'В каталоге сохранена именно эта фотография.'};
  if(exact.length)return {status:'similar',items:exact.map(x=>x.entry.row),reason:exact.length>1?'Одна и та же фотография сохранена в нескольких карточках.':'Такая фотография сохранена, но прочитанные сведения недостаточны или расходятся с карточкой.'};
  const viable=evaluated.filter(x=>!x.conflict);
  const ranked=[...evaluated].sort(order);
  const strong=viable.filter(x=>x.brandHit&&x.distinctHit&&!x.uncertainKind&&!x.markConflict&&!x.designationConflict&&x.lineMarkCompatible&&x.visual!==null&&x.visual>0);
  // A unique textual identity is not enough if another card of the same
  // brand remains unexcluded (e.g. 50/100 ml or different labels).
  const blockers=hit=>viable.some(x=>x!==hit&&(x.brandHit||x.partialBrand||
    (!x.entry.row.brand&&x.relevant)||(x.visual!==null&&x.visual>hit.visual)));
  if(informative&&strong.length===1&&!blockers(strong[0])){
    return {status:'present',items:[strong[0].entry.row],reason:'Совпали марка и различающие признаки этикетки; другие варианты исключены по прочитанным сведениям.'};
  }
  // A unique fully read product line can identify a card without every
  // printed characteristic. This fallback requires all independent positive
  // clues: exact brand, exact kind, literal full line, no explicit conflict,
  // a clear visual lead over compatible same-brand alternatives, and no
  // unresolved same-line or unnamed variant in the current catalog.
  // The conservative visual guard is only a consistency check, never the
  // source of identity. It is not used to establish absence.
  const lines=viable.filter(x=>same(q.brand,x.entry.row.brand)&&x.lineHit&&!x.markConflict&&!x.designationConflict&&!x.uncertainKind&&x.lineFlavorCompatible&&x.lineNumericCompatible&&x.lineMarkCompatible&&
    kindCode(q.kind)&&kindCode(q.kind)===kindCode(x.entry.row.kind)&&
    x.additionalVariant.every(t=>rawWords.includes(t))&&x.visual!==null&&x.visual>=.70);
  const lineBlocker=hit=>viable.some(x=>{
    if(x===hit)return false;
    if(x.brandHit||x.partialBrand||x.rawBrandApproximation){
      // Do not exclude a possibly identical variant on missing data, nor
      // a partially overlapping product name, merely by a visual score.
      if(!x.line.length||intersection(x.line,hit.line).length)return true;
      return x.visual===null||hit.visual-x.visual<.10;
    }
    return !x.entry.row.brand&&(x.relevant||(x.visual!==null&&x.visual>=hit.visual));
  });
  if(informative&&claimLineBrand&&lines.length===1&&!lineBlocker(lines[0])){
    return {status:'present',items:[lines[0].entry.row],reason:'Совпали марка, вид и уникальное название линейки; внешний вид подтвердил отличие от других совместимых карточек.'};
  }
  const queryDistinct=distinct([q.name,q.variant].filter(Boolean).join(' ')).some(t=>rawWords.includes(t));
  const definitiveQuery=informative&&claimBrand&&(queryDistinct||(amount('age',q.age)!==null&&q.kind));
  // Refuse to conclude absence if a current row lacks enough facts to exclude
  // it, or if OCR/visual extraction has failed. No similarity threshold is
  // treated as evidence that a bottle is present or absent.
  if(definitiveQuery&&evaluated.every(x=>x.conflict)&&!evaluated.some(x=>x.rawBrandApproximation&&!x.kindConflict&&!x.flavorConflict&&!x.numericConflicts.length)){
    return {status:'absent',items:[],reason:'Прочитаны различающие признаки, ни одна карточка каталога им не соответствует.'};
  }
  // When the label gives a brand clue, do not fill spare slots with
  // unrelated bottles merely because backgrounds look alike. If no label
  // clue can be linked to a card, retain the visual-only review fallback.
  const related=ranked.filter(x=>x.relevant||x.rawBrandApproximation);
  const viableFallback=ranked.filter(x=>!x.conflict);
  const selected=(related.length?related:viableFallback.length?viableFallback:ranked).filter(x=>x.entry.row.photo||x.relevant||x.rawBrandApproximation).slice(0,5);
  const candidates=selected.map(x=>x.entry.row);
  let reason='По этому кадру нельзя установить точное соответствие. Попробуйте переснять бутылочку.';
  if(informative){
    const top=selected[0],parts=[];
    if(top){
      if(top.markConflict||!top.lineMarkCompatible)parts.push('Прочитано отличающееся обозначение варианта.');
      if(top.numericConflicts.length||top.flavorConflict||top.kindConflict||top.uncertainKind)parts.push('Некоторые характеристики не совпадают.');
      if(!top.brandHit&&!(claimLineBrand&&same(q.brand,top.entry.row.brand)))parts.push('Марка не подтверждена полностью.');
      if(!top.distinctHit&&!top.lineHit)parts.push('Название линейки прочитано не полностью.');
      if(!top.distinctHit&&top.lineHit&&!kindCode(q.kind))parts.push('Вид напитка не определён.');
      if(top.lineHit&&top.visual!==null&&top.visual<.70)parts.push('Внешнее сходство недостаточно.');
      if(viable.some(x=>x!==top&&(x.brandHit||x.partialBrand||x.rawBrandApproximation)&&(!x.line.length||intersection(x.line,top.line).length)))parts.push('Остались неразличимые варианты.');
    }
    reason=parts.length?parts.slice(0,3).join(' ')+' Сравните фотографии.':'Недостаточно данных, чтобы надёжно отличить экземпляры. Сравните фотографии и сведения.';
  }
  return {status:candidates.length?'similar':'unknown',items:candidates,reason};
}

// Two reliable independent reads can disagree even when the merged parser
// leaves a field blank. In that case neither exact presence nor absence is
// established; retaining both raw readings avoids silently hiding a veto.
// Pure structured conflict check, shared by OCR field display and matching.
// No candidate selection, catalog search or visual score participates.
export function readingFieldConflicts(readings,knownBrands=[]){
 const [a,b]=readings??[],disputed=new Set();if(!a||!b)return disputed;
 const x=a.fields??{},y=b.fields??{};
 const compatible=(p,q)=>{
  if(same(p,q))return true;
  const u=compact(p),v=compact(q);if(!u||!v)return false;
  const [short,long]=u.length<v.length?[u,v]:[v,u];
  // An incomplete word is not a contrary reading. A complete known
  // modifier is not treated as a mere fragment of another value.
  return short.length>=3&&short.length>=.6*long.length&&long.startsWith(short)&&!flavorSet.has(short);
 };
 const ea=explicitLabelFields(a.ocr),eb=explicitLabelFields(b.ocr);
 for(const field of ['brand','name','variant']){
  if(ea[field]&&eb[field]&&!compatible(ea[field],eb[field]))disputed.add(field);
 }
 for(const field of ['age','volume','strength']){
  const p=amount(field,x[field]),q=amount(field,y[field]);if(p!==null&&q!==null&&p!==q)disputed.add(field);
 }
 const k=kindCode(x.kind),l=kindCode(y.kind);
 if(k&&l&&k!==l&&!(['whisky','whiskyinfusion'].includes(k)&&['whisky','whiskyinfusion'].includes(l))&&!(['rum','spirit'].includes(k)&&['rum','spirit'].includes(l)))disputed.add('kind');
 const aWords=designationWords(x,x.brand),bWords=designationWords(y,y.brand);
 if(conflictingModifiers(aWords,bWords)){disputed.add('name');disputed.add('variant');}
 const m=nameMark(x.name),n=nameMark(y.name);if(m!==null&&n!==null&&m!==n)disputed.add('name');
 const known=v=>v&&knownBrands.some(b=>same(v,b));
 if(known(x.brand)&&known(y.brand)&&!same(x.brand,y.brand)&&hasLiteral(rawRows(a),x.brand)&&hasLiteral(rawRows(b),y.brand))disputed.add('brand');
 return disputed;
}
function independentReadingConflict(query,entries){
 return readingFieldConflicts(query.readings,entries.map(e=>e.row.brand)).size>0;
}
function anyReadConflict(query,target,entries){
 return independentReadingConflict(query,entries)||(query.readings??[]).some(r=>hasReliableConflict(r,target,entries));
}
export function compareRecognition(query,entries){
 const result=compareCombinedRecognition(query,entries);
 if(!query.readings?.length)return result;
 const conflict=independentReadingConflict(query,entries);
 if(result.status==='present'){
  const target=entries.find(e=>e.row===result.items[0]||e.row.id===result.items[0]?.id);
  if(target&&(conflict||anyReadConflict(query,target,entries)))return {status:'similar',items:result.items,reason:'Два чтения этикетки расходятся. Сравните фотографию и сведения.'};
 }
 if(result.status==='absent'){
  const original=compareCombinedRecognition({...query,...query.readings[0],readings:undefined},entries);
  if(conflict||original.status==='present')return {status:original.items.length?'similar':'unknown',items:original.items,reason:'Два чтения этикетки расходятся. Точное отсутствие не установлено.'};
 }
 return result;
}
// Order candidate photographs using existing raw MobileNet, without the
// previous field/brand filter. The complete catalog remains the source of truth.
export function visualCandidates(query,entries){return [...entries].sort((a,b)=>(scoreVisual(query,b)??-2)-(scoreVisual(query,a)??-2));}
// Independent complementary text facts: confirmed brand plus a product
// designation (literal or a substantial unambiguous prefix), or known age
// and kind when no name/variant was catalogued. A shared mark or size alone
// is not sufficient. Every other known card of this brand must be excluded
// by read distinctions rather than by a favorable visual score.
// Lower-confidence OCR is only a supplementary, *properly truncated*
// brand clue. It is not a standalone brand recognition or a lower global
// confidence/quality setting. Other complete/possible brands stay unresolved.
function weakBrandClue(query,entries,row,words){
 const full=distinct(row.brand),readBrand=distinct(query.fields?.brand);
 if(!full.length||readBrand.some(t=>!full.some(w=>possibleWord(t,w))))return false;
 const low=distinct((query.ocr?.items??[]).filter(i=>i.score>=.60&&i.score<.75).map(i=>i.text).join(' '));
 const prefix=(t,w)=>t!==w&&agreesWord(t,w);
 if(!full.every(w=>words.includes(w)||low.some(t=>prefix(t,w)))||!full.some(w=>low.some(t=>prefix(t,w))))return false;
 const all=[...new Set([...words,...low])];
 return !entries.some(e=>e.row.brand&&!same(e.row.brand,row.brand)&&distinct(e.row.brand).length>0&&
   distinct(e.row.brand).every(w=>all.some(t=>possibleWord(t,w))));
}
function combinedLabelFacts(query,entries,target,hit,raw,words){
 const row=target.row,q=query.fields??{};
 if(!row.brand||hit.visual===null||hit.visual<=0)return false;
 const brandRaw=rawRows(query,.70),brandWords=distinct(row.brand),readBrand=distinct(q.brand);
 const fullBrand=hasLiteral(raw,row.brand)||(same(q.brand,row.brand)&&hasLiteral(brandRaw,row.brand));
 const prefixBrand=brandWords.length>0&&readBrand.length>0&&readBrand.every(t=>words.includes(t))&&
   brandWords.every(w=>readBrand.some(t=>agreesWord(t,w)))&&readBrand.every(t=>brandWords.some(w=>agreesWord(t,w)))&&
   !entries.some(e=>e.row.brand&&!same(e.row.brand,row.brand)&&distinct(e.row.brand).length>0&&
      distinct(e.row.brand).every(w=>readBrand.some(t=>possibleWord(t,w))));
 const weakBrand=!fullBrand&&!prefixBrand&&weakBrandClue(query,entries,row,words);
 if(!fullBrand&&!prefixBrand&&!weakBrand)return false;
 if(!kindCode(q.kind)||kindCode(q.kind)!==kindCode(row.kind))return false;
 const expected=designationWords(row,row.brand),read=words.map(splitQualifier);
 const found=expected.map(w=>({word:w,read:read.filter(t=>agreesWord(t,w))}));
 const allName=found.length>0&&found.every(x=>x.read.length>0);
 const knownAge=hit.numericMatches.includes('age')&&expected.length===0;
 if(!allName&&!knownAge)return false;
 if(weakBrand){
   if(hit.visual<.70||entries.some(e=>e!==target&&(scoreVisual(query,e)??-2)>hit.visual))return false; // reliable leading visual support
   // Reuse the existing parser on high-confidence observations only. A weak
   // brand fragment cannot combine with another weak name or inferred age.
   const high=suggestLabel({items:(query.ocr?.items??[]).filter(i=>i.score>=.75)});
   if(kindCode(high.kind)!==kindCode(row.kind))return false;
   const nameIsLiteral=allName&&found.every(x=>x.read.includes(x.word));
   const ageIsLiteral=knownAge&&amount('age',high.age)===amount('age',row.age);
   if(!nameIsLiteral&&!ageIsLiteral)return false;
 }
 // A final literal marking is not a textual prefix: XI and XII are
 // distinct variants even if their typography and packaging are alike.
 const mark=nameMark(row.name);if(mark!==null&&nameMark(q.name)!==mark)return false;
 for(const e of entries){
   if(e===target||!same(row.brand,e.row.brand))continue;
   const other=assess(query,e,raw,words,Boolean(q.brand&&hasLiteral(raw,q.brand)));
   if(other.conflict||other.markConflict||other.designationConflict)continue;
   const otherWords=designationWords(e.row,e.row.brand);
   // A prefix that could also be another known label does not distinguish it.
   if(allName&&otherWords.length&&found.some(x=>x.read.some(t=>!otherWords.some(w=>possibleWord(t,w)))))continue;
   return false;
 }
 return true;
}
function independentTextLines(query,unique){
 const rows=(query.ocr?.items??[]).filter(i=>i.score>=.75&&distinct(i.text).some(w=>unique.includes(w)));
 if(!query.readings?.length)return rows.length;
 const kept=[];
 function area(p){if(!Array.isArray(p)||p.length<4||!p.flat().every(Number.isFinite))return null;const xs=p.map(x=>x[0]),ys=p.map(x=>x[1]);return [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];}
 for(const row of rows){
  const a=area(row.poly);if(kept.some(k=>{
   if(textNorm(k.text)===textNorm(row.text))return true;
   const b=area(k.poly);if(!a||!b)return true; // unknown geometry cannot prove another line
   const size=r=>Math.max(0,r[2]-r[0])*Math.max(0,r[3]-r[1]),m=Math.min(size(a),size(b));
   return m>0&&Math.max(0,Math.min(a[2],b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1]))>=.5*m;
  }))continue;
  kept.push(row);
 }
 return kept.length;
}
// A direct visual match can corroborate raw label text even if the field
// parser misread a decorative heading as the brand. Literal distinctiveness
// is checked against every current reference, not only the visual shortlist.
export function directLabelEvidence(query,entries,target){
 if(query.quality?.needsRetry||!target?.recognition?.ocr||entries.some(e=>e.row.photo&&!e.recognition?.ocr)||anyReadConflict(query,target,entries))return false;
 const raw=rawRows(query),words=[...new Set(raw.flatMap(tokens))],q=query.fields??{},claim=Boolean(q.brand&&hasLiteral(raw,q.brand));
 const hit=assess(query,target,raw,words,claim),row=target.row;
 const knownOtherBrand=hit.brandConflict&&entries.some(e=>e!==target&&same(q.brand,e.row.brand)&&hasLiteral(raw,e.row.brand));
 if(knownOtherBrand||hit.designationConflict||hit.kindConflict||hit.uncertainKind||hit.flavorConflict||hit.numericConflicts.length||hit.markConflict||!hit.lineMarkCompatible)return false;
 if(combinedLabelFacts(query,entries,target,hit,raw,words))return true;
 const textByEntry=entries.map(e=>({entry:e,words:distinct(rawRows({ocr:e.recognition?.ocr}).join(' '))}));
 const reference=textByEntry.find(e=>e.entry===target)?.words??[];
 const brandWords=new Set(distinct(row.brand));
 const unique=reference.filter(w=>words.includes(w)&&!brandWords.has(w)&&!/[0-9]/u.test(w)&&! /^(?:vol|alc|ml|cl|мл|сл)$/u.test(w)&&!textByEntry.some(e=>e.entry!==target&&e.words.includes(w)));
 if(!unique.length)return false;
 // A single coinciding generic slogan is insufficient. Prefer literal
 // distinguishing fields, or unique words from separate actual OCR lines.
 const labelFields=designationWords(row,row.brand);
 const literal=unique.some(w=>labelFields.includes(splitQualifier(w)));
 const multiLine=independentTextLines(query,unique)>=2&&rawRows({ocr:target.recognition.ocr}).filter(line=>distinct(line).some(w=>unique.includes(w))).length>=2;
 if(!literal&&!multiLine)return false;
 // Do not collapse known same-line variants merely because most graphics
 // match. Explicitly distinguish differing size, strength, age, or marking.
 for(const e of entries){if(e===target||!same(row.brand,e.row.brand))continue;
  const other=e.row,otherLine=productLine(other.name),line=productLine(row.name);
  const sameLine=same(row.name,other.name)||(line.length>0&&otherLine.length>0&&line.every(w=>otherLine.includes(w))&&otherLine.every(w=>line.includes(w)));
  if(!sameLine)continue;
  if(row.variant&&other.variant&&!same(row.variant,other.variant)){
   const variant=distinct(row.variant);const otherVariant=distinct(other.variant);const distinguishing=variant.filter(w=>!otherVariant.includes(w));
   if(!distinguishing.length||!distinguishing.every(w=>words.some(t=>t===w||t.includes(w))&&tokens(q.variant).includes(w)))return false;
   continue; // a different explicitly identified flavor distinguishes this card
  }
  if (['age','volume','strength'].some(k=>{const a=amount(k,row[k]),b=amount(k,other[k]);return a!==null&&b!==null&&a!==b&&amount(k,q[k])!==a;}))return false;
  const a=nameMark(row.name),b=nameMark(other.name);if(a!==null&&b!==null&&a!==b&&nameMark(q.name)!==a)return false;
  if(same(row.name,other.name)&&(!row.variant&&!other.variant||same(row.variant,other.variant))&&['age','volume','strength'].every(k=>amount(k,row[k])===amount(k,other[k])))return false;
 }
 return true;
}

// A joint visual/label decision reuses the already strong geometric match;
// these text checks supplement it, never independently assert identity.
// Keep readable conflicts from *either* original or regional OCR as vetoes.
function hasReliableConflict(query,target,entries){
 const raw=rawRows(query),words=[...new Set(raw.flatMap(tokens))],q=query.fields??{};
 const hit=assess(query,target,raw,words,Boolean(q.brand&&hasLiteral(raw,q.brand)));
 const other=hit.brandConflict&&entries.some(e=>e!==target&&same(q.brand,e.row.brand)&&hasLiteral(raw,e.row.brand));
 return other||hit.designationConflict||hit.kindConflict||hit.uncertainKind||hit.flavorConflict||hit.numericConflicts.length||hit.markConflict||!hit.lineMarkCompatible;
}
export function geometryLabelEvidence(query,entries,target,{distinctDesigns=false,regional=null}={}){
 if(query.quality?.needsRetry||!target?.recognition?.ocr||entries.some(e=>e.row.photo&&!e.recognition?.ocr)||hasReliableConflict(query,target,entries)||anyReadConflict(query,target,entries))return false;
 if(regional&&hasReliableConflict(regional,target,entries))return false;
 const row=target.row,q=regional?.fields??query.fields??{},raw=rawRows(query).concat(regional?rawRows(regional):[]),
  hit=assess(query,target,raw,[...new Set(raw.flatMap(tokens))],false);
 if(!row.brand||!hasLiteral(raw,row.brand)||!kindCode(q.kind)||kindCode(q.kind)!==kindCode(row.kind)||
    hit.visual===null||hit.visual<.70||entries.some(e=>e!==target&&(scoreVisual(query,e)??-2)>=hit.visual))return false;
 const others=relatedBrandCards(target,entries);
 const identical=e=>['brand','name','kind','variant','age','volume','strength'].every(k=>compact(e.row[k])===compact(row[k]));
 // Two cards with the same known attributes may have different bottle
 // designs. Only a clear geometric distinction of the reference images can
 // settle that case. No selection purely from a repeated brand or kind.
 if(distinctDesigns&&others.length&&others.every(identical)&&!nameMark(row.name)&&
    designationWords(row,row.brand).every(w=>raw.flatMap(tokens).includes(w))&&
    raw.some(line=>kindCode(line)===kindCode(row.kind)))return true;
 // A literal multiword phrase from the reference label, corroborated by
 // the full brand/kind and strong image geometry. Do not equate a single
 // generic slogan, or a common phrase, with identity.
 const phrases=raw.map(textNorm).filter(x=>x.split(' ').length>=3&&x.replace(/ /g,'').length>=12&&distinct(x).length&&
   !hasLiteral([x],row.brand)&&rawRows({ocr:target.recognition.ocr}).map(textNorm).includes(x)&&
   !entries.some(e=>e!==target&&rawRows({ocr:e.recognition?.ocr}).map(textNorm).includes(x)));
 if(!phrases.length||others.length&&(!distinctDesigns||others.some(e=>!e.row.name)))return false;
 // A slogan does not substitute for a known distinguishing flavor/name.
 if(designationWords(row,row.brand).some(w=>!raw.flatMap(tokens).includes(w)))return false;
 const mark=nameMark(row.name);if(mark!==null&&nameMark(q.name)!==mark)return false;
 for(const e of others){
  const other=e.row;
  // Readable contradictory age, volume, strength, marks and variants are
  // never masked by graphics; actual different known sizes remain unresolved.
  if(['age','volume','strength'].some(k=>{const a=amount(k,row[k]),b=amount(k,other[k]);return a!==null&&b!==null&&a!==b&&amount(k,q[k])!==a;}))return false;
  const a=nameMark(row.name),b=nameMark(other.name);if(a!==null&&b!==null&&a!==b&&nameMark(q.name)!==a)return false;
  if(row.variant&&other.variant&&!same(row.variant,other.variant)&&!distinct(row.variant).every(w=>raw.flatMap(tokens).includes(w)))return false;
  // Textually unresolved line or flavor remains conservative unless the
  // known distinct reference designs and literal target designation agree.
  const aWords=designationWords(row,row.brand),bWords=designationWords(other,other.brand);
  if(aWords.length&&bWords.length&&aWords.some(w=>bWords.includes(w))&&
    !aWords.filter(w=>!bWords.includes(w)).some(w=>raw.flatMap(tokens).includes(w)))return false;
  if(aWords.length&&bWords.length&&!aWords.some(w=>raw.flatMap(tokens).includes(w)))return false;
 }
 return true;
}
export function relatedBrandCards(target,entries){return entries.filter(e=>e!==target&&same(target.row.brand,e.row.brand));}
