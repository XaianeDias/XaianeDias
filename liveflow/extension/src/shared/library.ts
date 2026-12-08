// Operações de alto nível sobre as bibliotecas (vídeos, áudios, produtos, playlists).
import * as db from './db';
import { mimeOf, normalizeImage, probeAudio, probeVideo } from './mediaProbe';
import type { AudioItem, BlobRecord, Playlist, Product, Settings, VideoItem } from './types';
import { DEFAULT_SETTINGS } from './types';
import { baseName, uid } from './utils';

// ---------------- Vídeos ----------------
export async function addVideo(file: File): Promise<VideoItem> {
  const mime = mimeOf(file, 'video');
  const probe = await probeVideo(file);
  const blobId = uid('b_');
  const blobs: BlobRecord[] = [{ id: blobId, blob: file, mime, size: file.size }];
  let thumbId: string | null = null;
  if (probe.thumb) {
    thumbId = uid('t_');
    blobs.push({ id: thumbId, blob: probe.thumb, mime: 'image/jpeg', size: probe.thumb.size });
  }
  const item: VideoItem = {
    id: uid('v_'),
    name: baseName(file.name),
    category: '',
    productId: null,
    loop: false,
    endBehavior: 'next',
    volume: 1,
    mime,
    size: file.size,
    duration: probe.duration,
    width: probe.width,
    height: probe.height,
    blobId,
    thumbId,
    createdAt: Date.now(),
  };
  await db.putWithBlobs('videos', item, blobs);
  return item;
}

export async function updateVideo(id: string, patch: Partial<VideoItem>): Promise<void> {
  const cur = await db.get('videos', id);
  if (!cur) throw new Error('Vídeo não encontrado');
  await db.put('videos', { ...cur, ...patch, id });
}

export async function deleteVideo(id: string): Promise<void> {
  const v = await db.get('videos', id);
  if (!v) return;
  for (const p of await db.getAll('products')) if (p.videoId === id) await db.put('products', { ...p, videoId: null });
  await stripFromPlaylists((e) => e.videoId === id, (e) => ({ ...e, videoId: null }));
  await db.deleteWithBlobs('videos', id, [v.blobId, v.thumbId]);
}

/** Vincula vídeo a um produto (ou desvincula com null), mantendo os dois lados coerentes. */
export async function linkVideoToProduct(videoId: string, productId: string | null): Promise<void> {
  const v = await db.get('videos', videoId);
  if (!v) return;
  if (v.productId && v.productId !== productId) {
    const old = await db.get('products', v.productId);
    if (old?.videoId === videoId) await db.put('products', { ...old, videoId: null });
  }
  await db.put('videos', { ...v, productId });
  if (productId) {
    const p = await db.get('products', productId);
    if (p) await db.put('products', { ...p, videoId });
  }
}

// ---------------- Áudios ----------------
export async function addAudio(file: File): Promise<AudioItem> {
  const mime = mimeOf(file, 'audio');
  const probe = await probeAudio(file);
  const blobId = uid('b_');
  const item: AudioItem = {
    id: uid('a_'),
    name: baseName(file.name),
    productId: null,
    volume: 1,
    autoplay: true,
    loop: false,
    playWithVideo: true,
    mime,
    size: file.size,
    duration: probe.duration,
    blobId,
    createdAt: Date.now(),
  };
  await db.putWithBlobs('audios', item, [{ id: blobId, blob: file, mime, size: file.size }]);
  return item;
}

export async function updateAudio(id: string, patch: Partial<AudioItem>): Promise<void> {
  const cur = await db.get('audios', id);
  if (!cur) throw new Error('Áudio não encontrado');
  await db.put('audios', { ...cur, ...patch, id });
}

export async function deleteAudio(id: string): Promise<void> {
  const a = await db.get('audios', id);
  if (!a) return;
  for (const p of await db.getAll('products')) if (p.audioId === id) await db.put('products', { ...p, audioId: null });
  await stripFromPlaylists((e) => e.audioId === id, (e) => ({ ...e, audioId: null }));
  await db.deleteWithBlobs('audios', id, [a.blobId]);
}

