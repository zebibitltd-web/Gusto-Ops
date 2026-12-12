import { getDB, type OutboxEntry } from './db';
import { isRetryable } from './retry-policy';
import { uploadToCloudinary } from '@/lib/storage/cloudinary-client';

let flushing = false;

export async function enqueueWithKey(endpoint: string, body: unknown, idempotencyKey: string, photo?: { blob: Blob; fieldName: string }): Promise<OutboxEntry> {
  const db = await getDB();
  let photoBlobId: string | undefined;
  if (photo) {
    photoBlobId = crypto.randomUUID();
    await db.put('photos', { id: photoBlobId, blob: photo.blob, createdAt: Date.now() });
  }
  const entry: OutboxEntry = { id: crypto.randomUUID(), endpoint, body, idempotencyKey, createdAt: Date.now(), attempts: 0, photoBlobId, photoFieldName: photo?.fieldName };
  await db.put('outbox', entry);
  return entry;
}

export async function listPending(): Promise<OutboxEntry[]> {
  const db = await getDB();
  return db.getAllFromIndex('outbox', 'by-created');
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
export async function markFailed(id: string, error: string, status?: number) {
  const db = await getDB();
  const e = await db.get('outbox', id);
  if (!e) return;
  e.attempts++;
  e.lastError = error;
  if (!isRetryable(status) || e.attempts >= 8) e.dead = true;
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
  if (flushing) return { sent: 0, failed: 0, skipped: true };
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
          const detail = await res.json().then((j: { error?: string }) => j?.error).catch(() => undefined);
          await markFailed(item.id, detail ? `HTTP ${res.status}: ${detail}` : `HTTP ${res.status}`, res.status);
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
