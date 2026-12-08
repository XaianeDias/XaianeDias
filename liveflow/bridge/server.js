#!/usr/bin/env node
// LiveFlow Bridge
// ----------------
// Servidor local (127.0.0.1) que conecta a extensão LiveFlow ao OBS:
//   • GET  /output            → página de saída (URL do Browser Source do OBS)
//   • WS   /ws                → comandos em tempo real (extensão → OBS) e eventos (OBS → extensão)
//   • PUT  /api/media/:id     → a extensão copia aqui os arquivos de mídia (só local)
//   • GET  /media/:id         → OBS reproduz a mídia (com suporte a Range/seek)
// Nada é enviado para a internet. Os arquivos ficam em ~/.liveflow/media.

import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { WebSocketServer } from 'ws';

const VERSION = '1.0.0';
const here = path.dirname(fileURLToPath(import.meta.url));

export function createBridge(opts = {}) {
  const PORT = Number(opts.port ?? process.env.LIVEFLOW_PORT ?? 17890);
  const HOST = opts.host ?? process.env.LIVEFLOW_HOST ?? '127.0.0.1';
  const DATA = path.resolve(opts.dataDir ?? process.env.LIVEFLOW_DATA ?? path.join(os.homedir(), '.liveflow'));
  const MEDIA = path.join(DATA, 'media');
  const STATIC = path.resolve(opts.staticDir ?? process.env.LIVEFLOW_STATIC ?? findStatic());
  const log = opts.quiet ? () => {} : (...a) => console.log(new Date().toLocaleTimeString('pt-BR'), ...a);

  fs.mkdirSync(MEDIA, { recursive: true });

  const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
  const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.json': 'application/json',
    '.woff2': 'font/woff2',
  };

  const isExtOrigin = (o) => typeof o === 'string' && /^chrome-extension:\/\/[a-p]{32}$/.test(o);
  const isSelfOrigin = (o) => typeof o === 'string' && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(o);
  const allowAny = !!process.env.LIVEFLOW_ALLOW_ANY_ORIGIN;

  function cors(req, res) {
    const o = req.headers.origin;
    if (isExtOrigin(o) || isSelfOrigin(o) || allowAny) {
      res.setHeader('Access-Control-Allow-Origin', o ?? '*');
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,PUT,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
    }
  }

  /** Só a extensão (ou ferramentas locais sem Origin) pode alterar mídia. */
  function canWrite(req) {
    const o = req.headers.origin;
    return allowAny || o === undefined || isExtOrigin(o);
  }

  const send = (res, code, body, type = 'application/json') => {
    res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };

  async function listMedia() {
    const files = await fsp.readdir(MEDIA).catch(() => []);
    const out = [];
    for (const f of files) {
      if (!f.endsWith('.json')) continue;
      try {
        const meta = JSON.parse(await fsp.readFile(path.join(MEDIA, f), 'utf8'));
        if (fs.existsSync(path.join(MEDIA, meta.id + '.bin'))) out.push(meta);
      } catch {
        /* ignora */
      }
    }
    return out;
  }

  async function serveMedia(req, res, id) {
    const file = path.join(MEDIA, id + '.bin');
    let meta;
    try {
      meta = JSON.parse(await fsp.readFile(path.join(MEDIA, id + '.json'), 'utf8'));
    } catch {
      return send(res, 404, { error: 'mídia não encontrada' });
    }
    let stat;
    try {
      stat = await fsp.stat(file);
    } catch {
      return send(res, 404, { error: 'mídia não encontrada' });
    }
    const size = stat.size;
    const headers = {
      'Content-Type': meta.mime || 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=31536000, immutable',
    };
    const range = req.headers.range;
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      let start = m && m[1] ? parseInt(m[1], 10) : 0;
      let end = m && m[2] ? parseInt(m[2], 10) : size - 1;
      if (m && !m[1] && m[2]) {
        start = Math.max(0, size - parseInt(m[2], 10));
        end = size - 1;
      }
      if (start >= size || end >= size || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${size}` });
        return res.end();
      }
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
      if (req.method === 'HEAD') return res.end();
      return pipeline(fs.createReadStream(file, { start, end }), res).catch(() => {});
    }
    res.writeHead(200, { ...headers, 'Content-Length': size });
    if (req.method === 'HEAD') return res.end();
    return pipeline(fs.createReadStream(file), res).catch(() => {});
  }

  async function receiveMedia(req, res, id) {
    const tmp = path.join(MEDIA, `${id}.${process.pid}.${Date.now()}.tmp`);
    try {
      await pipeline(req, fs.createWriteStream(tmp));
      const stat = await fsp.stat(tmp);
      await fsp.rename(tmp, path.join(MEDIA, id + '.bin'));
      const meta = { id, mime: String(req.headers['content-type'] || 'application/octet-stream'), size: stat.size, savedAt: Date.now() };
      await fsp.writeFile(path.join(MEDIA, id + '.json'), JSON.stringify(meta));
      log(`📥 mídia recebida ${id} (${(stat.size / 1048576).toFixed(1)} MB)`);
      send(res, 200, meta);
    } catch (e) {
      await fsp.rm(tmp, { force: true });
      send(res, 500, { error: String(e?.message ?? e) });
    }
  }

  async function serveStatic(res, rel) {
    const file = path.resolve(STATIC, rel);
    if (!file.startsWith(STATIC + path.sep)) return send(res, 403, { error: 'proibido' });
    try {
      const data = await fsp.readFile(file);
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(data);
    } catch {
      if (rel === 'output.html')
        return send(
          res,
          500,
          `<h1>LiveFlow Bridge</h1><p>Página de saída não encontrada em <code>${STATIC}</code>.</p><p>Compile a extensão (<code>npm run build</code> na pasta <code>extension</code>) ou defina LIVEFLOW_STATIC.</p>`,
          'text/html; charset=utf-8',
        );
      send(res, 404, { error: 'não encontrado' });
    }
  }

  function statusPage() {
    const url = `http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${PORT}/output`;
    const outs = [...outputs.values()];
    return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>LiveFlow Bridge</title>
<meta http-equiv="refresh" content="5">
<style>body{font:15px/1.5 Inter,system-ui,sans-serif;background:#0d0b18;color:#d6d1f0;max-width:760px;margin:40px auto;padding:0 20px}
h1{background:linear-gradient(90deg,#c084fc,#f472b6);-webkit-background-clip:text;color:transparent}
code{background:#221d3d;padding:3px 8px;border-radius:6px;color:#f9a8d4}.card{background:#17142c;border:1px solid #2e2850;border-radius:14px;padding:16px 20px;margin:14px 0}
.ok{color:#4ade80}.no{color:#f87171}</style>
<h1>LiveFlow Bridge v${VERSION}</h1>
<div class="card"><b>URL para o Browser Source do OBS:</b><br><code>${url}</code></div>
<div class="card">Extensão (painel): <b class="${controllers.size ? 'ok' : 'no'}">${controllers.size ? 'conectada' : 'desconectada'}</b><br>
Saídas conectadas: <b>${outs.length}</b> ${outs.map((o) => (o.isObs ? '· OBS' : '· navegador')).join(' ')}</div>
<div class="card">Pasta de mídia local: <code>${MEDIA}</code></div></html>`;
  }

  // ---------------- HTTP ----------------
  const server = http.createServer(async (req, res) => {
    cors(req, res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }
    const url = new URL(req.url, 'http://localhost');
    const p = decodeURIComponent(url.pathname);
    try {
      if (p === '/' && req.method === 'GET') return send(res, 200, statusPage(), 'text/html; charset=utf-8');
      if (p === '/health') return send(res, 200, { ok: true, version: VERSION, controllers: controllers.size, outputs: [...outputs.values()] });
      if (p === '/output' || p === '/output/' || p === '/output.html') return serveStatic(res, 'output.html');
      if (p.startsWith('/assets/') && req.method === 'GET') return serveStatic(res, p.slice(1));

      if (p === '/api/media' && req.method === 'GET') {
        if (!canWrite(req)) return send(res, 403, { error: 'origem não permitida' });
        return send(res, 200, await listMedia());
      }
      const apiMatch = /^\/api\/media\/([^/]+)$/.exec(p);
      if (apiMatch) {
        const id = apiMatch[1];
        if (!ID_RE.test(id)) return send(res, 400, { error: 'id inválido' });
        if (!canWrite(req)) return send(res, 403, { error: 'origem não permitida' });
        if (req.method === 'PUT') return receiveMedia(req, res, id);
        if (req.method === 'DELETE') {
          await fsp.rm(path.join(MEDIA, id + '.bin'), { force: true });
          await fsp.rm(path.join(MEDIA, id + '.json'), { force: true });
          log(`🗑️  mídia removida ${id}`);
          return send(res, 200, { ok: true });
        }
      }
      const mediaMatch = /^\/media\/([^/]+)$/.exec(p);
      if (mediaMatch && (req.method === 'GET' || req.method === 'HEAD')) {
        if (!ID_RE.test(mediaMatch[1])) return send(res, 400, { error: 'id inválido' });
        return serveMedia(req, res, mediaMatch[1]);
      }
      send(res, 404, { error: 'não encontrado' });
    } catch (e) {
      log('erro', e);
      if (!res.headersSent) send(res, 500, { error: String(e?.message ?? e) });
    }
  });

  // ---------------- WebSocket ----------------
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
  const controllers = new Set();
  /** ws → info da saída */
  const outputs = new Map();
  /** Último estado enviado (reproduzido para saídas que conectam sem painel aberto). */
  const snapshot = { config: null, volume: null, load: null, play: null, lastProgress: null };

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://localhost');
    const o = req.headers.origin;
    const ok = allowAny || o === undefined || isExtOrigin(o) || isSelfOrigin(o);
    if (url.pathname !== '/ws' || !ok) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  const statusMsg = () =>
    JSON.stringify({ t: 'status', version: VERSION, outputs: [...outputs.values()].map(({ id, isObs, userAgent, connectedAt }) => ({ id, isObs, userAgent, connectedAt })) });
  const notifyControllers = () => {
    const m = statusMsg();
    for (const c of controllers) c.readyState === 1 && c.send(m);
  };

  function remember(cmd) {
    switch (cmd.type) {
      case 'config':
        snapshot.config = cmd;
        break;
      case 'volume':
        snapshot.volume = cmd;
        break;
      case 'load':
        snapshot.load = cmd;
        snapshot.play = cmd.autoplay ? 'play' : 'pause';
        snapshot.lastProgress = null;
        break;
      case 'play':
      case 'pause':
        snapshot.play = cmd.type;
        break;
      case 'stop':
        snapshot.load = null;
        snapshot.play = null;
        break;
    }
  }

  function replay(ws) {
    const sendCmd = (cmd) => ws.readyState === 1 && ws.send(JSON.stringify({ t: 'cmd', cmd }));
    if (snapshot.config) sendCmd(snapshot.config);
    if (snapshot.volume) sendCmd(snapshot.volume);
    if (snapshot.load) {
      const startAt = snapshot.lastProgress?.playId === snapshot.load.item.playId ? snapshot.lastProgress.time : 0;
      sendCmd({ ...snapshot.load, autoplay: snapshot.play === 'play', startAt });
    }
  }

  wss.on('connection', (ws, req) => {
    let role = null;
    const ua = String(req.headers['user-agent'] ?? '');
    ws.isAlive = true;
    ws.on('pong', () => (ws.isAlive = true));
    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (msg.t === 'hello') {
        if (msg.role === 'controller') {
          if (!(allowAny || req.headers.origin === undefined || isExtOrigin(req.headers.origin))) return ws.close(1008, 'origem não permitida');
          role = 'controller';
          controllers.add(ws);
          ws.send(statusMsg());
          log('🎛️  painel conectado');
        } else if (msg.role === 'output') {
          role = 'output';
          outputs.set(ws, { id: String(msg.outputId ?? ''), isObs: /OBS/i.test(ua), userAgent: ua, connectedAt: Date.now() });
          replay(ws);
          notifyControllers();
          log(`📺 saída conectada${/OBS/i.test(ua) ? ' (OBS)' : ''}`);
        }
        return;
      }
      if (msg.t === 'cmd' && role === 'controller' && msg.cmd?.type) {
        remember(msg.cmd);
        const data = JSON.stringify({ t: 'cmd', cmd: msg.cmd });
        for (const out of outputs.keys()) out.readyState === 1 && out.send(data);
        return;
      }
      if (msg.t === 'evt' && role === 'output' && msg.evt?.type) {
        const info = outputs.get(ws);
        if (info && (msg.evt.type === 'hello' || msg.evt.type === 'heartbeat') && msg.evt.isObs && !info.isObs) {
          info.isObs = true;
          notifyControllers();
        }
        if (msg.evt.type === 'progress') snapshot.lastProgress = { playId: msg.evt.playId, time: msg.evt.time };
        const data = JSON.stringify({ t: 'evt', evt: msg.evt });
        for (const c of controllers) c.readyState === 1 && c.send(data);
      }
    });
    ws.on('close', () => {
      if (role === 'controller') {
        controllers.delete(ws);
        log('🎛️  painel desconectado');
      }
      if (role === 'output') {
        const info = outputs.get(ws);
        outputs.delete(ws);
        if (info) {
          const data = JSON.stringify({ t: 'evt', evt: { type: 'bye', outputId: info.id } });
          for (const c of controllers) c.readyState === 1 && c.send(data);
        }
        notifyControllers();
        log('📺 saída desconectada');
      }
    });
  });

  // Detecta conexões "mortas" (ex.: OBS fechado abruptamente).
  const ping = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 15000);

  return {
    server,
    port: PORT,
    host: HOST,
    mediaDir: MEDIA,
    staticDir: STATIC,
    listen() {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(PORT, HOST, () => resolve(server.address()));
      });
    },
    close() {
      clearInterval(ping);
      for (const ws of wss.clients) ws.terminate();
      return new Promise((r) => server.close(() => r()));
    },
  };
}

