import { getBatchBaseline } from '@/lib/automation/baseline';
import { estimateFishCount } from '@/lib/finance/sale-guards';
import { getBatchFeedState } from './batch-state.service';
import { appError } from '@/lib/api-error';

export const ESTIMATED_COUNT_NOTE = 'Sold by weight: fish count estimated from the latest average weight.';

/**
 * Fish are often sold by weight with no count. When the person gives none, estimate it from the batch's latest mean weight
 * (capped at the fish believed to remain) and say so, so the headcount stays usable and nobody mistakes it for a counted figure.
 */
export async function resolveFishCount(batchId: string, kg: number, given?: number | null): Promise<{ count: number; estimated: boolean }> {
  if (given && given > 0) return { count: given, estimated: false };
  const [st, baseline] = await Promise.all([getBatchFeedState(batchId).catch(() => null), getBatchBaseline(batchId)]);
  const est = estimateFishCount(kg, st?.weight.weightG ?? null, baseline?.survivors ?? null);
  if (!est) throw appError(400, 'COUNT_NEEDED', 'No average weight is known for this batch yet, so the fish count cannot be estimated. Enter a count or record a weigh-in first.');
  return { count: est, estimated: true };
}
