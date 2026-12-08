import { useMemo, useState } from 'react';
import { Clapperboard, Pencil, Play, Radio, Repeat, Search, Trash2, Upload } from 'lucide-react';
import { useLive, useSettings, useStore } from '../hooks';
import { Field, FileDrop, Modal, PageHeader, Slider, Toggle, useConfirm, useToast } from '../components/ui';
import { MediaPreview, Thumb } from '../components/media';
import { UploadList, useUploader } from '../components/uploads';
import { addVideo, deleteVideo, linkVideoToProduct, updateVideo } from '../../shared/library';
import { VIDEO_ACCEPT } from '../../shared/mediaProbe';
import type { EndBehavior, VideoItem } from '../../shared/types';
import { formatBytes, formatDuration } from '../../shared/utils';

export const END_LABEL: Record<EndBehavior, string> = {
  next: 'Avançar para o próximo da fila',
  hold: 'Congelar no último quadro',
  stop: 'Parar a saída (tela de espera)',
};

export function VideosPage() {
  const { items: videos, loading } = useStore('videos');
  const { items: products } = useStore('products');
  const [, send] = useLive();
  const [settings] = useSettings();
  const confirm = useConfirm();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const [preview, setPreview] = useState<VideoItem | null>(null);
  const [editing, setEditing] = useState<VideoItem | null>(null);
  const { jobs, run, dismiss } = useUploader(addVideo);

  const categories = useMemo(() => [...new Set(videos.map((v) => v.category).filter(Boolean))].sort(), [videos]);
  const productName = (id: string | null) => products.find((p) => p.id === id)?.name;
  const filtered = videos.filter(
    (v) =>
      (cat === null || (cat === '' ? !v.category : v.category === cat)) &&
      (!q || v.name.toLowerCase().includes(q.toLowerCase()) || (productName(v.productId) ?? '').toLowerCase().includes(q.toLowerCase())),
  );
  const total = videos.reduce((s, v) => s + v.size, 0);

  const remove = async (v: VideoItem) => {
    const ok = !settings.confirmDeletes || (await confirm({ title: 'Excluir vídeo', message: <>Excluir <b className="text-white">{v.name}</b> permanentemente? Ele também será removido dos produtos e playlists.</>, confirmText: 'Excluir', danger: true }));
    if (!ok) return;
    await deleteVideo(v.id);
    toast('success', 'Vídeo excluído.');
  };

  return (
    <div>
      <PageHeader
        icon={<Clapperboard />}
        title="Biblioteca de vídeos"
        subtitle={`${videos.length} vídeo(s) · ${formatBytes(total)} armazenados localmente`}
        actions={
          <label className="btn-primary cursor-pointer">
            <Upload size={16} /> Enviar vídeos
            <input type="file" accept={VIDEO_ACCEPT} multiple className="hidden" onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ''; if (f.length) run(f); }} />
          </label>
        }
      />
      <UploadList jobs={jobs} dismiss={dismiss} />

      {!loading && !videos.length ? (
        <FileDrop accept={VIDEO_ACCEPT} multiple onFiles={run} label="Arraste vídeos aqui ou clique para selecionar" hint="MP4 (H.264), WebM e MOV compatíveis com o Chrome. Os arquivos ficam salvos só neste computador." />
      ) : (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <div className="relative w-full max-w-xs">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
              <input className="input pl-9" placeholder="Buscar por nome ou produto…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <div className="flex flex-wrap gap-2">
              <button className={`chip ${cat === null ? 'chip-active' : ''}`} onClick={() => setCat(null)}>Todos</button>
              {categories.map((c) => (
                <button key={c} className={`chip ${cat === c ? 'chip-active' : ''}`} onClick={() => setCat(c)}>{c}</button>
              ))}
              <button className={`chip ${cat === '' ? 'chip-active' : ''}`} onClick={() => setCat('')}>Sem categoria</button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
            {filtered.map((v) => (
              <div key={v.id} className="card card-hover group overflow-hidden">
                <button className="relative block aspect-[9/14] w-full" onClick={() => setPreview(v)} title="Pré-visualizar">
                  <Thumb blobId={v.thumbId} kind="video" className="h-full w-full" rounded="rounded-none" />
                  <div className="absolute inset-0 grid place-items-center bg-black/0 opacity-0 transition group-hover:bg-black/40 group-hover:opacity-100">
                    <span className="grid h-12 w-12 place-items-center rounded-full bg-white/90 text-ink-900"><Play size={22} className="ml-0.5" /></span>
                  </div>
                  <span className="badge absolute bottom-2 right-2 bg-black/70 text-white">{formatDuration(v.duration)}</span>
                  {v.loop && <span className="badge absolute left-2 top-2 bg-brand-500/90 text-white"><Repeat size={11} /> loop</span>}
                </button>
                <div className="p-3">
                  <div className="truncate text-sm font-semibold text-white" title={v.name}>{v.name}</div>
                  <div className="mt-0.5 truncate text-xs text-ink-400">
                    {productName(v.productId) ?? 'Sem produto'}{v.category ? ` · ${v.category}` : ''}
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    <button className="btn-icon text-hot-300" title="Colocar no ar agora" onClick={() => { send({ type: 'playNow', entry: { videoId: v.id } }); toast('info', `"${v.name}" enviado para o ar.`); }}>
                      <Radio size={16} />
                    </button>
                    <div className="flex">
                      <button className="btn-icon" title="Editar" onClick={() => setEditing(v)}><Pencil size={16} /></button>
                      <button className="btn-icon hover:text-red-300" title="Excluir" onClick={() => remove(v)}><Trash2 size={16} /></button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
            <div className="min-h-[200px]">
              <FileDrop accept={VIDEO_ACCEPT} multiple onFiles={run} label="Adicionar" hint="Arraste ou clique" compact />
            </div>
          </div>
          {!filtered.length && <div className="mt-6 text-center text-sm text-ink-400">Nenhum vídeo corresponde ao filtro.</div>}
        </>
      )}

      <Modal open={!!preview} onClose={() => setPreview(null)} title={preview?.name} wide>
        {preview && (
          <div>
            <MediaPreview blobId={preview.blobId} kind="video" loop={preview.loop} />
            <div className="mt-3 text-center text-xs text-ink-400">
              {preview.width}×{preview.height} · {formatDuration(preview.duration)} · {formatBytes(preview.size)} · {preview.mime}
            </div>
          </div>
        )}
      </Modal>

      {editing && (
        <VideoEditor
          video={editing}
          categories={categories}
          products={products.map((p) => ({ id: p.id, name: p.name }))}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); toast('success', 'Vídeo atualizado.'); }}
        />
      )}
    </div>
  );
}

