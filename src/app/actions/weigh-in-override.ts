'use server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';
import { watDateKey, todayFarm } from '@/lib/utils/date';
import { getWeighInStatus, hasWeighInOverride, WEIGH_OVERRIDE_ACTION } from '@/server/services/weigh-in-gate.service';

const schema = z.object({ batchId: z.string().min(1), reason: z.string().trim().min(5, 'Give a reason (at least 5 characters)').max(300) });

/** Let new feed logs through for ONE day on a batch whose weigh-in is overdue. Manager (own site) or Owner; reason required; audited. */
export async function overrideWeighInGate(input: unknown): Promise<ActionResult<{ validOn: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  const batch = await prisma.batch.findUnique({ where: { id: p.data.batchId }, include: { pond: { select: { siteId: true } } } });
  if (!batch || !scope.siteIds.includes(batch.pond.siteId)) return err('forbidden', 'Wrong site');
  if (batch.status === 'CLOSED' || batch.status === 'ARCHIVED') return err('conflict', 'Batch is closed');

  const validOn = watDateKey();
  const status = await getWeighInStatus(batch, todayFarm());
  if (!status.blocksFeedLog) return err('conflict', 'This batch is not blocked: no override needed.');
  if (await hasWeighInOverride(batch.id, validOn)) return ok({ validOn });
  try {
    await audit('Batch', batch.id, WEIGH_OVERRIDE_ACTION, scope.userId, null,
      { validOn, reason: p.data.reason, role: scope.role, daysOverdue: -status.daysToDue, lastCheckDay: status.lastCheckDay });
    revalidatePath(`/batches/${batch.id}`); revalidatePath('/dashboard');
    return ok({ validOn });
  } catch { return err('db_error', 'Internal error'); }
}
