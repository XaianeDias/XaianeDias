// Motor de reprodução do LiveFlow.
// Mantém a fila, decide o que entra no ar e envia comandos às páginas de saída.
// Roda em uma única aba (líder) por vez — ver liveClient.ts.
import type { OutputCommand, OutputConfig, OutputEvent, OutputItem } from '../shared/protocol';
import type { AudioItem, PlayEntry, Playlist, Product, Settings, VideoItem } from '../shared/types';
import { formatPrice, uid } from '../shared/utils';
import type { BridgeStatus, OutputTransport } from './transports';
import type { CurrentInfo, EngineCommand, EngineState, OutputPresence } from './types';

export interface Resolver {
  product(id: string): Promise<Product | undefined>;
  video(id: string): Promise<VideoItem | undefined>;
  audio(id: string): Promise<AudioItem | undefined>;
  playlist(id: string): Promise<Playlist | undefined>;
}

export interface Persisted {
  queue: PlayEntry[];
  index: number;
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
  current?: CurrentInfo | null;
  lastItem?: OutputItem | null;
  wasActive?: boolean;
}

export interface BridgeLike extends OutputTransport {
  status: BridgeStatus;
  onStatus(cb: (s: BridgeStatus) => void): void;
  onConnect(cb: () => void): void;
  configure(url: string, enabled: boolean): void;
  reconnect(): void;
  scheduleSync(delay?: number): void;
}

export interface EngineDeps {
  resolver: Resolver;
  loadSettings(): Promise<Settings>;
  persistence?: { load(): Promise<Persisted | undefined>; save(p: Persisted): Promise<void> };
  window?: OutputTransport;
  bridge?: BridgeLike;
  now?: () => number;
}

const PRESENCE_TIMEOUT = 7000;

const emptyBridge = (): BridgeStatus => ({ enabled: false, url: '', connected: false, error: null, version: null, outputs: [], sync: null });

export function initialState(): EngineState {
  return {
    ready: false,
    queue: [],
    index: -1,
    status: 'idle',
    current: null,
    autoAdvance: true,
    repeat: false,
    shuffle: false,
    intervalSec: 0,
    loopItem: false,
    withAudio: true,
    volume: 1,
    muted: false,
    playlistId: null,
    playlistName: null,
    progress: { time: 0, duration: 0, audioTime: 0, audioDuration: 0, audioPlaying: false, playing: false },
    intervalEndsAt: null,
    outputs: [],
    bridge: emptyBridge(),
    lastError: null,
  };
}

export class Engine {
  state: EngineState = initialState();
  private listeners = new Set<(s: EngineState) => void>();
  private transports: OutputTransport[] = [];
  private presence = new Map<string, OutputPresence>();
  private settings!: Settings;
  private lastItem: OutputItem | null = null;
  private handledFinish: { playId: string; at: number } | null = null;
  private intervalTimer: ReturnType<typeof setTimeout> | null = null;
  private pruneTimer: ReturnType<typeof setInterval> | null = null;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private loadSeq = 0;
  private history: string[] = []; // uids tocados (para "anterior" no modo aleatório)
  private played = new Set<string>(); // uids já tocados no ciclo atual (aleatório)
  private failures = 0;
  private restoredAt = 0;
  private now: () => number;

  constructor(private deps: EngineDeps) {
    this.now = deps.now ?? (() => Date.now());
    if (deps.window) this.transports.push(deps.window);
    if (deps.bridge) this.transports.push(deps.bridge);
  }

