// Modelos de dados do LiveFlow. Tudo é persistido localmente no IndexedDB.

export type EndBehavior = 'next' | 'hold' | 'stop';

export interface VideoItem {
  id: string;
  name: string;
  category: string;
  productId: string | null;
  loop: boolean;
  /** O que fazer quando o conteúdo terminar (sem loop). */
  endBehavior: EndBehavior;
  volume: number; // 0..1 (áudio original do vídeo)
  mime: string;
  size: number;
  duration: number; // segundos
  width: number;
  height: number;
  blobId: string;
  thumbId: string | null;
  createdAt: number;
}

export interface AudioItem {
  id: string;
  name: string;
  productId: string | null;
  volume: number; // 0..1
  /** Inicia automaticamente quando o produto entra no ar. */
  autoplay: boolean;
  loop: boolean;
  /** Inicia e pausa sincronizado com o vídeo correspondente. */
  playWithVideo: boolean;
  mime: string;
  size: number;
  duration: number;
  blobId: string;
  createdAt: number;
}

export interface Product {
  id: string;
  name: string;
  coverBlobId: string | null;
  price: number | null;
  description: string;
  category: string;
  videoId: string | null;
  audioId: string | null;
  notes: string;
  active: boolean;
  createdAt: number;
}

/** Item de fila/playlist: um produto OU um par vídeo+áudio avulso. */
export interface PlayEntry {
  uid: string;
  productId?: string | null;
  videoId?: string | null;
  audioId?: string | null;
}

export interface Playlist {
  id: string;
  name: string;
  entries: PlayEntry[];
  shuffle: boolean;
  repeat: boolean;
  intervalSec: number;
  createdAt: number;
}

export type Fit = 'cover' | 'contain';

export interface Settings {
  bridgeUrl: string; // ex.: http://127.0.0.1:17890
  bridgeEnabled: boolean;
  width: number;
  height: number;
  fit: Fit;
  background: string;
  showOverlay: boolean; // nome + preço do produto na saída
  overlayPosition: 'top' | 'bottom';
  idleText: string;
  defaultIntervalSec: number;
  skipOnError: boolean;
  confirmDeletes: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  bridgeUrl: 'http://127.0.0.1:17890',
  bridgeEnabled: true,
  width: 1080,
  height: 1920,
  fit: 'cover',
  background: '#000000',
  showOverlay: false,
  overlayPosition: 'bottom',
  idleText: '',
  defaultIntervalSec: 0,
  skipOnError: true,
  confirmDeletes: true,
};

export interface BlobRecord {
  id: string;
  blob: Blob;
  mime: string;
  size: number;
}
