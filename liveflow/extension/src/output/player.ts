// Player da página de saída (o que os espectadores veem).
// Sem controles administrativos. Vídeo com buffer duplo para trocas sem tela preta,
// áudio de apresentação sincronizado e detecção de término do conteúdo.
import type { OutputCommand, OutputConfig, OutputEvent, OutputItem } from '../shared/protocol';

export interface MediaResolver {
  url(id: string): Promise<string>;
  release(keep: string[]): void;
}

type Emit = (e: OutputEvent) => void;

const LOAD_TIMEOUT = 15000;

export class Player {
  private stage: HTMLDivElement;
  private videos: [HTMLVideoElement, HTMLVideoElement];
  private front = 0;
  private audio: HTMLAudioElement;
  private image: HTMLImageElement;
  private overlay: HTMLDivElement;
  private idle: HTMLDivElement;
  private unlock: HTMLDivElement;

  private item: OutputItem | null = null;
  private pending: { playId: string; autoplay: boolean } | null = null;
  private loadSeq = 0;
  private playing = false;
  private audioActive = false;
  private videoEnded = false;
  private audioEnded = false;
  private finishedSent = false;
  private master = 1;
  private muted = false;
  private config: OutputConfig = { width: 1080, height: 1920, fit: 'cover', background: '#000000', showOverlay: false, overlayPosition: 'bottom', idleText: '' };

  constructor(root: HTMLElement, private emit: Emit, private media: MediaResolver, private outputId: string) {
    this.stage = el('div', 'lf-stage');
    const mk = () => {
      const v = el('video', 'lf-video') as HTMLVideoElement;
      v.playsInline = true;
      v.preload = 'auto';
      v.disablePictureInPicture = true;
      v.addEventListener('ended', () => this.onVideoEnded(v));
      v.addEventListener('error', () => this.onMediaError(v, 'vídeo'));
      return v;
    };
    this.videos = [mk(), mk()];
    this.audio = this.mkAudio();
    this.image = el('img', 'lf-image') as HTMLImageElement;
    this.overlay = el('div', 'lf-overlay');
    this.idle = el('div', 'lf-idle');
    this.unlock = el('div', 'lf-unlock');
    this.unlock.textContent = 'Clique aqui para liberar o áudio';
    this.unlock.addEventListener('click', () => this.retryWithSound());
    this.stage.append(this.videos[0], this.videos[1], this.image, this.overlay, this.idle, this.unlock, this.audio);
    root.append(this.stage);
    this.applyConfig();
    this.showIdle(true);
    setInterval(() => this.tick(), 500);
    setInterval(() => this.driftCorrect(), 1000);
  }

  private mkAudio(): HTMLAudioElement {
    const a = el('audio', '') as HTMLAudioElement;
    a.preload = 'auto';
    a.addEventListener('ended', () => {
      if (a !== this.audio) return;
      this.audioEnded = true;
      this.checkFinished();
    });
    a.addEventListener('error', () => {
      if (a === this.audio) this.onMediaError(a, 'áudio');
    });
    return a;
  }

  get playId() {
    return this.item?.playId ?? null;
  }

  handle(cmd: OutputCommand) {
    switch (cmd.type) {
      case 'config':
        this.config = cmd.config;
        this.applyConfig();
        this.renderOverlay();
        break;
      case 'load':
        void this.load(cmd.item, cmd.autoplay, cmd.startAt ?? 0);
        break;
      case 'play':
        this.play();
        break;
      case 'pause':
        this.pause();
        break;
      case 'stop':
        this.stop();
        break;
      case 'restart':
        this.restart();
        break;
      case 'volume':
        this.master = cmd.master;
        this.muted = cmd.muted;
        this.applyVolume();
        break;
      case 'audio':
        this.audioCmd(cmd.action);
        break;
    }
  }

  private get video() {
    return this.videos[this.front];
  }