export async function linkAudioToProduct(audioId: string, productId: string | null): Promise<void> {
  const a = await db.get('audios', audioId);
  if (!a) return;
  if (a.productId && a.productId !== productId) {
    const old = await db.get('products', a.productId);
    if (old?.audioId === audioId) await db.put('products', { ...old, audioId: null });
  }
  await db.put('audios', { ...a, productId });
  if (productId) {
    const p = await db.get('products', productId);
    if (p) await db.put('products', { ...p, audioId });
  }
}

// ---------------- Produtos ----------------
export function emptyProduct(): Product {
  return {
    id: uid('p_'),
    name: '',
    coverBlobId: null,
    price: null,
    description: '',
    category: '',
    videoId: null,
    audioId: null,
    notes: '',
    active: true,
    createdAt: Date.now(),
  };
}

/** Salva o produto; `cover` = nova imagem (File), null = remover, undefined = manter. */
export async function saveProduct(p: Product, cover?: File | null): Promise<Product> {
  const prev = await db.get('products', p.id);
  let next = { ...p };
  const blobs: BlobRecord[] = [];
  let oldCover: string | null = null;
  if (cover) {
    const img = await normalizeImage(cover);
    const id = uid('i_');
    blobs.push({ id, blob: img, mime: 'image/jpeg', size: img.size });
    oldCover = prev?.coverBlobId ?? null;
    next.coverBlobId = id;
  } else if (cover === null) {
    oldCover = prev?.coverBlobId ?? null;
    next.coverBlobId = null;
  }
  await db.putWithBlobs('products', next, blobs);
  if (oldCover && oldCover !== next.coverBlobId) await db.del('blobs', oldCover);

  // Mantém as marcações de organização (vídeo/áudio → produto) coerentes.
  if (prev?.videoId && prev.videoId !== next.videoId) await setMediaProduct('videos', prev.videoId, next.id, null);
  if (next.videoId) await setMediaProduct('videos', next.videoId, null, next.id);
  if (prev?.audioId && prev.audioId !== next.audioId) await setMediaProduct('audios', prev.audioId, next.id, null);
  if (next.audioId) await setMediaProduct('audios', next.audioId, null, next.id);
  return next;
}

async function setMediaProduct(store: 'videos' | 'audios', mediaId: string, onlyIf: string | null, productId: string | null) {
  const m = await db.get(store, mediaId);
  if (!m) return;
  if (onlyIf !== null && m.productId !== onlyIf) return;
  if (m.productId === productId) return;
  await db.put(store, { ...m, productId } as never);
}

export async function deleteProduct(id: string): Promise<void> {
  const p = await db.get('products', id);
  if (!p) return;
  for (const v of await db.getAll('videos')) if (v.productId === id) await db.put('videos', { ...v, productId: null });
  for (const a of await db.getAll('audios')) if (a.productId === id) await db.put('audios', { ...a, productId: null });
  await stripFromPlaylists((e) => e.productId === id, () => null);
  await db.deleteWithBlobs('products', id, [p.coverBlobId]);
}

// ---------------- Playlists ----------------
export function emptyPlaylist(name = 'Nova playlist'): Playlist {
  return { id: uid('pl_'), name, entries: [], shuffle: false, repeat: false, intervalSec: 0, createdAt: Date.now() };
}

export async function savePlaylist(p: Playlist): Promise<void> {
  await db.put('playlists', p);
}

export async function deletePlaylist(id: string): Promise<void> {
  await db.del('playlists', id);
}

async function stripFromPlaylists(
  match: (e: Playlist['entries'][number]) => boolean,
  map: (e: Playlist['entries'][number]) => Playlist['entries'][number] | null,
) {
  for (const pl of await db.getAll('playlists')) {
    if (!pl.entries.some(match)) continue;
    const entries = pl.entries
      .map((e) => (match(e) ? map(e) : e))
      .filter((e): e is NonNullable<typeof e> => !!e && !!(e.productId || e.videoId || e.audioId));
    await db.put('playlists', { ...pl, entries });
  }
}

// ---------------- Configurações ----------------
export async function loadSettings(): Promise<Settings> {
  const s = await db.kvGet<Partial<Settings>>('settings');
  return { ...DEFAULT_SETTINGS, ...(s ?? {}) };
}

export async function saveSettings(s: Settings): Promise<void> {
  await db.kvSet('settings', s);
}
