import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Engine } from './engine';
import type { OutputTransport } from './transports';
import type { OutputCommand, OutputEvent } from '../shared/protocol';
import type { AudioItem, Playlist, Product, VideoItem } from '../shared/types';
import { DEFAULT_SETTINGS } from '../shared/types';

class FakeOutput implements OutputTransport {
  name = 'window';
  sent: OutputCommand[] = [];
  private cb: ((e: OutputEvent) => void) | null = null;
  send(cmd: OutputCommand) {
    this.sent.push(cmd);
  }
  onEvent(cb: (e: OutputEvent) => void) {
    this.cb = cb;
  }
  close() {}
  emit(e: OutputEvent) {
    this.cb?.(e);
  }
  lastLoad() {
    return [...this.sent].reverse().find((c) => c.type === 'load') as Extract<OutputCommand, { type: 'load' }> | undefined;
  }
  types() {
    return this.sent.map((c) => c.type);
  }
}

const video = (id: string, extra: Partial<VideoItem> = {}): VideoItem => ({
  id, name: id, category: '', productId: null, loop: false, endBehavior: 'next', volume: 1, mime: 'video/mp4', size: 1, duration: 10, width: 1080, height: 1920, blobId: 'b_' + id, thumbId: null, createdAt: 0, ...extra,
});
const audio = (id: string, extra: Partial<AudioItem> = {}): AudioItem => ({
  id, name: id, productId: null, volume: 0.8, autoplay: true, loop: false, playWithVideo: true, mime: 'audio/mpeg', size: 1, duration: 10, blobId: 'b_' + id, createdAt: 0, ...extra,
});
const product = (id: string, videoId: string | null, audioId: string | null): Product => ({
  id, name: 'Produto ' + id, coverBlobId: null, price: 99.9, description: '', category: '', videoId, audioId, notes: '', active: true, createdAt: 0,
});

