import { useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, Pause, Pencil, Play, Radio, Search, Trash2, Upload, Volume2 } from 'lucide-react';
import { useLive, useSettings, useStore } from '../hooks';
import { Field, FileDrop, Modal, PageHeader, Slider, Toggle, useConfirm, useToast } from '../components/ui';
import { UploadList, useUploader } from '../components/uploads';
import { addAudio, deleteAudio, linkAudioToProduct, updateAudio } from '../../shared/library';
import { AUDIO_ACCEPT } from '../../shared/mediaProbe';
import { getBlob } from '../../shared/db';
import type { AudioItem } from '../../shared/types';
import { formatBytes, formatDuration } from '../../shared/utils';

export function AudiosPage() {
  const { items: audios, loading } = useStore('audios');
  const { items: products } = useStore('products');
  const [, send] = useLive();
  const [settings] = useSettings();
  const confirm = useConfirm();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [prod, setProd] = useState<string>('all');
  const [editing, setEditing] = useState<AudioItem | null>(null);
  const { jobs, run, dismiss } = useUploader(addAudio);
  const player = usePreviewPlayer();

  const productName = (id: string | null) => products.find((p) => p.id === id)?.name;
  const filtered = useMemo(
    () =>
      audios.filter(
        (a) =>
          (prod === 'all' || (prod === 'none' ? !a.productId : a.productId === prod)) &&
          (!q || a.name.toLowerCase().includes(q.toLowerCase()) || (productName(a.productId) ?? '').toLowerCase().includes(q.toLowerCase())),
      ),
    [audios, prod, q, products], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const patch = (a: AudioItem, p: Partial<AudioItem>) => updateAudio(a.id, p).catch((e) => toast('error', e.message));

  const remove = async (a: AudioItem) => {
    const ok = !settings.confirmDeletes || (await confirm({ title: 'Excluir áudio', message: <>Excluir <b className="text-white">{a.name}</b> permanentemente?</>, confirmText: 'Excluir', danger: true }));
    if (!ok) return;
    if (player.playingId === a.id) player.stop();
    await deleteAudio(a.id);
    toast('success', 'Áudio excluído.');
  };

  return (
    <div>
      <PageHeader
        icon={<AudioLines />}
        title="Biblioteca de áudios"
        subtitle={`${audios.length} áudio(s) · apresentações e trilhas gravadas`}
        actions={
          <label className="btn-primary cursor-pointer">
            <Upload size={16} /> Enviar áudios
            <input type="file" accept={AUDIO_ACCEPT} multiple className="hidden" onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ''; if (f.length) run(f); }} />
          </label>
        }
      />
      <UploadList jobs={jobs} dismiss={dismiss} />

      {!loading && !audios.length ? (
        <FileDrop accept={AUDIO_ACCEPT} multiple onFiles={run} label="Arraste áudios aqui ou clique para selecionar" hint="MP3, WAV, M4A/AAC, OGG/Opus e FLAC. Ex.: a apresentação gravada de cada produto." />
      ) : (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <div className="relative w-full max-w-xs">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
              <input className="input pl-9" placeholder="Buscar…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <select className="input w-auto" value={prod} onChange={(e) => setProd(e.target.value)}>
              <option value="all">Todos os produtos</option>
              <option value="none">Sem produto</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>

          <div className="card divide-y divide-ink-700/60">
            {filtered.map((a) => {
              const isPlaying = player.playingId === a.id;
              return (
                <div key={a.id} className="flex flex-wrap items-center gap-4 px-4 py-3.5 transition hover:bg-ink-800/40">
                  <button
                    className={`grid h-11 w-11 shrink-0 place-items-center rounded-full transition ${isPlaying ? 'bg-gradient-to-br from-brand-500 to-hot-500 text-white' : 'bg-ink-700 text-ink-200 hover:bg-ink-600'}`}
                    onClick={() => (isPlaying ? player.stop() : player.play(a))}
                    title={isPlaying ? 'Parar prévia' : 'Ouvir prévia'}
                  >
                    {isPlaying ? <Pause size={18} /> : <Play size={18} className="ml-0.5" />}
                  </button>
                  <div className="min-w-[180px] flex-1">
                    <div className="truncate font-semibold text-white">{a.name}</div>
                    <div className="text-xs text-ink-400">
                      {formatDuration(a.duration)} · {formatBytes(a.size)} · {productName(a.productId) ?? 'Sem produto'}
                    </div>
                    {isPlaying && (
                      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-ink-700">
                        <div className="h-full bg-gradient-to-r from-brand-400 to-hot-400" style={{ width: `${(player.progress * 100).toFixed(1)}%` }} />
                      </div>
                    )}
                  </div>
                  <div className="flex w-40 items-center gap-2" title="Volume individual">
                    <Volume2 size={15} className="text-ink-400" />
                    <Slider value={a.volume} onChange={(volume) => { patch(a, { volume }); if (isPlaying) player.setVolume(volume); }} />
                    <span className="w-9 text-right text-xs text-ink-400">{Math.round(a.volume * 100)}%</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Flag on={a.autoplay} onClick={() => patch(a, { autoplay: !a.autoplay })} title="Iniciar automaticamente quando o produto entrar no ar">Auto</Flag>
                    <Flag on={a.loop} onClick={() => patch(a, { loop: !a.loop })} title="Repetir o áudio">Repetir</Flag>
                    <Flag on={a.playWithVideo} onClick={() => patch(a, { playWithVideo: !a.playWithVideo })} title="Tocar sincronizado com o vídeo do produto">Com vídeo</Flag>
                  </div>
                  <div className="flex">
                    <button className="btn-icon text-hot-300" title="Colocar no ar agora" onClick={() => { send({ type: 'playNow', entry: { audioId: a.id } }); toast('info', `"${a.name}" enviado para o ar.`); }}><Radio size={16} /></button>
                    <button className="btn-icon" title="Editar" onClick={() => setEditing(a)}><Pencil size={16} /></button>
                    <button className="btn-icon hover:text-red-300" title="Excluir" onClick={() => remove(a)}><Trash2 size={16} /></button>
                  </div>
                </div>
              );
            })}
            {!filtered.length && <div className="p-8 text-center text-sm text-ink-400">Nenhum áudio corresponde ao filtro.</div>}
          </div>
          <div className="mt-4">
            <FileDrop accept={AUDIO_ACCEPT} multiple onFiles={run} label="Adicionar mais áudios" compact />
          </div>
        </>
      )}

      {editing && (
        <AudioEditor
          audio={editing}
          products={products.map((p) => ({ id: p.id, name: p.name }))}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); toast('success', 'Áudio atualizado.'); }}
        />
      )}
    </div>
  );
}

