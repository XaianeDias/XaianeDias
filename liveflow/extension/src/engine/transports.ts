// Transportes do motor até as páginas de saída.
import type { BridgeOutputInfo, BridgeServerMsg, OutputCommand, OutputEvent } from '../shared/protocol';
import { OUTPUT_CHANNEL } from '../shared/protocol';

export interface OutputTransport {
  readonly name: string;
  send(cmd: OutputCommand): void;
  onEvent(cb: (e: OutputEvent) => void): void;
  close(): void;
}

/** Janela de saída interna da extensão (mesma origem → BroadcastChannel). */
export class WindowTransport implements OutputTransport {
  readonly name = 'window';
  private ch = new BroadcastChannel(OUTPUT_CHANNEL);
  private cbs: ((e: OutputEvent) => void)[] = [];
  constructor() {
    this.ch.onmessage = (m) => {
      const d = m.data as { dir: string; evt?: OutputEvent };
      if (d?.dir === 'evt' && d.evt) this.cbs.forEach((cb) => cb(d.evt!));
    };
  }
  send(cmd: OutputCommand) {
    this.ch.postMessage({ dir: 'cmd', cmd });
  }
  onEvent(cb: (e: OutputEvent) => void) {
    this.cbs.push(cb);
  }
  close() {
    this.ch.close();
  }
}

export interface BridgeStatus {
  enabled: boolean;
  url: string;
  connected: boolean;
  error: string | null;
  version: string | null;
  outputs: BridgeOutputInfo[];
  sync: { done: number; total: number; current: string | null } | null;
}

export interface MediaSource {
  /** Ids de todos os blobs que precisam existir no Bridge (vídeos, áudios, capas). */
  requiredBlobIds(): Promise<string[]>;
  getBlob(id: string): Promise<{ blob: Blob; mime: string } | undefined>;
}

/**
 * Cliente do LiveFlow Bridge (servidor Node.js local).
 * - WebSocket para comandos/eventos em tempo real.
 * - HTTP para copiar os arquivos de mídia para a pasta local do Bridge,
 *   de onde o Browser Source do OBS os reproduz (tudo em 127.0.0.1).
 */
export class BridgeClient implements OutputTransport {
  readonly name = 'bridge';
  private ws: WebSocket | null = null;
  private cbs: ((e: OutputEvent) => void)[] = [];
  private statusCbs: ((s: BridgeStatus) => void)[] = [];
  private connectCbs: (() => void)[] = [];
  private retry = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;
  private remote = new Set<string>();
  private uploads = new Map<string, Promise<void>>();
  private chain: Promise<void> = Promise.resolve();
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  status: BridgeStatus;

  constructor(url: string, enabled: boolean, private media: MediaSource) {
    this.status = { enabled, url: normalizeUrl(url), connected: false, error: null, version: null, outputs: [], sync: null };
    if (enabled) this.connect();
  }

  get httpBase() {
    return this.status.url;
  }

  configure(url: string, enabled: boolean) {
    const u = normalizeUrl(url);
    if (u === this.status.url && enabled === this.status.enabled) return;
    this.status = { ...this.status, url: u, enabled, error: null };
    this.disconnect();
    this.closed = false;
    if (enabled) this.connect();
    else this.setStatus({ connected: false, outputs: [] });
  }

  reconnect() {
    this.disconnect();
    this.closed = false;
    this.retry = 0;
    if (this.status.enabled) this.connect();
  }

  private disconnect() {
    this.closed = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
  }

