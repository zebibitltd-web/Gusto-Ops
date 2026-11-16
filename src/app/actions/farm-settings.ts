'use server';
import { z } from 'zod';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

async function requireOwner(): Promise<{ error: 'unauthorized' | 'forbidden' } | { farmId: string; userId: string }> {
  const session = await auth();
  if (!session?.user) return { error: 'unauthorized' };
  if (session.user.role !== 'OWNER') return { error: 'forbidden' };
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
    revalidatePath('/', 'layout');
    return ok({ ok: true });
  } catch (e) {
    return err('db_error', 'Internal error');
  }
}

export async function factoryResetFarm(confirmText: string): Promise<ActionResult<{ ok: true }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  
  if (confirmText !== 'FACTORY RESET') {
    return err('validation', 'Confirmation text does not match exactly.');
  }

  try {
    await prisma.$transaction(async (tx) => {
      // 1. Delete deeply nested operational data first
      await tx.harvestLine.deleteMany({ where: { harvest: { batch: { pond: { site: { farmId: g.farmId } } } } } });
      await tx.saleLine.deleteMany({ where: { sale: { batch: { pond: { site: { farmId: g.farmId } } } } } });
      await tx.dailyLog.deleteMany({ where: { batch: { pond: { site: { farmId: g.farmId } } } } });
      await tx.growthCheck.deleteMany({ where: { batch: { pond: { site: { farmId: g.farmId } } } } });
      await tx.harvestEvent.deleteMany({ where: { batch: { pond: { site: { farmId: g.farmId } } } } });
      await tx.sale.deleteMany({ where: { batch: { pond: { site: { farmId: g.farmId } } } } });
      await tx.inputReceipt.deleteMany({ where: { site: { farmId: g.farmId } } });
      await tx.task.deleteMany({ where: { site: { farmId: g.farmId } } });
      await tx.expense.deleteMany({ where: { farmId: g.farmId } });
      await tx.batch.deleteMany({ where: { pond: { site: { farmId: g.farmId } } } });
      await tx.pond.deleteMany({ where: { site: { farmId: g.farmId } } });
      await tx.site.deleteMany({ where: { farmId: g.farmId } });
      
      // 2. Delete auxiliary data
      await tx.vendor.deleteMany({ where: { farmId: g.farmId } });
      await tx.buyer.deleteMany({ where: { farmId: g.farmId } });
      await tx.feedProduct.deleteMany({ where: { farmId: g.farmId } });
      await tx.memo.deleteMany({ where: { site: { farmId: g.farmId } } });
      
      // 3. Delete all users EXCEPT the current Owner
      await tx.user.deleteMany({ 
        where: { 
          farmId: g.farmId,
          id: { not: g.userId } 
        } 
      });

      await audit('Farm', g.farmId, 'factory_reset', g.userId, null, { note: 'All operational data wiped. Owner retained.' });
    });

    revalidatePath('/', 'layout');
    return ok({ ok: true });
  } catch (e) {
    console.error(e);
    return err('db_error', 'Failed to reset farm. Some records might be locked.');
  }
}