function VideoEditor({ video, categories, products, onClose, onSaved }: { video: VideoItem; categories: string[]; products: { id: string; name: string }[]; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState(video);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const save = async () => {
    if (!v.name.trim()) return toast('error', 'Informe um nome.');
    setBusy(true);
    try {
      await updateVideo(v.id, { name: v.name.trim(), category: v.category.trim(), loop: v.loop, endBehavior: v.endBehavior, volume: v.volume });
      if (v.productId !== video.productId) await linkVideoToProduct(v.id, v.productId);
      onSaved();
    } catch (e) {
      toast('error', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Editar vídeo"
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" onClick={save} disabled={busy}>Salvar</button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Nome"><input className="input" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} autoFocus /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Categoria">
            <input className="input" list="video-cats" value={v.category} placeholder="Ex.: Moda" onChange={(e) => setV({ ...v, category: e.target.value })} />
            <datalist id="video-cats">{categories.map((c) => <option key={c} value={c} />)}</datalist>
          </Field>
          <Field label="Produto associado">
            <select className="input" value={v.productId ?? ''} onChange={(e) => setV({ ...v, productId: e.target.value || null })}>
              <option value="">— nenhum —</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name || '(sem nome)'}</option>)}
            </select>
          </Field>
        </div>
        <Toggle checked={v.loop} onChange={(loop) => setV({ ...v, loop })} label="Repetir em loop" hint="O vídeo recomeça sozinho. Com áudio associado, o item termina quando o áudio acabar." />
        <Field label="Ao terminar a reprodução">
          <select className="input" value={v.endBehavior} onChange={(e) => setV({ ...v, endBehavior: e.target.value as EndBehavior })}>
            {(Object.keys(END_LABEL) as EndBehavior[]).map((k) => <option key={k} value={k}>{END_LABEL[k]}</option>)}
          </select>
        </Field>
        <Field label={`Volume do som original do vídeo · ${Math.round(v.volume * 100)}%`}>
          <Slider value={v.volume} onChange={(volume) => setV({ ...v, volume })} />
        </Field>
      </div>
    </Modal>
  );
}
