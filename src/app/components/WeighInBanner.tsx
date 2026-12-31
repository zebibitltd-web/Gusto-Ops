import Link from 'next/link';
import { weighInMessage, type WeighStatus } from '@/lib/automation/weigh-in-gate';

const TONE: Record<string, string> = {
  DUE_SOON: 'border-amber-200 bg-amber-50 text-amber-900',
  DUE_TODAY: 'border-amber-300 bg-amber-50 text-amber-900',
  OVERDUE: 'border-orange-300 bg-orange-50 text-orange-900',
  STALE: 'border-rose-300 bg-rose-50 text-rose-900',
};

/** Prominent weigh-in status for one batch. Renders nothing while the weigh-in is comfortably current. Logging is never stopped. */
export function WeighInBanner({ batchId, status }: { batchId: string; status: WeighStatus }) {
  if (status.state === 'OK') return null;
  const stale = status.state === 'STALE';
  return (
    <div role={stale ? 'alert' : 'status'} className={`rounded-xl border-2 p-4 flex flex-col sm:flex-row sm:items-center gap-3 ${TONE[status.state]}`}>
      <div className="flex-1 min-w-0">
        <div className="text-sm font-bold">{stale ? 'Weigh-in is long overdue' : 'Weigh-in'}</div>
        <div className="text-sm mt-0.5">{weighInMessage(status)}</div>
      </div>
      <div className="sm:w-56">
        <Link href={`/batches/${batchId}/growth`} className="btn text-center block">Record weigh-in</Link>
      </div>
    </div>
  );
}
