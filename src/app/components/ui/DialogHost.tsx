'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Dialog } from './Dialog';
import { registerDialogHost, type DialogRequest, type ToastKind } from '@/lib/ui/dialogs';

type Active = Exclude<DialogRequest, { kind: 'toast' }>;
interface Toast { id: number; message: string; kind: ToastKind }

const TOAST_STYLE: Record<ToastKind, string> = {
  error: 'bg-rose-50 border-rose-200 text-rose-900',
  success: 'bg-emerald-50 border-emerald-200 text-emerald-900',
  info: 'bg-slate-50 border-slate-200 text-slate-800',
};

export function DialogHost() {
  const [queue, setQueue] = useState<Active[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [text, setText] = useState('');
  const nextId = useRef(1);
  const inputRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const active = queue[0];

  const dismissToast = useCallback((id: number) => setToasts(t => t.filter(x => x.id !== id)), []);

  useEffect(() => {
    registerDialogHost(r => {
      if (r.kind === 'toast') {
        const id = nextId.current++;
        setToasts(t => [...t.slice(-3), { id, message: r.message, kind: r.toast }]);
        setTimeout(() => dismissToast(id), r.toast === 'error' ? 8000 : 4000);
      } else {
        setQueue(q => [...q, r]);
      }
    });
    return () => registerDialogHost(null);
  }, [dismissToast]);

  useEffect(() => {
    if (active?.kind === 'prompt') { setText(active.opts.defaultValue ?? ''); setTimeout(() => inputRef.current?.focus(), 0); }
  }, [active]);

  function finish(value: boolean | string | null) {
    if (!active) return;
    if (active.kind === 'confirm') active.resolve(value === true);
    else active.resolve(typeof value === 'string' ? value : null);
    setQueue(q => q.slice(1));
  }

  const canSubmit = active?.kind !== 'prompt' || !(active.opts.required ?? true) || text.trim().length > 0;

  return (
    <>
      {active && (
        <Dialog
          isOpen
          onClose={() => finish(active.kind === 'confirm' ? false : null)}
          title={active.opts.title ?? (active.kind === 'confirm' ? 'Confirm' : 'Enter details')}
          actions={
            <>
              <button type="button" autoFocus={active.kind === 'confirm' && !!active.opts.danger} className="btn-secondary" onClick={() => finish(active.kind === 'confirm' ? false : null)}>
                {active.kind === 'confirm' ? active.opts.cancelLabel ?? 'Cancel' : 'Cancel'}
              </button>
              <button
                type="button"
                autoFocus={active.kind === 'confirm' && !active.opts.danger}
                disabled={!canSubmit}
                className={active.kind === 'confirm' && active.opts.danger ? 'btn !bg-rose-600 hover:!bg-rose-700' : 'btn'}
                onClick={() => finish(active.kind === 'confirm' ? true : text.trim())}
              >
                {active.opts.confirmLabel ?? (active.kind === 'confirm' ? 'Confirm' : 'OK')}
              </button>
            </>
          }
        >
          <form onSubmit={e => { e.preventDefault(); if (active.kind === 'prompt' && canSubmit) finish(text.trim()); }} className="space-y-3">
            <p className="text-sm text-slate-700 whitespace-pre-line">{active.message}</p>
            {active.kind === 'prompt' && (active.opts.multiline
              ? <textarea ref={inputRef} className="input" rows={3} value={text} onChange={e => setText(e.target.value)} placeholder={active.opts.placeholder} aria-label={active.message} />
              : <input ref={inputRef} className="input" value={text} onChange={e => setText(e.target.value)} placeholder={active.opts.placeholder} aria-label={active.message} />)}
          </form>
        </Dialog>
      )}
      <div className="fixed bottom-4 right-4 left-4 sm:left-auto sm:w-96 z-[110] space-y-2 pointer-events-none" aria-live="polite">
        {toasts.map(t => (
          <div key={t.id} role={t.kind === 'error' ? 'alert' : 'status'} className={`pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-lg ${TOAST_STYLE[t.kind]}`}>
            <span className="flex-1">{t.message}</span>
            <button type="button" aria-label="Dismiss" onClick={() => dismissToast(t.id)} className="opacity-60 hover:opacity-100">✕</button>
          </div>
        ))}
      </div>
    </>
  );
}
