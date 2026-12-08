// Página de saída do LiveFlow.
// - Aberta pela extensão (chrome-extension://…/output.html): recebe comandos por
//   BroadcastChannel e lê a mídia direto do IndexedDB.
// - Servida pelo LiveFlow Bridge (http://127.0.0.1:17890/output): é a URL do
//   Browser Source do OBS; recebe comandos por WebSocket e lê a mídia do Bridge.
import './output.css';
import { getBlob } from '../shared/db';
import type { BridgeServerMsg, OutputCommand, OutputEvent, OutputKind } from '../shared/protocol';
import { OUTPUT_CHANNEL } from '../shared/protocol';
import { uid } from '../shared/utils';
import { Player, type MediaResolver } from './player';

const isExtension = location.protocol === 'chrome-extension:';
const kind: OutputKind = isExtension ? 'window' : 'bridge';
const isObs = !!(window as unknown as { obsstudio?: unknown }).obsstudio;
const outputId = uid(kind === 'window' ? 'win_' : 'obs_');

// ---------- Resolução de mídia ----------
class ExtensionMedia implements MediaResolver {
  private urls = new Map<string, string>();
  async url(id: string) {
    const cached = this.urls.get(id);
    if (cached) return cached;
    const rec = await getBlob(id);
    if (!rec) throw new Error('arquivo não encontrado no armazenamento local');
    const u = URL.createObjectURL(rec.blob);
    this.urls.set(id, u);
    return u;
  }
  release(keep: string[]) {
    const k = new Set(keep);
    for (const [id, u] of this.urls) {
      if (!k.has(id)) {
        // revoga depois da troca para não cortar o elemento que está saindo
        setTimeout(() => URL.revokeObjectURL(u), 2000);
        this.urls.delete(id);
      }
    }
  }
}

class BridgeMedia implements MediaResolver {
  async url(id: string) {
    return `${location.origin}/media/${encodeURIComponent(id)}`;
  }
  release() {}
}

// ---------- Transporte ----------
let sendEvent: (e: OutputEvent) => void = () => {};
const root = document.getElementById('stage')!;
const player = new Player(root, (e) => sendEvent(e), isExtension ? new ExtensionMedia() : new BridgeMedia(), outputId);

function hello(): OutputEvent {
  return { type: 'hello', outputId, kind, isObs, playId: player.playId };
}
function heartbeat(): OutputEvent {
  return { type: 'heartbeat', outputId, kind, isObs, playId: player.playId };
}

if (isExtension) {
  const ch = new BroadcastChannel(OUTPUT_CHANNEL);
  sendEvent = (e) => ch.postMessage({ dir: 'evt', evt: e });
  ch.onmessage = (m) => {
    const d = m.data as { dir: string; cmd?: OutputCommand };
    if (d?.dir === 'cmd' && d.cmd) player.handle(d.cmd);
  };
  sendEvent(hello());
  setInterval(() => sendEvent(heartbeat()), 2000);
  addEventListener('beforeunload', () => sendEvent({ type: 'bye', outputId }));
  // Atalho: F = tela cheia (útil ao capturar a janela no OBS)
  addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() === 'f') {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen().catch(() => {});
    }
  });
  document.title = 'LiveFlow – Saída (janela)';
} else {
  let ws: WebSocket | null = null;
  let retry = 0;
  const queue: OutputEvent[] = [];
  sendEvent = (e) => {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'evt', evt: e }));
    else if (e.type === 'finished' || e.type === 'error') queue.push(e);
  };
  const connect = () => {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}/ws`);
    ws.onopen = () => {
      retry = 0;
      ws!.send(JSON.stringify({ t: 'hello', role: 'output', outputId }));
      sendEvent(hello());
      while (queue.length) sendEvent(queue.shift()!);
    };
    ws.onmessage = (m) => {
      try {
        const msg = JSON.parse(String(m.data)) as BridgeServerMsg;
        if (msg.t === 'cmd') player.handle(msg.cmd);
      } catch {
        /* ignora mensagens inválidas */
      }
    };
    ws.onclose = () => {
      ws = null;
      // Continua exibindo o conteúdo atual e tenta reconectar.
      setTimeout(connect, Math.min(5000, 500 * 2 ** Math.min(retry++, 4)));
    };
  };
  connect();
  setInterval(() => sendEvent(heartbeat()), 2000);
}
