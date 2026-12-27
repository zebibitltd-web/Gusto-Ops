import Link from 'next/link';
import { weighInMessage, type WeighStatus } from '@/lib/automation/weigh-in-gate';
import { WeighInOverride } from './WeighInOverride';

const TONE: Record<string, string> = {
  DUE_SOON: 'border-amber-200 bg-amber-50 text-amber-900',
  DUE_TODAY: 'border-amber-300 bg-amber-50 text-amber-900',
  OVERDUE: 'border-orange-300 bg-orange-50 text-orange-900',
  BLOCKED: 'border-rose-300 bg-rose-50 text-rose-900',
};

/** Prominent weigh-in status for one batch. Renders nothing while the weigh-in is comfortably current. */
export function WeighInBanner({ batchId, status, canOverride, overridden }: { batchId: string; status: WeighStatus; canOverride: boolean; overridden?: boolean }) {
  if (status.state === 'OK') return null;
  const blocked = status.state === 'BLOCKED';
  return (
    <div role={blocked ? 'alert' : 'status'} className={`rounded-xl border-2 p-4 flex flex-col sm:flex-row sm:items-center gap-3 ${TONE[status.state]}`}>
      <div className="flex-1 min-w-0">
        <div className="text-sm font-bold">{blocked ? 'Feed logging is stopped for this batch' : 'Weigh-in'}</div>
        <div className="text-sm mt-0.5">{overridden ? 'Weigh-in overdue. A manager allowed logging for today; record the weigh-in as soon as you can.' : weighInMessage(status)}</div>
      </div>
      <div className="flex flex-col sm:items-end gap-2 sm:w-64">
        <Link href={`/batches/${batchId}/growth`} className="btn text-center">Record weigh-in</Link>
        {blocked && !overridden && canOverride && <WeighInOverride batchId={batchId} />}
      </div>
    </div>
  );
}