function Flag({ on, onClick, title, children }: { on: boolean; onClick: () => void; title: string; children: string }) {
  return (
    <button onClick={onClick} title={title} className={`chip ${on ? 'chip-active' : ''}`}>
      {children}
    </button>
  );
}

function usePreviewPlayer() {
  const ref = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const stop = () => {
    ref.current?.pause();
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
    setPlayingId(null);
    setProgress(0);
  };
  useEffect(() => stop, []);
  const play = async (a: AudioItem) => {
    stop();
    const rec = await getBlob(a.blobId);
    if (!rec) return;
    const url = URL.createObjectURL(rec.blob);
    urlRef.current = url;
    if (!ref.current) {
      ref.current = new Audio();
      ref.current.ontimeupdate = () => {
        const el = ref.current!;
        setProgress(el.duration ? el.currentTime / el.duration : 0);
      };
      ref.current.onended = () => stop();
    }
    ref.current.src = url;
    ref.current.volume = a.volume;
    ref.current.play().catch(() => stop());
    setPlayingId(a.id);
  };
  return { playingId, progress, play, stop, setVolume: (v: number) => ref.current && (ref.current.volume = v) };
}

function AudioEditor({ audio, products, onClose, onSaved }: { audio: AudioItem; products: { id: string; name: string }[]; onClose: () => void; onSaved: () => void }) {
  const [a, setA] = useState(audio);
  const toast = useToast();
  const save = async () => {
    if (!a.name.trim()) return toast('error', 'Informe um nome.');
    try {
      await updateAudio(a.id, { name: a.name.trim(), volume: a.volume, autoplay: a.autoplay, loop: a.loop, playWithVideo: a.playWithVideo });
      if (a.productId !== audio.productId) await linkAudioToProduct(a.id, a.productId);
      onSaved();
    } catch (e) {
      toast('error', (e as Error).message);
    }
  };
  return (
    <Modal open onClose={onClose} title="Editar áudio" footer={<><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" onClick={save}>Salvar</button></>}>
      <div className="space-y-4">
        <Field label="Nome"><input className="input" value={a.name} onChange={(e) => setA({ ...a, name: e.target.value })} autoFocus /></Field>
        <Field label="Produto">
          <select className="input" value={a.productId ?? ''} onChange={(e) => setA({ ...a, productId: e.target.value || null })}>
            <option value="">— nenhum —</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name || '(sem nome)'}</option>)}
          </select>
        </Field>
        <Field label={`Volume · ${Math.round(a.volume * 100)}%`}><Slider value={a.volume} onChange={(volume) => setA({ ...a, volume })} /></Field>
        <Toggle checked={a.autoplay} onChange={(autoplay) => setA({ ...a, autoplay })} label="Reprodução automática" hint="Começa sozinho quando o produto entra no ar. Desligado: use o botão “Áudio” no Painel da Live." />
        <Toggle checked={a.loop} onChange={(loop) => setA({ ...a, loop })} label="Repetir áudio" hint="Fica em loop até você trocar de produto." />
        <Toggle checked={a.playWithVideo} onChange={(playWithVideo) => setA({ ...a, playWithVideo })} label="Tocar junto com o vídeo" hint="Começa no mesmo instante do vídeo e acompanha pausa/reinício (sincronizado)." />
      </div>
    </Modal>
  );
}
