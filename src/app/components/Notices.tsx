/**
 * Standard in-card notices: at most `limit` lines are shown, the rest sit behind "+N more" (native <details>,
 * no JS), and the expanded list scrolls inside a fixed height, so a card never grows with the number of notices.
 * Keep each message to one short sentence.
 */
const TONE = { warn: 'text-amber-800', info: 'text-slate-600', error: 'text-rose-700' } as const;

export function Notices({ items, tone = 'warn', limit = 2, className = '' }: {
  items: (string | null | undefined | false)[]; tone?: keyof typeof TONE; limit?: number; className?: string;
}) {
  const list = Array.from(new Set(items.filter((x): x is string => !!x)));
  if (list.length === 0) return null;
  const shown = list.slice(0, limit);
  const rest = list.slice(limit);
  const line = (t: string, i: number) => (
    <li key={i} className="flex gap-1.5" title={t}>
      <span aria-hidden className="shrink-0">⚠</span><span className="line-clamp-2">{t}</span>
    </li>
  );
  return (
    <div className={`text-xs ${TONE[tone]} ${className}`} role={tone === 'error' ? 'alert' : undefined}>
      <ul className="space-y-1">{shown.map(line)}</ul>
      {rest.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer select-none font-medium underline decoration-dotted">+{rest.length} more</summary>
          <ul className="mt-1 space-y-1 max-h-40 overflow-y-auto pr-1">{rest.map((t, i) => line(t, i + limit))}</ul>
        </details>
      )}
    </div>
  );
}
