import {listRecords, getRecord, saveRecord, deleteRecord, addRecords, rememberRecognition, TEXT_FIELDS} from './catalog.js';
import {makeBackup, readBackup, restoreBackup} from './backup.js';
import {openOCR, readableImage, recognizeLabel, thumbnailPhoto} from './ocr.js';
import {photoDigest, duplicateWarnings} from './label.js';
import {recognizeBottle, getLastRecognition, clearLastRecognition} from './recognition.js';
import {catalogEntries} from './recognition-cache.js';
import {cacheFromRecognition} from './recognition-data.js';
import {compareCollection} from './label-match.js';

const $ = id => document.getElementById(id);
const labels = {brand:'Торговая марка',name:'Название',kind:'Вид напитка',variant:'Разновидность или вкус',age:'Выдержка',volume:'Объём',strength:'Крепость',quantity:'Количество'};
const views = ['home','catalog','detail','editor','batch','check'];
let active = 'home', origin = 'home', editing = null, currentId = null, editedPhoto = null, editedPhotoName = null;
let rows = [], listURLs = [], previewURL, detailURL, busy = false;
let checkURL,matchURLs=[],lastMatch=null,editedRecognition=null;
let drafts=[], existingForBatch=[], batchURLs=[], stopRequested=false, processingBatch=false;

