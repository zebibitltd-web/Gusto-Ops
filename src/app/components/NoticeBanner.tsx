'use client';
import { useState } from 'react';

interface Notice { id: string; title: string; body: string; }

export function NoticeBanner({ notices, className = '' }: { notices: Notice[]; className?: string }) {
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const visible = notices.filter(n => !dismissed.has(n.id));
  if (visible.length === 0) return null;
  return (
    <div className={`space-y-2 ${className}`}>
      {visible.map(n => (
        <div key={n.id} className="rounded-lg border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-4 animate-slide-up flex items-start gap-3">
          <div className="w-8 h-8 rounded-lg bg-sky-100 flex items-center justify-center flex-shrink-0">
            <svg className="w-4 h-4 text-sky-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-semibold text-sky-900">{n.title}</div>
            <div className="text-sm text-sky-800 whitespace-pre-wrap mt-0.5">{n.body}</div>
          </div>
          <button onClick={() => setDismissed(new Set([...dismissed, n.id]))} aria-label="Dismiss notice" className="text-sky-500 hover:text-sky-600">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>
      ))}
    </div>
  );
}
