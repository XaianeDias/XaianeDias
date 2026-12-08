import { AudioLines, Clapperboard, ExternalLink, ListMusic, MonitorPlay, Package, Radio, Settings as SettingsIcon, Wifi, WifiOff } from 'lucide-react';
import type { ReactNode } from 'react';
import { navigate, useLive, useSettings, useStore } from '../hooks';
import { StatusDot } from '../components/ui';
import { Thumb, openLivePanelWindow, openOutputWindow } from '../components/media';
import { formatDuration } from '../../shared/utils';
import { STATUS_LABEL } from './live/status';

export function Dashboard() {
  const videos = useStore('videos');
  const audios = useStore('audios');
  const products = useStore('products');
  const playlists = useStore('playlists');
  const [live] = useLive();
  const [settings] = useSettings();
  const cur = live.current;
  const obsOutputs = live.outputs.filter((o) => o.isObs).length;
  const bridgeOutputs = live.outputs.filter((o) => o.kind === 'bridge').length;
  const windowOutputs = live.outputs.filter((o) => o.kind === 'window').length;

  return (
    <div>
      <div className="relative mb-8 overflow-hidden rounded-3xl border border-ink-700/70 bg-gradient-to-br from-brand-600/25 via-ink-850 to-hot-600/20 p-7">
        <div className="absolute -right-16 -top-16 h-64 w-64 rounded-full bg-hot-500/20 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-6">
          <div>
            <div className="mb-1 text-sm font-semibold text-brand-300">Olá! 👋 Este é o LiveFlow</div>
            <h1 className="text-3xl font-extrabold tracking-tight text-white">Sua central de controle da live</h1>
            <p className="mt-2 max-w-xl text-sm text-ink-300">
              Cadastre produtos com vídeo e áudio de apresentação, monte a fila e controle tudo o que aparece no OBS em tempo real.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <button className="btn-primary px-6 py-3.5 text-base" onClick={() => navigate('/live')}>
              <Radio size={20} /> Abrir painel de transmissão
            </button>
            <button className="btn-ghost py-3.5" onClick={openLivePanelWindow} title="Abre o painel em uma janela separada">
              <ExternalLink size={18} /> Em nova janela
            </button>
          </div>
        </div>
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={<Clapperboard />} label="Vídeos cadastrados" value={videos.items.length} onClick={() => navigate('/videos')} />
        <StatCard icon={<AudioLines />} label="Áudios cadastrados" value={audios.items.length} onClick={() => navigate('/audios')} />
        <StatCard icon={<Package />} label="Produtos cadastrados" value={products.items.length} sub={`${products.items.filter((p) => p.active).length} ativos`} onClick={() => navigate('/products')} />
        <div className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-sm font-medium text-ink-300">Conexão com o OBS</span>
            {live.bridge.connected ? <Wifi className="text-emerald-400" size={20} /> : <WifiOff className="text-red-400" size={20} />}
          </div>
          <div className="flex items-center gap-2 text-lg font-bold text-white">
            <StatusDot ok={obsOutputs > 0} warn={live.bridge.connected} pulse={obsOutputs > 0} />
            {obsOutputs > 0 ? 'OBS conectado' : live.bridge.connected ? 'Aguardando OBS' : settings.bridgeEnabled ? 'Bridge offline' : 'Bridge desativado'}
          </div>
          <div className="mt-1 text-xs text-ink-400">
            Bridge: {live.bridge.connected ? `online (${bridgeOutputs} saída${bridgeOutputs === 1 ? '' : 's'})` : 'offline'} · Janelas: {windowOutputs}
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">Agora no ar</h2>
            <span className={`badge ${live.status === 'playing' ? 'bg-hot-500/20 text-hot-300' : 'bg-ink-700 text-ink-300'}`}>{STATUS_LABEL[live.status]}</span>
          </div>
          {cur ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <NowCard
                icon={<Clapperboard size={16} />}
                title="Vídeo em reprodução"
                name={cur.videoName ?? '— sem vídeo —'}
                thumb={<Thumb blobId={cur.thumbId ?? cur.coverId} kind="video" className="h-20 w-14 shrink-0" />}
                meta={cur.videoName ? `${formatDuration(live.progress.time)} / ${formatDuration(live.progress.duration)}` : ''}
              />
              <NowCard
                icon={<AudioLines size={16} />}
                title="Áudio em reprodução"
                name={cur.audioName ?? '— sem áudio —'}
                thumb={<Thumb blobId={null} kind="audio" className="h-20 w-14 shrink-0" />}
                meta={cur.audioName ? `${live.progress.audioPlaying ? 'tocando' : 'pausado'} · ${formatDuration(live.progress.audioTime)} / ${formatDuration(live.progress.audioDuration)}` : ''}
              />
              <div className="text-sm text-ink-400 sm:col-span-2">
                Produto: <span className="font-semibold text-white">{cur.title}</span> {cur.price && <span className="text-hot-300">· {cur.price}</span>}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-ink-700 p-8 text-center text-sm text-ink-400">
              Nada no ar agora. Abra o <button className="font-semibold text-brand-300 hover:underline" onClick={() => navigate('/live')}>Painel da Live</button> para começar.
            </div>
          )}
          <div className="mt-4 text-xs text-ink-500">Fila: {live.queue.length} item(ns){live.playlistName ? ` · Playlist "${live.playlistName}"` : ''}</div>
        </div>

        <div className="card p-5">
          <h2 className="mb-4 text-base font-semibold text-white">Atalhos</h2>
          <div className="grid grid-cols-2 gap-2.5">
            <Shortcut icon={<Package />} label="Produtos" onClick={() => navigate('/products')} />
            <Shortcut icon={<Clapperboard />} label="Vídeos" onClick={() => navigate('/videos')} />
            <Shortcut icon={<AudioLines />} label="Áudios" onClick={() => navigate('/audios')} />
            <Shortcut icon={<ListMusic />} label={`Playlists (${playlists.items.length})`} onClick={() => navigate('/playlists')} />
            <Shortcut icon={<MonitorPlay />} label="Janela de saída" onClick={() => openOutputWindow(settings.width, settings.height)} />
            <Shortcut icon={<SettingsIcon />} label="Configurar OBS" onClick={() => navigate('/settings')} />
          </div>
        </div>
      </div>
    </div>
  );
}

