/** Rules for the supplier-receipt photo attached to an expense. Pure so the server and tests share them. */
export const MAX_RECEIPT_URL = 500;

/** Only HTTPS links on Cloudinary (our upload target) are accepted, so a pasted link cannot point anywhere else. */
export function isValidReceiptUrl(url: string | null | undefined, cloudName?: string | null): boolean {
  if (!url || url.length > MAX_RECEIPT_URL) return false;
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'https:' || u.hostname !== 'res.cloudinary.com') return false;
  if (cloudName && !u.pathname.startsWith(`/${cloudName}/`)) return false;
  return true;
}

export type Actor = { id: string; role: string };
const isManager = (a: Actor) => a.role === 'OWNER' || a.role === 'MANAGER';

/** The author or a manager may attach a photo, at any status except rejected. Only managers may remove one. */
export function canAttachReceipt(e: { status: string; recordedById: string }, a: Actor): { ok: true } | { ok: false; reason: string } {
  if (e.status === 'REJECTED') return { ok: false, reason: 'Rejected expenses are final.' };
  if (isManager(a) || e.recordedById === a.id) return { ok: true };
  return { ok: false, reason: 'You can only add a receipt to expenses you logged.' };
}
export function canRemoveReceipt(a: Actor): { ok: true } | { ok: false; reason: string } {
  return isManager(a) ? { ok: true } : { ok: false, reason: 'Manager or Owner only.' };
}
