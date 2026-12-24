/**
 * Compact metric tile for use INSIDE a card (the full `Card` is a stand-alone tile and looks heavy when nested).
 * Fixed structure so a row of tiles always lines up: label, value, one-line sub (truncated, full text on hover).
 */
const TREND = { up: 'text-emerald-700', down: 'text-rose-700', neutral: 'text-slate-500' } as const;

export function Stat({ label, value, sub, trend = 'neutral' }: { label: string; value: string; sub?: string; trend?: keyof typeof TREND }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 truncate">{label}</div>
      <div className="mt-0.5 text-lg font-bold leading-tight text-slate-900 tabular-nums truncate">{value}</div>
      <div className={`mt-0.5 h-4 text-xs truncate ${TREND[trend]}`} title={sub}>{sub ?? '\u00A0'}</div>
    </div>
  );
}
