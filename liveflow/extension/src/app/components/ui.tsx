import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, UploadCloud, X, XCircle } from 'lucide-react';

// ---------------- Modal ----------------
export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-fade-in" onMouseDown={onClose}>
      <div
        className={`card flex max-h-[92vh] w-full flex-col overflow-hidden ${wide ? 'max-w-4xl' : 'max-w-lg'}`}
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        {title && (
          <div className="flex items-center justify-between border-b border-ink-700/70 px-5 py-4">
            <h3 className="text-base font-semibold text-white">{title}</h3>
            <button className="btn-icon" onClick={onClose} aria-label="Fechar">
              <X size={18} />
            </button>
          </div>
        )}
        <div className="overflow-y-auto p-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-ink-700/70 px-5 py-3.5">{footer}</div>}
      </div>
    </div>
  );
}

// ---------------- Confirmação ----------------
type ConfirmOpts = { title: string; message: ReactNode; confirmText?: string; danger?: boolean };
const ConfirmCtx = createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setState({ ...o, resolve })), []);
  const close = (v: boolean) => {
    state?.resolve(v);
    setState(null);
  };
  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      <Modal
        open={!!state}
        onClose={() => close(false)}
        title={
          <span className="flex items-center gap-2">
            {state?.danger && <AlertTriangle size={18} className="text-red-400" />}
            {state?.title}
          </span>
        }
        footer={
          <>
            <button className="btn-ghost" onClick={() => close(false)}>
              Cancelar
            </button>
            <button className={state?.danger ? 'btn bg-red-500 text-white hover:bg-red-600' : 'btn-primary'} onClick={() => close(true)} autoFocus>
              {state?.confirmText ?? 'Confirmar'}
            </button>
          </>
        }
      >
        <div className="text-sm text-ink-300">{state?.message}</div>
      </Modal>
    </ConfirmCtx.Provider>
  );
}

export const useConfirm = () => useContext(ConfirmCtx);

// ---------------- Toasts ----------------
type ToastKind = 'success' | 'error' | 'info';
type Toast = { id: number; kind: ToastKind; text: string };
const ToastCtx = createContext<(kind: ToastKind, text: string) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const idRef = useRef(0);
  const push = useCallback((kind: ToastKind, text: string) => {
    const id = ++idRef.current;
    setToasts((t) => [...t.slice(-4), { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-5 right-5 z-[60] flex w-[360px] flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto card flex items-start gap-3 px-4 py-3 text-sm animate-fade-in ${
              t.kind === 'error' ? 'border-red-500/40' : t.kind === 'success' ? 'border-emerald-500/40' : 'border-brand-500/40'
            }`}
          >
            {t.kind === 'error' ? (
              <XCircle size={18} className="mt-0.5 shrink-0 text-red-400" />
            ) : t.kind === 'success' ? (
              <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-400" />
            ) : (
              <Info size={18} className="mt-0.5 shrink-0 text-brand-400" />
            )}
            <span className="flex-1 text-ink-200">{t.text}</span>
            <button className="text-ink-500 hover:text-white" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}>
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

// ---------------- Controles ----------------
export function Toggle({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; hint?: ReactNode; disabled?: boolean }) {
  return (
    <label className={`flex cursor-pointer items-start justify-between gap-4 ${disabled ? 'opacity-50' : ''}`}>
      {(label || hint) && (
        <span className="min-w-0">
          {label && <span className="block text-sm font-medium text-ink-200">{label}</span>}
          {hint && <span className="block text-xs text-ink-400">{hint}</span>}
        </span>
      )}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition ${checked ? 'bg-gradient-to-r from-brand-500 to-hot-500' : 'bg-ink-700'}`}
      >
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? 'left-[22px]' : 'left-0.5'}`} />
      </button>
    </label>
  );
}

export function Slider({ value, onChange, min = 0, max = 1, step = 0.01, className = '' }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; className?: string }) {
  return (
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className={`h-1.5 w-full cursor-pointer ${className}`}
    />
  );
}

export function PageHeader({ title, subtitle, actions, icon }: { title: string; subtitle?: ReactNode; actions?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="flex items-center gap-3">
        {icon && <div className="grid h-11 w-11 place-items-center rounded-2xl bg-gradient-to-br from-brand-500/25 to-hot-500/20 text-brand-300">{icon}</div>}
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">{title}</h1>
          {subtitle && <p className="mt-0.5 text-sm text-ink-400">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({ icon, title, text, action }: { icon: ReactNode; title: string; text?: ReactNode; action?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <div className="grid h-14 w-14 place-items-center rounded-2xl bg-ink-800 text-brand-400">{icon}</div>
      <div className="text-base font-semibold text-white">{title}</div>
      {text && <div className="max-w-md text-sm text-ink-400">{text}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/** Área de arrastar-e-soltar + botão de seleção de arquivos. */
export function FileDrop({ accept, multiple, onFiles, label, hint, compact }: { accept: string; multiple?: boolean; onFiles: (f: File[]) => void; label: string; hint?: string; compact?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const files = Array.from(e.dataTransfer.files);
        if (files.length) onFiles(multiple ? files : files.slice(0, 1));
      }}
      onClick={() => ref.current?.click()}
      className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed text-center transition ${
        compact ? 'px-4 py-5' : 'px-6 py-10'
      } ${over ? 'border-brand-400 bg-brand-500/10' : 'border-ink-700 bg-ink-900/50 hover:border-brand-500/60 hover:bg-ink-800/60'}`}
    >
      <UploadCloud className="text-brand-400" size={compact ? 22 : 30} />
      <div className="text-sm font-semibold text-white">{label}</div>
      {hint && <div className="text-xs text-ink-400">{hint}</div>}
      <input
        ref={ref}
        type="file"
        accept={accept}
        multiple={multiple}
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
    </div>
  );
}

export function StatusDot({ ok, warn, pulse }: { ok: boolean; warn?: boolean; pulse?: boolean }) {
  const c = ok ? 'bg-emerald-400' : warn ? 'bg-amber-400' : 'bg-red-400';
  return <span className={`inline-block h-2.5 w-2.5 rounded-full ${c} ${pulse ? 'animate-pulse-dot' : ''}`} />;
}

export function Field({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <label className="label">{label}</label>
      {children}
    </div>
  );
}