function StatCard({ icon, label, value, sub, onClick }: { icon: ReactNode; label: string; value: number; sub?: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="card card-hover p-5 text-left">
      <div className="mb-3 flex items-center justify-between text-ink-300">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-brand-400 [&>svg]:h-5 [&>svg]:w-5">{icon}</span>
      </div>
      <div className="text-3xl font-extrabold text-white">{value}</div>
      {sub && <div className="mt-1 text-xs text-ink-400">{sub}</div>}
    </button>
  );
}

function NowCard({ icon, title, name, thumb, meta }: { icon: ReactNode; title: string; name: string; thumb: ReactNode; meta: string }) {
  return (
    <div className="flex gap-3 rounded-xl border border-ink-700 bg-ink-900/60 p-3">
      {thumb}
      <div className="min-w-0">
        <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-400">
          {icon} {title}
        </div>
        <div className="truncate font-semibold text-white">{name}</div>
        <div className="mt-1 text-xs text-ink-400">{meta}</div>
      </div>
    </div>
  );
}

function Shortcut({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex flex-col items-center gap-2 rounded-xl border border-ink-700 bg-ink-900/60 px-2 py-4 text-xs font-medium text-ink-300 transition hover:border-brand-500/50 hover:text-white">
      <span className="text-brand-400 [&>svg]:h-5 [&>svg]:w-5">{icon}</span>
      {label}
    </button>
  );
}
