import { describe, it, expect, vi, afterEach } from 'vitest';
import { confirmAction, promptText, notify, registerDialogHost, type DialogRequest } from './dialogs';

afterEach(() => { registerDialogHost(null); vi.restoreAllMocks(); });

describe('in-app dialogs', () => {
  it('confirmAction resolves with the host answer', async () => {
    registerDialogHost(r => { if (r.kind === 'confirm') r.resolve(true); });
    expect(await confirmAction('Delete?')).toBe(true);
    registerDialogHost(r => { if (r.kind === 'confirm') r.resolve(false); });
    expect(await confirmAction('Delete?')).toBe(false);
  });
  it('promptText resolves text or null on cancel', async () => {
    registerDialogHost(r => { if (r.kind === 'prompt') r.resolve('because'); });
    expect(await promptText('Why?')).toBe('because');
    registerDialogHost(r => { if (r.kind === 'prompt') r.resolve(null); });
    expect(await promptText('Why?')).toBeNull();
  });
  it('notify sends a toast with its kind', () => {
    const seen: DialogRequest[] = [];
    registerDialogHost(r => seen.push(r));
    notify('Saved', 'success');
    expect(seen[0]).toMatchObject({ kind: 'toast', message: 'Saved', toast: 'success' });
  });
  it('falls back to native dialogs when no host is mounted', async () => {
    const confirm = vi.fn().mockReturnValue(true), prompt = vi.fn().mockReturnValue('x');
    vi.stubGlobal('window', { confirm, prompt, alert: vi.fn() });
    expect(await confirmAction('Sure?')).toBe(true);
    expect(await promptText('Why?', { defaultValue: 'd' })).toBe('x');
    expect(confirm).toHaveBeenCalledWith('Sure?'); expect(prompt).toHaveBeenCalledWith('Why?', 'd');
    vi.unstubAllGlobals();
  });
});
