'use server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';
import { purgeCutoff, PURGEABLE_STATUSES } from '@/lib/whatsapp/log-purge';

const schema = z.object({ keepDays: z.number().int().min(1).max(3650) });

/** How many messages a clean-up would remove (Owner only). */
export async function countWhatsAppLog(input: unknown): Promise<ActionResult<{ clearable: number; total: number; queued: number; cutoff: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role !== 'OWNER') return err('forbidden', 'Owner only');
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', 'Enter a whole number of days');
  let cutoff: Date;
  try { cutoff = purgeCutoff(p.data.keepDays); } catch (e) { return err('validation', (e as Error).message); }
  const farmUsers = { user: { farmId: scope.farmId } };
  const [clearable, total, queued] = await Promise.all([
    prisma.whatsAppMessage.count({ where: { ...farmUsers, status: { in: [...PURGEABLE_STATUSES] }, createdAt: { lt: cutoff } } }),
    prisma.whatsAppMessage.count({ where: farmUsers }),
    prisma.whatsAppMessage.count({ where: { ...farmUsers, status: 'QUEUED' } }),
  ]);
  return ok({ clearable, total, queued, cutoff: cutoff.toISOString().slice(0, 10) });
}

/** Delete delivered or failed WhatsApp messages older than `keepDays` (Owner only, at least 30 days). Queued messages are never touched. Audited. */
export async function purgeWhatsAppLog(input: unknown): Promise<ActionResult<{ removed: number }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role !== 'OWNER') return err('forbidden', 'Owner only');
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', 'Enter a whole number of days');
  let cutoff: Date;
  try { cutoff = purgeCutoff(p.data.keepDays); } catch (e) { return err('validation', (e as Error).message); }
  try {
    const res = await prisma.whatsAppMessage.deleteMany({
      where: { user: { farmId: scope.farmId }, status: { in: [...PURGEABLE_STATUSES] }, createdAt: { lt: cutoff } },
    });
    await audit('WhatsAppMessage', scope.farmId, 'purge_log', scope.userId, null, { removed: res.count, olderThan: cutoff.toISOString().slice(0, 10), keepDays: p.data.keepDays });
    revalidatePath('/admin/messaging-log');
    return ok({ removed: res.count });
  } catch { return err('db_error', 'Internal error'); }
}
