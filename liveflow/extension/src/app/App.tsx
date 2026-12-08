import { useEffect } from 'react';
import {
  AudioLines,
  Clapperboard,
  LayoutDashboard,
  ListMusic,
  Package,
  Radio,
  Settings as SettingsIcon,
  ExternalLink,
} from 'lucide-react';
import { ConfirmProvider, StatusDot, ToastProvider, useToast } from './components/ui';
import { navigate, useHashRoute, useLive } from './hooks';
import { Dashboard } from './pages/Dashboard';
import { ProductsPage } from './pages/Products';
import { VideosPage } from './pages/Videos';
import { AudiosPage } from './pages/Audios';
import { PlaylistsPage } from './pages/Playlists';
import { LivePanel } from './pages/LivePanel';
import { SettingsPage } from './pages/Settings';
import { openLivePanelWindow } from './components/media';

const NAV = [
  { path: '/', label: 'Dashboard', icon: LayoutDashboard },
  { path: '/products', label: 'Produtos', icon: Package },
  { path: '/videos', label: 'Biblioteca de vídeos', icon: Clapperboard },
  { path: '/audios', label: 'Biblioteca de áudios', icon: AudioLines },
  { path: '/playlists', label: 'Playlists', icon: ListMusic },
  { path: '/live', label: 'Painel da Live', icon: Radio },
  { path: '/settings', label: 'Configurações', icon: SettingsIcon },
];

export function App() {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <Shell />
      </ConfirmProvider>
    </ToastProvider>
  );
}

function Shell() {
  const { path, params } = useHashRoute();
  const popout = params.get('popout') === '1';
  const [live] = useLive();
  const toast = useToast();

  // Erros do motor (ex.: vídeo que não pôde ser reproduzido) viram notificações.
  useEffect(() => {
    if (live.lastError) toast('error', live.lastError.message);
  }, [live.lastError?.at]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const item = NAV.find((n) => n.path === path);
    document.title = item && item.path !== '/' ? `${item.label} · LiveFlow` : 'LiveFlow';
  }, [path]);

  const page = (() => {
    switch (path) {
      case '/products':
        return <ProductsPage />;
      case '/videos':
        return <VideosPage />;
      case '/audios':
        return <AudiosPage />;
      case '/playlists':
        return <PlaylistsPage />;
      case '/live':
        return <LivePanel popout={popout} />;
      case '/settings':
        return <SettingsPage />;
      default:
        return <Dashboard />;
    }
  })();

  if (popout) return <div className="min-h-full p-4 lg:p-6">{page}</div>;

  const onAir = live.status === 'playing';
  const obs = live.outputs.some((o) => o.isObs);
  return (
    <div className="flex h-full">
      <aside className="sticky top-0 flex h-screen w-64 shrink-0 flex-col border-r border-ink-800 bg-ink-950/70 px-3 py-5 backdrop-blur">
        <div className="mb-8 flex items-center gap-3 px-3">
          <img src="./icons/icon48.png" alt="" className="h-9 w-9 rounded-xl" />
          <div>
            <div className="bg-gradient-to-r from-brand-300 to-hot-300 bg-clip-text text-lg font-extrabold tracking-tight text-transparent">LiveFlow</div>
            <div className="text-[11px] font-medium text-ink-400">TikTok Live Assistant</div>
          </div>
        </div>
        <nav className="flex flex-1 flex-col gap-1">
          {NAV.map((n, i) => {
            const active = path === n.path;
            const Icon = n.icon;
            return (
              <a
                key={n.path}
                href={`#${n.path}`}
                className={`group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                  active ? 'bg-gradient-to-r from-brand-500/20 to-hot-500/10 text-white shadow-[inset_2px_0_0_#c084fc]' : 'text-ink-300 hover:bg-ink-800/70 hover:text-white'
                }`}
              >
                <Icon size={18} className={active ? 'text-brand-300' : 'text-ink-400 group-hover:text-brand-300'} />
                <span className="flex-1">{n.label}</span>
                <span className="text-[10px] text-ink-500">{i + 1}</span>
              </a>
            );
          })}
        </nav>
        <div className="card mt-4 space-y-2 p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-ink-400">Status</span>
            <span className={`flex items-center gap-1.5 font-semibold ${onAir ? 'text-hot-300' : 'text-ink-300'}`}>
              <StatusDot ok={onAir} warn={!onAir} pulse={onAir} />
              {onAir ? 'NO AR' : 'Parado'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-ink-400">OBS</span>
            <span className="flex items-center gap-1.5 text-ink-300">
              <StatusDot ok={obs} warn={live.bridge.connected && !obs} />
              {obs ? 'Conectado' : live.bridge.connected ? 'Bridge ok' : 'Desconectado'}
            </span>
          </div>
          <button className="btn-primary mt-1 w-full py-2 text-xs" onClick={openLivePanelWindow}>
            <ExternalLink size={14} /> Abrir painel em janela
          </button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[1400px] p-6 lg:p-8 animate-fade-in" key={path}>
          {page}
        </div>
      </main>
    </div>
  );
}

export { navigate };
