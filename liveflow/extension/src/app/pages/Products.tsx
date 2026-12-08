import { useEffect, useMemo, useState } from 'react';
import { AudioLines, Clapperboard, ImagePlus, ListPlus, Package, Pencil, Plus, Radio, Search, Trash2, Upload, X } from 'lucide-react';
import { useBlobUrl, useLive, useSettings, useStore } from '../hooks';
import { EmptyState, Field, Modal, PageHeader, Toggle, useConfirm, useToast } from '../components/ui';
import { Thumb } from '../components/media';
import { addAudio, addVideo, deleteProduct, emptyProduct, saveProduct } from '../../shared/library';
import { AUDIO_ACCEPT, IMAGE_ACCEPT, VIDEO_ACCEPT } from '../../shared/mediaProbe';
import type { AudioItem, Product, VideoItem } from '../../shared/types';
import { formatDuration, formatPrice } from '../../shared/utils';

export function ProductsPage() {
  const { items: products, loading } = useStore('products');
  const { items: videos } = useStore('videos');
  const { items: audios } = useStore('audios');
  const [, send] = useLive();
  const [settings] = useSettings();
  const confirm = useConfirm();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const [status, setStatus] = useState<'all' | 'active' | 'inactive'>('all');
  const [editing, setEditing] = useState<Product | null>(null);

  const categories = useMemo(() => [...new Set(products.map((p) => p.category).filter(Boolean))].sort(), [products]);
  const filtered = products.filter(
    (p) =>
      (cat === null || p.category === cat) &&
      (status === 'all' || (status === 'active' ? p.active : !p.active)) &&
      (!q || p.name.toLowerCase().includes(q.toLowerCase()) || p.description.toLowerCase().includes(q.toLowerCase())),
  );
  const videoOf = (p: Product) => videos.find((v) => v.id === p.videoId);
  const audioOf = (p: Product) => audios.find((a) => a.id === p.audioId);

  const remove = async (p: Product) => {
    const ok = !settings.confirmDeletes || (await confirm({ title: 'Excluir produto', message: <>Excluir <b className="text-white">{p.name}</b>? O vídeo e o áudio associados continuam nas bibliotecas.</>, confirmText: 'Excluir', danger: true }));
    if (!ok) return;
    await deleteProduct(p.id);
    toast('success', 'Produto excluído.');
  };

  return (
    <div>
      <PageHeader
        icon={<Package />}
        title="Produtos"
        subtitle="Cada produto é um conjunto pronto: capa, vídeo de demonstração e áudio de apresentação."
        actions={<button className="btn-primary" onClick={() => setEditing(emptyProduct())}><Plus size={16} /> Novo produto</button>}
      />

      {!loading && !products.length ? (
        <EmptyState
          icon={<Package />}
          title="Nenhum produto cadastrado"
          text="Cadastre um produto, envie o vídeo de demonstração e o áudio de apresentação. Ao colocá-lo no ar, os dois tocam juntos e sincronizados."
          action={<button className="btn-primary" onClick={() => setEditing(emptyProduct())}><Plus size={16} /> Cadastrar primeiro produto</button>}
        />
      ) : (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <div className="relative w-full max-w-xs">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
              <input className="input pl-9" placeholder="Buscar produto…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <select className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
              <option value="all">Todos</option>
              <option value="active">Ativos</option>
              <option value="inactive">Inativos</option>
            </select>
            <div className="flex flex-wrap gap-2">
              <button className={`chip ${cat === null ? 'chip-active' : ''}`} onClick={() => setCat(null)}>Todas categorias</button>
              {categories.map((c) => <button key={c} className={`chip ${cat === c ? 'chip-active' : ''}`} onClick={() => setCat(c)}>{c}</button>)}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {filtered.map((p) => {
              const v = videoOf(p);
              const a = audioOf(p);
              return (
                <div key={p.id} className={`card card-hover flex flex-col overflow-hidden ${p.active ? '' : 'opacity-60'}`}>
                  <div className="flex gap-4 p-4">
                    <Thumb blobId={p.coverBlobId ?? v?.thumbId} kind="product" className="h-28 w-20 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="truncate font-semibold text-white" title={p.name}>{p.name || '(sem nome)'}</div>
                        <span className={`badge shrink-0 ${p.active ? 'bg-emerald-500/15 text-emerald-300' : 'bg-ink-700 text-ink-400'}`}>{p.active ? 'Ativo' : 'Inativo'}</span>
                      </div>
                      {p.price != null && <div className="mt-0.5 text-lg font-bold text-hot-300">{formatPrice(p.price)}</div>}
                      {p.category && <div className="text-xs text-ink-400">{p.category}</div>}
                      <div className="mt-2 space-y-1 text-xs">
                        <div className={`flex items-center gap-1.5 ${v ? 'text-ink-300' : 'text-ink-500'}`}><Clapperboard size={13} /> <span className="truncate">{v ? `${v.name} · ${formatDuration(v.duration)}` : 'Sem vídeo'}</span></div>
                        <div className={`flex items-center gap-1.5 ${a ? 'text-ink-300' : 'text-ink-500'}`}><AudioLines size={13} /> <span className="truncate">{a ? `${a.name} · ${formatDuration(a.duration)}` : 'Sem áudio'}</span></div>
                      </div>
                    </div>
                  </div>
                  <div className="mt-auto flex items-center gap-1 border-t border-ink-700/60 px-3 py-2">
                    <button className="btn-icon gap-1.5 px-2.5 text-xs font-semibold text-hot-300" onClick={() => { send({ type: 'playNow', entry: { productId: p.id } }); toast('info', `"${p.name}" no ar.`); }} disabled={!v && !a && !p.coverBlobId}>
                      <Radio size={15} /> No ar
                    </button>
                    <button className="btn-icon gap-1.5 px-2.5 text-xs font-semibold" onClick={() => { send({ type: 'enqueue', entries: [{ productId: p.id }] }); toast('success', `"${p.name}" adicionado à fila.`); }}>
                      <ListPlus size={15} /> Fila
                    </button>
                    <div className="flex-1" />
                    <button className="btn-icon" title="Editar" onClick={() => setEditing(p)}><Pencil size={16} /></button>
                    <button className="btn-icon hover:text-red-300" title="Excluir" onClick={() => remove(p)}><Trash2 size={16} /></button>
                  </div>
                </div>
              );
            })}
          </div>
          {!filtered.length && <div className="mt-6 text-center text-sm text-ink-400">Nenhum produto corresponde ao filtro.</div>}
        </>
      )}

      {editing && (
        <ProductEditor
          product={editing}
          isNew={!products.some((p) => p.id === editing.id)}
          videos={videos}
          audios={audios}
          categories={categories}
          onClose={() => setEditing(null)}
          onSaved={(name) => { setEditing(null); toast('success', `Produto "${name}" salvo.`); }}
        />
      )}
    </div>
  );
}

