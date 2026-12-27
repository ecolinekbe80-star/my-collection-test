/* Local single-user catalog, step 2. No network calls. */
import {validRecognition} from './recognition-data.js';
const DB_NAME = 'my-collection-catalog';
const STORE = 'bottles';
export const TEXT_FIELDS = Object.freeze(['brand','name','kind','variant','age','volume','strength']);
let opening;
function openDB() {
  if (!opening) {
    opening = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE))
          request.result.createObjectStore(STORE, {keyPath: 'id'});
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); opening = undefined; };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('Закройте другую вкладку приложения.'));
    }).catch(error => { opening = undefined; throw error; });
  }
  return opening;
}
async function transact(mode, operation) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    let request;
    tx.oncomplete = () => resolve(request?.result);
    tx.onabort = () => reject(tx.error || new Error('Операция отменена.'));
    try { request = operation(tx.objectStore(STORE)); }
    catch (error) { tx.abort(); reject(error); }
  });
}
function normalizeText(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw new Error('Некорректное текстовое поле.');
  return value.trim() || null;
}
export function normalizeRecord(input) {
  if (!input || typeof input !== 'object') throw new Error('Некорректная карточка.');
  const id = input.id ?? crypto.randomUUID();
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(id))
    throw new Error('Некорректный идентификатор карточки.');
  if (!Number.isSafeInteger(input.quantity) || input.quantity < 1)
    throw new Error('Количество должно быть целым положительным числом.');
  const output = {id, quantity: input.quantity, photo: null, photoName: null};
  for (const key of TEXT_FIELDS) output[key] = normalizeText(input[key]);
  if (input.photo !== undefined && input.photo !== null) {
    if (!(input.photo instanceof Blob) || !input.photo.size || !/^image\/[a-z\d][a-z\d.+-]*$/i.test(input.photo.type))
      throw new Error('Некорректный файл фотографии.');
    output.photo = input.photo;
    output.photoName = normalizeText(input.photoName);
  }
  // Optional derived data; older ZIPs and cards remain valid.
  const cached=validRecognition(input.recognition);
  if(output.photo&&cached)output.recognition=cached;
  return output;
}
export async function listRecords() {
  return transact('readonly', store => store.getAll());
}
export async function getRecord(id) {
  return transact('readonly', store => store.get(id));
}
export async function saveRecord(input) {
  const record = normalizeRecord(input);
  await transact('readwrite', store => store.put(record));
  return record.id;
}
export async function deleteRecord(id) {
  await transact('readwrite', store => store.delete(id));
}
// Only called after a complete backup has been validated. One transaction means
// even a storage/full-disk error cannot leave a half-restored or empty catalog.
export async function replaceRecords(input) {
  const rows = input.map(normalizeRecord);
  if (new Set(rows.map(r => r.id)).size !== rows.length)
    throw new Error('Повторяющийся идентификатор в резервной копии.');
  await transact('readwrite', store => {
    store.clear();
    for (const row of rows) store.add(row);
  });
}

// Point 4: add only new, explicitly selected cards together; no merge/overwrite.
export async function addRecords(input) {
  const rows = input.map(normalizeRecord);
  if (new Set(rows.map(r => r.id)).size !== rows.length)
    throw new Error('Повторяющийся идентификатор карточки.');
  await transact('readwrite', store => {
    for (const row of rows) store.add(row);
  });
  return rows.map(r => r.id);
}

// Cache only derived recognition, never replace current edited fields or photo.
export async function rememberRecognition(id,recognition) {
  const valid=validRecognition(recognition);if(!valid)return;
  const db=await openDB();
  await new Promise((resolve,reject)=>{
    const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE),read=store.get(id);
    tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||new Error('Кэш не сохранён.'));
    read.onsuccess=()=>{const row=read.result;if(row?.photo)store.put({...row,recognition:valid});};
  });
}