function plural(n) {
  const d=n%10, h=n%100;
  return d===1 && h!==11 ? 'экземпляр' : d>=2 && d<=4 && !(h>=12&&h<=14) ? 'экземпляра' : 'экземпляров';
}
function shortName(row) {return row.name || row.brand || 'Без названия';}
function notice(message='',error=false) {
  $('status').textContent=message;
  $('status').dataset.error=String(error);
  $('status').hidden=!message;
}
function show(view) {
  active=view;
  for (const name of views) $(name+'-view').hidden=name!==view;
  $('back').hidden=view==='home';
  window.scrollTo(0,0);
}
function releaseList() {
  for (const url of listURLs) URL.revokeObjectURL(url);
  listURLs=[];
}
function renderCatalog() {
  const query=$('search').value.trim().toLocaleLowerCase('ru');
  const filter=$('filter').value;
  const filtered=rows.filter(row => {
    const text=[row.name,row.brand].filter(Boolean).join(' ').toLocaleLowerCase('ru');
    return (!query || text.includes(query)) && (!filter || (filter==='unknown' ? !row.kind : row.kind===filter.slice(5)));
  });
  releaseList(); $('catalog').replaceChildren();
  $('summary').textContent=`Карточек: ${filtered.length}. Экземпляров: ${filtered.reduce((n,r)=>n+r.quantity,0)}.`;
  $('empty').hidden=filtered.length>0;
  $('empty').textContent=rows.length===0 ? 'Коллекция пока пуста. Добавьте первую бутылочку.' : 'Ничего не найдено. Измените поиск или фильтр.';
  for (const row of filtered) {
    const card=document.createElement('button'); card.type='button'; card.className='catalog-card'; card.dataset.id=row.id;
    if (row.photo) {
      const img=document.createElement('img'); img.alt='Фото бутылочки'; img.className='thumb';img.loading='lazy';img.decoding='async';
      const url=URL.createObjectURL(row.photo);listURLs.push(url);img.src=url;card.append(img);
    } else {
      const blank=document.createElement('span'); blank.className='photo-placeholder';blank.textContent='Без фото';card.append(blank);
    }
    const box=document.createElement('span');box.className='card-text';
    const title=document.createElement('span'); title.className='card-name';title.textContent=shortName(row);box.append(title);
    const meta=document.createElement('span');meta.className='card-meta';
    meta.textContent=[row.brand&&row.name?row.brand:null,row.kind,`${row.quantity} ${plural(row.quantity)}`].filter(Boolean).join(' · ');
    box.append(meta);card.append(box);
    const arrow=document.createElement('span');arrow.className='chevron';arrow.textContent='›';arrow.setAttribute('aria-hidden','true');card.append(arrow);
    card.onclick=()=>run(async()=>{notice();await openDetail(row.id);});
    $('catalog').append(card);
  }
}
function updateKinds() {
  const filter=$('filter'), old=filter.value;
  filter.replaceChildren(new Option('Все виды',''));$('known-kinds').replaceChildren();
  const kinds=[...new Set(rows.map(r=>r.kind).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru'));
  for (const kind of kinds) {
    filter.append(new Option(kind,'kind:'+kind));
    $('known-kinds').append(new Option(kind,kind));
  }
  if(rows.some(r=>!r.kind)) filter.append(new Option('Без указанного вида','unknown'));
  filter.value=[...filter.options].some(o=>o.value===old)?old:'';
}
async function refresh() {
  rows=await listRecords();
  const total=rows.reduce((n,r)=>n+r.quantity,0);
  $('total').textContent=String(total);$('total-label').textContent=plural(total);
  const empty=rows.length===0;
  $('home-import').hidden=!empty;
  $('home-import-help').hidden=!empty;
  $('check-button').classList.toggle('primary',!empty);
  $('check-button').classList.toggle('secondary',empty);
  $('export').hidden=empty;
  updateKinds();
  if(active==='catalog')renderCatalog();
}
async function openCatalog() {
  await refresh();
  show('catalog');renderCatalog();
}
async function openDetail(id) {
  const row=await getRecord(id);
  if(!row){await openCatalog();throw new Error('Карточка не найдена.');}
  currentId=id;
  if(detailURL) URL.revokeObjectURL(detailURL);
  detailURL=row.photo?URL.createObjectURL(row.photo):null;
  $('detail-photo').hidden=!detailURL;
  if(detailURL)$('detail-photo').src=detailURL;else $('detail-photo').removeAttribute('src');
  $('detail-title').textContent=shortName(row);
  $('detail-fields').replaceChildren();
  for(const key of [...TEXT_FIELDS,'quantity']){
    const div=document.createElement('div');div.className='field-row';
    const dt=document.createElement('dt');dt.textContent=labels[key];
    const dd=document.createElement('dd');dd.textContent=row[key]??'—';dd.dataset.field=key;
    div.append(dt,dd);$('detail-fields').append(div);
  }
  show('detail');
}
function setPreview() {
  if(previewURL)URL.revokeObjectURL(previewURL);
  previewURL=editedPhoto?URL.createObjectURL(editedPhoto):null;
  $('preview').hidden=!previewURL;
  if(previewURL)$('preview').src=previewURL;else $('preview').removeAttribute('src');
  $('remove-photo').hidden=!editedPhoto;
  $('photo-filename').textContent=editedPhoto?(editedPhotoName||'Фото сохранено'):'Файл не выбран';
}
function openEditor(row=null,from='home') {
  origin=from; $('editor').reset();
  $('pick-batch').hidden=!!row;
  editing=row?.id??null;editedPhoto=row?.photo??null;editedPhotoName=row?.photoName??null;editedRecognition=row?.recognition??null;
  for(const field of TEXT_FIELDS)$(field).value=row?.[field]??'';
  $('quantity').value=String(row?.quantity??1);
  $('editor-title').textContent=editing?'Редактирование карточки':'Новая карточка';
  setPreview();show('editor');
}
async function back() {
  notice();
  if(active==='batch'){clearBatch();show('editor');return;}
  if(active==='check')clearCheck();
  if(active==='editor') {
    if(origin==='check'){show('check');}
    else if(origin==='detail'&&editing)await openDetail(editing);
    else if(origin==='catalog')await openCatalog();
    else {await refresh();show('home');}
  } else if(active==='detail')await openCatalog();
  else {await refresh();show('home');}
}
async function run(fn) {
  if(busy)return;busy=true;
  const controls=()=>document.querySelectorAll('button,input,select');
  controls().forEach(x=>x.disabled=true);
  try{await fn();}
  catch(error){console.error(error);notice(error?.message||'Операция не выполнена.',true);}
  finally{controls().forEach(x=>x.disabled=false);busy=false;if(active==='batch')updateBatchSelection();}
}

$('back').onclick=()=>run(back);
$('home-link').onclick=()=>run(async()=>{notice();if(active==='batch')clearBatch();if(active==='check')clearCheck();await refresh();show('home');});
function clearCheck(){
  clearLastRecognition();lastMatch=null;
  for(const url of matchURLs)URL.revokeObjectURL(url);matchURLs=[];
  $('match-box').hidden=true;$('match-items').replaceChildren();$('check-add').hidden=true;
  if(checkURL)URL.revokeObjectURL(checkURL);checkURL=null;
  $('check-preview').removeAttribute('src');$('check-result').hidden=true;$('check-progress').hidden=true;
  $('check-fields').replaceChildren();$('check-raw').textContent='';$('check-raw-details').hidden=true;
  $('check-quality').hidden=true;$('check-quality').textContent='';$('check-visual').textContent='';$('check-raw-details').open=false;
}
function renderMatch(match){
  lastMatch=match;
  const titles={present:'Есть в коллекции',absent:'Нет в коллекции',similar:'Есть похожие экземпляры',unknown:'Не удалось точно определить'};
  $('match-title').textContent=titles[match.status];$('match-title').dataset.status=match.status;
  $('match-reason').textContent=match.reason;$('match-items').replaceChildren();
  for(const row of match.items){
    const card=document.createElement('button');card.type='button';card.className='catalog-card';card.dataset.id=row.id;
    if(row.photo){const img=document.createElement('img');img.className='thumb';img.alt='Фото из коллекции';img.src=URL.createObjectURL(row.photo);matchURLs.push(img.src);card.append(img);}
    const box=document.createElement('span');box.className='card-text';
    const title=document.createElement('span');title.className='card-name';title.textContent=shortName(row);box.append(title);
    const meta=document.createElement('span');meta.className='card-meta';
    meta.textContent=[row.brand,row.kind,row.variant,row.age,row.volume,row.strength,row.quantity+' '+plural(row.quantity)].filter(Boolean).join(' · ');
    box.append(meta);card.append(box);card.onclick=()=>run(async()=>{clearCheck();await openDetail(row.id);});
    $('match-items').append(card);
  }
  $('check-add').hidden=match.status!=='absent';$('match-box').hidden=false;
}
async function showRecognition(photo,source){
  clearCheck();notice();$('check-progress').hidden=false;
  $('check-progress').textContent='Подготовка фотографии…';
  try{
    // On a first launch let the ordinary service worker control resource fetches.
    if(globalThis.collectionPwaReady)await globalThis.collectionPwaReady;
    const result=await recognizeBottle(photo,{source,knownBrands:rows.map(r=>r.brand),
      onProgress:text=>$('check-progress').textContent=text});
    checkURL=URL.createObjectURL(photo);$('check-preview').src=checkURL;
    for(const key of TEXT_FIELDS){
      const div=document.createElement('div');div.className='field-row';
      const dt=document.createElement('dt');dt.textContent=labels[key];
      const dd=document.createElement('dd');dd.textContent=result.fields[key]??'Не определено';dd.dataset.field=key;
      div.append(dt,dd);$('check-fields').append(div);
    }
    $('check-quality').hidden=!result.quality.needsRetry;
    if(result.quality.needsRetry){
      const hints=result.quality.issues.length?' '+result.quality.issues.join('; ')+'.':'';
      $('check-quality').textContent='Не удалось уверенно распознать фотографию.'+hints+' '+result.errors.join(' ')+' Попробуйте снять бутылочку ещё раз при хорошем освещении, чётко и крупно.';
    }
    $('check-visual').textContent=result.visual?'Внешний вид обработан.':'Внешний вид пока не обработан.';
    $('check-visual').dataset.dimensions=String(result.visual?.dimensions??0);
    $('check-raw').textContent=result.ocr?.rawText||'';
    $('check-raw-details').hidden=!result.ocr?.rawText;
    $('check-progress').textContent='Сопоставляем с текущей коллекцией…';
    const current=await listRecords();
    const entries=await catalogEntries(current,{remember:rememberRecognition,
      onProgress:text=>$('check-progress').textContent=text});
    renderMatch(await compareCollection(result,entries,{onProgress:text=>$('check-progress').textContent=text}));
    $('check-result').hidden=false;
  }catch(error){notice('Не удалось открыть фотографию. Выберите другую или повторите съёмку.',true);}
  finally{$('check-progress').hidden=true;}
}
$('check-button').onclick=()=>{notice();clearCheck();show('check');};
$('check-camera').onclick=()=>$('check-camera-input').click();
$('check-gallery').onclick=()=>$('check-gallery-input').click();
for(const source of ['camera','gallery']){
  const input=$('check-'+source+'-input');
  input.onchange=()=>{const file=input.files[0];input.value='';if(file)run(()=>showRecognition(file,source));};
}
$('check-add').onclick=()=>{
  const result=getLastRecognition();
  if(lastMatch?.status!=='absent'||!result)return;
  openEditor(null,'check');editedPhoto=result.photo;editedPhotoName=result.filename;
  editedRecognition=cacheFromRecognition(result);
  for(const field of TEXT_FIELDS)$(field).value=result.fields[field]??'';
  setPreview();
};
$('manual-search').onclick=()=>run(async()=>{notice();clearCheck();await openCatalog();$('search').focus();});
$('catalog-button').onclick=()=>run(async()=>{notice();await openCatalog();});
$('add-button').onclick=()=>{notice();openEditor(null,'home');};
$('catalog-add').onclick=()=>{notice();openEditor(null,'catalog');};
$('search').oninput=renderCatalog;$('filter').onchange=renderCatalog;
$('edit').onclick=()=>run(async()=>{
  notice();const row=await getRecord(currentId);if(!row)throw new Error('Карточка не найдена.');openEditor(row,'detail');
});
$('delete').onclick=()=>run(async()=>{
  if(!confirm('Удалить карточку и все учтённые в ней экземпляры?'))return;
  await deleteRecord(currentId);currentId=null;await openCatalog();notice('Карточка удалена.');
});
$('pick-photo').onclick=()=>$('photo').click();
$('photo').onchange=()=>run(async()=>{
  const file=$('photo').files[0];if(!file)return;
  if(!file.type.startsWith('image/'))throw new Error('Выберите файл изображения.');
  const url=URL.createObjectURL(file);
  try {
    await new Promise((resolve,reject)=>{
      const img=new Image();img.onload=resolve;img.onerror=()=>reject(new Error('Не удалось открыть выбранное фото.'));img.src=url;
    });
  } finally { URL.revokeObjectURL(url); }
  editedPhoto=file;editedPhotoName=file.name;editedRecognition=null;setPreview();
});
$('remove-photo').onclick=()=>{editedPhoto=editedPhotoName=editedRecognition=null;$('photo').value='';setPreview();};
$('cancel').onclick=()=>run(back);
$('editor').onsubmit=event=>{
  event.preventDefault();
  run(async()=>{
    const values={quantity:$('quantity').valueAsNumber,photo:editedPhoto,photoName:editedPhotoName,recognition:editedRecognition};
    if(editing)values.id=editing;
    for(const field of TEXT_FIELDS)values[field]=$(field).value;
    const id=await saveRecord(values);
    await refresh();await openDetail(id);notice('Карточка сохранена.');
  });
};
$('export').onclick=()=>run(async()=>{
  const blob=await makeBackup(),url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download='my-collection-'+new Date().toISOString().slice(0,10)+'.zip';
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);notice('Резервная копия подготовлена.');
});
async function importCollection(file) {
  const records=await readBackup(file);
  // Preserve the existing confirmation for a nonempty collection.
  if((await listRecords()).length&&!confirm(`Восстановить ${records.length} карточек? Текущий каталог будет заменён содержимым ZIP.`))return;
  await restoreBackup(records);await openCatalog();notice('Каталог восстановлен.');
}
$('home-import').onclick=()=>{
  // Chrome on Android 132+ uses ACTION_OPEN_DOCUMENT for this API, not an
  // external application chooser. The user can select the original private
  // ZIP directly from the Google Drive document provider.
  if(!/Android/i.test(navigator.userAgent)){$('import').click();return;}
  if(typeof window.showOpenFilePicker!=='function'){
    notice('Откройте приложение в актуальном Google Chrome, чтобы выбрать коллекцию прямо с Google Диска.',true);return;
  }
  run(async()=>{
    let handles;
    try{
      handles=await window.showOpenFilePicker({
        id:'my-collection-import',
        multiple:false,
        types:[{description:'Коллекция',accept:{'application/zip':['.zip'],'application/x-zip-compressed':['.zip']}}]
      });
    }catch(error){
      if(error?.name==='AbortError')return;
      notice('Не удалось открыть выбор файла. Откройте приложение в Google Chrome и повторите.',true);return;
    }
    if(!handles?.length)return;
    notice('Загружаю коллекцию…');
    try{await importCollection(await handles[0].getFile());}
    catch(error){notice(error?.message||'Не удалось прочитать коллекцию. Проверьте подключение к интернету и повторите.',true);}
  });
};
$('import-button').onclick=()=>$('import').click();
$('import').onchange=()=>run(async()=>{
  const file=$('import').files[0];$('import').value='';if(!file)return;
  await importCollection(file);
});
function clearBatch() {
  for(const url of batchURLs)URL.revokeObjectURL(url);
  batchURLs=[];drafts=[];existingForBatch=[];$('batch-list').replaceChildren();$('batch-summary').textContent='';
}
function updateBatchSelection() {
  const count=drafts.filter(d=>d.valid&&d.selected).length;
  $('batch-confirm').textContent='Подтвердить выбранные ('+count+')';
  $('batch-confirm').disabled=processingBatch||count===0;
  $('batch-summary').textContent=`Фотографий: ${drafts.length}. Выбрано для добавления: ${count}.`;
}
function refreshDraftWarnings(defaultSelection=false) {
  const warnings=duplicateWarnings(drafts,existingForBatch);
  drafts.forEach((draft,i)=>{
    draft.warnings=warnings[i];
    if(defaultSelection&&draft.valid&&draft.warnings.length)draft.selected=false;
    const warning=$('batch-warning-'+i), select=$('batch-select-'+i);
    if(warning){warning.textContent=draft.warnings.join('. ')+(draft.warnings.length?'. Добавляйте только отдельный экземпляр.':'');warning.hidden=!draft.warnings.length;}
    if(select)select.checked=draft.selected;
  });
  updateBatchSelection();
}
function draftValues(draft) {
  return [draft.brand,draft.kind,draft.variant,draft.age,draft.volume,draft.strength].filter(Boolean).join(' · ') || 'Нет дополнительных сведений';
}
function renderDrafts() {
  $('batch-list').replaceChildren();
  drafts.forEach((draft,i)=>{
    const card=document.createElement('article');card.className='batch-card';card.dataset.index=i;
    const top=document.createElement('div');top.className='batch-card-top';
    if(draft.valid){const img=document.createElement('img');img.alt='Фото бутылочки';img.loading='lazy';img.decoding='async';img.src=URL.createObjectURL(draft.thumbnail||draft.photo);batchURLs.push(img.src);top.append(img);}
    const box=document.createElement('div');box.className='batch-content';
    const name=document.createElement('strong');name.id='batch-name-'+i;name.textContent=shortName(draft);
    const filename=document.createElement('p');filename.textContent=draft.photoName;
    const result=document.createElement('p');result.className='batch-result';result.textContent=draft.status;
    const values=document.createElement('p');values.className='batch-values';values.textContent=draftValues(draft);
    box.append(name,values,filename,result);top.append(box);card.append(top);
    const warning=document.createElement('p');warning.id='batch-warning-'+i;warning.className='batch-warning';warning.hidden=true;card.append(warning);
    if(draft.valid){
      const label=document.createElement('label');label.className='batch-select';
      const check=document.createElement('input');check.type='checkbox';check.id='batch-select-'+i;check.checked=draft.selected;
      check.onchange=()=>{draft.selected=check.checked;updateBatchSelection();};label.append(check,document.createTextNode('Добавить в коллекцию'));card.append(label);
      const details=document.createElement('details');const summary=document.createElement('summary');summary.textContent='Уточнить сведения';details.append(summary);
      const fields=document.createElement('div');fields.className='fields';
      for(const field of TEXT_FIELDS){
        const label=document.createElement('label');label.textContent=labels[field];
        const input=document.createElement('input');input.value=draft[field]??'';input.dataset.field=field;
        input.oninput=()=>{draft[field]=input.value.trim()||null;name.textContent=shortName(draft);values.textContent=draftValues(draft);refreshDraftWarnings();};
        label.append(input);fields.append(label);
      }
      details.append(fields);
      if(draft.rawText){const p=document.createElement('p');p.className='muted';p.textContent='Прочитанный текст этикетки:';const pre=document.createElement('pre');pre.className='raw-label';pre.textContent=draft.rawText;details.append(p,pre);}
      card.append(details);
    }
    $('batch-list').append(card);
  });
  refreshDraftWarnings(true);
}
async function startBatch(files) {
  if(globalThis.collectionPwaReady)await globalThis.collectionPwaReady;
  clearBatch();notice();show('batch');stopRequested=false;processingBatch=true;
  $('batch-progress-box').hidden=false;$('batch-actions').hidden=true;$('batch-stop').disabled=false;
  $('batch-progress').max=files.length;$('batch-progress').value=0;
  $('batch-progress-text').textContent='Подготовка фотографий…';
  let worker=null, initializationError=null;
  try{
    const existing=await listRecords();
    existingForBatch=[];
    for(const row of existing)existingForBatch.push({...row,photoHash:await photoDigest(row.photo)});
    const knownBrands=existing.map(r=>r.brand);
    for(let i=0;i<files.length;i++){
      const photo=files[i];
      const draft={...Object.fromEntries(TEXT_FIELDS.map(k=>[k,null])),photo,photoName:photo.name,quantity:1,valid:true,selected:true,rawText:'',status:'',photoHash:null,warnings:[]};
      drafts.push(draft);
      $('batch-progress-text').textContent=`Фотография ${i+1} из ${files.length}: ${photo.name}`;
      let bitmap;
      try{
        bitmap=await readableImage(photo);
        draft.photoHash=await photoDigest(photo);
        draft.thumbnail=await thumbnailPhoto(bitmap).catch(()=>null);
      }catch(error){
        draft.valid=false;draft.selected=false;draft.status='Файл изображения не удалось открыть. Выберите JPEG/PNG или другое поддерживаемое фото.';
        $('batch-progress').value=i+1;if(bitmap)bitmap.close();continue;
      }
      try{
        if(stopRequested)draft.status='Распознавание остановлено. Фото можно сохранить, сведения уточнить позднее.';
        else{
          if(!worker&&!initializationError){
            try{
              $('batch-progress-text').textContent='Первоначальная загрузка локального распознавания…';
              worker=await openOCR();
            }catch(error){initializationError=String(error?.message||error);console.error(error);}
          }
          if(!worker)draft.status='Локальное распознавание недоступно. Фото сохранится без сведений.';
          else if(stopRequested)draft.status='Распознавание остановлено. Фото можно сохранить, сведения уточнить позднее.';
          else{
            $('batch-progress-text').textContent=`Распознавание ${i+1} из ${files.length}: ${photo.name}`;
            const result=await recognizeLabel(worker,bitmap,knownBrands,{allowRefine:!stopRequested,onRefine:()=>{$('batch-progress-text').textContent="Уточняем текст этикетки…";}});draft.rawText=result.text.trim();
            Object.assign(draft,result.fields);
            const fields=TEXT_FIELDS.filter(k=>draft[k]).length;
            draft.status=fields?`Предложено полей: ${fields}. Проверьте сведения.`:'Не удалось распознать сведения. Фото можно сохранить и уточнить позднее.';
          }
        }
      }catch(error){console.error(error);draft.status='Не удалось распознать сведения. Фото можно сохранить и уточнить позднее.';}
      finally{bitmap.close();$('batch-progress').value=i+1;}
    }
    renderDrafts();
  } finally{
    processingBatch=false;$('batch-progress-box').hidden=true;$('batch-actions').hidden=false;updateBatchSelection();
  }
}
$('pick-batch').onclick=()=>$('batch-input').click();
$('batch-input').onchange=()=>{
  const files=Array.from($('batch-input').files);$('batch-input').value='';
  if(files.length)run(()=>startBatch(files));
};
$('batch-stop').onclick=()=>{stopRequested=true;$('batch-stop').disabled=true;};
$('batch-cancel').onclick=()=>run(back);
$('batch-confirm').onclick=()=>run(async()=>{
  const selected=drafts.filter(d=>d.selected&&d.valid);
  if(!selected.length)return;
  // One transaction adds new cards only. No automatic merging or changing old cards.
  await addRecords(selected.map(d=>({...Object.fromEntries(TEXT_FIELDS.map(k=>[k,d[k]])),photo:d.photo,photoName:d.photoName,quantity:1})));
  const count=selected.length;clearBatch();$('search').value='';$('filter').value='';await openCatalog();notice('Добавлено карточек: '+count+'.');
});
run(async()=>{
  await refresh();show('home');
  try{await navigator.storage?.persist?.();}catch{}
});
