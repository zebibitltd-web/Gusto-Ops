import { prisma } from '@/lib/prisma';
import { type AlertDraft } from '@/lib/automation/alerts';
import { enqueueTemplate } from './whatsapp.service';
import { waitUntil } from '@vercel/functions';

/**
 * The same condition must not raise the same alert (and the same WhatsApp message) again every time a log is saved:
 * skip a draft when an unacknowledged alert of that type is still open for the batch, or one was raised in the last 6 hours.
 */
async function alreadyRaised(batchId: string, type: AlertDraft['type']): Promise<boolean> {
  const hit = await prisma.alert.findFirst({
    where: {
      batchId, type,
      OR: [{ acknowledgedAt: null, createdAt: { gte: new Date(Date.now() - 3 * 86_400_000) } }, { createdAt: { gte: new Date(Date.now() - 6 * 3_600_000) } }],
    },
    select: { id: true },
  });
  return !!hit;
}

export async function raiseAlerts(
  batchId: string,
  drafts: AlertDraft[],
  ctx: { pondCode: string },
) {
  if (drafts.length === 0) return;

  const batch = await prisma.batch.findUnique({
    where: { id: batchId },
    include: { pond: { include: { site: { include: { farm: { include: { users: true } } } } } } },
  });
  if (!batch) return;

  const farmId = batch.pond.site.farmId;
  const tpl = await prisma.messageTemplate.findUnique({
    where: { farmId_key_channel: { farmId, key: 'critical_alert', channel: 'whatsapp' } },
  });
  if (tpl && !tpl.enabled) return;

  const recipients = batch.pond.site.farm.users.filter(
    u => u.whatsappOptIn && u.whatsappPhone && (u.role === 'OWNER' || u.role === 'MANAGER'),
  );

  let anyQueued = false;
  for (const d of drafts) {
    if (await alreadyRaised(batchId, d.type)) continue;
    const alert = await prisma.alert.create({ data: { batchId, ...d } });
    for (const u of recipients) {
      const delivery = await prisma.alertDelivery.create({
        data: { alertId: alert.id, channel: 'whatsapp', recipient: u.whatsappPhone!, status: 'QUEUED' },
      }).catch((e: any) => {
        if (e.code === 'P2002') return null;
        throw e;
      });
      
      if (!delivery) continue;

      const params = [ctx.pondCode, d.type, String(d.actualValue ?? d.thresholdValue ?? ''), d.message.slice(0, 120)];
      await enqueueTemplate(u.whatsappPhone!, 'critical_alert', params, {
        userId: u.id, alertId: alert.id, batchId,
      });
      anyQueued = true;
    }
  }

  if (anyQueued) {
    // waitUntil ensures Vercel doesn't kill the function before drainQueue finishes
    waitUntil(
      import('./whatsapp.service')
        .then(m => m.drainQueue(20))
        .catch(() => {})
    );
  }
}