  private applyConfig() {
    const c = this.config;
    document.documentElement.style.setProperty('--lf-bg', c.background || '#000');
    document.documentElement.style.setProperty('--lf-ar', `${c.width} / ${c.height}`);
    document.documentElement.style.setProperty('--lf-w', String(c.width));
    document.documentElement.style.setProperty('--lf-h', String(c.height));
    for (const v of this.videos) v.style.objectFit = c.fit;
    this.image.style.objectFit = c.fit;
    this.idle.textContent = c.idleText || '';
  }

  private renderOverlay() {
    const it = this.item;
    const show = !!(this.config.showOverlay && it && (it.title || it.price));
    this.overlay.className = `lf-overlay ${this.config.overlayPosition === 'top' ? 'top' : 'bottom'} ${show ? 'show' : ''}`;
    this.overlay.innerHTML = '';
    if (show && it) {
      const t = el('div', 'lf-title');
      t.textContent = it.title;
      this.overlay.append(t);
      if (it.price) {
        const p = el('div', 'lf-price');
        p.textContent = it.price;
        this.overlay.append(p);
      }
    }
  }

  private showIdle(on: boolean) {
    this.idle.classList.toggle('show', on);
  }

  private async load(item: OutputItem, autoplay: boolean, startAt: number) {
    // Mesmo item já carregado (reconexão): só ajusta posição e estado.
    if (this.item?.playId === item.playId) {
      const v = this.item.video ? this.video : null;
      const t = v ? v.currentTime : this.audio.currentTime;
      if (startAt && Math.abs(t - startAt) > 2) this.seek(startAt);
      if (autoplay && !this.playing) this.play();
      if (!autoplay && this.playing) this.pause();
      return;
    }
    // Mesmo item já sendo carregado (ex.: Bridge e painel reenviando ao reconectar).
    if (this.pending?.playId === item.playId) {
      this.pending.autoplay = autoplay;
      return;
    }
    const seq = ++this.loadSeq;
    const pending = { playId: item.playId, autoplay };
    this.pending = pending;
    const back = this.videos[1 - this.front];
    try {
      const [vUrl, aUrl, iUrl] = await Promise.all([
        item.video ? this.media.url(item.video.id) : Promise.resolve(''),
        item.audio ? this.media.url(item.audio.id) : Promise.resolve(''),
        item.image ? this.media.url(item.image.id) : Promise.resolve(''),
      ]);
      if (seq !== this.loadSeq) return;

      const waits: Promise<void>[] = [];
      if (item.video) {
        back.loop = item.video.loop;
        back.src = vUrl;
        back.load();
        waits.push(waitReady(back, startAt));
      }
      // O áudio atual continua até a troca; o novo é preparado em um elemento temporário.
      const nextAudio = item.audio ? this.mkAudio() : null;
      if (nextAudio && item.audio) {
        nextAudio.loop = item.audio.loop;
        nextAudio.src = aUrl;
        nextAudio.load();
        waits.push(waitReady(nextAudio, item.audio.syncWithVideo ? startAt : 0));
      }
      if (item.image) {
        this.image.src = iUrl;
        waits.push(this.image.decode().catch(() => {}));
      }
      await Promise.all(waits);
      if (seq !== this.loadSeq) {
        // Um carregamento mais novo assumiu o elemento de vídeo reserva; só descarta o áudio.
        if (nextAudio) clearMedia(nextAudio);
        return;
      }
      this.pending = null;

      // ---- Troca (swap) ----
      const old = this.video;
      this.front = 1 - this.front;
      this.item = item;
      this.videoEnded = false;
      this.audioEnded = false;
      this.finishedSent = false;
      this.audioActive = !!item.audio && item.audio.autoplay;
      if (item.video) {
        back.classList.add('front');
        old.classList.remove('front');
      } else {
        old.classList.remove('front');
      }
      old.pause();
      setTimeout(() => clearMedia(old), 50);
      this.image.classList.toggle('show', !item.video && !!item.image);
      if (!item.image) this.image.removeAttribute('src');

      // troca do elemento de áudio (já pré-carregado)
      const oldAudio = this.audio;
      this.audio = nextAudio ?? this.mkAudio();
      this.stage.append(this.audio);
      clearMedia(oldAudio);
      oldAudio.remove();
      this.showIdle(false);
      this.renderOverlay();
      this.applyVolume();
      this.media.release([item.video?.id, item.audio?.id, item.image?.id].filter(Boolean) as string[]);
      if (pending.autoplay) this.play();
      else this.playing = false;
      this.tick();
    } catch (e) {
      if (seq !== this.loadSeq) return;
      this.pending = null;
      this.emit({ type: 'error', outputId: this.outputId, playId: item.playId, message: `Não foi possível reproduzir "${item.title}": ${(e as Error).message}` });
    }
  }

