// Análise de arquivos de mídia no navegador: valida se o Chrome consegue
// decodificar, extrai duração/resolução e gera miniatura (JPEG) do vídeo.

export const VIDEO_ACCEPT = 'video/mp4,video/webm,video/quicktime,video/x-matroska,.mp4,.webm,.mov,.m4v,.mkv';
export const AUDIO_ACCEPT = 'audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.opus,.flac,.weba,.webm';
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';

export interface VideoProbe {
  duration: number;
  width: number;
  height: number;
  thumb: Blob | null;
}

export interface AudioProbe {
  duration: number;
}

function guessMime(file: File, kind: 'video' | 'audio'): string {
  if (file.type) return file.type;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const map: Record<string, string> = {
    mp4: 'video/mp4', m4v: 'video/mp4', webm: kind === 'video' ? 'video/webm' : 'audio/webm', mov: 'video/quicktime', mkv: 'video/x-matroska',
    mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', weba: 'audio/webm',
  };
  return map[ext] ?? (kind === 'video' ? 'video/mp4' : 'audio/mpeg');
}

export function mimeOf(file: File, kind: 'video' | 'audio'): string {
  return guessMime(file, kind);
}

const TIMEOUT = 20000;

export function probeVideo(file: Blob): Promise<VideoProbe> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.muted = true;
    v.preload = 'auto';
    v.playsInline = true;
    let settled = false;
    const finish = (err: Error | null, res?: VideoProbe) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      v.removeAttribute('src');
      v.load();
      URL.revokeObjectURL(url);
      if (err) reject(err);
      else resolve(res!);
    };
    const timer = setTimeout(() => finish(new Error('Tempo esgotado ao analisar o vídeo')), TIMEOUT);
    v.onerror = () => finish(new Error('O navegador não consegue reproduzir este vídeo (codec não suportado). Converta para MP4 (H.264/AAC) ou WebM.'));
    v.onloadedmetadata = () => {
      if (!v.videoWidth || !v.videoHeight) {
        finish(new Error('Vídeo sem faixa de imagem decodificável. Converta para MP4 (H.264) ou WebM (VP9).'));
        return;
      }
      const target = isFinite(v.duration) && v.duration > 0 ? Math.min(1, v.duration * 0.1) : 0;
      v.currentTime = target;
    };
    v.onseeked = () => {
      let thumb: Blob | null = null;
      const done = (b: Blob | null) => {
        thumb = b;
        finish(null, { duration: isFinite(v.duration) ? v.duration : 0, width: v.videoWidth, height: v.videoHeight, thumb });
      };
      try {
        const maxW = 360;
        const scale = Math.min(1, maxW / v.videoWidth);
        const c = document.createElement('canvas');
        c.width = Math.round(v.videoWidth * scale);
        c.height = Math.round(v.videoHeight * scale);
        c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
        c.toBlob((b) => done(b), 'image/jpeg', 0.8);
      } catch {
        done(null);
      }
    };
    v.src = url;
  });
}

export function probeAudio(file: Blob): Promise<AudioProbe> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const a = document.createElement('audio');
    a.preload = 'metadata';
    let settled = false;
    const finish = (err: Error | null, res?: AudioProbe) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      a.removeAttribute('src');
      a.load();
      URL.revokeObjectURL(url);
      if (err) reject(err);
      else resolve(res!);
    };
    const timer = setTimeout(() => finish(new Error('Tempo esgotado ao analisar o áudio')), TIMEOUT);
    a.onerror = () => finish(new Error('O navegador não consegue reproduzir este áudio. Use MP3, WAV, M4A (AAC) ou OGG.'));
    a.onloadedmetadata = () => {
      if (isFinite(a.duration)) finish(null, { duration: a.duration });
      else {
        // Alguns arquivos (ex.: WebM/WAV gerados por gravadores) não informam duração de imediato.
        a.ondurationchange = () => isFinite(a.duration) && finish(null, { duration: a.duration });
        a.currentTime = 1e7;
        setTimeout(() => finish(null, { duration: isFinite(a.duration) ? a.duration : 0 }), 3000);
      }
    };
    a.src = url;
  });
}

/** Reduz imagens de capa para no máximo 800px (economiza espaço). */
export async function normalizeImage(file: Blob, max = 800): Promise<Blob> {
  const bmp = await createImageBitmap(file).catch(() => {
    throw new Error('Imagem inválida ou formato não suportado.');
  });
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('Falha ao processar imagem'))), 'image/jpeg', 0.86));
}
