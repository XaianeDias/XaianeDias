import type { BridgeStatus } from './transports';
import type { EndBehavior, PlayEntry } from '../shared/types';

export type PlayStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'interval' | 'held' | 'stopped' | 'ended';

export interface CurrentInfo {
  playId: string;
  entryUid: string;
  title: string;
  price: string;
  productId: string | null;
  videoId: string | null;
  videoName: string | null;
  thumbId: string | null;
  audioId: string | null;
  audioName: string | null;
  coverId: string | null;
  endBehavior: EndBehavior;
  audioManual: boolean;
}

export interface OutputPresence {
  id: string;
  kind: 'window' | 'bridge';
  isObs: boolean;
  lastSeen: number;
  needsInteraction: boolean;
}

export interface EngineState {
  ready: boolean;
  queue: PlayEntry[];
  index: number;
  status: PlayStatus;
  current: CurrentInfo | null;
  autoAdvance: boolean;
  repeat: boolean;
  shuffle: boolean;
  intervalSec: number;
  loopItem: boolean;
  withAudio: boolean;
  volume: number;
  muted: boolean;
  playlistId: string | null;
  playlistName: string | null;
  progress: { time: number; duration: number; audioTime: number; audioDuration: number; audioPlaying: boolean; playing: boolean };
  intervalEndsAt: number | null;
  outputs: OutputPresence[];
  bridge: BridgeStatus;
  lastError: { message: string; at: number } | null;
}

export type EngineCommand =
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'togglePlay' }
  | { type: 'stop' }
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'restart' }
  | { type: 'toggleLoopItem' }
  | { type: 'setVolume'; volume: number }
  | { type: 'toggleMute' }
  | { type: 'setWithAudio'; value: boolean }
  | { type: 'playIndex'; index: number }
  | { type: 'playNow'; entry: Omit<PlayEntry, 'uid'> }
  | { type: 'enqueue'; entries: Omit<PlayEntry, 'uid'>[] }
  | { type: 'removeAt'; index: number }
  | { type: 'move'; from: number; to: number }
  | { type: 'clearQueue' }
  | { type: 'loadPlaylist'; playlistId: string; autoplay: boolean }
  | { type: 'setOptions'; options: Partial<Pick<EngineState, 'autoAdvance' | 'repeat' | 'shuffle' | 'intervalSec'>> }
  | { type: 'audio'; action: 'play' | 'pause' | 'restart' }
  | { type: 'skipInterval' }
  | { type: 'reloadSettings' }
  | { type: 'reconnectBridge' }
  | { type: 'syncBridge' }
  | { type: 'dismissError' };
