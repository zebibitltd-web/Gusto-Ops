/**
 * Correcting the number of fish a batch was stocked with, when the original record was wrong.
 * Pure rules: the server action feeds in plain records and shows the result before anything is saved.
 */
import { survivorsOf, type ScoreInput } from './scorecard';
import { onboardingLoss } from './survivors';

export const MAX_STOCKED = 1_000_000;
/** A change bigger than this share of the recorded count needs an explicit confirmation. */
export const LARGE_CHANGE_SHARE = 0.25;
export const MIN_REASON_LENGTH = 5;

export type CorrectionPlan =
  | {
      ok: true; delta: number; survivorsBefore: number; survivorsAfter: number; large: boolean;
      earlyLossBefore: number | null; earlyLossAfter: number | null; notes: string[];
    }
  | { ok: false; code: 'validation' | 'conflict'; message: string };

export function planStockedCorrection(batch: ScoreInput, newStocked: number, reason: string, confirmLarge: boolean): CorrectionPlan {
  if (!Number.isInteger(newStocked) || newStocked < 1 || newStocked > MAX_STOCKED) return { ok: false, code: 'validation', message: `Enter a whole number of fish from 1 to ${MAX_STOCKED.toLocaleString('en-US')}.` };
  if (newStocked === batch.stocked) return { ok: false, code: 'validation', message: 'That is the count already recorded.' };
  if (reason.trim().length < MIN_REASON_LENGTH) return { ok: false, code: 'validation', message: 'Give a reason, so the change can be understood later.' };
  if (batch.status !== 'ACTIVE' && batch.status !== 'HARVESTING') return { ok: false, code: 'conflict', message: 'The batch is closed, so its stocked count cannot be changed.' };
  if (batch.parentBatchId) return { ok: false, code: 'conflict', message: 'This batch was created by a transfer, so its count comes from the transfer records. Use a recount at the next weigh-in instead.' };

  const survivorsBefore = survivorsOf(batch);
  const survivorsAfter = survivorsOf({ ...batch, stocked: newStocked });
  const accountedFor = batch.stocked - survivorsBefore; // deaths, fish sent on and fish harvested
  if (batch.onboarding) {
    if (newStocked < batch.onboarding.actualSurvivors) return { ok: false, code: 'validation', message: `The onboarding count found ${batch.onboarding.actualSurvivors.toLocaleString('en-US')} fish alive, so the stocked count cannot be lower than that.` };
  } else if (newStocked < accountedFor) {
    return { ok: false, code: 'validation', message: `${accountedFor.toLocaleString('en-US')} fish are already recorded as dead, sent on or harvested, so the stocked count cannot be lower than that.` };
  }

  const delta = newStocked - batch.stocked;
  const large = Math.abs(delta) / batch.stocked > LARGE_CHANGE_SHARE;
  if (large && !confirmLarge) return { ok: false, code: 'validation', message: `This changes the count by more than ${Math.round(LARGE_CHANGE_SHARE * 100)}%. Tick the box to confirm it is right.` };

  const notes = ['Costs are not changed. Cost per fish will follow the new count.'];
  const ob = batch.onboarding;
  const earlyLossBefore = ob ? onboardingLoss(batch.stocked, ob) : null;
  const earlyLossAfter = ob ? onboardingLoss(newStocked, ob) : null;
  if (ob) notes.push('Fish alive comes from the onboarding count, so it does not move. Only the early loss it implies changes.');
  else if (batch.checks.length > 0) notes.push('An earlier weigh-in recorded deaths against the old count. Recount at the next weigh-in so the fish alive matches what you count.');
  if (batch.purchasePricePerFish !== null) notes.push(`At ₦${batch.purchasePricePerFish.toLocaleString('en-US')} a fish, the new count is worth ₦${Math.round(batch.purchasePricePerFish * newStocked).toLocaleString('en-US')}. Check it against the supplier invoice.`);
  return { ok: true, delta, survivorsBefore, survivorsAfter, large, earlyLossBefore, earlyLossAfter, notes };
}
