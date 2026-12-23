'use client';
import { useCallback, useEffect, useState } from 'react';
import { enqueueWithKey, flush, listPending } from './queue';
import { uploadToCloudinary } from '@/lib/storage/cloudinary-client';

export function useOnlineMutation<TResult>(endpoint: string) {
  const [pending, setPending] = useState(0);
  const [online, setOnline] = useState(true);

  const refreshPending = useCallback(async () => {
    setPending((await listPending()).length);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setOnline(navigator.onLine);
    refreshPending();

    const tick = () => {
      if (navigator.onLine) flush().then(refreshPending).catch(() => {});
    };
    tick();
    const iv = setInterval(tick, 30_000);

    const on = () => { setOnline(true); tick(); };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);

    return () => {
      clearInterval(iv);
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, [refreshPending]);

  const submit = useCallback(async (
    body: unknown,
    photo?: { blob: Blob; fieldName: string },
  ): Promise<{ queued: boolean; data?: TResult; error?: string; code?: string }> => {
    const idemKey = crypto.randomUUID();

    if (navigator.onLine) {
      try {
        let bodyToSend = body as Record<string, unknown>;
        if (photo) {
          const url = await uploadToCloudinary(photo.blob);
          bodyToSend = { ...bodyToSend, [photo.fieldName]: url };
        }
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idemKey },
          body: JSON.stringify(bodyToSend),
        });

        if (res.status === 401) {
          if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
            window.location.href = '/login';
          }
          return { queued: false, error: 'session_expired' };
        }

        if (res.ok) return { queued: false, data: (await res.json()) as TResult };
        // Show the server's own explanation (and any code the form can react to) instead of a bare status.
        const errBody = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
        return { queued: false, error: errBody?.error ?? `HTTP ${res.status}`, code: errBody?.code };
      } catch {
        // If photo was already uploaded above, we queue the bodyToSend (which has the URL)
        // We don't queue the blob again to prevent duplicate uploads.
        const bodyToQueue = (photo && (body as any)[photo.fieldName]) 
          ? body 
          : body;
          
        await enqueueWithKey(endpoint, body, idemKey, photo ? { blob: photo.blob, fieldName: photo.fieldName } : undefined);
        await refreshPending();
        return { queued: true };
      }
    }

    await enqueueWithKey(endpoint, body, idemKey, photo);
    await refreshPending();
    return { queued: true };
  }, [endpoint, refreshPending]);

  return { submit, pending, online, refreshPending };
}
