'use server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';
import { getFeedSettings, saveFeedSettings } from '@/server/services/feed-settings.service';
import { reevaluateFeedLogs } from '@/server/services/feed-reevaluate.service';
import { scheduleInForce } from '@/lib/automation/feed-plan';
import { todayLagos } from '@/lib/utils/date-input';
import type { FeedSettings } from '@/lib/automation/feed-settings';

async function manager() {
  const scope = await getSessionScope();
  if (!scope) return { ok: false, code: 'unauthorized', message: 'Sign in' } as const;
  if (scope.role === 'FARM_HAND') return { ok: false, code: 'forbidden', message: 'Manager or Owner only' } as const;
  return { ok: true, scope } as const;
}
const done = () => { revalidatePath('/admin/feeding'); revalidatePath('/dashboard'); revalidatePath('/batches'); };

const settingsSchema = z.object({
  rationFactor: z.number(), rationFactorNursery: z.number().optional(), shortfallTolerance: z.number(), defaultTempC: z.number(),
  fcrTargetGrowout: z.number(), fcrTargetNursery: z.number(), fcrAlertMultiplier: z.number(),
  fcrScenarios: z.string().max(60), targetWeightGrowoutG: z.number(), targetWeightNurseryG: z.number(), staleWeightDays: z.number(),
  sortTriggerWeightG: z.number().optional(), nurseryExpectedDays: z.number().optional(), juvenilePriceBenchmark: z.number().optional(),
});

/** Save the farm's feeding defaults (values are clamped to safe ranges). */
export async function saveFeedingSettings(input: unknown): Promise<ActionResult<FeedSettings>> {
  const g = await manager(); if (!g.ok) return err(g.code, g.message);
  const p = settingsSchema.safeParse(input);
  if (!p.success) return err('validation', 'Check the values');
  try {
    const before = await getFeedSettings(g.scope.farmId);
    const after = await saveFeedSettings(g.scope.farmId, p.data);
    await audit('Config', 'feed.settings', 'update', g.scope.userId, before, after);
    done();
    return ok(after);
  } catch { return err('db_error', 'Internal error'); }
}

const applySchema = z.object({
  batchIds: z.array(z.string()).min(1).max(100),
  meals: z.enum(['BOTH', 'AM_ONLY', 'PM_ONLY']),
  amSharePct: z.number().min(5).max(95).optional(),
  rationPct: z.number().min(10).max(150),
});

/** Set the same shift schedule on several batches at once (effective today). */
export async function applyScheduleToBatches(input: unknown): Promise<ActionResult<{ count: number; skipped: number }>> {
  const g = await manager(); if (!g.ok) return err(g.code, g.message);
  const p = applySchema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  const today = new Date(`${todayLagos()}T00:00:00.000Z`);
  try {
    const batches = await prisma.batch.findMany({
      where: { id: { in: p.data.batchIds }, status: { in: ['ACTIVE', 'HARVESTING'] }, pond: { siteId: { in: g.scope.siteIds } } },
      include: { feedSchedules: true },
    });
    if (batches.length !== p.data.batchIds.length) return err('forbidden', 'One or more batches are not active or outside your sites');
    let count = 0, skipped = 0;
    for (const b of batches) {
      const cur = scheduleInForce(b.feedSchedules, today);
      const share = p.data.meals === 'BOTH' ? (p.data.amSharePct ?? 40) : cur.amSharePct;
      if (cur.meals === p.data.meals && cur.rationPct === p.data.rationPct && (p.data.meals !== 'BOTH' || Math.round(cur.amSharePct) === Math.round(share))) { skipped++; continue; }
      const row = await prisma.feedSchedule.create({
        data: { batchId: b.id, effectiveFrom: today, meals: p.data.meals, rationPct: p.data.rationPct, amSharePct: p.data.meals === 'BOTH' ? share : null, createdById: g.scope.userId, note: 'Applied to several batches' },
      });
      await audit('FeedSchedule', row.id, 'create', g.scope.userId, null, row);
      count++;
    }
    done();
    return ok({ count, skipped });
  } catch { return err('db_error', 'Internal error'); }
}

/** Re-judge recent logs with the current rules and clear reasons that were only asked for by the old plan. */
export async function reevaluateLogs(input: { sinceDays: number }): Promise<ActionResult<{ checked: number; changed: number; toNormal: number }>> {
  const g = await manager(); if (!g.ok) return err(g.code, g.message);
  const days = Math.min(Math.max(Math.round(Number(input.sinceDays) || 30), 1), 120);
  try {
    const r = await reevaluateFeedLogs(g.scope.siteIds, days, g.scope.userId);
    done();
    return ok(r);
  } catch { return err('db_error', 'Internal error'); }
}