function findStatic() {
  const candidates = [path.join(here, 'public'), path.join(here, '..', 'extension', 'dist')];
  for (const c of candidates) if (fs.existsSync(path.join(c, 'output.html'))) return c;
  return candidates[candidates.length - 1];
}

// Execução direta: `node server.js`
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const bridge = createBridge();
  bridge
    .listen()
    .then(() => {
      const base = `http://${bridge.host === '0.0.0.0' ? '127.0.0.1' : bridge.host}:${bridge.port}`;
      console.log('');
      console.log('  \x1b[35m▶ LiveFlow Bridge\x1b[0m v' + VERSION);
      console.log('  Status ............ ' + base + '/');
      console.log('  Browser Source OBS  \x1b[36m' + base + '/output\x1b[0m');
      console.log('  Mídia local ....... ' + bridge.mediaDir);
      console.log('  Página de saída ... ' + bridge.staticDir);
      console.log('\n  Mantenha esta janela aberta durante a live. Ctrl+C para encerrar.\n');
    })
    .catch((e) => {
      if (e.code === 'EADDRINUSE') console.error(`Porta ${bridge.port} já está em uso. O Bridge já está aberto? Use LIVEFLOW_PORT=outra_porta para mudar.`);
      else console.error(e);
      process.exit(1);
    });
  const shutdown = () => bridge.close().then(() => process.exit(0));
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
