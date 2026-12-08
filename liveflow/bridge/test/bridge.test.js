import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { createBridge } from '../server.js';

const EXT_ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';

async function start() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lfb-'));
  const staticDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lfs-'));
  fs.writeFileSync(path.join(staticDir, 'output.html'), '<html>saida</html>');
  const b = createBridge({ port: 0, dataDir, staticDir, quiet: true });
  const addr = await b.listen();
  return { b, base: `http://127.0.0.1:${addr.port}`, port: addr.port, dataDir };
}

const wsOpen = (url, origin) =>
  new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { origin });
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
    ws.once('unexpected-response', (_r, res) => reject(new Error('HTTP ' + res.statusCode)));
  });
const nextMsg = (ws, pred = () => true) =>
  new Promise((resolve) => {
    const on = (d) => {
      const m = JSON.parse(String(d));
      if (pred(m)) {
        ws.off('message', on);
        resolve(m);
      }
    };
    ws.on('message', on);
  });

test('upload, listagem, Range e exclusão de mídia', async () => {
  const { b, base } = await start();
  try {
    const body = Buffer.from('0123456789abcdef');
    let r = await fetch(`${base}/api/media/b_test1`, { method: 'PUT', headers: { 'Content-Type': 'video/webm', Origin: EXT_ORIGIN }, body });
    assert.equal(r.status, 200);
    r = await fetch(`${base}/api/media`, { headers: { Origin: EXT_ORIGIN } });
    assert.deepEqual((await r.json()).map((m) => m.id), ['b_test1']);
    r = await fetch(`${base}/media/b_test1`, { headers: { Range: 'bytes=4-7' } });
    assert.equal(r.status, 206);
    assert.equal(r.headers.get('content-type'), 'video/webm');
    assert.equal(await r.text(), '4567');
    r = await fetch(`${base}/media/b_test1`);
    assert.equal(await r.text(), body.toString());
    r = await fetch(`${base}/api/media/b_test1`, { method: 'DELETE', headers: { Origin: EXT_ORIGIN } });
    assert.equal(r.status, 200);
    assert.equal((await fetch(`${base}/media/b_test1`)).status, 404);
  } finally {
    await b.close();
  }
});

test('bloqueia sites externos e ids inválidos', async () => {
  const { b, base } = await start();
  try {
    let r = await fetch(`${base}/api/media/x1`, { method: 'PUT', headers: { Origin: 'https://site-malicioso.com' }, body: 'x' });
    assert.equal(r.status, 403);
    r = await fetch(`${base}/api/media/..%2F..%2Fetc`, { method: 'PUT', headers: { Origin: EXT_ORIGIN }, body: 'x' });
    assert.ok([400, 404].includes(r.status), 'path traversal rejeitado');
    await assert.rejects(wsOpen(base.replace('http', 'ws') + '/ws', 'https://site-malicioso.com'));
    assert.equal((await fetch(`${base}/output`)).status, 200);
  } finally {
    await b.close();
  }
});

test('retransmite comandos ao OBS e eventos ao painel; reenvia estado ao reconectar', async () => {
  const { b, base, port } = await start();
  const wsUrl = `ws://127.0.0.1:${port}/ws`;
  try {
    const ctl = await wsOpen(wsUrl, EXT_ORIGIN);
    ctl.send(JSON.stringify({ t: 'hello', role: 'controller' }));
    await nextMsg(ctl, (m) => m.t === 'status');
    const out = await wsOpen(wsUrl, base);
    const st = nextMsg(ctl, (m) => m.t === 'status' && m.outputs.length === 1);
    out.send(JSON.stringify({ t: 'hello', role: 'output', outputId: 'obs_1' }));
    await st;

    const load = { type: 'load', autoplay: true, item: { playId: 'p1', title: 'Vestido', price: '', video: { id: 'b_v', mime: 'video/webm', loop: false, volume: 1 } } };
    const got = nextMsg(out, (m) => m.t === 'cmd');
    ctl.send(JSON.stringify({ t: 'cmd', cmd: load }));
    assert.deepEqual((await got).cmd, load);

    const evt = nextMsg(ctl, (m) => m.t === 'evt');
    out.send(JSON.stringify({ t: 'evt', evt: { type: 'progress', outputId: 'obs_1', playId: 'p1', time: 3, duration: 10, playing: true, audioTime: 0, audioDuration: 0, audioPlaying: false } }));
    assert.equal((await evt).evt.type, 'progress');

    // OBS recarrega a fonte: recebe o item atual a partir de 3s
    out.close();
    const out2 = await wsOpen(wsUrl, base);
    const replay = nextMsg(out2, (m) => m.t === 'cmd' && m.cmd.type === 'load');
    out2.send(JSON.stringify({ t: 'hello', role: 'output', outputId: 'obs_2' }));
    const r = await replay;
    assert.equal(r.cmd.item.playId, 'p1');
    assert.equal(r.cmd.startAt, 3);
    ctl.close();
    out2.close();
  } finally {
    await b.close();
  }
});
