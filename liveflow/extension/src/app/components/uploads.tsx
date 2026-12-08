import { useCallback, useState } from 'react';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { formatBytes } from '../../shared/utils';

export interface UploadJob {
  id: number;
  name: string;
  size: number;
  state: 'working' | 'done' | 'error';
  message?: string;
}

/** Processa uploads em sequência (evita travar o navegador com vários vídeos grandes). */
export function useUploader<T>(handler: (f: File) => Promise<T>, onDone?: (r: T) => void) {
  const [jobs, setJobs] = useState<UploadJob[]>([]);
  const run = useCallback(
    async (files: File[]) => {
      const base = Date.now();
      const newJobs = files.map((f, i) => ({ id: base + i, name: f.name, size: f.size, state: 'working' as const }));
      setJobs((j) => [...newJobs, ...j.filter((x) => x.state === 'working')]);
      for (let i = 0; i < files.length; i++) {
        const id = newJobs[i].id;
        try {
          const r = await handler(files[i]);
          setJobs((j) => j.map((x) => (x.id === id ? { ...x, state: 'done' } : x)));
          onDone?.(r);
        } catch (e) {
          const msg = (e as Error)?.name === 'QuotaExceededError' ? 'Sem espaço de armazenamento disponível.' : (e as Error)?.message ?? String(e);
          setJobs((j) => j.map((x) => (x.id === id ? { ...x, state: 'error', message: msg } : x)));
        }
      }
      setTimeout(() => setJobs((j) => j.filter((x) => x.state !== 'done')), 4000);
    },
    [handler, onDone],
  );
  const dismiss = (id: number) => setJobs((j) => j.filter((x) => x.id !== id));
  return { jobs, run, dismiss };
}

export function UploadList({ jobs, dismiss }: { jobs: UploadJob[]; dismiss: (id: number) => void }) {
  if (!jobs.length) return null;
  return (
    <div className="card mb-5 divide-y divide-ink-700/60">
      {jobs.map((j) => (
        <div key={j.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
          {j.state === 'working' && <Loader2 size={16} className="animate-spin text-brand-400" />}
          {j.state === 'done' && <CheckCircle2 size={16} className="text-emerald-400" />}
          {j.state === 'error' && <XCircle size={16} className="text-red-400" />}
          <span className="min-w-0 flex-1 truncate text-ink-200">{j.name}</span>
          <span className="text-xs text-ink-500">{formatBytes(j.size)}</span>
          <span className={`text-xs ${j.state === 'error' ? 'text-red-300' : 'text-ink-400'}`}>
            {j.state === 'working' ? 'Processando…' : j.state === 'done' ? 'Salvo' : j.message}
          </span>
          {j.state === 'error' && (
            <button className="text-xs text-ink-400 hover:text-white" onClick={() => dismiss(j.id)}>
              Fechar
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