  private connect() {
    const wsUrl = this.status.url.replace(/^http/, 'ws') + '/ws';
    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl);
    } catch (e) {
      this.setStatus({ connected: false, error: String(e) });
      this.scheduleRetry();
      return;
    }
    this.ws = ws;
    ws.onopen = async () => {
      this.retry = 0;
      ws.send(JSON.stringify({ t: 'hello', role: 'controller' }));
      this.setStatus({ connected: true, error: null });
      await this.refreshRemote().catch(() => {});
      this.connectCbs.forEach((cb) => cb());
      this.scheduleSync(200);
    };
    ws.onmessage = (m) => {
      let msg: BridgeServerMsg;
      try {
        msg = JSON.parse(String(m.data));
      } catch {
        return;
      }
      if (msg.t === 'evt') this.cbs.forEach((cb) => cb(msg.evt));
      else if (msg.t === 'status') this.setStatus({ outputs: msg.outputs, version: msg.version });
    };
    ws.onerror = () => {
      this.setStatus({ error: 'Bridge não encontrado. Inicie o LiveFlow Bridge (npm start na pasta bridge).' });
    };
    ws.onclose = () => {
      this.ws = null;
      this.setStatus({ connected: false, outputs: [] });
      if (!this.closed) this.scheduleRetry();
    };
  }

  private scheduleRetry() {
    if (this.closed || this.retryTimer) return;
    const delay = Math.min(10000, 1000 * 2 ** Math.min(this.retry++, 4));
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.closed) this.connect();
    }, delay);
  }

  private setStatus(p: Partial<BridgeStatus>) {
    this.status = { ...this.status, ...p };
    this.statusCbs.forEach((cb) => cb(this.status));
  }

  onStatus(cb: (s: BridgeStatus) => void) {
    this.statusCbs.push(cb);
  }
  onConnect(cb: () => void) {
    this.connectCbs.push(cb);
  }
  onEvent(cb: (e: OutputEvent) => void) {
    this.cbs.push(cb);
  }

  /** Envia comandos em ordem; um `load` aguarda a cópia da mídia necessária. */
  send(cmd: OutputCommand) {
    if (!this.status.enabled) return;
    this.chain = this.chain
      .then(async () => {
        if (cmd.type === 'load') {
          const ids = [cmd.item.video?.id, cmd.item.audio?.id, cmd.item.image?.id].filter(Boolean) as string[];
          await this.ensure(ids).catch((e) => {
            this.cbs.forEach((cb) => cb({ type: 'error', outputId: 'bridge', playId: cmd.item.playId, message: `Falha ao enviar mídia ao Bridge: ${e?.message ?? e}` }));
          });
        }
        if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ t: 'cmd', cmd }));
      })
      .catch(() => {});
  }

  close() {
    this.disconnect();
  }

  // ---------- Sincronização de mídia ----------
  private async refreshRemote() {
    const r = await fetch(this.status.url + '/api/media', { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const list = (await r.json()) as { id: string }[];
    this.remote = new Set(list.map((x) => x.id));
  }

  async ensure(ids: string[]) {
    if (!this.status.connected) return;
    await Promise.all(ids.map((id) => this.upload(id)));
  }

  private upload(id: string): Promise<void> {
    if (this.remote.has(id)) return Promise.resolve();
    const running = this.uploads.get(id);
    if (running) return running;
    const p = (async () => {
      const rec = await this.media.getBlob(id);
      if (!rec) throw new Error('arquivo ausente no armazenamento local');
      const r = await fetch(`${this.status.url}/api/media/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': rec.mime || 'application/octet-stream' },
        body: rec.blob,
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      this.remote.add(id);
    })().finally(() => this.uploads.delete(id));
    this.uploads.set(id, p);
    return p;
  }

  scheduleSync(delay = 1500) {
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => this.syncAll().catch(() => {}), delay);
  }

  /** Copia em segundo plano toda a biblioteca para o Bridge e remove arquivos órfãos. */
  async syncAll() {
    if (!this.status.connected) return;
    await this.refreshRemote();
    const needed = await this.media.requiredBlobIds();
    const neededSet = new Set(needed);
    const missing = needed.filter((id) => !this.remote.has(id));
    let done = 0;
    if (missing.length) this.setStatus({ sync: { done, total: missing.length, current: null } });
    for (const id of missing) {
      if (!this.status.connected) break;
      this.setStatus({ sync: { done, total: missing.length, current: id } });
      await this.upload(id).catch(() => {});
      done++;
    }
    this.setStatus({ sync: null });
    for (const id of [...this.remote]) {
      if (!neededSet.has(id)) {
        await fetch(`${this.status.url}/api/media/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
        this.remote.delete(id);
      }
    }
  }
}

export function normalizeUrl(u: string): string {
  let s = (u || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//.test(s)) s = 'http://' + s;
  return s;
}