function ProductEditor({ product, isNew, videos, audios, categories, onClose, onSaved }: { product: Product; isNew: boolean; videos: VideoItem[]; audios: AudioItem[]; categories: string[]; onClose: () => void; onSaved: (name: string) => void }) {
  const [p, setP] = useState(product);
  const [cover, setCover] = useState<File | null | undefined>(undefined);
  const [priceText, setPriceText] = useState(product.price != null ? String(product.price).replace('.', ',') : '');
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();
  const savedCover = useBlobUrl(cover === undefined ? p.coverBlobId : null);
  const newCoverUrl = useMemo(() => (cover ? URL.createObjectURL(cover) : null), [cover]);
  useEffect(() => () => { if (newCoverUrl) URL.revokeObjectURL(newCoverUrl); }, [newCoverUrl]);
  const coverUrl = cover === null ? null : newCoverUrl ?? savedCover;

  const uploadMedia = async (kind: 'video' | 'audio', f: File) => {
    setBusy(kind === 'video' ? 'Processando vídeo…' : 'Processando áudio…');
    try {
      if (kind === 'video') {
        const v = await addVideo(f);
        setP((x) => ({ ...x, videoId: v.id }));
      } else {
        const a = await addAudio(f);
        setP((x) => ({ ...x, audioId: a.id }));
      }
    } catch (e) {
      toast('error', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    if (!p.name.trim()) return toast('error', 'Informe o nome do produto.');
    const priceNum = priceText.trim() ? Number(priceText.replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')) : null;
    if (priceNum !== null && !isFinite(priceNum)) return toast('error', 'Preço inválido.');
    setBusy('Salvando…');
    try {
      await saveProduct({ ...p, name: p.name.trim(), category: p.category.trim(), price: priceNum }, cover);
      onSaved(p.name.trim());
    } catch (e) {
      toast('error', (e as Error).message);
      setBusy(null);
    }
  };

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={isNew ? 'Novo produto' : 'Editar produto'}
      footer={
        <>
          {busy && <span className="mr-auto self-center text-sm text-ink-400">{busy}</span>}
          <button className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" onClick={save} disabled={!!busy}>Salvar produto</button>
        </>
      }
    >
      <div className="grid gap-6 md:grid-cols-[200px_1fr]">
        <div>
          <label className="label">Foto de capa</label>
          <label className="group relative block aspect-[3/4] cursor-pointer overflow-hidden rounded-2xl border-2 border-dashed border-ink-700 bg-ink-900 hover:border-brand-500/60">
            {coverUrl ? (
              <img src={coverUrl} className="h-full w-full object-cover" alt="" />
            ) : (
              <div className="grid h-full place-items-center text-center text-xs text-ink-400">
                <div><ImagePlus className="mx-auto mb-2 text-brand-400" /> Escolher imagem</div>
              </div>
            )}
            <input type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setCover(f); }} />
          </label>
          {coverUrl && <button className="mt-2 text-xs text-ink-400 hover:text-red-300" onClick={() => setCover(null)}>Remover capa</button>}
          <div className="mt-5">
            <Toggle checked={p.active} onChange={(active) => setP({ ...p, active })} label="Produto ativo" hint="Inativos não aparecem no Painel da Live." />
          </div>
        </div>
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <Field label="Nome do produto" className="col-span-2"><input className="input" value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} placeholder="Ex.: Vestido vermelho midi" autoFocus /></Field>
            <Field label="Preço (R$)"><input className="input" inputMode="decimal" value={priceText} onChange={(e) => setPriceText(e.target.value)} placeholder="199,90" /></Field>
          </div>
          <Field label="Categoria">
            <input className="input" list="prod-cats" value={p.category} onChange={(e) => setP({ ...p, category: e.target.value })} placeholder="Ex.: Moda feminina" />
            <datalist id="prod-cats">{categories.map((c) => <option key={c} value={c} />)}</datalist>
          </Field>
          <Field label="Descrição"><textarea className="input min-h-[70px]" value={p.description} onChange={(e) => setP({ ...p, description: e.target.value })} placeholder="Tecido, tamanhos, cores, diferenciais…" /></Field>

          <MediaPicker
            kind="video"
            label="Vídeo de demonstração"
            items={videos.map((v) => ({ id: v.id, name: v.name, sub: formatDuration(v.duration), thumb: v.thumbId }))}
            value={p.videoId}
            onChange={(videoId) => setP({ ...p, videoId })}
            onUpload={(f) => uploadMedia('video', f)}
            accept={VIDEO_ACCEPT}
          />
          <MediaPicker
            kind="audio"
            label="Áudio de apresentação"
            items={audios.map((a) => ({ id: a.id, name: a.name, sub: formatDuration(a.duration), thumb: null }))}
            value={p.audioId}
            onChange={(audioId) => setP({ ...p, audioId })}
            onUpload={(f) => uploadMedia('audio', f)}
            accept={AUDIO_ACCEPT}
          />
          <Field label="Observações (só você vê)"><textarea className="input min-h-[60px]" value={p.notes} onChange={(e) => setP({ ...p, notes: e.target.value })} placeholder="Roteiro, cupom, estoque, falas importantes…" /></Field>
        </div>
      </div>
    </Modal>
  );
}

function MediaPicker({ kind, label, items, value, onChange, onUpload, accept }: { kind: 'video' | 'audio'; label: string; items: { id: string; name: string; sub: string; thumb: string | null }[]; value: string | null; onChange: (id: string | null) => void; onUpload: (f: File) => void; accept: string }) {
  const sel = items.find((i) => i.id === value);
  return (
    <div>
      <label className="label">{label}</label>
      <div className="flex items-center gap-2">
        <Thumb blobId={sel?.thumb} kind={kind} className="h-11 w-11 shrink-0" />
        <select className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
          <option value="">— nenhum —</option>
          {items.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.sub})</option>)}
        </select>
        {value && <button className="btn-icon" title="Remover" onClick={() => onChange(null)}><X size={16} /></button>}
        <label className="btn-ghost shrink-0 cursor-pointer px-3" title="Enviar novo arquivo">
          <Upload size={15} /> Enviar
          <input type="file" accept={accept} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onUpload(f); }} />
        </label>
      </div>
    </div>
  );
}
