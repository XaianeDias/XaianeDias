import { Film, ImageIcon, Music, Package } from 'lucide-react';
import { useBlobUrl } from '../hooks';

export function Thumb({ blobId, kind, className = '', rounded = 'rounded-xl' }: { blobId: string | null | undefined; kind: 'video' | 'audio' | 'product' | 'image'; className?: string; rounded?: string }) {
  const url = useBlobUrl(blobId);
  const Icon = kind === 'video' ? Film : kind === 'audio' ? Music : kind === 'product' ? Package : ImageIcon;
  return (
    <div className={`relative overflow-hidden bg-gradient-to-br from-ink-700 to-ink-800 ${rounded} ${className}`}>
      {url ? (
        <img src={url} alt="" className="h-full w-full object-cover" draggable={false} />
      ) : (
        <div className="grid h-full w-full place-items-center text-ink-500">
          <Icon size={22} />
        </div>
      )}
    </div>
  );
}

/** Pré-visualização local de um vídeo/áudio (somente no painel, não vai para a live). */
export function MediaPreview({ blobId, kind, loop }: { blobId: string; kind: 'video' | 'audio'; loop?: boolean }) {
  const url = useBlobUrl(blobId);
  if (!url) return <div className="grid h-40 place-items-center text-sm text-ink-400">Carregando…</div>;
  return kind === 'video' ? (
    <video src={url} controls autoPlay loop={loop} className="mx-auto max-h-[62vh] w-auto rounded-xl bg-black" />
  ) : (
    <audio src={url} controls autoPlay loop={loop} className="w-full" />
  );
}

export function openWindow(path: string, width: number, height: number, name: string) {
  const url = chrome.runtime?.getURL ? chrome.runtime.getURL(path) : path;
  if (chrome.windows?.create) {
    chrome.windows.create({ url, type: 'popup', width: Math.round(width), height: Math.round(height), focused: true });
  } else {
    window.open(url, name, `width=${width},height=${height}`);
  }
}

export function openLivePanelWindow() {
  openWindow('app.html#/live?popout=1', 1280, 860, 'liveflow-live');
}

export function openOutputWindow(w: number, h: number) {
  // Janela de saída em 9:16 cabendo na tela (pode ser capturada no OBS via "Captura de janela").
  const maxH = Math.min(screen.availHeight - 40, 960);
  const height = maxH;
  const width = Math.round((maxH - 30) * (w / h));
  openWindow('output.html', width, height, 'liveflow-output');
}
