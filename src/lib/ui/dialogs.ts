'use client';
/**
 * In-app replacements for window.confirm / prompt / alert.
 * Call sites stay one line: `if (!(await confirmAction('Delete this notice?'))) return;`
 * The <DialogHost /> mounted in the app layout renders them. Without a host (tests, unmounted) we fall back to
 * the native dialogs so an action is never silently skipped.
 */
export interface ConfirmOptions { title?: string; confirmLabel?: string; cancelLabel?: string; danger?: boolean }
export interface PromptOptions { title?: string; defaultValue?: string; placeholder?: string; confirmLabel?: string; required?: boolean; multiline?: boolean }
export type ToastKind = 'error' | 'success' | 'info';

export type DialogRequest =
  | { kind: 'confirm'; message: string; opts: ConfirmOptions; resolve: (v: boolean) => void }
  | { kind: 'prompt'; message: string; opts: PromptOptions; resolve: (v: string | null) => void }
  | { kind: 'toast'; message: string; toast: ToastKind };

type Handler = (r: DialogRequest) => void;
let handler: Handler | null = null;

export function registerDialogHost(h: Handler | null) { handler = h; }

export function confirmAction(message: string, opts: ConfirmOptions = {}): Promise<boolean> {
  if (!handler) return Promise.resolve(typeof window !== 'undefined' ? window.confirm(message) : false);
  return new Promise(resolve => handler!({ kind: 'confirm', message, opts, resolve }));
}

/** Resolves to the text, or null when cancelled. Required prompts cannot be confirmed empty. */
export function promptText(message: string, opts: PromptOptions = {}): Promise<string | null> {
  if (!handler) return Promise.resolve(typeof window !== 'undefined' ? window.prompt(message, opts.defaultValue ?? '') : null);
  return new Promise(resolve => handler!({ kind: 'prompt', message, opts, resolve }));
}

export function notify(message: string, kind: ToastKind = 'error') {
  if (!handler) { if (typeof window !== 'undefined') window.alert(message); return; }
  handler({ kind: 'toast', message, toast: kind });
}
