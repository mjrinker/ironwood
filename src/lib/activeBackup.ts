// The workout in progress lives in localStorage (zustand persist). iOS can lose the last few
// localStorage writes when it kills a home-screen app, so every change is also copied to IndexedDB,
// which commits each write, and on launch the newer of the two copies wins.

const DB = 'ironwood-local';
const STORE = 'kv';
export const ACTIVE_KEY = 'ironwood-active';

export interface Saved {
  state: unknown;
  version?: number;
  savedAt?: number;
}

let dbp: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}

export async function idbGet(key: string): Promise<Saved | undefined> {
  const db = await open();
  return new Promise((res, rej) => {
    const r = db.transaction(STORE).objectStore(STORE).get(key);
    r.onsuccess = () => res(typeof r.result === 'string' ? (JSON.parse(r.result) as Saved) : undefined);
    r.onerror = () => rej(r.error);
  });
}

/** Stored as JSON text: the state carries the store's functions, which IndexedDB can't clone. */
export async function idbSet(key: string, json: string): Promise<void> {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, 'readwrite', { durability: 'strict' });
    t.objectStore(STORE).put(json, key);
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
  });
}

export function readLocal(key: string): Saved | null {
  try {
    const s = localStorage.getItem(key);
    return s ? (JSON.parse(s) as Saved) : null;
  } catch {
    return null;
  }
}

/** Before the app renders: if IndexedDB holds a newer copy than localStorage, put it back. True when it did. */
export async function restoreNewer(key: string): Promise<boolean> {
  try {
    const backup = await Promise.race([idbGet(key), new Promise<undefined>((r) => setTimeout(() => r(undefined), 1500))]);
    if (!backup) return false;
    const local = readLocal(key);
    if ((backup.savedAt ?? 0) <= (local?.savedAt ?? 0)) return false;
    localStorage.setItem(key, JSON.stringify(backup));
    return true;
  } catch {
    return false;
  }
}
