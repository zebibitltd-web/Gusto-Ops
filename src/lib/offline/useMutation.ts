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
    const on = () => { setOnline(true); flush().then(refreshPending); };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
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
        if (res.ok) return { queued: false, data: (await res.json()) as TResult };
        return { queued: false, error: `HTTP ${res.status}` };
      } catch {
        await enqueueWithKey(endpoint, body, idemKey, photo);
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