  async init() {
    this.settings = await this.deps.loadSettings();
    this.state.intervalSec = this.settings.defaultIntervalSec;
    const saved = await this.deps.persistence?.load().catch(() => undefined);
    if (saved) {
      const { queue, index, current, lastItem, wasActive, ...rest } = saved;
      Object.assign(this.state, rest);
      this.state.queue = Array.isArray(queue) ? queue : [];
      this.state.index = Math.min(index ?? -1, this.state.queue.length - 1);
      // Retomada após recarregar o painel: o item atual continua no ar nas saídas;
      // assume "pausado" até que uma saída confirme que está tocando.
      if (wasActive && current && lastItem) {
        this.state.current = current;
        this.lastItem = lastItem;
        this.state.status = 'paused';
        this.restoredAt = this.now();
      }
    }
    for (const t of this.transports) t.onEvent((e) => this.onOutputEvent(e, t));
    const bridge = this.deps.bridge;
    if (bridge) {
      this.state.bridge = bridge.status;
      bridge.onStatus((s) => this.set({ bridge: s }));
      bridge.onConnect(() => this.syncTransport(bridge));
      bridge.configure(this.settings.bridgeUrl, this.settings.bridgeEnabled);
    }
    this.pruneTimer = setInterval(() => this.prunePresence(), 2000);
    this.state.ready = true;
    this.broadcast({ type: 'config', config: this.outputConfig() });
    this.broadcast(this.volumeCmd());
    this.emit();
  }

  dispose() {
    if (this.pruneTimer) clearInterval(this.pruneTimer);
    this.clearIntervalTimer();
    if (this.persistTimer) clearTimeout(this.persistTimer);
  }

