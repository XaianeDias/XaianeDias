// Protocolo entre o Motor de reprodução (painel) e as Páginas de saída
// (janela da extensão e/ou Browser Source do OBS via LiveFlow Bridge).
import type { Fit } from './types';

export interface OutputConfig {
  width: number;
  height: number;
  fit: Fit;
  background: string;
  showOverlay: boolean;
  overlayPosition: 'top' | 'bottom';
  idleText: string;
}

export interface OutputItem {
  playId: string;
  title: string;
  price: string;
  video?: { id: string; mime: string; loop: boolean; volume: number } | null;
  audio?: { id: string; mime: string; loop: boolean; volume: number; syncWithVideo: boolean; autoplay: boolean } | null;
  /** Imagem de capa (usada quando não há vídeo). */
  image?: { id: string } | null;
}

export type OutputCommand =
  | { type: 'config'; config: OutputConfig }
  | { type: 'load'; item: OutputItem; autoplay: boolean; startAt?: number }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'stop' }
  | { type: 'restart' }
  | { type: 'volume'; master: number; muted: boolean }
  | { type: 'audio'; action: 'play' | 'pause' | 'restart' }
  | { type: 'ping' };

export type OutputKind = 'window' | 'bridge';

export type OutputEvent =
  | { type: 'hello'; outputId: string; kind: OutputKind; isObs: boolean; playId: string | null }
  | {
      type: 'progress';
      outputId: string;
      playId: string;
      time: number;
      duration: number;
      playing: boolean;
      audioTime: number;
      audioDuration: number;
      audioPlaying: boolean;
    }
  | { type: 'finished'; outputId: string; playId: string }
  | { type: 'error'; outputId: string; playId: string | null; message: string }
  | { type: 'heartbeat'; outputId: string; kind: OutputKind; isObs: boolean; playId: string | null }
  | { type: 'needsInteraction'; outputId: string }
  | { type: 'bye'; outputId: string };

/** Canal BroadcastChannel usado pela janela de saída interna da extensão. */
export const OUTPUT_CHANNEL = 'liveflow-output';
/** Canais do motor (líder) ↔ painéis (seguidores). */
export const CONTROL_CHANNEL = 'liveflow-control';
export const STATE_CHANNEL = 'liveflow-state';

// Mensagens do WebSocket do Bridge
export type BridgeClientMsg =
  | { t: 'hello'; role: 'controller' | 'output'; outputId?: string }
  | { t: 'cmd'; cmd: OutputCommand }
  | { t: 'evt'; evt: OutputEvent };

export interface BridgeOutputInfo {
  id: string;
  isObs: boolean;
  userAgent: string;
  connectedAt: number;
}

export type BridgeServerMsg =
  | { t: 'cmd'; cmd: OutputCommand }
  | { t: 'evt'; evt: OutputEvent }
  | { t: 'status'; outputs: BridgeOutputInfo[]; version: string };
