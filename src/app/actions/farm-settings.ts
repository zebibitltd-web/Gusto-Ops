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
      // 1. Delete deeply nested financial and operational records first
      await tx.payment.deleteMany({ where: { sale: { batch: { pond: { site: { farmId: g.farmId } } } } } });
      await tx.saleLine.deleteMany({ where: { sale: { batch: { pond: { site: { farmId: g.farmId } } } } } });
      await tx.sale.deleteMany({ where: { batch: { pond: { site: { farmId: g.farmId } } } } });

      await tx.harvestCost.deleteMany({ where: { harvest: { batch: { pond: { site: { farmId: g.farmId } } } } } });
      await tx.harvestLine.deleteMany({ where: { harvest: { batch: { pond: { site: { farmId: g.farmId } } } } } });
      await tx.harvestEvent.deleteMany({ where: { batch: { pond: { site: { farmId: g.farmId } } } } });

      await tx.inputPayment.deleteMany({ where: { input: { site: { farmId: g.farmId } } } });
      await tx.inputReceipt.deleteMany({ where: { site: { farmId: g.farmId } } });

      // 2. Delete telemetry and tasks
      await tx.dailyLog.deleteMany({ where: { batch: { pond: { site: { farmId: g.farmId } } } } });
      await tx.growthCheck.deleteMany({ where: { batch: { pond: { site: { farmId: g.farmId } } } } });
      await tx.batchCloseOut.deleteMany({ where: { batch: { pond: { site: { farmId: g.farmId } } } } });
      await tx.batchOnboarding.deleteMany({ where: { batch: { pond: { site: { farmId: g.farmId } } } } });
      await tx.batchTransfer.deleteMany({ where: { OR: [{ fromBatch: { pond: { site: { farmId: g.farmId } } } }, { toBatch: { pond: { site: { farmId: g.farmId } } } }] } });
      await tx.alert.deleteMany({ where: { batch: { pond: { site: { farmId: g.farmId } } } } });
      await tx.task.deleteMany({ where: { site: { farmId: g.farmId } } });
      await tx.taskTemplate.deleteMany({ where: { site: { farmId: g.farmId } } });

      // 3. Delete core structural data
      await tx.batch.deleteMany({ where: { pond: { site: { farmId: g.farmId } } } });
      await tx.pond.deleteMany({ where: { site: { farmId: g.farmId } } });
      await tx.feedProduct.deleteMany({ where: { farmId: g.farmId } });
      await tx.vendor.deleteMany({ where: { farmId: g.farmId } });
      await tx.buyer.deleteMany({ where: { farmId: g.farmId } });

      // 4. Delete communications and logs
      await tx.memo.deleteMany({ where: { site: { farmId: g.farmId } } });
      await tx.notice.deleteMany({ where: { farmId: g.farmId } });
      await tx.messageTemplate.deleteMany({ where: { farmId: g.farmId } });
      await tx.expense.deleteMany({ where: { farmId: g.farmId } });
      await tx.attendanceLog.deleteMany({ where: { site: { farmId: g.farmId } } });

      // 5. Delete non-owner users
      const otherUsers = await tx.user.findMany({ where: { farmId: g.farmId, id: { not: g.userId } }, select: { id: true } });
      const userIds = otherUsers.map(u => u.id);
      await tx.siteAccess.deleteMany({ where: { userId: { in: userIds } } });
      await tx.user.deleteMany({ where: { id: { in: userIds } } });

      // 6. BRUTE FORCE UNLINKING (Fixes User_siteId_fkey)
      // First, drop all siteAccess records for this farm
      await tx.siteAccess.deleteMany({ where: { site: { farmId: g.farmId } } });
      
      // Second, detach EVERY user in the farm from their site
      const allUsers = await tx.user.findMany({ where: { farmId: g.farmId } });
      for (const user of allUsers) {
        await tx.user.update({ where: { id: user.id }, data: { site: { disconnect: true } } });
      }

      // 7. Delete Sites
      await tx.site.deleteMany({ where: { farmId: g.farmId } });

      // 8. Audit the reset
      await tx.auditLog.deleteMany({ where: { entityId: g.farmId } });
      await tx.auditLog.create({
        data: { entity: 'Farm', entityId: g.farmId, action: 'factory_reset', userId: g.userId, afterJson: { note: 'All operational data wiped. Owner retained.' } }
      });
    });

    revalidatePath('/', 'layout');
    return ok({ ok: true });
  } catch (e: any) {
    console.error("FACTORY RESET FAILED:", e);
    return err('db_error', `Failed to reset farm: ${e.message || 'Unknown error'}`);
  }
}
