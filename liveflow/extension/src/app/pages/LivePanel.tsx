import { useMemo, useState, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowUp,
  AudioLines,
  Clapperboard,
  Copy,
  ExternalLink,
  Keyboard,
  ListPlus,
  ListX,
  MonitorPlay,
  Package,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  RotateCcw,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Square,
  Timer,
  Volume2,
  VolumeX,
  X,
  FastForward,
} from 'lucide-react';
import { useHotkeys, useLive, useNow, useSettings, useStore } from '../hooks';
import { Slider, StatusDot, Toggle, useToast } from '../components/ui';
import { Thumb, openLivePanelWindow, openOutputWindow } from '../components/media';
import { entryLabel } from './Playlists';
import { STATUS_LABEL } from './live/status';
import { formatDuration, formatPrice } from '../../shared/utils';

export function LivePanel({ popout }: { popout: boolean }) {
  const [live, send] = useLive();
  const [settings] = useSettings();
  const { items: products } = useStore('products');
  const { items: videos } = useStore('videos');
  const { items: audios } = useStore('audios');
  const { items: playlists } = useStore('playlists');
  const toast = useToast();
  const [showKeys, setShowKeys] = useState(false);
  const now = useNow(250, live.status === 'interval');

  const cur = live.current;
  const curProduct = products.find((p) => p.id === cur?.productId);
  const isPlaying = live.status === 'playing' || live.status === 'loading';
  const obs = live.outputs.filter((o) => o.isObs);
  const windows = live.outputs.filter((o) => o.kind === 'window');
  const bridgeOuts = live.outputs.filter((o) => o.kind === 'bridge');
  const needsClick = live.outputs.some((o) => o.needsInteraction);
  const obsUrl = `${live.bridge.url || settings.bridgeUrl}/output`;

  useHotkeys({
    Space: () => send({ type: 'togglePlay' }),
    ArrowRight: () => send({ type: 'next' }),
    n: () => send({ type: 'next' }),
    ArrowLeft: () => send({ type: 'prev' }),
    p: () => send({ type: 'prev' }),
    r: () => send({ type: 'restart' }),
    s: () => send({ type: 'stop' }),
    l: () => send({ type: 'toggleLoopItem' }),
    m: () => send({ type: 'toggleMute' }),
    ArrowUp: () => send({ type: 'setVolume', volume: Math.min(1, live.volume + 0.05) }),
    ArrowDown: () => send({ type: 'setVolume', volume: Math.max(0, live.volume - 0.05) }),
    ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [String(i + 1), () => send({ type: 'playIndex', index: i })])),
  });

  const progressPct = live.progress.duration ? Math.min(100, (live.progress.time / live.progress.duration) * 100) : 0;
  const audioPct = live.progress.audioDuration ? Math.min(100, (live.progress.audioTime / live.progress.audioDuration) * 100) : 0;
  const intervalLeft = live.intervalEndsAt ? Math.max(0, Math.ceil((live.intervalEndsAt - now) / 1000)) : 0;

  return (
    <div className="space-y-5">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-extrabold tracking-wider ${live.status === 'playing' ? 'bg-gradient-to-r from-hot-600 to-hot-500 text-white shadow-[0_0_30px_-5px_rgba(236,72,153,.7)]' : 'bg-ink-800 text-ink-300'}`}>
            <span className={`h-2.5 w-2.5 rounded-full ${live.status === 'playing' ? 'animate-pulse-dot bg-white' : 'bg-ink-500'}`} />
            {STATUS_LABEL[live.status]}
          </div>
          <h1 className="text-xl font-bold text-white">Painel da Live</h1>
          {live.playlistName && <span className="chip chip-active">Playlist: {live.playlistName}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <OutputBadge ok={obs.length > 0 || bridgeOuts.length > 0} label={obs.length ? `OBS (${obs.length})` : bridgeOuts.length ? `Bridge (${bridgeOuts.length}) · navegador` : live.bridge.connected ? 'OBS: aguardando' : 'Bridge offline'} warn={live.bridge.connected} />
          <OutputBadge ok={windows.length > 0} label={`Janela (${windows.length})`} warn />
          {live.bridge.sync && <span className="text-ink-400">Copiando mídia para o Bridge… {live.bridge.sync.done}/{live.bridge.sync.total}</span>}
          <button className="btn-ghost px-3 py-2 text-xs" onClick={() => openOutputWindow(settings.width, settings.height)}><MonitorPlay size={14} /> Janela de saída</button>
          <button className="btn-ghost px-3 py-2 text-xs" onClick={() => { navigator.clipboard.writeText(obsUrl); toast('success', 'URL do OBS copiada: ' + obsUrl); }}><Copy size={14} /> URL do OBS</button>
          {!popout && <button className="btn-ghost px-3 py-2 text-xs" onClick={openLivePanelWindow}><ExternalLink size={14} /> Abrir em janela</button>}
          <button className="btn-icon" title="Atalhos de teclado" onClick={() => setShowKeys((v) => !v)}><Keyboard size={16} /></button>
        </div>
      </div>

      {needsClick && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-200">
          O navegador bloqueou o som na janela de saída. Clique uma vez na janela de saída para liberar o áudio (no OBS isso não acontece).
        </div>
      )}
      {!live.outputs.length && (
        <div className="rounded-xl border border-ink-700 bg-ink-850 px-4 py-2.5 text-sm text-ink-300">
          Nenhuma saída conectada. Adicione <code className="rounded bg-ink-700 px-1.5 text-hot-300">{obsUrl}</code> como <b>Fonte de navegador</b> no OBS (com o LiveFlow Bridge aberto) ou abra a <button className="font-semibold text-brand-300 hover:underline" onClick={() => openOutputWindow(settings.width, settings.height)}>janela de saída</button>.
        </div>
      )}
      {showKeys && (
        <div className="card grid grid-cols-2 gap-x-6 gap-y-1.5 p-4 text-xs text-ink-300 sm:grid-cols-4">
          {[
            ['Espaço', 'Play / Pause'], ['→ ou N', 'Próximo'], ['← ou P', 'Anterior'], ['R', 'Reiniciar'],
            ['S', 'Stop'], ['L', 'Loop do item'], ['M', 'Mudo'], ['↑ / ↓', 'Volume'], ['1–9', 'Tocar item da fila'],
          ].map(([k, d]) => <div key={k}><kbd className="rounded bg-ink-700 px-1.5 py-0.5 font-mono text-white">{k}</kbd> {d}</div>)}
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
        <div className="space-y-5">
          {/* Agora no ar */}
          <div className="card overflow-hidden">
            <div className="flex gap-5 p-5">
              <div className="relative aspect-[9/16] w-32 shrink-0 overflow-hidden rounded-2xl bg-black sm:w-40">
                <Thumb blobId={cur?.thumbId ?? cur?.coverId} kind={cur?.videoId ? 'video' : 'product'} className="h-full w-full" rounded="rounded-none" />
                {live.status === 'playing' && <span className="badge absolute left-2 top-2 bg-hot-500 text-white">● AO VIVO</span>}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold uppercase tracking-wider text-ink-400">Agora no ar</div>
                <div className="mt-1 truncate text-2xl font-extrabold text-white">{cur?.title ?? 'Nada no ar'}</div>
                {cur?.price && <div className="text-xl font-bold text-hot-300">{cur.price}</div>}
                <div className="mt-4 space-y-3">
                  <ProgressRow icon={<Clapperboard size={14} />} label={cur?.videoName ?? 'sem vídeo'} pct={cur?.videoId ? progressPct : 0} time={cur?.videoId ? live.progress.time : null} duration={cur?.videoId ? live.progress.duration : null} />
                  <ProgressRow icon={<AudioLines size={14} />} label={cur?.audioName ? `${cur.audioName}${live.withAudio ? '' : ' (desativado)'}` : 'sem áudio'} pct={cur?.audioId ? audioPct : 0} time={cur?.audioId ? live.progress.audioTime : null} duration={cur?.audioId ? live.progress.audioDuration : null} accent />
                </div>
                {cur?.audioId && live.withAudio && (
                  <div className="mt-3 flex gap-2">
                    <button className="btn-ghost px-3 py-1.5 text-xs" onClick={() => send({ type: 'audio', action: live.progress.audioPlaying ? 'pause' : 'play' })}>
                      {live.progress.audioPlaying ? <Pause size={13} /> : <Play size={13} />} Áudio
                    </button>
                    <button className="btn-ghost px-3 py-1.5 text-xs" onClick={() => send({ type: 'audio', action: 'restart' })}><RotateCcw size={13} /> Reiniciar áudio</button>
                    {cur.audioManual && !live.progress.audioPlaying && <span className="self-center text-xs text-amber-300">Áudio manual: clique em “Áudio” para iniciar</span>}
                  </div>
                )}
                {live.status === 'interval' && (
                  <div className="mt-3 flex items-center gap-3 rounded-xl bg-brand-500/10 px-3 py-2 text-sm text-brand-200">
                    <Timer size={16} /> Próximo conteúdo em <b>{intervalLeft}s</b>
                    <button className="ml-auto text-xs font-semibold hover:underline" onClick={() => send({ type: 'skipInterval' })}>Pular intervalo</button>
                  </div>
                )}
                {live.status === 'held' && cur && <div className="mt-3 text-xs text-ink-400">Conteúdo terminou. Pressione ▶ ou “Próximo” para continuar.</div>}
              </div>
            </div>
            {curProduct && (curProduct.notes || curProduct.description) && (
              <div className="border-t border-ink-700/60 bg-ink-900/40 px-5 py-3 text-sm">
                {curProduct.description && <div className="text-ink-300">{curProduct.description}</div>}
                {curProduct.notes && <div className="mt-1 text-amber-200/90">📝 {curProduct.notes}</div>}
              </div>
            )}
          </div>

          {/* Controles */}
          <div className="card p-5">
            <div className="grid grid-cols-5 gap-3">
              <Transport label="Anterior" onClick={() => send({ type: 'prev' })}><SkipBack /></Transport>
              <Transport label="Reiniciar" onClick={() => send({ type: 'restart' })} disabled={!cur && !live.queue.length}><RotateCcw /></Transport>
              <button
                onClick={() => send({ type: 'togglePlay' })}
                className="flex flex-col items-center justify-center gap-1 rounded-2xl bg-gradient-to-br from-brand-500 to-hot-500 py-4 text-white shadow-glow transition hover:brightness-110 active:scale-95"
              >
                {isPlaying ? <Pause size={34} /> : <Play size={34} className="ml-1" />}
                <span className="text-xs font-bold tracking-wider">{isPlaying ? 'PAUSE' : 'PLAY'}</span>
              </button>
              <Transport label="Stop" onClick={() => send({ type: 'stop' })}><Square /></Transport>
              <Transport label="Próximo" onClick={() => send({ type: 'next' })} disabled={!live.queue.length}><SkipForward /></Transport>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <ToggleBtn on={live.loopItem} onClick={() => send({ type: 'toggleLoopItem' })} icon={<Repeat1 size={16} />}>Loop do item</ToggleBtn>
              <ToggleBtn on={live.withAudio} onClick={() => send({ type: 'setWithAudio', value: !live.withAudio })} icon={<AudioLines size={16} />}>Vídeo + Áudio</ToggleBtn>
              <div className="flex min-w-[240px] flex-1 items-center gap-3 rounded-xl border border-ink-700 bg-ink-900/60 px-3 py-2">
                <button className={`btn-icon ${live.muted ? 'text-red-300' : ''}`} onClick={() => send({ type: 'toggleMute' })} title="Mudo (M)">
                  {live.muted || live.volume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
                </button>
                <Slider value={live.muted ? 0 : live.volume} onChange={(volume) => send({ type: 'setVolume', volume })} />
                <span className="w-10 text-right text-xs font-semibold text-ink-300">{live.muted ? 'MUDO' : `${Math.round(live.volume * 100)}%`}</span>
              </div>
            </div>
          </div>

          {/* Fila */}
          <div className="card">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-700/60 px-5 py-3">
              <h2 className="font-semibold text-white">Fila de reprodução ({live.queue.length})</h2>
              <div className="flex items-center gap-2">
                <select className="input w-auto py-1.5 text-xs" value="" onChange={(e) => e.target.value && send({ type: 'loadPlaylist', playlistId: e.target.value, autoplay: false })}>
                  <option value="">Carregar playlist…</option>
                  {playlists.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.entries.length})</option>)}
                </select>
                <button className="btn-ghost px-3 py-1.5 text-xs" onClick={() => send({ type: 'clearQueue' })} disabled={!live.queue.length}><ListX size={14} /> Limpar</button>
              </div>
            </div>
            <div className="grid gap-3 border-b border-ink-700/60 px-5 py-3 sm:grid-cols-4">
              <Toggle checked={live.autoAdvance} onChange={(autoAdvance) => send({ type: 'setOptions', options: { autoAdvance } })} label={<span className="flex items-center gap-1.5 text-xs"><FastForward size={13} /> Automático</span>} />
              <Toggle checked={live.repeat} onChange={(repeat) => send({ type: 'setOptions', options: { repeat } })} label={<span className="flex items-center gap-1.5 text-xs"><Repeat size={13} /> Repetir fila</span>} />
              <Toggle checked={live.shuffle} onChange={(shuffle) => send({ type: 'setOptions', options: { shuffle } })} label={<span className="flex items-center gap-1.5 text-xs"><Shuffle size={13} /> Aleatório</span>} />
              <label className="flex items-center justify-between gap-2 text-xs font-medium text-ink-200">
                <span className="flex items-center gap-1.5"><Timer size={13} /> Intervalo (s)</span>
                <input type="number" min={0} max={600} className="input w-20 py-1 text-xs" value={live.intervalSec} onChange={(e) => send({ type: 'setOptions', options: { intervalSec: Math.max(0, Math.min(600, Number(e.target.value) || 0)) } })} />
              </label>
            </div>
            <div className="max-h-[420px] divide-y divide-ink-700/40 overflow-y-auto">
              {live.queue.map((e, i) => {
                const l = entryLabel(e, products, videos, audios);
                const active = i === live.index && !!cur;
                return (
                  <div key={e.uid} className={`group flex items-center gap-3 px-5 py-2 ${active ? 'bg-gradient-to-r from-hot-500/15 to-transparent' : 'hover:bg-ink-800/40'}`}>
                    <span className={`w-6 text-center text-sm font-bold ${active ? 'text-hot-300' : 'text-ink-500'}`}>{active && isPlaying ? '▶' : i + 1}</span>
                    <Thumb blobId={l.thumb} kind={l.kind} className="h-11 w-8 shrink-0" rounded="rounded-md" />
                    <button className="min-w-0 flex-1 text-left" onDoubleClick={() => send({ type: 'playIndex', index: i })}>
                      <div className={`truncate text-sm font-semibold ${l.missing ? 'text-red-300' : active ? 'text-white' : 'text-ink-200'}`}>{l.title}</div>
                      <div className="truncate text-xs text-ink-500">{l.sub} · {formatDuration(l.duration)}</div>
                    </button>
                    <button className="btn-icon text-hot-300" title="Tocar agora" onClick={() => send({ type: 'playIndex', index: i })}><Play size={15} /></button>
                    <button className="btn-icon opacity-0 group-hover:opacity-100" onClick={() => send({ type: 'move', from: i, to: i - 1 })} disabled={i === 0}><ArrowUp size={14} /></button>
                    <button className="btn-icon opacity-0 group-hover:opacity-100" onClick={() => send({ type: 'move', from: i, to: i + 1 })} disabled={i === live.queue.length - 1}><ArrowDown size={14} /></button>
                    <button className="btn-icon opacity-0 hover:text-red-300 group-hover:opacity-100" onClick={() => send({ type: 'removeAt', index: i })}><X size={14} /></button>
                  </div>
                );
              })}
              {!live.queue.length && <div className="p-8 text-center text-sm text-ink-400">A fila está vazia. Adicione produtos pelo painel ao lado ou carregue uma playlist.</div>}
            </div>
          </div>
        </div>

        <Picker
          products={products.filter((p) => p.active)}
          videos={videos}
          audios={audios}
          onPlay={(entry, name) => { send({ type: 'playNow', entry }); toast('info', `"${name}" no ar.`); }}
          onQueue={(entry, name) => { send({ type: 'enqueue', entries: [entry] }); toast('success', `"${name}" adicionado à fila.`); }}
        />
      </div>
    </div>
  );
}

type PickEntry = { productId?: string; videoId?: string; audioId?: string };

function Picker({ products, videos, audios, onPlay, onQueue }: { products: import('../../shared/types').Product[]; videos: import('../../shared/types').VideoItem[]; audios: import('../../shared/types').AudioItem[]; onPlay: (e: PickEntry, name: string) => void; onQueue: (e: PickEntry, name: string) => void }) {
  const [tab, setTab] = useState<'products' | 'videos' | 'audios'>('products');
  const [q, setQ] = useState('');
  const ql = q.toLowerCase();
  const rows = useMemo(() => {
    if (tab === 'products')
      return products.filter((p) => !ql || p.name.toLowerCase().includes(ql) || p.category.toLowerCase().includes(ql)).map((p) => ({ key: p.id, name: p.name, sub: [formatPrice(p.price), p.category].filter(Boolean).join(' · '), thumb: p.coverBlobId ?? videos.find((v) => v.id === p.videoId)?.thumbId ?? null, kind: 'product' as const, entry: { productId: p.id } }));
    if (tab === 'videos')
      return videos.filter((v) => !ql || v.name.toLowerCase().includes(ql)).map((v) => ({ key: v.id, name: v.name, sub: formatDuration(v.duration), thumb: v.thumbId, kind: 'video' as const, entry: { videoId: v.id } }));
    return audios.filter((a) => !ql || a.name.toLowerCase().includes(ql)).map((a) => ({ key: a.id, name: a.name, sub: formatDuration(a.duration), thumb: null, kind: 'audio' as const, entry: { audioId: a.id } }));
  }, [tab, ql, products, videos, audios]);

  return (
    <div className="card flex h-fit max-h-[calc(100vh-120px)] flex-col xl:sticky xl:top-4">
      <div className="flex gap-1 border-b border-ink-700/60 p-2">
        {([['products', 'Produtos', <Package key="p" size={14} />], ['videos', 'Vídeos', <Clapperboard key="v" size={14} />], ['audios', 'Áudios', <AudioLines key="a" size={14} />]] as const).map(([k, label, icon]) => (
          <button key={k} onClick={() => setTab(k)} className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${tab === k ? 'bg-brand-500/20 text-white' : 'text-ink-400 hover:text-white'}`}>{icon} {label}</button>
        ))}
      </div>
      <div className="p-3">
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
          <input className="input py-2 pl-9" placeholder="Buscar…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <div className="flex-1 space-y-1.5 overflow-y-auto px-3 pb-3">
        {rows.map((r) => (
          <div key={r.key} className="group flex items-center gap-3 rounded-xl border border-transparent p-2 transition hover:border-ink-700 hover:bg-ink-800/60">
            <Thumb blobId={r.thumb} kind={r.kind} className="h-14 w-10 shrink-0" rounded="rounded-lg" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-white">{r.name}</div>
              <div className="truncate text-xs text-ink-400">{r.sub}</div>
            </div>
            <button className="btn-icon text-ink-400" title="Adicionar à fila" onClick={() => onQueue(r.entry, r.name)}><ListPlus size={17} /></button>
            <button className="flex items-center gap-1 rounded-lg bg-gradient-to-r from-brand-500 to-hot-500 px-2.5 py-1.5 text-xs font-bold text-white transition hover:brightness-110 active:scale-95" title="Colocar no ar agora" onClick={() => onPlay(r.entry, r.name)}>
              <Radio size={13} /> No ar
            </button>
          </div>
        ))}
        {!rows.length && <div className="py-8 text-center text-xs text-ink-400">Nada encontrado.</div>}
      </div>
    </div>
  );
}

