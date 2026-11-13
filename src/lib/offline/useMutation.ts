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
  ): Promise<{ queued: boolean; data?: TResult; error?: string }> => {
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
        return { queued: false, error: `HTTP ${res.status}` };
      } catch {
        // Network hiccup — try to upload photo, then queue with URL if possible
        if (photo) {
          try {
            const url = await uploadToCloudinary(photo.blob);
            const bodyWithPhoto: Record<string, unknown> = {
              ...(body as Record<string, unknown>),
              [photo.fieldName]: url,
            };
            await enqueueWithKey(endpoint, bodyWithPhoto, idemKey);
          } catch {
            // Upload failed too — queue with blob, will retry on flush
            await enqueueWithKey(endpoint, body, idemKey, photo);
          }
        } else {
          await enqueueWithKey(endpoint, body, idemKey);
        }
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