function setup(settings = {}) {
  const videos = new Map([['v1', video('v1')], ['v2', video('v2')], ['v3', video('v3', { endBehavior: 'hold' })]]);
  const audios = new Map([['a1', audio('a1')], ['a2', audio('a2', { autoplay: false })]]);
  const products = new Map([['p1', product('p1', 'v1', 'a1')], ['p2', product('p2', 'v2', null)], ['p3', product('p3', 'v3', null)]]);
  const playlists = new Map<string, Playlist>([
    ['pl', { id: 'pl', name: 'LIVE DE MODA', entries: [{ uid: 'e1', productId: 'p1' }, { uid: 'e2', productId: 'p2' }], shuffle: false, repeat: true, intervalSec: 5, createdAt: 0 }],
  ]);
  const out = new FakeOutput();
  const engine = new Engine({
    resolver: {
      product: async (id) => products.get(id),
      video: async (id) => videos.get(id),
      audio: async (id) => audios.get(id),
      playlist: async (id) => playlists.get(id),
    },
    loadSettings: async () => ({ ...DEFAULT_SETTINGS, ...settings }),
    window: out,
  });
  return { engine, out, products };
}

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe('Engine', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('toca produto com vídeo + áudio sincronizados', async () => {
    const { engine, out } = setup();
    await engine.init();
    await engine.dispatch({ type: 'playNow', entry: { productId: 'p1' } });
    const load = out.lastLoad()!;
    expect(load.autoplay).toBe(true);
    expect(load.item.video?.id).toBe('b_v1');
    expect(load.item.audio).toMatchObject({ id: 'b_a1', syncWithVideo: true, autoplay: true, volume: 0.8 });
    expect(load.item.price).toContain('99,90');
    expect(engine.state.status).toBe('playing');
    expect(engine.state.current?.title).toBe('Produto p1');
  });

  it('desativar "Vídeo + Áudio" remove o áudio dos próximos itens', async () => {
    const { engine, out } = setup();
    await engine.init();
    await engine.dispatch({ type: 'setWithAudio', value: false });
    await engine.dispatch({ type: 'playNow', entry: { productId: 'p1' } });
    expect(out.lastLoad()!.item.audio).toBeNull();
  });

  it('avança a fila automaticamente quando o item termina', async () => {
    const { engine, out } = setup();
    await engine.init();
    await engine.dispatch({ type: 'enqueue', entries: [{ productId: 'p1' }, { productId: 'p2' }] });
    await engine.dispatch({ type: 'play' });
    const first = out.lastLoad()!.item.playId;
    out.emit({ type: 'finished', outputId: 'o', playId: first });
    await flush();
    expect(engine.state.index).toBe(1);
    expect(out.lastLoad()!.item.video?.id).toBe('b_v2');
    // fim da fila sem repetir
    out.emit({ type: 'finished', outputId: 'o', playId: out.lastLoad()!.item.playId });
    await flush();
    expect(engine.state.status).toBe('ended');
    expect(out.types().at(-1)).toBe('stop');
  });

  it('ignora "finished" duplicado de várias saídas', async () => {
    const { engine, out } = setup();
    await engine.init();
    await engine.dispatch({ type: 'enqueue', entries: [{ productId: 'p1' }, { productId: 'p2' }, { productId: 'p1' }] });
    await engine.dispatch({ type: 'play' });
    const pid = out.lastLoad()!.item.playId;
    out.emit({ type: 'finished', outputId: 'obs', playId: pid });
    out.emit({ type: 'finished', outputId: 'win', playId: pid });
    await flush();
    expect(engine.state.index).toBe(1);
  });

  it('respeita intervalo entre conteúdos, pausa e retomada', async () => {
    const { engine, out } = setup();
    await engine.init();
    await engine.dispatch({ type: 'loadPlaylist', playlistId: 'pl', autoplay: true });
    expect(engine.state.playlistName).toBe('LIVE DE MODA');
    out.emit({ type: 'finished', outputId: 'o', playId: out.lastLoad()!.item.playId });
    expect(engine.state.status).toBe('interval');
    await engine.dispatch({ type: 'pause' });
    expect(engine.state.status).toBe('held');
    vi.advanceTimersByTime(10000);
    await flush();
    expect(engine.state.index).toBe(0); // não avançou enquanto pausado
    await engine.dispatch({ type: 'play' }); // retomar → próximo
    expect(engine.state.index).toBe(1);
    // repetir playlist: volta ao início após o intervalo
    out.emit({ type: 'finished', outputId: 'o', playId: out.lastLoad()!.item.playId });
    vi.advanceTimersByTime(5000);
    await flush();
    expect(engine.state.index).toBe(0);
    expect(engine.state.status).toBe('playing');
  });

  it('loop do item reinicia em vez de avançar', async () => {
    const { engine, out } = setup();
    await engine.init();
    await engine.dispatch({ type: 'enqueue', entries: [{ productId: 'p1' }, { productId: 'p2' }] });
    await engine.dispatch({ type: 'play' });
    await engine.dispatch({ type: 'toggleLoopItem' });
    out.emit({ type: 'finished', outputId: 'o', playId: out.lastLoad()!.item.playId });
    expect(out.types().at(-1)).toBe('restart');
    expect(engine.state.index).toBe(0);
  });

  it('comportamento "congelar" ao terminar', async () => {
    const { engine, out } = setup();
    await engine.init();
    await engine.dispatch({ type: 'enqueue', entries: [{ productId: 'p3' }, { productId: 'p1' }] });
    await engine.dispatch({ type: 'play' });
    out.emit({ type: 'finished', outputId: 'o', playId: out.lastLoad()!.item.playId });
    expect(engine.state.status).toBe('held');
    await engine.dispatch({ type: 'play' });
    expect(engine.state.index).toBe(1);
  });

  it('play/pause/stop/próximo/anterior e controle de volume', async () => {
    const { engine, out } = setup();
    await engine.init();
    await engine.dispatch({ type: 'enqueue', entries: [{ productId: 'p1' }, { productId: 'p2' }, { videoId: 'v3' }] });
    await engine.dispatch({ type: 'togglePlay' });
    expect(engine.state.status).toBe('playing');
    await engine.dispatch({ type: 'togglePlay' });
    expect(engine.state.status).toBe('paused');
    expect(out.types().at(-1)).toBe('pause');
    await engine.dispatch({ type: 'play' });
    expect(out.types().at(-1)).toBe('play');
    await engine.dispatch({ type: 'next' });
    await engine.dispatch({ type: 'next' });
    expect(engine.state.index).toBe(2);
    await engine.dispatch({ type: 'prev' });
    expect(engine.state.index).toBe(1);
    await engine.dispatch({ type: 'stop' });
    expect(engine.state.status).toBe('stopped');
    expect(out.types().at(-1)).toBe('stop');
    await engine.dispatch({ type: 'play' });
    expect(engine.state.index).toBe(1);
    await engine.dispatch({ type: 'setVolume', volume: 0.4 });
    await engine.dispatch({ type: 'toggleMute' });
    expect(out.sent.at(-1)).toEqual({ type: 'volume', master: 0.4, muted: true });
  });

  it('"tocar agora" interrompe e insere após o atual', async () => {
    const { engine, out } = setup();
    await engine.init();
    await engine.dispatch({ type: 'enqueue', entries: [{ productId: 'p1' }, { productId: 'p2' }] });
    await engine.dispatch({ type: 'play' });
    await engine.dispatch({ type: 'playNow', entry: { videoId: 'v3', audioId: 'a2' } });
    expect(engine.state.queue).toHaveLength(3);
    expect(engine.state.index).toBe(1);
    expect(out.lastLoad()!.item.audio?.autoplay).toBe(false);
    expect(engine.state.current?.audioManual).toBe(true);
    // já na fila → só pula para ele
    await engine.dispatch({ type: 'playNow', entry: { productId: 'p2' } });
    expect(engine.state.index).toBe(2);
    expect(engine.state.queue).toHaveLength(3);
  });

  it('erro de reprodução pula para o próximo', async () => {
    const { engine, out } = setup();
    await engine.init();
    await engine.dispatch({ type: 'enqueue', entries: [{ productId: 'p1' }, { productId: 'p2' }] });
    await engine.dispatch({ type: 'play' });
    out.emit({ type: 'error', outputId: 'o', playId: out.lastLoad()!.item.playId, message: 'codec' });
    expect(engine.state.lastError?.message).toBe('codec');
    vi.advanceTimersByTime(1600);
    await flush();
    expect(engine.state.index).toBe(1);
  });

  it('modo aleatório toca todos sem repetir no ciclo', async () => {
    const { engine, out } = setup();
    await engine.init();
    await engine.dispatch({ type: 'enqueue', entries: [{ productId: 'p1' }, { productId: 'p2' }, { videoId: 'v1' }, { videoId: 'v2' }] });
    await engine.dispatch({ type: 'setOptions', options: { shuffle: true } });
    await engine.dispatch({ type: 'play' });
    const seen = new Set([engine.state.index]);
    for (let i = 0; i < 3; i++) {
      out.emit({ type: 'finished', outputId: 'o', playId: out.lastLoad()!.item.playId });
      await flush();
      seen.add(engine.state.index);
    }
    expect(seen.size).toBe(4);
    out.emit({ type: 'finished', outputId: 'o', playId: out.lastLoad()!.item.playId });
    await flush();
    expect(engine.state.status).toBe('ended');
  });

  it('reenvia o estado quando uma saída (OBS) se conecta', async () => {
    const { engine, out } = setup();
    await engine.init();
    await engine.dispatch({ type: 'playNow', entry: { productId: 'p1' } });
    out.emit({ type: 'progress', outputId: 'o', playId: out.lastLoad()!.item.playId, time: 4.2, duration: 10, playing: true, audioTime: 4.2, audioDuration: 10, audioPlaying: true });
    out.sent = [];
    out.emit({ type: 'hello', outputId: 'obs1', kind: 'bridge', isObs: true, playId: null });
    expect(out.types()).toEqual(['config', 'volume', 'load']);
    expect(out.lastLoad()!.startAt).toBe(4.2);
    expect(engine.state.outputs[0]).toMatchObject({ isObs: true });
  });

  it('reordenar e remover mantém o item atual', async () => {
    const { engine } = setup();
    await engine.init();
    await engine.dispatch({ type: 'enqueue', entries: [{ productId: 'p1' }, { productId: 'p2' }, { productId: 'p3' }] });
    await engine.dispatch({ type: 'playIndex', index: 1 });
    await engine.dispatch({ type: 'move', from: 1, to: 0 });
    expect(engine.state.index).toBe(0);
    await engine.dispatch({ type: 'removeAt', index: 2 });
    expect(engine.state.queue).toHaveLength(2);
    expect(engine.state.index).toBe(0);
  });
});
