'use server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';
import { planStockedCorrection, type CorrectionPlan } from '@/lib/automation/stocked-correction';
import { SCORE_SELECT, scoreInputFromBatch } from '@/server/services/scorecard.service';

const schema = z.object({
  batchId: z.string().min(1),
  newStocked: z.number().int(),
  reason: z.string().trim().max(300),
  /** Only for a batch that has an onboarding count: the count that weigh-in found alive. */
  onboardingSurvivors: z.number().int().optional(),
  confirmLarge: z.boolean().default(false),
});

type Okplan = Extract<CorrectionPlan, { ok: true }>;

/** Shows what a corrected stocked count would do, without saving anything. Manager/Owner. */
export async function previewStockedCorrection(input: unknown): Promise<ActionResult<Okplan>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  const batch = await prisma.batch.findUnique({ where: { id: p.data.batchId }, select: { ...SCORE_SELECT, pond: { select: { siteId: true, code: true, site: { select: { code: true } } } } } });
  if (!batch || !scope.siteIds.includes(batch.pond.siteId)) return err('forbidden', 'Wrong site');
  const plan = planStockedCorrection(scoreInputFromBatch(batch), p.data.newStocked, p.data.reason, p.data.confirmLarge, p.data.onboardingSurvivors);
  return plan.ok ? ok(plan) : err(plan.code, plan.message);
}

/**
 * Correct the number of fish a batch was stocked with (Manager/Owner). The batch is locked and re-read inside the transaction,
 * so the check and the change see the same records. Costs are not touched. Audited with the old and new count and the reason.
 */
export async function correctStockedCount(input: unknown): Promise<ActionResult<{ id: string; stocked: number }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  try {
    const result = await prisma.$transaction(async (tx): Promise<ActionResult<{ id: string; stocked: number }>> => {
      await tx.$queryRaw`SELECT id FROM "Batch" WHERE id = ${p.data.batchId} FOR UPDATE`;
      const batch = await tx.batch.findUnique({ where: { id: p.data.batchId }, select: { ...SCORE_SELECT, pond: { select: { siteId: true, code: true, site: { select: { code: true } } } } } });
      if (!batch || !scope.siteIds.includes(batch.pond.siteId)) return err('forbidden', 'Wrong site');
      const plan = planStockedCorrection(scoreInputFromBatch(batch), p.data.newStocked, p.data.reason, p.data.confirmLarge, p.data.onboardingSurvivors);
      if (!plan.ok) return err(plan.code, plan.message);
      const obBefore = batch.onboarding?.actualSurvivors ?? null;
      const obAfter = p.data.onboardingSurvivors !== undefined ? p.data.onboardingSurvivors : obBefore;
      await tx.batch.update({ where: { id: batch.id }, data: { fingerlingsStocked: p.data.newStocked } });
      if (batch.onboarding && obAfter !== obBefore) await tx.batchOnboarding.update({ where: { batchId: batch.id }, data: { actualSurvivors: obAfter as number } });
      await audit('Batch', batch.id, 'correct_stocked_count', scope.userId,
        { fingerlingsStocked: batch.fingerlingsStocked, onboardingSurvivors: obBefore, survivors: plan.survivorsBefore },
        { fingerlingsStocked: p.data.newStocked, onboardingSurvivors: obAfter, survivors: plan.survivorsAfter, reason: p.data.reason }, undefined, tx);
      return ok({ id: batch.id, stocked: p.data.newStocked });
    });
    if (result.ok) { revalidatePath(`/batches/${p.data.batchId}`); revalidatePath('/batches'); revalidatePath('/dashboard'); }
    return result;
  } catch { return err('db_error', 'Internal error'); }
}
