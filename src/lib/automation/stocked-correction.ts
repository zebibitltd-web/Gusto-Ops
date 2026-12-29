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

/**
 * `newOnboardingSurvivors` corrects the count the onboarding weigh-in found alive. A batch with an onboarding count can never show
 * more fish than that count (the farm treats it as counted), so a wrong onboarding count has to be fixed here, with the stocked count.
 */
export function planStockedCorrection(batch: ScoreInput, newStocked: number, reason: string, confirmLarge: boolean, newOnboardingSurvivors?: number): CorrectionPlan {
  const ob = batch.onboarding;
  const obChanged = newOnboardingSurvivors !== undefined && ob !== null && newOnboardingSurvivors !== ob.actualSurvivors;
  if (!Number.isInteger(newStocked) || newStocked < 1 || newStocked > MAX_STOCKED) return { ok: false, code: 'validation', message: `Enter a whole number of fish from 1 to ${MAX_STOCKED.toLocaleString('en-US')}.` };
  if (newOnboardingSurvivors !== undefined) {
    if (!ob) return { ok: false, code: 'validation', message: 'This batch has no onboarding count to correct.' };
    if (!Number.isInteger(newOnboardingSurvivors) || newOnboardingSurvivors < 1 || newOnboardingSurvivors > MAX_STOCKED) return { ok: false, code: 'validation', message: `Enter a whole number of fish counted alive, from 1 to ${MAX_STOCKED.toLocaleString('en-US')}.` };
  }
  if (newStocked === batch.stocked && !obChanged) return { ok: false, code: 'validation', message: 'Those counts are already recorded.' };
  if (reason.trim().length < MIN_REASON_LENGTH) return { ok: false, code: 'validation', message: 'Give a reason, so the change can be understood later.' };
  if (batch.status !== 'ACTIVE' && batch.status !== 'HARVESTING') return { ok: false, code: 'conflict', message: 'The batch is closed, so its counts cannot be changed.' };
  if (batch.parentBatchId) return { ok: false, code: 'conflict', message: 'This batch was created by a transfer, so its count comes from the transfer records. Use a recount at the next weigh-in instead.' };

  const survivorsBefore = survivorsOf(batch);
  const newOb = ob && obChanged ? { ...ob, actualSurvivors: newOnboardingSurvivors as number } : ob;
  const survivorsAfter = survivorsOf({ ...batch, stocked: newStocked, onboarding: newOb });
  const accountedFor = batch.stocked - survivorsBefore; // deaths, fish sent on and fish harvested
  if (newOb) {
    if (newStocked < newOb.actualSurvivors) return { ok: false, code: 'validation', message: `The onboarding count found ${newOb.actualSurvivors.toLocaleString('en-US')} fish alive, so the stocked count cannot be lower than that.` };
    // Fish already sent on or harvested must still fit inside the corrected onboarding count.
    const out = batch.transferredOut + batch.harvestedFish + batch.harvestMortality;
    if (obChanged && newOb.actualSurvivors < out) return { ok: false, code: 'validation', message: `${out.toLocaleString('en-US')} fish have already been sent on or harvested, so the onboarding count cannot be lower than that.` };
  } else if (newStocked < accountedFor) {
    return { ok: false, code: 'validation', message: `${accountedFor.toLocaleString('en-US')} fish are already recorded as dead, sent on or harvested, so the stocked count cannot be lower than that.` };
  }

  const delta = newStocked - batch.stocked;
  const large = Math.max(Math.abs(delta), Math.abs(survivorsAfter - survivorsBefore)) / batch.stocked > LARGE_CHANGE_SHARE;
  if (large && !confirmLarge) return { ok: false, code: 'validation', message: `This changes the count by more than ${Math.round(LARGE_CHANGE_SHARE * 100)}%. Tick the box to confirm it is right.` };

  const notes = ['Costs are not changed. Cost per fish will follow the new count.'];
  const earlyLossBefore = ob ? onboardingLoss(batch.stocked, ob) : null;
  const earlyLossAfter = newOb ? onboardingLoss(newStocked, newOb) : null;
  if (obChanged) notes.push('The onboarding count is corrected too, so the fish alive follow it. Deaths logged since onboarding still come off.');
  else if (ob) notes.push('Fish alive comes from the onboarding count, so it does not move. Only the early loss it implies changes. If the onboarding count was wrong too, correct it above.');
  else if (batch.checks.length > 0) notes.push('An earlier weigh-in recorded deaths against the old count. Recount at the next weigh-in so the fish alive matches what you count.');
  if (batch.checks.some(c => c.deathsToDate > 0)) notes.push('An earlier weigh-in recorded deaths to date. Check they still make sense with the corrected counts.');
  if (batch.purchasePricePerFish !== null) notes.push(`At ₦${batch.purchasePricePerFish.toLocaleString('en-US')} a fish, the new count is worth ₦${Math.round(batch.purchasePricePerFish * newStocked).toLocaleString('en-US')}. Check it against the supplier invoice.`);
  return { ok: true, delta, survivorsBefore, survivorsAfter, large, earlyLossBefore, earlyLossAfter, notes };
}