  private play() {
    if (this.pending) this.pending.autoplay = true;
    if (!this.item) return;
    this.playing = true;
    if (this.item.video) this.safePlay(this.video);
    if (this.item.audio && this.audioActive && !this.audioEnded) {
      if (this.item.audio.syncWithVideo && this.item.video) this.alignAudio();
      this.safePlay(this.audio);
    }
  }

  private pause() {
    if (this.pending) this.pending.autoplay = false;
    this.playing = false;
    this.video.pause();
    this.audio.pause();
    this.tick();
  }

  private stop() {
    this.loadSeq++;
    this.pending = null;
    this.playing = false;
    this.item = null;
    for (const v of this.videos) {
      v.pause();
      v.classList.remove('front');
      clearMedia(v);
    }
    clearMedia(this.audio);
    this.image.classList.remove('show');
    this.image.removeAttribute('src');
    this.renderOverlay();
    this.showIdle(true);
    this.media.release([]);
    this.unlock.classList.remove('show');
  }

  private restart() {
    if (!this.item) return;
    this.videoEnded = false;
    this.audioEnded = false;
    this.finishedSent = false;
    if (this.item.audio?.autoplay) this.audioActive = true;
    this.seek(0);
    this.play();
  }

  private seek(t: number) {
    if (this.item?.video) this.video.currentTime = t;
    if (this.item?.audio) this.audio.currentTime = this.item.audio.syncWithVideo || !this.item.video ? Math.min(t, this.audio.duration || t) : 0;
  }

  private audioCmd(action: 'play' | 'pause' | 'restart') {
    if (!this.item?.audio) return;
    if (action === 'pause') {
      this.audioActive = false;
      this.audio.pause();
      this.checkFinished();
      return;
    }
    this.audioActive = true;
    this.audioEnded = false;
    this.finishedSent = false;
    if (action === 'restart') this.audio.currentTime = 0;
    else if (this.item.audio.syncWithVideo && this.item.video) this.alignAudio();
    if (this.playing) this.safePlay(this.audio);
  }

  private alignAudio() {
    const v = this.video;
    const a = this.audio;
    if (!a.duration || !isFinite(a.duration)) return;
    if (this.item?.audio?.loop || this.item?.video?.loop) return;
    if (v.currentTime < a.duration - 0.2) a.currentTime = v.currentTime;
  }

  /** Corrige desvios entre vídeo e áudio sincronizados (ambos sem loop). */
  private driftCorrect() {
    const it = this.item;
    if (!it?.video || !it.audio?.syncWithVideo || !this.playing || !this.audioActive) return;
    if (it.video.loop || it.audio.loop) return;
    const v = this.video;
    const a = this.audio;
    if (a.paused || v.paused || v.ended || a.ended) return;
    if (v.currentTime >= (a.duration || 0) - 0.5) return;
    if (Math.abs(v.currentTime - a.currentTime) > 0.25) a.currentTime = v.currentTime;
  }

  private safePlay(m: HTMLMediaElement) {
    const p = m.play();
    if (p) {
      p.then(() => {
        if (m === this.video && !this.muted && m.muted && !this.needsUnlock) m.muted = false;
      }).catch((err: DOMException) => {
        if (err?.name === 'NotAllowedError') {
          // Política de autoplay: segue com vídeo mudo e pede um clique para liberar o som.
          this.needsUnlock = true;
          this.unlock.classList.add('show');
          this.emit({ type: 'needsInteraction', outputId: this.outputId });
          if (m instanceof HTMLVideoElement) {
            m.muted = true;
            m.play().catch(() => {});
          }
        }
      });
    }
  }

