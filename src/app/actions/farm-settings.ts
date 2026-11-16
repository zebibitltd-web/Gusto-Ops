'use server';
import { z } from 'zod';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

async function requireOwner() {
  const session = await auth();
  if (!session?.user) return { error: 'unauthorized' as const };
  if (session.user.role !== 'OWNER') return { error: 'forbidden' as const };
  return { farmId: session.user.farmId, userId: session.user.id };
}

export async function updateFarm(input: { name: string, location: string, logoUrl?: string }): Promise<ActionResult<{ ok: true }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');

  try {
    await prisma.farm.update({
      where: { id: g.farmId },
      data: { name: input.name, location: input.location, logoUrl: input.logoUrl || null }
    });
    await audit('Farm', g.farmId, 'update', g.userId, null, input);
    revalidatePath('/', 'layout'); // Refresh entire layout to update Nav Logo
    return ok({ ok: true });
  } catch (e) {
    return err('db_error', 'Internal error');
  }
}

export async function nukeFarm(confirmText: string): Promise<ActionResult<{ ok: true }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  
  if (confirmText !== 'NUKE FARM') {
    return err('validation', 'Confirmation text does not match exactly.');
  }

  try {
    // Cascade delete is set up in Prisma, but to be absolutely safe and avoid foreign key errors:
    await prisma.$transaction(async (tx) => {
      // Delete deeply nested relations first
      await tx.harvestLine.deleteMany({ where: { harvest: { batch: { pond: { site: { farmId: g.farmId } } } } } });
      await tx.saleLine.deleteMany({ where: { sale: { batch: { pond: { site: { farmId: g.farmId } } } } } });
      
      // Delete batches and associated data
      await tx.dailyLog.deleteMany({ where: { batch: { pond: { site: { farmId: g.farmId } } } } });
      await tx.growthCheck.deleteMany({ where: { batch: { pond: { site: { farmId: g.farmId } } } } });
      await tx.harvestEvent.deleteMany({ where: { batch: { pond: { site: { farmId: g.farmId } } } } });
      await tx.sale.deleteMany({ where: { batch: { pond: { site: { farmId: g.farmId } } } } });
      await tx.inputReceipt.deleteMany({ where: { site: { farmId: g.farmId } } });
      await tx.task.deleteMany({ where: { site: { farmId: g.farmId } } });
      await tx.expense.deleteMany({ where: { farmId: g.farmId } });
      
      // Finally, delete the farm. Prisma cascade will handle Sites, Users, etc.
      await tx.farm.delete({ where: { id: g.farmId } });
    });

    return ok({ ok: true });
  } catch (e) {
    console.error(e);
    return err('db_error', 'Failed to nuke farm. Some records might be locked.');
  }
}
