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
function rawRows(query){return (query.ocr?.items??[]).filter(r=>r.score>=.75&&typeof r.text==='string').map(r=>r.text);}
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
  const nameHit=name.length>0&&name.every(w=>rawWords.includes(w));
  const variantHit=variant.length>0&&variant.every(w=>rawWords.includes(w));
  const rowFlavor=[...new Set([...name,...variant].filter(t=>flavorSet.has(t)))];
  const queryFlavor=distinct([q.name,q.variant].filter(Boolean).join(' ')).filter(t=>flavorSet.has(t)&&rawWords.includes(t));
  // Disjoint explicitly recognized flavors are evidence of different variants,
  // but a partial reading (e.g. ANEJO vs Black Añejo) is not a conflict.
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
    distinctHit,nameHit,variantHit,conflict,relevant,visual:scoreVisual(query,entry)};
}
function order(a,b){
  return Number(b.brandHit)-Number(a.brandHit)||Number(b.partialBrand)-Number(a.partialBrand)||Number(b.rawBrandApproximation)-Number(a.rawBrandApproximation)||Number(a.conflict)-Number(b.conflict)||
    Number(b.distinctHit)-Number(a.distinctHit)||Number(b.nameHit)-Number(a.nameHit)||
    (b.visual??-2)-(a.visual??-2);
}
export function compareRecognition(query,entries){
  const raw=rawRows(query),rawWords=[...new Set(raw.flatMap(tokens))],q=query.fields??{};
  const claimBrand=Boolean(q.brand&&hasLiteral(raw,q.brand));
  const evaluated=entries.map(e=>assess(query,e,raw,rawWords,claimBrand));
  const exact=evaluated.filter(x=>query.photoSha256&&x.entry.photoSha256===query.photoSha256);
  const informative=raw.length>0&&!query.quality?.needsRetry&&query.ocr&&query.visual;
  if(exact.length===1&&informative&&!exact[0].conflict&&!exact[0].uncertainKind)
    return {status:'present',items:[exact[0].entry.row],reason:'В каталоге сохранена именно эта фотография.'};
  if(exact.length)return {status:'similar',items:exact.map(x=>x.entry.row),reason:exact.length>1?'Одна и та же фотография сохранена в нескольких карточках.':'Такая фотография сохранена, но прочитанные сведения недостаточны или расходятся с карточкой.'};
  const viable=evaluated.filter(x=>!x.conflict);
  const ranked=[...evaluated].sort(order);
  const strong=viable.filter(x=>x.brandHit&&x.distinctHit&&!x.uncertainKind&&x.visual!==null&&x.visual>0);
  // A unique textual identity is not enough if another card of the same
  // brand remains unexcluded (e.g. 50/100 ml or different labels).
  const blockers=hit=>viable.some(x=>x!==hit&&(x.brandHit||x.partialBrand||
    (!x.entry.row.brand&&x.relevant)||(x.visual!==null&&x.visual>hit.visual)));
  if(informative&&strong.length===1&&!blockers(strong[0])){
    return {status:'present',items:[strong[0].entry.row],reason:'Совпали марка и различающие признаки этикетки; другие варианты исключены по прочитанным сведениям.'};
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
  const candidates=(related.length?related:viableFallback.length?viableFallback:ranked).filter(x=>x.entry.row.photo||x.relevant||x.rawBrandApproximation).slice(0,5).map(x=>x.entry.row);
  return {status:candidates.length?'similar':'unknown',items:candidates,
    reason:informative?'Недостаточно данных, чтобы надёжно отличить экземпляры. Сравните фотографии и сведения.':'По этому кадру нельзя установить точное соответствие. Попробуйте переснять бутылочку.'};
}