  private needsUnlock = false;

  private retryWithSound() {
    this.needsUnlock = false;
    this.unlock.classList.remove('show');
    this.applyVolume();
    if (this.playing) this.play();
  }

  private applyVolume() {
    const it = this.item;
    const vVol = (it?.video?.volume ?? 1) * this.master;
    const aVol = (it?.audio?.volume ?? 1) * this.master;
    for (const v of this.videos) {
      v.volume = clamp01(vVol);
      v.muted = this.muted || this.needsUnlock || vVol === 0;
    }
    this.audio.volume = clamp01(aVol);
    this.audio.muted = this.muted;
  }

  private onVideoEnded(v: HTMLVideoElement) {
    if (v !== this.video || !this.item?.video) return;
    this.videoEnded = true;
    this.checkFinished();
  }

  /** Item termina quando todas as faixas sem loop (e ativas) terminaram. */
  private checkFinished() {
    const it = this.item;
    if (!it || this.finishedSent) return;
    const tracks: boolean[] = [];
    if (it.video && !it.video.loop) tracks.push(this.videoEnded);
    if (it.audio && !it.audio.loop && this.audioActive) tracks.push(this.audioEnded);
    if (!tracks.length || tracks.some((t) => !t)) return;
    this.finishedSent = true;
    this.playing = false;
    this.audio.pause();
    this.emit({ type: 'finished', outputId: this.outputId, playId: it.playId });
  }

  private onMediaError(m: HTMLMediaElement, what: string) {
    if (!this.item || !m.getAttribute('src')) return;
    if (m instanceof HTMLVideoElement && m !== this.video) return;
    const code = m.error?.code;
    const reason =
      code === 4 ? 'formato/codec não suportado' : code === 3 ? 'arquivo corrompido' : code === 2 ? 'falha de rede/arquivo indisponível' : 'erro desconhecido';
    this.emit({ type: 'error', outputId: this.outputId, playId: this.item.playId, message: `Falha ao reproduzir ${what} de "${this.item.title}" (${reason}).` });
  }

  private tick() {
    const it = this.item;
    if (!it) return;
    const main: HTMLMediaElement = it.video ? this.video : this.audio;
    this.emit({
      type: 'progress',
      outputId: this.outputId,
      playId: it.playId,
      time: main.currentTime || 0,
      duration: isFinite(main.duration) ? main.duration : 0,
      playing: this.playing && !main.paused,
      audioTime: it.audio ? this.audio.currentTime || 0 : 0,
      audioDuration: it.audio && isFinite(this.audio.duration) ? this.audio.duration : 0,
      audioPlaying: !!it.audio && !this.audio.paused,
    });
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return e;
}

function clamp01(v: number) {
  return Math.min(1, Math.max(0, v));
}

function clearMedia(m: HTMLMediaElement) {
  m.pause();
  m.removeAttribute('src');
  m.load();
}

function waitReady(m: HTMLMediaElement, startAt: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => done(new Error('tempo esgotado ao carregar a mídia')), LOAD_TIMEOUT);
    const done = (err?: Error) => {
      clearTimeout(timer);
      m.removeEventListener('canplay', onReady);
      m.removeEventListener('error', onErr);
      m.removeEventListener('loadedmetadata', onMeta);
      if (err) reject(err);
      else resolve();
    };
    const onMeta = () => {
      if (startAt > 0 && isFinite(m.duration)) m.currentTime = Math.min(startAt, Math.max(0, m.duration - 0.1));
    };
    const onReady = () => done();
    const onErr = () => {
      const code = m.error?.code;
      done(new Error(code === 4 ? 'formato/codec não suportado' : 'arquivo indisponível'));
    };
    m.addEventListener('loadedmetadata', onMeta);
    m.addEventListener('canplay', onReady);
    m.addEventListener('error', onErr);
    if (m.readyState >= 3) done();
  });
}
