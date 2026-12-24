'use client';
import { useEffect } from 'react';
import { setQueueOwner, claimLegacyEntries, flush } from '@/lib/offline/queue';

/**
 * Mounted once in the signed-in layout. Tells the offline queue who is signed in (so a shared phone never sends or shows
 * someone else's records) and keeps syncing in the background on every page, not only while a form is open.
 */
export function QueueOwner({ userId }: { userId: string }) {
  setQueueOwner(userId); // set during render so child forms see the owner before their own effects run

  useEffect(() => {
    setQueueOwner(userId);
    claimLegacyEntries().catch(() => {});
    const tick = () => { if (navigator.onLine) flush().catch(() => {}); };
    tick();
    const iv = setInterval(tick, 30_000);
    window.addEventListener('online', tick);
    return () => { clearInterval(iv); window.removeEventListener('online', tick); setQueueOwner(null); };
  }, [userId]);

  return null;
}
