'use client';
import { useEffect } from 'react';
import { unstable_rethrow } from 'next/navigation';

export default function Error({ error, reset }: { error: Error & { digest?: string }, reset: () => void }) {
  useEffect(() => {
    try {
      unstable_rethrow(error);
    } catch (e) {
      throw e;
    }
    console.error('[App Error]', error);
  }, [error]);

  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="text-center space-y-4 max-w-md">
        <div className="w-16 h-16 bg-rose-100 rounded-full flex items-center justify-center mx-auto text-rose-600">
          <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
        </div>
        <h1 className="text-xl font-bold text-slate-900">Something went wrong</h1>
        <p className="text-sm text-slate-500">{error.message || 'An unexpected error occurred.'}</p>
        {error.digest && <p className="text-xs text-slate-400 font-mono bg-slate-50 p-2 rounded">Digest: {error.digest}</p>}
        <button onClick={() => reset()} className="btn">Try again</button>
      </div>
    </div>
  );
}
