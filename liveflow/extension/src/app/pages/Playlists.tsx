import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, AudioLines, Clapperboard, Copy, ListMusic, Package, Play, Plus, Save, Shuffle, Repeat, Timer, Trash2, X, ListPlus } from 'lucide-react';
import { navigate, useLive, useSettings, useStore } from '../hooks';
import { EmptyState, Field, PageHeader, Toggle, useConfirm, useToast } from '../components/ui';
import { Thumb } from '../components/media';
import { deletePlaylist, emptyPlaylist, savePlaylist } from '../../shared/library';
import type { AudioItem, PlayEntry, Playlist, Product, VideoItem } from '../../shared/types';
import { formatDuration, uid } from '../../shared/utils';

export function entryLabel(e: Partial<PlayEntry>, products: Product[], videos: VideoItem[], audios: AudioItem[]) {
  if (e.productId) {
    const p = products.find((x) => x.id === e.productId);
    const v = videos.find((x) => x.id === p?.videoId);
    const a = audios.find((x) => x.id === p?.audioId);
    return { title: p?.name ?? '(produto removido)', sub: [v ? `🎬 ${v.name}` : null, a ? `🎙️ ${a.name}` : null].filter(Boolean).join('  ') || 'sem mídia', thumb: p?.coverBlobId ?? v?.thumbId ?? null, kind: 'product' as const, duration: Math.max(v?.duration ?? 0, a?.duration ?? 0), missing: !p };
  }
  const v = videos.find((x) => x.id === e.videoId);
  const a = audios.find((x) => x.id === e.audioId);
  return { title: v?.name ?? a?.name ?? '(mídia removida)', sub: [v ? '🎬 vídeo' : null, a ? `🎙️ ${a.name}` : null].filter(Boolean).join(' + '), thumb: v?.thumbId ?? null, kind: v ? ('video' as const) : ('audio' as const), duration: Math.max(v?.duration ?? 0, a?.duration ?? 0), missing: !v && !a };
}

