'use server';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

export async function generateMonthlyBills(month: string): Promise<ActionResult<{ count: number }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');

  const [year, monthNum] = month.split('-').map(Number);
  const startOfMonth = new Date(Date.UTC(year, monthNum - 1, 1));
  const endOfMonth = new Date(Date.UTC(year, monthNum, 0));
  const totalDaysInMonth = endOfMonth.getUTCDate();

  // FIX: Find batches that were active AT ANY POINT during the selected month
  const activeBatches = await prisma.batch.findMany({
    where: { 
      pond: { site: { farmId: scope.farmId } }, 
      stockingDate: { lte: endOfMonth },
      OR: [
        { closedAt: null },
        { closedAt: { gte: startOfMonth } }
      ]
    },
    include: { pond: { include: { rates: { where: { isTest: false, effectiveFrom: { lte: endOfMonth } }, orderBy: { effectiveFrom: 'desc' }, take: 1 } } } }
  });

  let count = 0;
  for (const batch of activeBatches) {
    const activeRent = batch.pond.rates.find(r => r.type === 'RENT');
    const activePower = batch.pond.rates.find(r => r.type === 'POWER');

    const activeStart = batch.stockingDate > startOfMonth ? batch.stockingDate : startOfMonth;
    const activeEnd = batch.closedAt && batch.closedAt < endOfMonth ? batch.closedAt : endOfMonth;
    const activeDays = Math.max(1, (activeEnd.getTime() - activeStart.getTime()) / 86400000);
    const proRate = Math.min(1, activeDays / totalDaysInMonth);

    if (activeRent && activeRent.amount > 0) {
      await prisma.pondBill.upsert({
        where: { pondId_month_type: { pondId: batch.pondId, month, type: 'RENT' } },
        create: { pondId: batch.pondId, batchId: batch.id, month, type: 'RENT', amount: activeRent.amount * proRate, dueDate: endOfMonth },
        update: {},
      }).then(() => count++).catch(() => {});
    }
    if (activePower && activePower.amount > 0) {
      await prisma.pondBill.upsert({
        where: { pondId_month_type: { pondId: batch.pondId, month, type: 'POWER' } },
        create: { pondId: batch.pondId, batchId: batch.id, month, type: 'POWER', amount: activePower.amount * proRate, dueDate: endOfMonth },
        update: {},
      }).then(() => count++).catch(() => {});
    }
  }
  await audit('PondBill', 'bulk', 'generate_rent_power', scope.userId, null, { month, count });
  revalidatePath('/finance/utilities');
  return ok({ count });
}

export async function logSharedUtility(input: { month: string, type: string, amount: number, notes?: string }): Promise<ActionResult<{ count: number }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');

  // FIX: Get only ponds that are CURRENTLY active to split the diesel bill today
  const activeBatches = await prisma.batch.findMany({
    where: { status: { in: ['ACTIVE', 'HARVESTING'] }, pond: { site: { farmId: scope.farmId } } },
    include: { pond: true, checks: { orderBy: { dayNumber: 'desc' }, take: 1 } }
  });

  if (activeBatches.length === 0) return err('validation', 'No active batches to allocate this cost to.');

  let count = 0;
  const [year, monthNum] = input.month.split('-').map(Number);
  const endOfMonth = new Date(Date.UTC(year, monthNum, 0));

  if (input.type === 'POWER_ACTUAL') {
    // DIESEL LOGIC: Split equally across all active ponds (Farm-wide overhead)
    const share = input.amount / activeBatches.length;
    for (const batch of activeBatches) {
      await prisma.pondBill.upsert({
        where: { pondId_month_type: { pondId: batch.pondId, month: input.month, type: 'POWER_ACTUAL' } },
        create: { pondId: batch.pondId, batchId: batch.id, month: input.month, type: 'POWER_ACTUAL', amount: share, dueDate: endOfMonth },
        update: { amount: share },
      }).then(() => count++).catch(() => {});
    }
  } else {
    // OTHER SHARED (LABOR, WATER): Split by Biomass
    let totalBiomass = 0;
    const batchBiomasses = activeBatches.map(b => {
      const meanWeight = b.checks[0]?.meanWeightG ?? b.avgStartWeightG;
      const survivors = Math.max(b.fingerlingsStocked - b.fishTransferredOut, 0);
      const biomass = (survivors * meanWeight) / 1000;
      totalBiomass += biomass;
      return { batch: b, biomass };
    });

    if (totalBiomass === 0) {
      batchBiomasses.forEach(b => b.biomass = 1);
      totalBiomass = activeBatches.length;
    }

    for (const item of batchBiomasses) {
      const share = (item.biomass / totalBiomass) * input.amount;
      if (share < 1) continue; 
      await prisma.pondBill.upsert({
        where: { pondId_month_type: { pondId: item.batch.pondId, month: input.month, type: input.type } },
        create: { pondId: item.batch.pondId, batchId: item.batch.id, month: input.month, type: input.type, amount: share, dueDate: endOfMonth },
        update: { amount: share },
      }).then(() => count++).catch(() => {});
    }
  }

  await audit('PondBill', 'bulk', `log_shared_${input.type}`, scope.userId, null, { month: input.month, amount: input.amount, notes: input.notes });
  revalidatePath('/finance/utilities');
  return ok({ count });
}

export async function markBillPaid(id: string): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');

  try {
    await prisma.pondBill.update({ where: { id }, data: { status: 'PAID' } });
    await audit('PondBill', id, 'mark_paid', scope.userId, null, null);
    revalidatePath('/finance/utilities');
    return ok({ id });
  } catch (e) { return err('db_error', 'Internal error'); }
}
