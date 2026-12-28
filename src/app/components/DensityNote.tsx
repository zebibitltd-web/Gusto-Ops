import { stockingDensity } from '@/lib/automation/stocking';

/** Amber note under a fish-count field or at the top of a batch. Nothing is shown while the count is within the farm's range. */
export function DensityNote({ stage, count, className = '' }: { stage: string; count: number; className?: string }) {
  const d = stockingDensity(stage, count);
  if (!d.message) return null;
  return <p role="status" className={`rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 ${className}`}>{d.message}</p>;
}
