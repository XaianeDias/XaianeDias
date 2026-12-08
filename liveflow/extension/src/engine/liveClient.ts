// Cliente do motor usado pelas telas do painel.
// Apenas UMA aba/janela da extensão executa o motor (eleição via Web Locks).
// As demais (ex.: Painel da Live aberto em outra janela) enviam comandos e
// recebem o estado por BroadcastChannel. Se a aba líder fechar, outra assume
// automaticamente e restaura a fila salva.
import * as db from '../shared/db';
import { loadSettings } from '../shared/library';
import { CONTROL_CHANNEL, STATE_CHANNEL } from '../shared/protocol';
import { Engine, type Persisted } from './engine';
import { BridgeClient, WindowTransport } from './transports';
import type { EngineCommand, EngineState } from './types';
import { initialState } from './engine';

const LOCK = 'liveflow-engine';

type Ctl = { kind: 'cmd'; cmd: EngineCommand } | { kind: 'getState' };

export class LiveClient {
  state: EngineState = initialState();
  isLeader = false;
  private engine: Engine | null = null;
  private listeners = new Set<(s: EngineState) => void>();
  private control = new BroadcastChannel(CONTROL_CHANNEL);
  private stateCh = new BroadcastChannel(STATE_CHANNEL);
  private lastPost = 0;
  private postTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.stateCh.onmessage = (m) => {
      if (this.isLeader) return;
      this.update(m.data as EngineState);
    };
    this.control.onmessage = (m) => {
      if (!this.isLeader || !this.engine) return;
      const msg = m.data as Ctl;
      if (msg.kind === 'getState') this.stateCh.postMessage(this.engine.state);
      else if (msg.kind === 'cmd') this.engine.dispatch(msg.cmd);
    };
    this.control.postMessage({ kind: 'getState' } satisfies Ctl);
    if ('locks' in navigator) {
      navigator.locks.request(LOCK, () => this.lead());
    } else {
      this.lead();
    }
  }

  private async lead(): Promise<void> {
    this.isLeader = true;
    const bridge = new BridgeClient('', false, {
      async requiredBlobIds() {
        const [v, a, p] = await Promise.all([db.getAll('videos'), db.getAll('audios'), db.getAll('products')]);
        return [...v.map((x) => x.blobId), ...a.map((x) => x.blobId), ...(p.map((x) => x.coverBlobId).filter(Boolean) as string[])];
      },
      async getBlob(id) {
        const r = await db.getBlob(id);
        return r ? { blob: r.blob, mime: r.mime } : undefined;
      },
    });
    const engine = new Engine({
      resolver: {
        product: (id) => db.get('products', id),
        video: (id) => db.get('videos', id),
        audio: (id) => db.get('audios', id),
        playlist: (id) => db.get('playlists', id),
      },
      loadSettings,
      persistence: {
        load: () => db.kvGet<Persisted>('engine'),
        save: (p) => db.kvSet('engine', p),
      },
      window: new WindowTransport(),
      bridge,
    });
    db.onDbChange((store) => {
      if (store === 'blobs') bridge.scheduleSync();
    });
    await engine.init();
    this.engine = engine;
    engine.subscribe((s) => {
      this.update(s);
      this.postState(s);
    });
    // Mantém o lock enquanto a página existir.
    return new Promise<void>(() => {});
  }

  /** Limita a ~10 mensagens/s para os seguidores (o progresso é frequente). */
  private postState(s: EngineState) {
    const now = Date.now();
    if (now - this.lastPost > 100) {
      this.lastPost = now;
      this.stateCh.postMessage(s);
    } else if (!this.postTimer) {
      this.postTimer = setTimeout(() => {
        this.postTimer = null;
        this.lastPost = Date.now();
        this.stateCh.postMessage(this.engine!.state);
      }, 100);
    }
  }

  private update(s: EngineState) {
    this.state = s;
    this.listeners.forEach((l) => l(s));
  }

  subscribe(fn: (s: EngineState) => void): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => this.listeners.delete(fn);
  }

  send(cmd: EngineCommand) {
    if (this.isLeader && this.engine) this.engine.dispatch(cmd);
    else this.control.postMessage({ kind: 'cmd', cmd } satisfies Ctl);
  }
}

let client: LiveClient | null = null;
export function getLiveClient(): LiveClient {
  if (!client) client = new LiveClient();
  return client;
}
