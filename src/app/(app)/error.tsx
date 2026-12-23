'use client';
import { useEffect } from 'react';
import { unstable_rethrow } from 'next/navigation';

/** Keeps the sidebar and header on screen when one page fails, instead of replacing the whole app. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    try { unstable_rethrow(error); } catch (e) { throw e; }
    console.error('[Page Error]', error);
  }, [error]);

  return (
    <div className="card p-8 text-center space-y-3 max-w-lg mx-auto mt-8" role="alert">
      <h1 className="text-lg font-bold text-slate-900">This page could not load</h1>
      <p className="text-sm text-slate-500">Check your connection and try again. If it keeps happening, tell the farm owner{error.digest ? ` (reference ${error.digest})` : ''}.</p>
      <button onClick={() => reset()} className="btn">Try again</button>
    </div>
  );
}
