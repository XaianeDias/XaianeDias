// Teste ponta a ponta do LiveFlow:
//   extensão carregada no Chromium + LiveFlow Bridge + página de saída (simulando o OBS).
// Uso: node e2e/smoke.cjs <pasta-com-midias> [pasta-para-screenshots]
// A pasta de mídias deve conter: vestido.webm, bolsa.webm, apresentacao.ogg, capa.png, quebrado.mp4
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const EXT = path.join(ROOT, 'extension', 'dist');
const MEDIA = path.resolve(process.argv[2] || path.join(__dirname, 'media'));
const SHOTS = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 17890;

const log = (...a) => console.log('•', ...a);
const fail = (m) => {
  throw new Error('FALHOU: ' + m);
};
async function until(fn, msg, timeout = 15000) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeout) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = e;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  fail(`${msg} (último valor: ${last instanceof Error ? last.message : JSON.stringify(last)})`);
}

async function pick(select, re) {
  const value = await select.evaluate((el, src) => {
    const r = new RegExp(src, 'i');
    const o = [...el.options].find((x) => r.test(x.textContent));
    return o ? o.value : null;
  }, re.source);
  if (value == null) fail('opção não encontrada: ' + re);
  await select.selectOption(value);
}

(async () => {
  const { createBridge } = await import(path.join(ROOT, 'bridge', 'server.js'));
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'liveflow-data-'));
  const bridge = createBridge({ port: PORT, dataDir, staticDir: EXT, quiet: true });
  await bridge.listen();
  log('Bridge ouvindo em', PORT);

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'liveflow-profile-'));
  const ctx = await chromium.launchPersistentContext(profile, {
    headless: true,
    channel: 'chromium',
    viewport: { width: 1440, height: 900 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--autoplay-policy=no-user-gesture-required'],
  });
  const errors = [];
  try {
    let sw = ctx.serviceWorkers()[0];
    if (!sw) sw = await ctx.waitForEvent('serviceworker');
    const extId = new URL(sw.url()).host;
    log('Extensão carregada:', extId);

    const app = (await ctx.pages())[0] ?? (await ctx.newPage());
    app.on('pageerror', (e) => errors.push('app: ' + e.message));
    await app.goto(`chrome-extension://${extId}/app.html#/`);
    await app.waitForSelector('text=Sua central de controle da live');
    if (SHOTS) await app.screenshot({ path: path.join(SHOTS, '01-dashboard-vazio.png') });

    // ---------- Vídeos ----------
    await app.goto(`chrome-extension://${extId}/app.html#/videos`);
    await app.setInputFiles('input[type=file][accept*="video"]', [path.join(MEDIA, 'vestido.webm'), path.join(MEDIA, 'bolsa.webm'), path.join(MEDIA, 'quebrado.mp4')]);
    await until(() => app.locator('text=vestido').first().isVisible(), 'vídeo vestido na biblioteca');
    await until(() => app.locator('text=bolsa').first().isVisible(), 'vídeo bolsa na biblioteca');
    await until(() => app.locator('text=O navegador não consegue reproduzir este vídeo').isVisible(), 'erro amigável para arquivo inválido');
    log('Upload de vídeos OK (arquivo inválido rejeitado com mensagem)');
    // editar: categoria
    await app.locator('.card', { hasText: 'bolsa' }).locator('button[title=Editar]').click();
    await app.locator('input[list=video-cats]').fill('Acessórios');
    await app.click('button:has-text("Salvar")');
    await until(() => app.locator('button.chip:has-text("Acessórios")').isVisible(), 'categoria criada');
    if (SHOTS) await app.screenshot({ path: path.join(SHOTS, '02-videos.png') });

    // ---------- Áudios ----------
    await app.goto(`chrome-extension://${extId}/app.html#/audios`);
    await app.setInputFiles('input[type=file][accept*="audio"]', [path.join(MEDIA, 'apresentacao.ogg')]);
    await until(() => app.locator('text=apresentacao').first().isVisible(), 'áudio na biblioteca');
    log('Upload de áudio OK');

    // ---------- Produtos ----------
    await app.goto(`chrome-extension://${extId}/app.html#/products`);
    await app.click('button:has-text("Cadastrar primeiro produto")');
    await app.fill('input[placeholder="Ex.: Vestido vermelho midi"]', 'Vestido vermelho');
    await app.fill('input[placeholder="199,90"]', '1.299,90');
    await app.setInputFiles('input[type=file][accept*="image"]', path.join(MEDIA, 'capa.png'));
    const selects = app.locator('.card select.input');
    await pick(selects.nth(0), /vestido/);
    await pick(selects.nth(1), /apresentacao/);
    await app.click('button:has-text("Salvar produto")');
    await until(() => app.locator('text=R$ 1.299,90').isVisible(), 'produto salvo com preço');
    await app.click('button:has-text("Novo produto")');
    await app.fill('input[placeholder="Ex.: Vestido vermelho midi"]', 'Bolsa feminina');
    await pick(app.locator('.card select.input').nth(0), /bolsa/);
    await app.click('button:has-text("Salvar produto")');
    await until(() => app.locator('text=Bolsa feminina').isVisible(), 'segundo produto');
    if (SHOTS) await app.screenshot({ path: path.join(SHOTS, '03-produtos.png') });
    log('Produtos cadastrados');

    // ---------- Playlist ----------
    await app.goto(`chrome-extension://${extId}/app.html#/playlists`);
    await app.click('button:has-text("Criar playlist")');
    await until(() => app.locator('input.input.text-base').isVisible(), 'editor de playlist');
    await app.fill('input.input.text-base', 'LIVE DE MODA');
    await app.click('text=+ Adicionar todos os produtos ativos');
    await app.click('button:has-text("Salvar")');
    await until(() => app.locator('text=Playlist salva').isVisible(), 'playlist salva');
    if (SHOTS) await app.screenshot({ path: path.join(SHOTS, '04-playlist.png') });

    // ---------- Saída via Bridge (simula o Browser Source do OBS) ----------
    const obs = await ctx.newPage();
    await obs.setViewportSize({ width: 360, height: 640 });
    obs.on('pageerror', (e) => errors.push('saída: ' + e.message));
    await obs.goto(`http://127.0.0.1:${PORT}/output`);
    await app.goto(`chrome-extension://${extId}/app.html#/live`);
    await until(() => app.locator('text=/Janela \\(0\\)|OBS/').first().isVisible(), 'painel da live');
    await until(async () => (await (await fetch(`http://127.0.0.1:${PORT}/health`)).json()).controllers >= 1, 'extensão conectada ao Bridge');
    await until(async () => fs.readdirSync(path.join(dataDir, 'media')).filter((f) => f.endsWith('.bin')).length >= 4, 'mídia sincronizada com o Bridge (2 vídeos, 1 áudio, 1 capa)', 20000);
    log('Bridge recebeu a mídia:', fs.readdirSync(path.join(dataDir, 'media')).filter((f) => f.endsWith('.bin')).length, 'arquivos');

    // tocar a playlist
    await pick(app.locator('select:has(option:text("Carregar playlist…"))'), /LIVE DE MODA/);
    await until(() => app.locator('text=Fila de reprodução (2)').isVisible(), 'playlist carregada na fila');
    await app.click('button:has-text("PLAY")');
    const outState = () =>
      obs.evaluate(() => {
        const v = document.querySelector('video.front');
        const a = [...document.querySelectorAll('audio')].find((x) => x.getAttribute('src'));
        return { vsrc: v?.getAttribute('src') ?? null, vt: v?.currentTime ?? 0, vpaused: v?.paused ?? true, asrc: a?.getAttribute('src') ?? null, at: a?.currentTime ?? 0, apaused: a?.paused ?? true };
      });
    // 1º item da playlist: Bolsa (só vídeo)
    const bolsa = await until(async () => {
      const s = await outState();
      return s.vsrc && s.vt > 0.3 && !s.asrc ? s : null;
    }, 'OBS reproduzindo o 1º item (Bolsa, só vídeo)');
    await until(() => app.locator('.text-2xl', { hasText: 'Bolsa feminina' }).isVisible(), 'painel mostra Bolsa no ar');
    log('1º item no ar: Bolsa');
    // avanço automático → Vestido com vídeo + áudio sincronizados
    const s1 = await until(async () => {
      const s = await outState();
      return s.vsrc && s.vsrc !== bolsa.vsrc && s.vt > 0.4 && s.asrc && s.at > 0.4 ? s : null;
    }, 'avançou para Vestido com vídeo + áudio');
    if (Math.abs(s1.vt - s1.at) > 0.6) fail(`vídeo e áudio dessincronizados: ${s1.vt} x ${s1.at}`);
    log(`Avanço automático OK → Vestido: vídeo (${s1.vt.toFixed(2)}s) + áudio (${s1.at.toFixed(2)}s) sincronizados`);
    if (SHOTS) {
      await app.screenshot({ path: path.join(SHOTS, '05-painel-live.png') });
      await obs.screenshot({ path: path.join(SHOTS, '06-saida-obs.png') });
    }

    // pause / play
    await app.click('button:has-text("PAUSE")');
    await until(async () => (await outState()).vpaused && (await outState()).apaused, 'pausou vídeo e áudio na saída');
    const tPaused = (await outState()).vt;
    await new Promise((r) => setTimeout(r, 600));
    if (Math.abs((await outState()).vt - tPaused) > 0.05) fail('vídeo continuou após pause');
    await app.click('button:has-text("PLAY")');
    await until(async () => !(await outState()).vpaused, 'retomou na saída');
    log('Pause/Play OK');

    // volume / mudo
    await app.keyboard.press('m');
    await until(() => obs.evaluate(() => [...document.querySelectorAll('audio')].some((a) => a.muted)), 'mudo aplicado na saída');
    await app.keyboard.press('m');
    log('Mudo OK');

    // fim da fila (sem repetir) → tela de espera
    await until(() => app.locator('text=Fila concluída').first().isVisible(), 'fila concluída após o último item', 15000);
    await until(async () => !(await outState()).vsrc, 'saída limpa ao concluir a fila');
    log('Fim da fila OK');

    // Tocar manualmente outro produto pelo seletor
    await app.locator('div.group', { hasText: 'Vestido vermelho' }).locator('button:has-text("No ar")').first().click();
    await until(async () => (await outState()).vsrc === s1.vsrc && (await outState()).vt > 0.2, 'troca manual de produto');
    log('Troca manual (interromper e escolher outro) OK');

    // Reiniciar
    await new Promise((r) => setTimeout(r, 1500));
    await app.click('button:has-text("Reiniciar")');
    await until(async () => (await outState()).vt < 1, 'reiniciou');
    // Stop
    await app.click('button:has-text("Stop")');
    await until(async () => !(await outState()).vsrc, 'stop limpou a saída');
    log('Reiniciar/Stop OK');

    // Reconexão: recarregar a saída (como o OBS faz ao ativar a cena) mantém o conteúdo
    await app.click('button:has-text("PLAY")');
    await until(async () => (await outState()).vt > 0.5, 'tocando de novo');
    await obs.reload();
    await until(async () => (await outState()).vsrc && (await outState()).vt > 0.3, 'saída recarregada retomou o item atual');
    log('Recarregar Browser Source retoma o conteúdo OK');

    // Janela de saída interna (BroadcastChannel)
    const win = await ctx.newPage();
    await win.goto(`chrome-extension://${extId}/output.html`);
    await until(() => win.evaluate(() => !!document.querySelector('video.front')?.getAttribute('src')?.startsWith('blob:')), 'janela de saída interna recebeu o item');
    await until(() => app.locator('text=Janela (1)').isVisible(), 'janela contada no painel');
    log('Janela de saída da extensão OK');

    // Dashboard
    await app.goto(`chrome-extension://${extId}/app.html#/`);
    await until(() => app.locator('text=Vídeo em reprodução').isVisible(), 'dashboard mostra o que está no ar');
    await new Promise((r) => setTimeout(r, 500));
    if (SHOTS) await app.screenshot({ path: path.join(SHOTS, '07-dashboard.png') });

    // Persistência: fechar e reabrir o painel mantém biblioteca e fila
    await app.close();
    const app2 = await ctx.newPage();
    await app2.goto(`chrome-extension://${extId}/app.html#/live`);
    await until(() => app2.locator('text=Fila de reprodução (2)').isVisible(), 'fila restaurada após reabrir o painel');
    await app2.goto(`chrome-extension://${extId}/app.html#/settings`);
    await until(() => app2.locator('text=Como configurar o OBS').isVisible(), 'configurações');
    if (SHOTS) await app2.screenshot({ path: path.join(SHOTS, '08-config.png'), fullPage: true });

    // Excluir pede confirmação
    await app2.goto(`chrome-extension://${extId}/app.html#/audios`);
    await app2.click('button[title=Excluir]');
    await until(() => app2.locator('text=Excluir áudio').isVisible(), 'confirmação de exclusão');
    await app2.click('button:has-text("Cancelar")');
    if (!(await app2.locator('text=apresentacao').first().isVisible())) fail('áudio excluído sem confirmação');
    log('Exclusão exige confirmação OK');

    if (errors.length) fail('erros de página: ' + errors.join(' | '));
    console.log('\n✅ Teste ponta a ponta concluído com sucesso');
  } finally {
    await ctx.close();
    await bridge.close();
    fs.rmSync(profile, { recursive: true, force: true });
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error('\n❌', e.message);
  process.exit(1);
});
