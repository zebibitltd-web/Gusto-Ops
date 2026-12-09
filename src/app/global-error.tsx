'use client';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html>
      <body>
        <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50">
          <div className="text-center space-y-4 max-w-md">
            <h1 className="text-xl font-bold text-slate-900">Critical System Error</h1>
            <p className="text-sm text-slate-500">{error.message || 'The application encountered a critical error.'}</p>
            {error.digest && <p className="text-xs text-slate-400 font-mono bg-white p-2 rounded border">Digest: {error.digest}</p>}
            <button onClick={() => reset()} className="btn">Reload Page</button>
          </div>
        </div>
      </body>
    </html>
  );
}
