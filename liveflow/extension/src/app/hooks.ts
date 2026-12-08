import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import * as db from '../shared/db';
import { getLiveClient } from '../engine/liveClient';
import type { EngineCommand, EngineState } from '../engine/types';
import type { Settings } from '../shared/types';
import { DEFAULT_SETTINGS } from '../shared/types';
import { loadSettings } from '../shared/library';

/** Estado do motor de reprodução + função para enviar comandos. */
export function useLive(): [EngineState, (c: EngineCommand) => void] {
  const client = getLiveClient();
  const state = useSyncExternalStore(
    (cb) => client.subscribe(cb),
    () => client.state,
  );
  const send = useCallback((c: EngineCommand) => client.send(c), [client]);
  return [state, send];
}

/** Lista reativa de um store do IndexedDB (atualiza quando qualquer aba altera). */
export function useStore<S extends 'videos' | 'audios' | 'products' | 'playlists'>(store: S) {
  type T = Awaited<ReturnType<typeof db.getAll<S>>>;
  const [items, setItems] = useState<T>([] as unknown as T);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let alive = true;
    const load = () =>
      db
        .getAll(store)
        .then((r) => {
          if (!alive) return;
          (r as { createdAt: number }[]).sort((a, b) => b.createdAt - a.createdAt);
          setItems(r as T);
          setLoading(false);
        })
        .catch(() => setLoading(false));
    load();
    const off = db.onDbChange((s) => s === store && load());
    return () => {
      alive = false;
      off();
    };
  }, [store]);
  return { items, loading };
}

// Cache de object URLs com contagem de referências (miniaturas, capas, prévias).
const urlCache = new Map<string, { url: string; refs: number; timer?: ReturnType<typeof setTimeout> }>();
const pending = new Map<string, Promise<string | null>>();

async function acquire(id: string): Promise<string | null> {
  const c = urlCache.get(id);
  if (c) {
    c.refs++;
    if (c.timer) clearTimeout(c.timer);
    return c.url;
  }
  let p = pending.get(id);
  if (!p) {
    p = db.getBlob(id).then((rec) => (rec ? URL.createObjectURL(rec.blob) : null));
    pending.set(id, p);
  }
  const url = await p;
  pending.delete(id);
  if (!url) return null;
  const again = urlCache.get(id);
  if (again) {
    again.refs++;
    if (url !== again.url) URL.revokeObjectURL(url);
    return again.url;
  }
  urlCache.set(id, { url, refs: 1 });
  return url;
}

function release(id: string) {
  const c = urlCache.get(id);
  if (!c) return;
  c.refs--;
  if (c.refs <= 0) {
    c.timer = setTimeout(() => {
      URL.revokeObjectURL(c.url);
      urlCache.delete(id);
    }, 30000);
  }
}

export function useBlobUrl(id: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!id) {
      setUrl(null);
      return;
    }
    let alive = true;
    let got = false;
    acquire(id).then((u) => {
      got = !!u;
      if (alive) setUrl(u);
      else if (u) release(id);
    });
    return () => {
      alive = false;
      if (got) release(id);
    };
  }, [id]);
  return url;
}

export function useSettings(): [Settings, (s: Settings) => void] {
  const [s, setS] = useState<Settings>(DEFAULT_SETTINGS);
  useEffect(() => {
    let alive = true;
    const load = () => loadSettings().then((v) => alive && setS(v));
    load();
    const off = db.onDbChange((st) => st === 'kv' && load());
    return () => {
      alive = false;
      off();
    };
  }, []);
  return [s, setS];
}

export function useHashRoute(): { path: string; params: URLSearchParams } {
  const get = () => {
    const h = location.hash.replace(/^#/, '') || '/';
    const [path, q] = h.split('?');
    return { path: path || '/', params: new URLSearchParams(q ?? '') };
  };
  const [r, setR] = useState(get);
  useEffect(() => {
    const on = () => setR(get());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return r;
}

export function navigate(path: string) {
  location.hash = path;
}

export function useNow(intervalMs = 250, active = true) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs, active]);
  return now;
}

/** Atalhos de teclado globais (ignora quando digitando em campos). */
export function useHotkeys(map: Record<string, (e: KeyboardEvent) => void>, enabled = true) {
  const ref = useRef(map);
  ref.current = map;
  useEffect(() => {
    if (!enabled) return;
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key === ' ' ? 'Space' : e.key;
      const fn = ref.current[k] ?? ref.current[k.toLowerCase()];
      if (fn) {
        e.preventDefault();
        fn(e);
      }
    };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, [enabled]);
}