  subscribe(fn: (s: EngineState) => void): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => this.listeners.delete(fn);
  }

  // ======================= Comandos =======================
  async dispatch(cmd: EngineCommand): Promise<void> {
    const s = this.state;
    switch (cmd.type) {
      case 'play':
        return this.play();
      case 'pause':
        return this.pause();
      case 'togglePlay':
        return s.status === 'playing' || s.status === 'loading' ? this.pause() : this.play();
      case 'stop':
        return this.stop();
      case 'next':
        return this.next(true);
      case 'prev':
        return this.prev();
      case 'restart':
        return this.restart();
      case 'toggleLoopItem':
        this.set({ loopItem: !s.loopItem }, true);
        return;
      case 'setVolume':
        this.set({ volume: Math.min(1, Math.max(0, cmd.volume)), muted: cmd.volume > 0 ? false : s.muted }, true);
        this.broadcast(this.volumeCmd());
        return;
      case 'toggleMute':
        this.set({ muted: !s.muted }, true);
        this.broadcast(this.volumeCmd());
        return;
      case 'setWithAudio':
        this.set({ withAudio: cmd.value }, true);
        if (s.current?.audioId) this.broadcast({ type: 'audio', action: cmd.value ? 'play' : 'pause' });
        return;
      case 'playIndex':
        if (cmd.index >= 0 && cmd.index < s.queue.length) return this.startIndex(cmd.index, true);
        return;
      case 'playNow':
        return this.playNow(cmd.entry);
      case 'enqueue': {
        const added = cmd.entries.map((e) => ({ ...e, uid: uid('q_') }));
        this.set({ queue: [...s.queue, ...added] }, true);
        return;
      }
      case 'removeAt':
        return this.removeAt(cmd.index);
      case 'move':
        return this.move(cmd.from, cmd.to);
      case 'clearQueue':
        this.played.clear();
        this.history = [];
        this.set({ queue: [], index: -1, playlistId: null, playlistName: null }, true);
        return;
      case 'loadPlaylist':
        return this.loadPlaylist(cmd.playlistId, cmd.autoplay);
      case 'setOptions':
        this.set({ ...cmd.options }, true);
        if (cmd.options.shuffle !== undefined) this.played.clear();
        return;
      case 'audio':
        this.broadcast({ type: 'audio', action: cmd.action });
        return;
      case 'skipInterval':
        if (s.status === 'interval') return this.next(false);
        return;
      case 'reloadSettings':
        return this.reloadSettings();
      case 'reconnectBridge':
        this.deps.bridge?.reconnect();
        return;
      case 'syncBridge':
        this.deps.bridge?.scheduleSync(0);
        return;
      case 'dismissError':
        this.set({ lastError: null });
        return;
    }
  }

  private async play() {
    const s = this.state;
    switch (s.status) {
      case 'playing':
      case 'loading':
        return;
      case 'paused':
        this.set({ status: 'playing' });
        this.broadcast({ type: 'play' });
        return;
      case 'interval':
      case 'held':
        return this.next(false);
      case 'stopped':
        if (s.index >= 0 && s.index < s.queue.length) return this.startIndex(s.index, true);
        if (s.current) return this.replayCurrent();
        break;
    }
    if (!s.queue.length) {
      this.error('A fila está vazia. Adicione produtos ou carregue uma playlist.');
      return;
    }
    const start = s.status === 'ended' || s.index < 0 ? this.firstIndex() : s.index;
    return this.startIndex(start, true);
  }

  private pause() {
    const s = this.state;
    if (s.status === 'playing' || s.status === 'loading') {
      this.set({ status: 'paused' });
      this.broadcast({ type: 'pause' });
    } else if (s.status === 'interval') {
      this.clearIntervalTimer();
      this.set({ status: 'held', intervalEndsAt: null });
    }
  }

  private stop() {
    this.clearIntervalTimer();
    this.loadSeq++;
    this.set({ status: 'stopped', intervalEndsAt: null, progress: { ...this.state.progress, playing: false, audioPlaying: false } });
    this.broadcast({ type: 'stop' });
  }

  private restart() {
    const s = this.state;
    if (!s.current) return this.play();
    if (s.status === 'stopped' || s.status === 'ended') return this.replayCurrent();
    this.clearIntervalTimer();
    this.handledFinish = { playId: s.current.playId, at: this.now() };
    this.set({ status: 'playing', intervalEndsAt: null });
    this.broadcast({ type: 'restart' });
  }

  private async replayCurrent() {
    const i = this.state.queue.findIndex((e) => e.uid === this.state.current?.entryUid);
    if (i >= 0) return this.startIndex(i, true);
    if (this.lastItem) {
      const item = { ...this.lastItem, playId: uid('play_') };
      this.lastItem = item;
      this.handledFinish = null;
      this.set({ status: 'playing', current: { ...this.state.current!, playId: item.playId } });
      this.broadcast({ type: 'load', item, autoplay: true });
    }
  }

  private async prev() {
    const s = this.state;
    if (s.current && s.progress.time > 3 && (s.status === 'playing' || s.status === 'paused')) return this.restart();
    if (s.shuffle && this.history.length > 1) {
      this.history.pop(); // atual
      const prevUid = this.history.pop();
      const i = s.queue.findIndex((e) => e.uid === prevUid);
      if (i >= 0) return this.startIndex(i, true);
    }
    if (!s.queue.length) return;
    let i = s.index - 1;
    if (i < 0) i = s.repeat ? s.queue.length - 1 : 0;
    return this.startIndex(i, true);
  }

  /** Avança para o próximo item da fila. `manual` = acionado pelo operador. */
  private async next(manual: boolean) {
    this.clearIntervalTimer();
    const i = this.nextIndex(manual);
    if (i === null) return this.finishQueue();
    return this.startIndex(i, true);
  }

  private nextIndex(_manual: boolean): number | null {
    const s = this.state;
    const n = s.queue.length;
    if (!n) return null;
    if (s.shuffle) {
      const curUid = s.queue[s.index]?.uid;
      let pool = s.queue.map((e, i) => ({ e, i })).filter(({ e }) => !this.played.has(e.uid) && e.uid !== curUid);
      if (!pool.length) {
        if (!s.repeat) return null;
        this.played.clear();
        pool = s.queue.map((e, i) => ({ e, i })).filter(({ e }) => e.uid !== curUid);
        if (!pool.length) return s.index >= 0 ? s.index : 0;
      }
      return pool[Math.floor(Math.random() * pool.length)].i;
    }
    const i = s.index + 1;
    if (i < n) return i;
    return s.repeat ? 0 : null;
  }

  private firstIndex(): number {
    if (this.state.shuffle && this.state.queue.length) {
      this.played.clear();
      return Math.floor(Math.random() * this.state.queue.length);
    }
    return 0;
  }

  private finishQueue() {
    this.clearIntervalTimer();
    this.played.clear();
    this.set({ status: 'ended', intervalEndsAt: null, index: -1, current: null });
    this.lastItem = null;
    this.broadcast({ type: 'stop' });
  }

  private async playNow(entry: Omit<PlayEntry, 'uid'>) {
    const s = this.state;
    const same = (e: PlayEntry) =>
      entry.productId ? e.productId === entry.productId : !e.productId && e.videoId == entry.videoId && e.audioId == entry.audioId;
    let i = s.queue.findIndex(same);
    if (i < 0) {
      const q = s.queue.slice();
      i = s.index + 1;
      q.splice(i, 0, { ...entry, uid: uid('q_') });
      this.set({ queue: q }, true);
    }
    return this.startIndex(i, true);
  }

  private removeAt(index: number) {
    const s = this.state;
    if (index < 0 || index >= s.queue.length) return;
    const q = s.queue.slice();
    const [removed] = q.splice(index, 1);
    this.played.delete(removed.uid);
    let idx = s.index;
    if (index < idx) idx--;
    else if (index === idx) idx--; // o próximo passa a ser o que ocupou esta posição
    this.set({ queue: q, index: Math.max(-1, idx) }, true);
  }

  private move(from: number, to: number) {
    const s = this.state;
    if (from === to || from < 0 || to < 0 || from >= s.queue.length || to >= s.queue.length) return;
    const curUid = s.queue[s.index]?.uid;
    const q = s.queue.slice();
    const [m] = q.splice(from, 1);
    q.splice(to, 0, m);
    const idx = curUid ? q.findIndex((e) => e.uid === curUid) : s.index;
    this.set({ queue: q, index: idx }, true);
  }

  private async loadPlaylist(id: string, autoplay: boolean) {
    const pl = await this.deps.resolver.playlist(id);
    if (!pl) return this.error('Playlist não encontrada.');
    if (!pl.entries.length) return this.error(`A playlist "${pl.name}" está vazia.`);
    this.played.clear();
    this.history = [];
    this.set(
      {
        queue: pl.entries.map((e) => ({ productId: e.productId ?? null, videoId: e.videoId ?? null, audioId: e.audioId ?? null, uid: uid('q_') })),
        index: -1,
        shuffle: pl.shuffle,
        repeat: pl.repeat,
        intervalSec: pl.intervalSec,
        autoAdvance: true,
        playlistId: pl.id,
        playlistName: pl.name,
      },
      true,
    );
    if (autoplay) return this.startIndex(this.firstIndex(), true);
    if (this.state.status === 'ended') this.set({ status: 'idle' });
  }

  private async reloadSettings() {
    this.settings = await this.deps.loadSettings();
    this.deps.bridge?.configure(this.settings.bridgeUrl, this.settings.bridgeEnabled);
    this.broadcast({ type: 'config', config: this.outputConfig() });
    this.emit();
  }

  // ======================= Reprodução =======================
  private async startIndex(i: number, autoplay: boolean) {
    const s = this.state;
    const entry = s.queue[i];
    if (!entry) return;
    this.clearIntervalTimer();
    const seq = ++this.loadSeq;
    this.set({ index: i, status: 'loading', intervalEndsAt: null }, true);
    let resolved: { item: OutputItem; info: CurrentInfo } | null = null;
    try {
      resolved = await this.resolveEntry(entry);
    } catch (e) {
      this.error(`Erro ao carregar item: ${(e as Error).message}`);
    }
    if (seq !== this.loadSeq) return; // outro comando assumiu
    if (!resolved) {
      if (!this.state.lastError) this.error('Este item não possui vídeo, áudio ou imagem para reproduzir.');
      this.set({ status: 'held', current: null });
      return this.afterFailure();
    }
    const { item, info } = resolved;
    this.lastItem = item;
    this.handledFinish = null;
    this.played.add(entry.uid);
    if (this.history[this.history.length - 1] !== entry.uid) this.history.push(entry.uid);
    if (this.history.length > 200) this.history.shift();
    this.set({
      status: autoplay ? 'playing' : 'paused',
      current: info,
      progress: { time: 0, duration: 0, audioTime: 0, audioDuration: 0, audioPlaying: false, playing: false },
    });
    this.broadcast({ type: 'load', item, autoplay });
  }

  private async resolveEntry(entry: PlayEntry): Promise<{ item: OutputItem; info: CurrentInfo } | null> {
    const r = this.deps.resolver;
    let product: Product | undefined;
    let videoId = entry.videoId ?? null;
    let audioId = entry.audioId ?? null;
    if (entry.productId) {
      product = await r.product(entry.productId);
      if (!product) throw new Error('produto removido');
      videoId = product.videoId;
      audioId = product.audioId;
    }
    const video = videoId ? await r.video(videoId) : undefined;
    const audio = audioId ? await r.audio(audioId) : undefined;
    const coverId = product?.coverBlobId ?? null;
    if (!video && !audio && !coverId) return null;
    const playId = uid('play_');
    const title = product?.name ?? video?.name ?? audio?.name ?? 'Sem título';
    const price = formatPrice(product?.price ?? null);
    const useAudio = audio && this.state.withAudio;
    const item: OutputItem = {
      playId,
      title,
      price,
      video: video ? { id: video.blobId, mime: video.mime, loop: video.loop, volume: video.volume } : null,
      audio: useAudio
        ? { id: audio.blobId, mime: audio.mime, loop: audio.loop, volume: audio.volume, syncWithVideo: audio.playWithVideo && !!video, autoplay: audio.autoplay }
        : null,
      image: !video && coverId ? { id: coverId } : null,
    };
    const info: CurrentInfo = {
      playId,
      entryUid: entry.uid,
      title,
      price,
      productId: product?.id ?? null,
      videoId: video?.id ?? null,
      videoName: video?.name ?? null,
      thumbId: video?.thumbId ?? null,
      audioId: audio?.id ?? null,
      audioName: audio?.name ?? null,
      coverId,
      endBehavior: video?.endBehavior ?? 'next',
      audioManual: !!audio && !audio.autoplay,
    };
    return { item, info };
  }

  private afterFailure() {
    this.failures++;
    if (!this.settings.skipOnError || !this.state.autoAdvance) return;
    if (this.failures >= Math.max(1, this.state.queue.length)) {
      this.error('Vários itens seguidos falharam. Reprodução automática interrompida.');
      return;
    }
    const playIdAtFail = this.state.current?.playId ?? null;
    this.clearIntervalTimer();
    this.intervalTimer = setTimeout(() => {
      this.intervalTimer = null;
      if ((this.state.current?.playId ?? null) === playIdAtFail) this.next(false);
    }, 1500);
  }

  /** Chamado quando a saída informa que o conteúdo terminou. */
  private onFinished(playId: string) {
    const s = this.state;
    if (!s.current || s.current.playId !== playId) return;
    if (s.status !== 'playing') return;
    if (this.handledFinish?.playId === playId && this.now() - this.handledFinish.at < 2000) return; // duplicata (várias saídas)
    this.handledFinish = { playId, at: this.now() };
    this.failures = 0;

    if (s.loopItem) {
      this.broadcast({ type: 'restart' });
      return;
    }
    switch (s.current.endBehavior) {
      case 'stop':
        return this.stop();
      case 'hold':
        this.set({ status: 'held' });
        return;
      default:
        if (!s.autoAdvance) {
          this.set({ status: 'held' });
          return;
        }
        this.scheduleNext();
    }
  }

  private scheduleNext() {
    const s = this.state;
    if (this.nextIndex(false) === null) return this.finishQueue();
    if (s.intervalSec > 0) {
      const endsAt = this.now() + s.intervalSec * 1000;
      this.set({ status: 'interval', intervalEndsAt: endsAt });
      this.clearIntervalTimer();
      this.intervalTimer = setTimeout(() => {
        this.intervalTimer = null;
        if (this.state.status === 'interval') this.next(false);
      }, s.intervalSec * 1000);
    } else {
      this.next(false);
    }
  }

  private clearIntervalTimer() {
    if (this.intervalTimer) clearTimeout(this.intervalTimer);
    this.intervalTimer = null;
  }

  // ======================= Saídas =======================
  private onOutputEvent(e: OutputEvent, t: OutputTransport) {
    switch (e.type) {
      case 'hello':
        this.touch(e.outputId, e.kind, e.isObs);
        this.syncTransport(t);
        return;
      case 'heartbeat':
        this.touch(e.outputId, e.kind, e.isObs);
        return;
      case 'bye':
        this.presence.delete(e.outputId);
        this.emitPresence();
        return;
      case 'needsInteraction': {
        const p = this.presence.get(e.outputId);
        if (p) p.needsInteraction = true;
        this.emitPresence();
        return;
      }
      case 'progress': {
        const p = this.presence.get(e.outputId);
        if (p?.needsInteraction && e.playing) {
          p.needsInteraction = false;
          this.emitPresence();
        }
        if (e.playId !== this.state.current?.playId) return;
        if (e.playing) this.failures = 0;
        if (e.playing && this.state.status === 'paused' && this.restoredAt && this.now() - this.restoredAt < 10000) {
          this.restoredAt = 0;
          this.set({ status: 'playing' });
        }
        this.set({
          progress: { time: e.time, duration: e.duration, audioTime: e.audioTime, audioDuration: e.audioDuration, audioPlaying: e.audioPlaying, playing: e.playing },
        });
        return;
      }
      case 'finished':
        return this.onFinished(e.playId);
      case 'error':
        this.error(e.message);
        if (e.playId && e.playId === this.state.current?.playId && this.state.status === 'playing' && this.handledFinish?.playId !== e.playId) {
          this.handledFinish = { playId: e.playId, at: this.now() };
          this.set({ status: 'held' });
          this.afterFailure();
        }
        return;
    }
  }

  /** Envia o estado completo para uma saída recém-conectada. */
  private syncTransport(t: OutputTransport) {
    const s = this.state;
    t.send({ type: 'config', config: this.outputConfig() });
    t.send(this.volumeCmd());
    if (this.lastItem && s.current && ['playing', 'paused', 'held', 'interval', 'loading'].includes(s.status)) {
      t.send({ type: 'load', item: this.lastItem, autoplay: s.status === 'playing' || s.status === 'loading', startAt: s.progress.time || 0 });
    } else {
      t.send({ type: 'stop' });
    }
  }

  private touch(id: string, kind: 'window' | 'bridge', isObs: boolean) {
    const p = this.presence.get(id);
    const isNew = !p;
    this.presence.set(id, { id, kind, isObs, lastSeen: this.now(), needsInteraction: p?.needsInteraction ?? false });
    if (isNew) this.emitPresence();
  }

  private prunePresence() {
    const now = this.now();
    let changed = false;
    for (const [id, p] of this.presence) {
      if (now - p.lastSeen > PRESENCE_TIMEOUT) {
        this.presence.delete(id);
        changed = true;
      }
    }
    if (changed) this.emitPresence();
  }

  private emitPresence() {
    this.set({ outputs: [...this.presence.values()].map((p) => ({ ...p })) });
  }

  private broadcast(cmd: OutputCommand) {
    for (const t of this.transports) t.send(cmd);
  }

  private volumeCmd(): OutputCommand {
    return { type: 'volume', master: this.state.volume, muted: this.state.muted };
  }

  private outputConfig(): OutputConfig {
    const st = this.settings;
    return {
      width: st.width,
      height: st.height,
      fit: st.fit,
      background: st.background,
      showOverlay: st.showOverlay,
      overlayPosition: st.overlayPosition,
      idleText: st.idleText,
    };
  }

  private error(message: string) {
    this.set({ lastError: { message, at: this.now() } });
  }

  // ======================= Estado =======================
  private set(patch: Partial<EngineState>, persist = false) {
    if ('current' in patch || ('status' in patch && patch.status !== this.state.status)) persist = true;
    this.state = { ...this.state, ...patch };
    this.emit();
    if (persist) this.schedulePersist();
  }

  private emit() {
    for (const l of this.listeners) l(this.state);
  }

  private schedulePersist() {
    if (!this.deps.persistence) return;
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      const s = this.state;
      const p: Persisted = {
        queue: s.queue,
        index: s.index,
        autoAdvance: s.autoAdvance,
        repeat: s.repeat,
        shuffle: s.shuffle,
        intervalSec: s.intervalSec,
        loopItem: s.loopItem,
        withAudio: s.withAudio,
        volume: s.volume,
        muted: s.muted,
        playlistId: s.playlistId,
        playlistName: s.playlistName,
        current: s.current,
        lastItem: this.lastItem,
        wasActive: ['playing', 'paused', 'held', 'loading', 'interval'].includes(s.status),
      };
      this.deps.persistence!.save(p).catch(() => {});
    }, 300);
  }
}
