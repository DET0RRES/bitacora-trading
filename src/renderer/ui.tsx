import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDownLeft, Trophy, X } from 'lucide-react';
import type { Outcome } from '../model.ts';

export function errorMessage(error: unknown) {
  return String(error instanceof Error ? error.message : error)
    .replace(/^Error invoking remote method '[^']+': Error: /, '');
}

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const locked = useRef(false);
  async function run(work: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try { await work(); }
    catch (failure) { setError(errorMessage(failure)); }
    finally { locked.current = false; setBusy(false); }
  }
  return { busy, error, setError, run };
}

export function Modal({ title, subtitle, onClose, variant = '', implicitDismiss = true, children }: {
  title: string; subtitle?: string; onClose: () => void; variant?: string; implicitDismiss?: boolean; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog className={`dialog ${variant}`} ref={ref} aria-label={title} onCancel={event => {
    event.preventDefault();
    event.stopPropagation();
    if (implicitDismiss) onClose();
  }} onClick={event => {
    if (implicitDismiss && event.target === event.currentTarget) {
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
    }
  }}>
    <header className="dialog-header">
      <div><h2>{title}</h2>{subtitle && <p className="muted">{subtitle}</p>}</div>
      <button type="button" className="icon-button" aria-label="Cerrar" onClick={onClose}><X size={20} /></button>
    </header>
    {children}
  </dialog>;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

export function Alert({ children }: { children?: ReactNode }) {
  return children ? <p className="form-error" role="alert">{children}</p> : null;
}

export function Status({ kind, children }: { kind: Outcome | 'withdrawal' | 'phase'; children?: ReactNode }) {
  return <span className={`status status-${kind.toLowerCase()}`}>
    {kind === 'withdrawal' ? <><ArrowDownLeft size={13} /> Retirada</> : kind === 'phase' ? <Trophy size={13} /> : <><i />{kind}</>}
    {children && <strong>{children}</strong>}
  </span>;
}

export function Brand() {
  return <div className="brand">
    <div className="brand-icon" aria-hidden="true"><i /><i /><i /></div>
    <div>Bitácora<span>Trading</span></div>
  </div>;
}