function Transport({ label, onClick, children, disabled }: { label: string; onClick: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button className="transport py-4 [&>svg]:h-7 [&>svg]:w-7" onClick={onClick} disabled={disabled}>
      {children}
      <span className="text-[11px] font-bold uppercase tracking-wider">{label}</span>
    </button>
  );
}

function ToggleBtn({ on, onClick, icon, children }: { on: boolean; onClick: () => void; icon: ReactNode; children: ReactNode }) {
  return (
    <button onClick={onClick} className={`btn px-3.5 py-2.5 ${on ? 'border border-brand-500/60 bg-brand-500/20 text-brand-200' : 'border border-ink-700 bg-ink-800 text-ink-300 hover:text-white'}`}>
      {icon} {children} <span className={`ml-1 text-[10px] font-bold ${on ? 'text-brand-300' : 'text-ink-500'}`}>{on ? 'ON' : 'OFF'}</span>
    </button>
  );
}

function ProgressRow({ icon, label, pct, time, duration, accent }: { icon: ReactNode; label: string; pct: number; time: number | null; duration: number | null; accent?: boolean }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-3 text-xs">
        <span className="flex min-w-0 items-center gap-1.5 text-ink-300"><span className="text-brand-400">{icon}</span><span className="truncate">{label}</span></span>
        <span className="shrink-0 font-mono text-ink-400">{time != null ? `${formatDuration(time)} / ${formatDuration(duration)}` : ''}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-ink-700">
        <div className={`h-full rounded-full transition-[width] duration-500 ease-linear ${accent ? 'bg-gradient-to-r from-hot-500 to-hot-300' : 'bg-gradient-to-r from-brand-500 to-brand-300'}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function OutputBadge({ ok, label, warn }: { ok: boolean; label: string; warn?: boolean }) {
  return (
    <span className="flex items-center gap-1.5 rounded-lg border border-ink-700 bg-ink-850 px-2.5 py-1.5 font-semibold text-ink-300">
      <StatusDot ok={ok} warn={warn} pulse={ok} /> {label}
    </span>
  );
}