export function PlaylistsPage() {
  const { items: playlists, loading } = useStore('playlists');
  const { items: products } = useStore('products');
  const { items: videos } = useStore('videos');
  const { items: audios } = useStore('audios');
  const [live, send] = useLive();
  const [settings] = useSettings();
  const confirm = useConfirm();
  const toast = useToast();
  const [selId, setSelId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Playlist | null>(null);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!selId && playlists.length) setSelId(playlists[0].id);
  }, [playlists, selId]);
  useEffect(() => {
    const p = playlists.find((x) => x.id === selId);
    if (p && (!dirty || draft?.id !== p.id)) {
      setDraft(structuredClone(p));
      setDirty(false);
    }
  }, [selId, playlists]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (patch: Partial<Playlist>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
    setDirty(true);
  };

  const create = async () => {
    const p = emptyPlaylist(`Playlist ${playlists.length + 1}`);
    p.intervalSec = settings.defaultIntervalSec;
    await savePlaylist(p);
    setDirty(false);
    setSelId(p.id);
  };

  const save = async () => {
    if (!draft) return;
    if (!draft.name.trim()) return toast('error', 'Dê um nome à playlist.');
    await savePlaylist({ ...draft, name: draft.name.trim() });
    setDirty(false);
    toast('success', 'Playlist salva.');
  };

  const remove = async () => {
    if (!draft) return;
    const ok = !settings.confirmDeletes || (await confirm({ title: 'Excluir playlist', message: <>Excluir a playlist <b className="text-white">{draft.name}</b>? As mídias não são apagadas.</>, confirmText: 'Excluir', danger: true }));
    if (!ok) return;
    await deletePlaylist(draft.id);
    setDirty(false);
    setDraft(null);
    setSelId(playlists.find((p) => p.id !== draft.id)?.id ?? null);
  };

  const duplicate = async () => {
    if (!draft) return;
    const p = { ...structuredClone(draft), id: uid('pl_'), name: `${draft.name} (cópia)`, createdAt: Date.now(), entries: draft.entries.map((e) => ({ ...e, uid: uid('e_') })) };
    await savePlaylist(p);
    setDirty(false);
    setSelId(p.id);
  };

  const load = async (autoplay: boolean) => {
    if (!draft) return;
    if (dirty) await save();
    send({ type: 'loadPlaylist', playlistId: draft.id, autoplay });
    toast('success', autoplay ? `Tocando "${draft.name}".` : `"${draft.name}" carregada na fila.`);
    if (autoplay) navigate('/live');
  };

  const move = (i: number, d: number) => {
    if (!draft) return;
    const e = draft.entries.slice();
    const j = i + d;
    if (j < 0 || j >= e.length) return;
    [e[i], e[j]] = [e[j], e[i]];
    update({ entries: e });
  };

  const [addProduct, setAddProduct] = useState('');
  const [addVideo, setAddVideo] = useState('');
  const [addAudio, setAddAudio] = useState('');

  const totalDur = draft ? draft.entries.reduce((s, e) => s + entryLabel(e, products, videos, audios).duration, 0) + Math.max(0, draft.entries.length - 1) * draft.intervalSec : 0;

  return (
    <div>
      <PageHeader icon={<ListMusic />} title="Playlists" subtitle="Monte sequências de conteúdos para tocar automaticamente durante a live." actions={<button className="btn-primary" onClick={create}><Plus size={16} /> Nova playlist</button>} />
      {!loading && !playlists.length ? (
        <EmptyState icon={<ListMusic />} title="Nenhuma playlist" text='Ex.: "LIVE DE MODA" com Vestido + áudio, Bolsa + áudio, Conjunto + áudio. Toque em sequência, aleatório, com repetição e intervalo.' action={<button className="btn-primary" onClick={create}><Plus size={16} /> Criar playlist</button>} />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[280px_1fr]">
          <div className="card h-fit p-2">
            {playlists.map((p) => (
              <button key={p.id} onClick={() => { if (dirty && draft) save(); setDirty(false); setSelId(p.id); }} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${selId === p.id ? 'bg-brand-500/15 text-white' : 'text-ink-300 hover:bg-ink-800'}`}>
                <ListMusic size={16} className={selId === p.id ? 'text-brand-300' : 'text-ink-500'} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{p.name}</span>
                  <span className="text-xs text-ink-500">{p.entries.length} item(ns){live.playlistId === p.id ? ' · na fila' : ''}</span>
                </span>
              </button>
            ))}
          </div>

          {draft && (
            <div className="space-y-5">
              <div className="card p-5">
                <div className="flex flex-wrap items-end gap-3">
                  <Field label="Nome da playlist" className="min-w-[240px] flex-1">
                    <input className="input text-base font-semibold" value={draft.name} onChange={(e) => update({ name: e.target.value })} />
                  </Field>
                  <button className="btn-primary" onClick={() => load(true)} disabled={!draft.entries.length}><Play size={16} /> Tocar agora</button>
                  <button className="btn-ghost" onClick={() => load(false)} disabled={!draft.entries.length}><ListPlus size={16} /> Carregar na fila</button>
                  <button className="btn-ghost" onClick={save} disabled={!dirty}><Save size={16} /> Salvar</button>
                  <button className="btn-icon" title="Duplicar" onClick={duplicate}><Copy size={16} /></button>
                  <button className="btn-icon hover:text-red-300" title="Excluir" onClick={remove}><Trash2 size={16} /></button>
                </div>
                <div className="mt-5 grid gap-4 sm:grid-cols-3">
                  <div className="rounded-xl border border-ink-700 bg-ink-900/50 p-3"><Toggle checked={draft.shuffle} onChange={(shuffle) => update({ shuffle })} label={<span className="flex items-center gap-1.5"><Shuffle size={14} /> Aleatório</span>} hint="Ordem sorteada" /></div>
                  <div className="rounded-xl border border-ink-700 bg-ink-900/50 p-3"><Toggle checked={draft.repeat} onChange={(repeat) => update({ repeat })} label={<span className="flex items-center gap-1.5"><Repeat size={14} /> Repetir playlist</span>} hint="Recomeça ao final" /></div>
                  <div className="rounded-xl border border-ink-700 bg-ink-900/50 p-3">
                    <label className="flex items-center gap-1.5 text-sm font-medium text-ink-200"><Timer size={14} /> Intervalo entre conteúdos</label>
                    <div className="mt-1.5 flex items-center gap-2">
                      <input type="number" min={0} max={600} className="input py-1.5" value={draft.intervalSec} onChange={(e) => update({ intervalSec: Math.max(0, Math.min(600, Number(e.target.value) || 0)) })} />
                      <span className="text-xs text-ink-400">seg</span>
                    </div>
                  </div>
                </div>
                {dirty && <div className="mt-3 text-xs text-amber-300">Alterações não salvas.</div>}
              </div>

              <div className="card">
                <div className="flex items-center justify-between border-b border-ink-700/60 px-5 py-3">
                  <h3 className="font-semibold text-white">Conteúdos ({draft.entries.length})</h3>
                  <span className="text-xs text-ink-400">Duração estimada: {formatDuration(totalDur)}</span>
                </div>
                <div className="divide-y divide-ink-700/50">
                  {draft.entries.map((e, i) => {
                    const l = entryLabel(e, products, videos, audios);
                    return (
                      <div key={e.uid} className="flex items-center gap-3 px-5 py-2.5">
                        <span className="w-6 text-center text-sm font-bold text-ink-500">{i + 1}</span>
                        <Thumb blobId={l.thumb} kind={l.kind} className="h-12 w-9 shrink-0" rounded="rounded-lg" />
                        <div className="min-w-0 flex-1">
                          <div className={`truncate text-sm font-semibold ${l.missing ? 'text-red-300' : 'text-white'}`}>{l.title}</div>
                          <div className="truncate text-xs text-ink-400">{l.sub} · {formatDuration(l.duration)}</div>
                        </div>
                        <button className="btn-icon" onClick={() => move(i, -1)} disabled={i === 0}><ArrowUp size={15} /></button>
                        <button className="btn-icon" onClick={() => move(i, 1)} disabled={i === draft.entries.length - 1}><ArrowDown size={15} /></button>
                        <button className="btn-icon hover:text-red-300" onClick={() => update({ entries: draft.entries.filter((x) => x.uid !== e.uid) })}><X size={15} /></button>
                      </div>
                    );
                  })}
                  {!draft.entries.length && <div className="p-6 text-center text-sm text-ink-400">Adicione produtos ou pares vídeo + áudio abaixo.</div>}
                </div>
                <div className="grid gap-4 border-t border-ink-700/60 p-5 md:grid-cols-2">
                  <div>
                    <label className="label flex items-center gap-1.5"><Package size={13} /> Adicionar produto</label>
                    <div className="flex gap-2">
                      <select className="input" value={addProduct} onChange={(e) => setAddProduct(e.target.value)}>
                        <option value="">Selecione…</option>
                        {products.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                      <button className="btn-ghost" disabled={!addProduct} onClick={() => { update({ entries: [...draft.entries, { uid: uid('e_'), productId: addProduct }] }); setAddProduct(''); }}><Plus size={16} /></button>
                    </div>
                    <button className="mt-2 text-xs text-brand-300 hover:underline" onClick={() => update({ entries: [...draft.entries, ...products.filter((p) => p.active && !draft.entries.some((e) => e.productId === p.id)).map((p) => ({ uid: uid('e_'), productId: p.id }))] })}>
                      + Adicionar todos os produtos ativos
                    </button>
                  </div>
                  <div>
                    <label className="label flex items-center gap-1.5"><Clapperboard size={13} /> + <AudioLines size={13} /> Par avulso (vídeo + áudio)</label>
                    <div className="flex gap-2">
                      <select className="input" value={addVideo} onChange={(e) => setAddVideo(e.target.value)}>
                        <option value="">Vídeo…</option>
                        {videos.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                      </select>
                      <select className="input" value={addAudio} onChange={(e) => setAddAudio(e.target.value)}>
                        <option value="">Áudio…</option>
                        {audios.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                      </select>
                      <button className="btn-ghost" disabled={!addVideo && !addAudio} onClick={() => { update({ entries: [...draft.entries, { uid: uid('e_'), videoId: addVideo || null, audioId: addAudio || null }] }); setAddVideo(''); setAddAudio(''); }}><Plus size={16} /></button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
