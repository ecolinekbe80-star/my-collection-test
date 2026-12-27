import {listRecords, replaceRecords, normalizeRecord, TEXT_FIELDS} from './catalog.js';
const FORMAT = 'my-collection';
// An ordinary data-file envelope prevents Android from auto-unpacking the
// private initial catalog before the existing ZIP importer can read it.
const COLLECTION_HEADER = new TextEncoder().encode('MY_COLLECTION_V1\n');
export async function makeBackup() {
  const zip = new JSZip();
  const records = [];
  for (const row of await listRecords()) {
    const {photo,photoName,...data} = row;
    let photoInfo = null;
    if (photo) {
      const path = 'photos/' + row.id;
      zip.file(path, await photo.arrayBuffer(), {compression:'STORE'});
      photoInfo = {path, type:photo.type, name:photoName, size:photo.size};
    }
    records.push({...data,photo:photoInfo});
  }
  zip.file('catalog.json', JSON.stringify({format:FORMAT, version:1, records}, null, 2));
  return zip.generateAsync({type:'blob', compression:'DEFLATE', mimeType:'application/zip'});
}
async function imageIsReadable(blob) {
  const url = URL.createObjectURL(blob);
  try {
    await new Promise((resolve,reject) => {
      const image = new Image();
      image.onload = resolve;
      image.onerror = () => reject(new Error('Не удалось открыть фотографию из резервной копии.'));
      image.src = url;
    });
  } finally { URL.revokeObjectURL(url); }
}
// Validate before asking the user to replace the current records, no writes yet.
export async function readBackup(file) {
  const bytes=new Uint8Array(await file.slice(0,COLLECTION_HEADER.length).arrayBuffer());
  const wrapped=bytes.length===COLLECTION_HEADER.length&&COLLECTION_HEADER.every((b,i)=>b===bytes[i]);
  if(/\.collection$/i.test(file.name??'')&&!wrapped)
    throw new Error('Не удалось открыть файл коллекции. Выберите полученный файл или ZIP.');
  const payload=wrapped?file.slice(COLLECTION_HEADER.length,file.size,'application/zip'):file;
  const zip = await JSZip.loadAsync(await payload.arrayBuffer(), {checkCRC32:true})
    .catch(()=>{throw new Error('Не удалось открыть файл коллекции. Выберите полученный файл или ZIP.');});
  const manifest = zip.file('catalog.json');
  if (!manifest) throw new Error('В архиве отсутствует catalog.json.');
  const data = JSON.parse(await manifest.async('string'));
  if (!data || data.format !== FORMAT || data.version !== 1 || !Array.isArray(data.records))
    throw new Error('Неизвестный формат резервной копии.');
  const result = [];
  const allowed = new Set(['catalog.json']);
  for (const row of data.records) {
    if (!row || typeof row.id !== 'string' || !Object.hasOwn(row,'photo') ||
        !TEXT_FIELDS.every(field => Object.hasOwn(row,field) && (row[field] === null || typeof row[field] === 'string')))
      throw new Error('Карточка в резервной копии повреждена.');
    let photo = null, photoName = null;
    if (row.photo !== null) {
      const meta = row.photo;
      if (!meta || meta.path !== 'photos/' + row.id || !/^image\/[a-z\d][a-z\d.+-]*$/i.test(meta.type) ||
          !Number.isSafeInteger(meta.size) || meta.size <= 0 ||
          !(meta.name === null || typeof meta.name === 'string'))
        throw new Error('Некорректное описание фотографии.');
      const entry = zip.file(meta.path);
      if (!entry || allowed.has(meta.path)) throw new Error('Фотография отсутствует или повторяется.');
      const bytes = await entry.async('uint8array');
      if (bytes.length !== meta.size) throw new Error('Размер фотографии не совпадает.');
      photo = new Blob([bytes], {type:meta.type});
      await imageIsReadable(photo);
      photoName = meta.name;
      allowed.add(meta.path);
    }
    result.push(normalizeRecord({...row, photo, photoName}));
  }
  if (new Set(result.map(r => r.id)).size !== result.length)
    throw new Error('Повторяющийся идентификатор в резервной копии.');
  if (Object.values(zip.files).some(file => !file.dir && (!allowed.has(file.name) || (file.unsafeOriginalName && file.unsafeOriginalName !== file.name))))
    throw new Error('В резервной копии есть неизвестные файлы.');
  return result;
}
export async function restoreBackup(records) {
  await replaceRecords(records);
}
