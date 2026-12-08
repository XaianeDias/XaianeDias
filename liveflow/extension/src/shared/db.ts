// Camada de persistência em IndexedDB (sem dependências).
// Metadados e blobs ficam em stores separados para listar bibliotecas rapidamente
// sem carregar os arquivos de mídia na memória.
import type { AudioItem, BlobRecord, Playlist, Product, VideoItem } from './types';

export const DB_NAME = 'liveflow';
export const DB_VERSION = 1;

export type StoreName = 'videos' | 'audios' | 'products' | 'playlists' | 'blobs' | 'kv';

interface StoreMap {
  videos: VideoItem;
  audios: AudioItem;
  products: Product;
  playlists: Playlist;
  blobs: BlobRecord;
  kv: { key: string; value: unknown };
}

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of ['videos', 'audios', 'products', 'playlists', 'blobs'] as const) {
        if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Falha ao abrir o banco local'));
    };
  });
  return dbPromise;
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<S extends StoreName, R>(
  stores: S | S[],
  mode: IDBTransactionMode,
  fn: (t: IDBTransaction) => Promise<R> | R,
): Promise<R> {
  const db = await openDb();
  const t = db.transaction(stores, mode);
  const done = new Promise<void>((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error ?? new Error('Transação abortada (espaço insuficiente?)'));
  });
  const result = await fn(t);
  await done;
  return result;
}

export async function getAll<S extends StoreName>(store: S): Promise<StoreMap[S][]> {
  return tx(store, 'readonly', (t) => wrap(t.objectStore(store).getAll() as IDBRequest<StoreMap[S][]>));
}

export async function get<S extends StoreName>(store: S, id: string): Promise<StoreMap[S] | undefined> {
  return tx(store, 'readonly', (t) => wrap(t.objectStore(store).get(id) as IDBRequest<StoreMap[S] | undefined>));
}

export async function put<S extends StoreName>(store: S, value: StoreMap[S]): Promise<void> {
  await tx(store, 'readwrite', (t) => wrap(t.objectStore(store).put(value)));
  notifyChange(store);
}

export async function del(store: StoreName, id: string): Promise<void> {
  await tx(store, 'readwrite', (t) => wrap(t.objectStore(store).delete(id)));
  notifyChange(store);
}

export async function count(store: StoreName): Promise<number> {
  return tx(store, 'readonly', (t) => wrap(t.objectStore(store).count()));
}

/** Salva metadado + blob numa única transação (evita registros órfãos). */
export async function putWithBlobs<S extends 'videos' | 'audios' | 'products'>(
  store: S,
  value: StoreMap[S],
  blobs: BlobRecord[],
): Promise<void> {
  await tx([store, 'blobs'], 'readwrite', (t) => {
    for (const b of blobs) t.objectStore('blobs').put(b);
    t.objectStore(store).put(value);
  });
  notifyChange(store);
  if (blobs.length) notifyChange('blobs');
}

export async function deleteWithBlobs(store: StoreName, id: string, blobIds: (string | null | undefined)[]): Promise<void> {
  await tx([store, 'blobs'] as StoreName[], 'readwrite', (t) => {
    t.objectStore(store).delete(id);
    for (const b of blobIds) if (b) t.objectStore('blobs').delete(b);
  });
  notifyChange(store);
  notifyChange('blobs');
}

export async function getBlob(id: string): Promise<BlobRecord | undefined> {
  return get('blobs', id);
}

export async function listBlobIds(): Promise<string[]> {
  return tx('blobs', 'readonly', (t) => wrap(t.objectStore('blobs').getAllKeys()) as Promise<string[]>);
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  const rec = await get('kv', key);
  return rec?.value as T | undefined;
}

export async function kvSet(key: string, value: unknown): Promise<void> {
  await tx('kv', 'readwrite', (t) => wrap(t.objectStore('kv').put({ key, value })));
  notifyChange('kv');
}

// ---------- Notificação de mudanças entre páginas da extensão ----------
const CHANGE_CHANNEL = 'liveflow-db';
let changeChannel: BroadcastChannel | null = null;
const listeners = new Set<(store: StoreName) => void>();

function channel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!changeChannel) {
    changeChannel = new BroadcastChannel(CHANGE_CHANNEL);
    changeChannel.onmessage = (e) => listeners.forEach((l) => l(e.data as StoreName));
  }
  return changeChannel;
}

function notifyChange(store: StoreName) {
  listeners.forEach((l) => l(store));
  channel()?.postMessage(store);
}

export function onDbChange(fn: (store: StoreName) => void): () => void {
  channel();
  listeners.add(fn);
  return () => listeners.delete(fn);
}
