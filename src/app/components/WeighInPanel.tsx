import Link from 'next/link';
import { weighInMessage, type WeighStatus } from '@/lib/automation/weigh-in-gate';

export interface WeighInRow { batchId: string; pondCode: string; status: WeighStatus }

const ORDER = { BLOCKED: 0, OVERDUE: 1, DUE_TODAY: 2, DUE_SOON: 3, OK: 4 } as const;
const DOT: Record<string, string> = { BLOCKED: 'bg-rose-500', OVERDUE: 'bg-orange-500', DUE_TODAY: 'bg-amber-500', DUE_SOON: 'bg-amber-300' };

/** Dashboard block: batches whose weigh-in is due soon, due or overdue, worst first. Hidden when everything is current. */
export function WeighInPanel({ rows }: { rows: WeighInRow[] }) {
  const due = rows.filter(r => r.status.state !== 'OK').sort((a, b) => ORDER[a.status.state] - ORDER[b.status.state] || a.status.daysToDue - b.status.daysToDue);
  if (due.length === 0) return null;
  const blocked = due.some(r => r.status.state === 'BLOCKED');
  return (
    <section aria-label="Weigh-ins due" className={`rounded-2xl border-2 p-4 ${blocked ? 'border-rose-300 bg-rose-50' : 'border-amber-200 bg-amber-50'}`}>
      <h2 className="text-base font-bold text-slate-900 mb-2">Weigh-ins due ({due.length})</h2>
      <ul className="divide-y divide-slate-200/70">
        {due.map(r => (
          <li key={r.batchId}>
            <Link href={`/batches/${r.batchId}/growth`} className="flex items-center gap-3 py-3 min-h-11">
              <span className={`h-2.5 w-2.5 rounded-full flex-shrink-0 ${DOT[r.status.state]}`} aria-hidden />
              <span className="font-semibold text-slate-900">{r.pondCode}</span>
              <span className="text-sm text-slate-700 flex-1 min-w-0">{r.status.state === 'BLOCKED' ? `Overdue by ${-r.status.daysToDue} days: feed logging stopped` : weighInMessage(r.status)}</span>
              <span className="text-sm font-medium text-teal-700 flex-shrink-0">Weigh →</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
