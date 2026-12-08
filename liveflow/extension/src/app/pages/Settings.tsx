import { useEffect, useState, type ReactNode } from 'react';
import { Copy, HardDrive, MonitorPlay, RefreshCw, Save, Server, Settings as SettingsIcon, ShieldCheck, Tv } from 'lucide-react';
import { useLive, useSettings } from '../hooks';
import { Field, PageHeader, StatusDot, Toggle, useToast } from '../components/ui';
import { openOutputWindow } from '../components/media';
import { saveSettings } from '../../shared/library';
import type { Settings } from '../../shared/types';
import { formatBytes } from '../../shared/utils';

const PRESETS = [
  { label: '1080 × 1920 (Full HD vertical)', w: 1080, h: 1920 },
  { label: '720 × 1280 (HD vertical)', w: 720, h: 1280 },
  { label: '540 × 960 (leve)', w: 540, h: 960 },
  { label: '1440 × 2560 (2K vertical)', w: 1440, h: 2560 },
];

export function SettingsPage() {
  const [saved] = useSettings();
  const [s, setS] = useState<Settings>(saved);
  const [live, send] = useLive();
  const toast = useToast();
  const [storage, setStorage] = useState<{ usage: number; quota: number; persisted: boolean } | null>(null);
  useEffect(() => setS(saved), [saved]);
  useEffect(() => {
    (async () => {
      const est = await navigator.storage?.estimate?.();
      const persisted = (await navigator.storage?.persisted?.()) ?? false;
      setStorage({ usage: est?.usage ?? 0, quota: est?.quota ?? 0, persisted });
    })();
  }, []);

  const dirty = JSON.stringify(s) !== JSON.stringify(saved);
  const preset = PRESETS.find((p) => p.w === s.width && p.h === s.height);
  const obsUrl = `${s.bridgeUrl.replace(/\/+$/, '')}/output`;

  const save = async () => {
    const w = Math.round(s.width), h = Math.round(s.height);
    if (!(w >= 144 && w <= 4096 && h >= 144 && h <= 4096)) return toast('error', 'Resolução inválida (144–4096 px).');
    await saveSettings({ ...s, width: w, height: h, bridgeUrl: s.bridgeUrl.trim() || 'http://127.0.0.1:17890' });
    send({ type: 'reloadSettings' });
    toast('success', 'Configurações salvas e aplicadas às saídas.');
  };

  return (
    <div className="max-w-5xl">
      <PageHeader icon={<SettingsIcon />} title="Configurações" subtitle="Integração com o OBS, saída de vídeo e preferências." actions={<button className="btn-primary" onClick={save} disabled={!dirty}><Save size={16} /> Salvar alterações</button>} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Section icon={<Server size={18} />} title="LiveFlow Bridge (OBS)">
          <Toggle checked={s.bridgeEnabled} onChange={(bridgeEnabled) => setS({ ...s, bridgeEnabled })} label="Usar o Bridge local" hint="Servidor Node.js no seu computador que entrega a saída ao OBS." />
          <Field label="Endereço do Bridge"><input className="input font-mono" value={s.bridgeUrl} onChange={(e) => setS({ ...s, bridgeUrl: e.target.value })} /></Field>
          <div className="flex items-center justify-between rounded-xl border border-ink-700 bg-ink-900/60 px-3 py-2.5 text-sm">
            <span className="flex items-center gap-2"><StatusDot ok={live.bridge.connected} pulse={live.bridge.connected} /> {live.bridge.connected ? `Conectado${live.bridge.version ? ` (v${live.bridge.version})` : ''}` : 'Desconectado'}</span>
            <span className="text-xs text-ink-400">{live.outputs.filter((o) => o.kind === 'bridge').length} saída(s) · {live.outputs.filter((o) => o.isObs).length} OBS</span>
          </div>
          {!live.bridge.connected && live.bridge.error && s.bridgeEnabled && <div className="text-xs text-amber-300">{live.bridge.error}</div>}
          {live.bridge.sync && <div className="text-xs text-ink-400">Copiando mídia: {live.bridge.sync.done}/{live.bridge.sync.total}</div>}
          <div className="flex flex-wrap gap-2">
            <button className="btn-ghost px-3 py-2 text-xs" onClick={() => send({ type: 'reconnectBridge' })}><RefreshCw size={14} /> Reconectar</button>
            <button className="btn-ghost px-3 py-2 text-xs" onClick={() => send({ type: 'syncBridge' })} disabled={!live.bridge.connected}><HardDrive size={14} /> Sincronizar mídia agora</button>
          </div>
          <Field label="URL do Browser Source (OBS)">
            <div className="flex gap-2">
              <input className="input font-mono text-hot-300" readOnly value={obsUrl} onFocus={(e) => e.target.select()} />
              <button className="btn-ghost px-3" onClick={() => { navigator.clipboard.writeText(obsUrl); toast('success', 'URL copiada.'); }}><Copy size={15} /></button>
            </div>
          </Field>
        </Section>

        <Section icon={<Tv size={18} />} title="Saída de vídeo">
          <Field label="Resolução da transmissão (9:16)">
            <select className="input" value={preset ? `${preset.w}x${preset.h}` : 'custom'} onChange={(e) => { const p = PRESETS.find((x) => `${x.w}x${x.h}` === e.target.value); if (p) setS({ ...s, width: p.w, height: p.h }); else setS({ ...s }); }}>
              {PRESETS.map((p) => <option key={p.label} value={`${p.w}x${p.h}`}>{p.label}</option>)}
              <option value="custom">Personalizada…</option>
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Largura (px)"><input type="number" className="input" value={s.width} onChange={(e) => setS({ ...s, width: Number(e.target.value) })} /></Field>
            <Field label="Altura (px)"><input type="number" className="input" value={s.height} onChange={(e) => setS({ ...s, height: Number(e.target.value) })} /></Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Enquadramento">
              <select className="input" value={s.fit} onChange={(e) => setS({ ...s, fit: e.target.value as Settings['fit'] })}>
                <option value="cover">Preencher (corta bordas)</option>
                <option value="contain">Ajustar (sem cortes)</option>
              </select>
            </Field>
            <Field label="Cor de fundo">
              <div className="flex gap-2"><input type="color" className="h-[42px] w-12 cursor-pointer rounded-lg border border-ink-700 bg-ink-900" value={s.background} onChange={(e) => setS({ ...s, background: e.target.value })} /><input className="input font-mono" value={s.background} onChange={(e) => setS({ ...s, background: e.target.value })} /></div>
            </Field>
          </div>
          <Toggle checked={s.showOverlay} onChange={(showOverlay) => setS({ ...s, showOverlay })} label="Mostrar nome e preço do produto" hint="Etiqueta elegante sobre o vídeo na saída." />
          {s.showOverlay && (
            <Field label="Posição da etiqueta">
              <select className="input" value={s.overlayPosition} onChange={(e) => setS({ ...s, overlayPosition: e.target.value as Settings['overlayPosition'] })}>
                <option value="bottom">Embaixo</option>
                <option value="top">Em cima</option>
              </select>
            </Field>
          )}
          <Field label="Texto da tela de espera (opcional)"><input className="input" value={s.idleText} placeholder="Ex.: Já voltamos! 💜" onChange={(e) => setS({ ...s, idleText: e.target.value })} /></Field>
          <button className="btn-ghost px-3 py-2 text-xs" onClick={() => openOutputWindow(s.width, s.height)}><MonitorPlay size={14} /> Abrir janela de saída (teste)</button>
        </Section>

        <Section icon={<ShieldCheck size={18} />} title="Reprodução e segurança">
          <Field label="Intervalo padrão entre conteúdos (segundos)"><input type="number" min={0} max={600} className="input" value={s.defaultIntervalSec} onChange={(e) => setS({ ...s, defaultIntervalSec: Math.max(0, Number(e.target.value) || 0) })} /></Field>
          <Toggle checked={s.skipOnError} onChange={(skipOnError) => setS({ ...s, skipOnError })} label="Pular itens com erro automaticamente" hint="Se um vídeo/áudio não puder ser reproduzido, avança para o próximo após 1,5 s." />
          <Toggle checked={s.confirmDeletes} onChange={(confirmDeletes) => setS({ ...s, confirmDeletes })} label="Confirmar antes de excluir" hint="Recomendado. Evita perda acidental de arquivos." />
          <div className="rounded-xl border border-ink-700 bg-ink-900/60 p-3 text-xs text-ink-400">
            O LiveFlow não pede nem armazena senha do TikTok e não usa APIs privadas. Seus arquivos ficam apenas neste computador (IndexedDB do Chrome e a pasta local do Bridge).
          </div>
        </Section>

        <Section icon={<HardDrive size={18} />} title="Armazenamento local">
          {storage ? (
            <>
              <div className="text-sm text-ink-300">Em uso: <b className="text-white">{formatBytes(storage.usage)}</b>{storage.quota ? ` de ${formatBytes(storage.quota)} disponíveis` : ''}</div>
              <div className="h-2 overflow-hidden rounded-full bg-ink-700"><div className="h-full bg-gradient-to-r from-brand-500 to-hot-500" style={{ width: `${storage.quota ? Math.max(1, (storage.usage / storage.quota) * 100) : 0}%` }} /></div>
              <div className="flex items-center justify-between text-xs text-ink-400">
                <span>Armazenamento persistente: {storage.persisted ? 'sim ✅' : 'padrão'}</span>
                {!storage.persisted && <button className="text-brand-300 hover:underline" onClick={async () => { const ok = await navigator.storage.persist(); setStorage({ ...storage, persisted: ok }); toast(ok ? 'success' : 'info', ok ? 'Armazenamento persistente ativado.' : 'O Chrome não concedeu agora; a extensão já usa armazenamento ilimitado.'); }}>Solicitar</button>}
              </div>
            </>
          ) : <div className="text-sm text-ink-400">Calculando…</div>}
          <div className="text-xs text-ink-500">Os dados ficam salvos mesmo após fechar o navegador. Remover a extensão apaga a biblioteca.</div>
        </Section>
      </div>

      <div className="card mt-5 p-6">
        <h2 className="mb-4 flex items-center gap-2 text-lg font-bold text-white"><MonitorPlay className="text-brand-400" /> Como configurar o OBS</h2>
        <ol className="space-y-3 text-sm text-ink-300">
          <Step n={1}>Abra o <b>LiveFlow Bridge</b>: na pasta <code className="text-hot-300">liveflow/bridge</code> execute <code className="text-hot-300">npm install</code> (só na primeira vez) e <code className="text-hot-300">npm start</code>. O status acima deve ficar “Conectado”.</Step>
          <Step n={2}>No OBS, em <b>Configurações › Vídeo</b>, defina a resolução base e de saída como <b>{s.width}×{s.height}</b> (vertical 9:16).</Step>
          <Step n={3}>Na cena, clique em <b>+ › Navegador</b> (Browser Source). URL: <code className="text-hot-300">{obsUrl}</code>, Largura <b>{s.width}</b>, Altura <b>{s.height}</b>.</Step>
          <Step n={4}>Marque <b>“Controlar áudio via OBS”</b> para o som do vídeo/áudio entrar na mixagem. Deixe desmarcado “Desligar fonte quando não estiver visível”.</Step>
          <Step n={5}>Use o <b>Painel da Live</b> para tocar. O OBS aparece como conectado no Dashboard. Transmita para o TikTok pelo OBS (chave de transmissão/LIVE Studio) normalmente.</Step>
          <Step n={6}>Alternativa sem Bridge: abra a <b>janela de saída</b> e use <b>Captura de janela</b> no OBS (o áudio pode ser capturado com “Captura de áudio do aplicativo”).</Step>
        </ol>
      </div>
    </div>
  );
}

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="card space-y-4 p-5">
      <h2 className="flex items-center gap-2 font-semibold text-white"><span className="text-brand-400">{icon}</span>{title}</h2>
      {children}
    </div>
  );
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand-500 to-hot-500 text-xs font-bold text-white">{n}</span>
      <span>{children}</span>
    </li>
  );
}
