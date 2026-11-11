'use client';
export default function Error({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="p-6 max-w-md mx-auto space-y-3">
      <h1 className="text-xl font-bold">Something went wrong</h1>
      <p className="text-sm text-slate-600 break-words">{error.message}</p>
      <button onClick={reset} className="btn">Try again</button>
    </div>
  );
}
