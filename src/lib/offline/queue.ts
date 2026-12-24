import { getDB, type OutboxEntry } from './db';
import { isRetryable } from './retry-policy';
import { uploadToCloudinary } from '@/lib/storage/cloudinary-client';

let flushing = false;
let owner: string | null = null;

/** The signed-in user. Set by QueueOwner for the whole app; the queue only shows and sends this person's entries. */
export function setQueueOwner(userId: string | null) { owner = userId; }

/** One-time: entries queued before records carried an owner are claimed by the first person who signs in on this device. */
export async function claimLegacyEntries() {
  if (!owner) return;
  const db = await getDB();
  for (const e of await db.getAllFromIndex('outbox', 'by-created')) {
    if (!e.userId) { e.userId = owner; await db.put('outbox', e); }
  }
}

export async function enqueueWithKey(endpoint: string, body: unknown, idempotencyKey: string, photo?: { blob: Blob; fieldName: string }): Promise<OutboxEntry> {
  const db = await getDB();
  let photoBlobId: string | undefined;
  if (photo) {
    photoBlobId = crypto.randomUUID();
    await db.put('photos', { id: photoBlobId, blob: photo.blob, createdAt: Date.now() });
  }
  const entry: OutboxEntry = { id: crypto.randomUUID(), endpoint, body, idempotencyKey, createdAt: Date.now(), attempts: 0, userId: owner ?? undefined, photoBlobId, photoFieldName: photo?.fieldName };
  await db.put('outbox', entry);
  return entry;
}

export async function listPending(): Promise<OutboxEntry[]> {
  const db = await getDB();
  const all = await db.getAllFromIndex('outbox', 'by-created');
  return owner ? all.filter((e) => e.userId === owner) : [];
}

export async function remove(id: string) {
  const db = await getDB();
  await db.delete('outbox', id);
}

/**
 * Record a failed send. Entries are NEVER deleted here: a record a farm hand
 * entered offline (e.g. a feed log rejected for "Insufficient stock") must stay
 * visible until a person fixes or discards it. Non-retryable failures are
 * flagged `dead` so flush() stops hammering the server with them.
 */
export async function markFailed(id: string, error: string, status?: number, code?: string) {
  const db = await getDB();
  const e = await db.get('outbox', id);
  if (!e) return;
  e.attempts++;
  e.lastError = error;
  e.lastCode = code;
  if (!isRetryable(status) || e.attempts >= 8) e.dead = true;
  await db.put('outbox', e);
}

/**
 * Resend an entry the server held back for confirmation, with the confirm flags merged into its body. The idempotency key
 * is kept, so if the first attempt had in fact been saved the server answers with that record instead of a second one.
 */
export async function resendConfirmed(id: string, patch: Record<string, unknown>) {
  const db = await getDB();
  const e = await db.get('outbox', id);
  if (!e || typeof e.body !== 'object' || e.body === null) return;
  e.body = { ...(e.body as Record<string, unknown>), ...patch };
  e.dead = false; e.attempts = 0; e.lastCode = undefined;
  await db.put('outbox', e);
}

/** Put a dead entry back in the queue for another attempt. */
export async function retry(id: string) {
  const db = await getDB();
  const e = await db.get('outbox', id);
  if (!e) return;
  e.dead = false;
  e.attempts = 0;
  await db.put('outbox', e);
}

export async function flush(): Promise<{ sent: number; failed: number; skipped?: boolean }> {
  if (flushing || !owner) return { sent: 0, failed: 0, skipped: true };
  flushing = true;
  try {
    const pending = await listPending();
    const db = await getDB();
    let sent = 0, failed = 0;

    for (const item of pending) {
      if (item.dead) continue; // needs a human; see /sync
      try {
        let bodyToSend = item.body as Record<string, unknown>;
        if (item.photoBlobId && item.photoFieldName && !bodyToSend[item.photoFieldName]) {
          const rec = await db.get('photos', item.photoBlobId);
          if (rec) {
            const url = await uploadToCloudinary(rec.blob);
            bodyToSend = { ...bodyToSend, [item.photoFieldName]: url };
          }
        }
        const res = await fetch(item.endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': item.idempotencyKey },
          body: JSON.stringify(bodyToSend),
        });
        if (res.ok) {
          await remove(item.id);
          if (item.photoBlobId) await db.delete('photos', item.photoBlobId);
          sent++;
        } else {
          const j = await res.json().catch(() => null) as { error?: string; code?: string } | null;
          const detail = j?.error;
          await markFailed(item.id, detail ? `HTTP ${res.status}: ${detail}` : `HTTP ${res.status}`, res.status, j?.code);
          failed++;
        }
      } catch (e) {
        await markFailed(item.id, (e as Error).message);
        failed++;
      }
    }
    return { sent, failed };
  } finally {
    flushing = false;
  }
}
