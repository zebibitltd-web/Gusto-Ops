import { getDB, type OutboxEntry } from './db';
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

export async function markFailed(id: string, error: string) {
  const db = await getDB();
  const e = await db.get('outbox', id);
  if (!e) return;
  e.attempts++;
  e.lastError = error;
  
  // FIX C3-R2: Do NOT delete on 401 (Auth), 403 (Forbidden), 408 (Timeout), or 429 (Rate Limit)
  // Only delete if it's a true 400 (Bad Request) or we've tried 5 times.
  const isAuthError = error.includes('401') || error.includes('403') || error.includes('429');
  const permanent = (!isAuthError && /^HTTP 4\d{2}$/.test(error)) || e.attempts >= 5;
  
  if (permanent) {
    await db.delete('outbox', id);
    if (e.photoBlobId) await db.delete('photos', e.photoBlobId);
    console.warn('[offline] dropped permanently failed item', e);
  } else {
    await db.put('outbox', e);
  }
}

export async function flush(): Promise<{ sent: number; failed: number; skipped?: boolean }> {
  if (flushing) return { sent: 0, failed: 0, skipped: true };
  flushing = true;
  try {
    const pending = await listPending();
    const db = await getDB();
    let sent = 0, failed = 0;

    for (const item of pending) {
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
          await markFailed(item.id, `HTTP ${res.status}`);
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
