'use client';
import { useState, useEffect } from 'react';

export function DismissibleBanner({ id, children }: { id: string, children: React.ReactNode }) {
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (localStorage.getItem(`dismissed_${id}`)) {
      setDismissed(true);
    }
  }, [id]);

  if (dismissed) return null;

  return (
    <div className="relative rounded-xl bg-rose-50 border border-rose-200 p-4 text-sm text-rose-800 flex items-start gap-3 animate-fade-in">
      <svg className="w-5 h-5 flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
      <div className="flex-1">{children}</div>
      <button 
        onClick={() => { localStorage.setItem(`dismissed_${id}`, '1'); setDismissed(true); }}
        className="text-rose-400 hover:text-rose-700 p-1"
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
      </button>
    </div>
  );
}
