import { prisma } from '@/lib/prisma';
import { type AlertDraft } from '@/lib/automation/alerts';
import { enqueueTemplate } from './whatsapp.service';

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
    const alert = await prisma.alert.create({ data: { batchId, ...d } });
    for (const u of recipients) {
      const exists = await prisma.alertDelivery.findUnique({
        where: { alertId_channel_recipient: { alertId: alert.id, channel: 'whatsapp', recipient: u.whatsappPhone! } },
      }).catch(() => null);
      if (exists) continue;

      const params = [ctx.pondCode, d.type, String(d.actualValue ?? d.thresholdValue ?? ''), d.message.slice(0, 120)];
      await enqueueTemplate(u.whatsappPhone!, 'critical_alert', params, {
        userId: u.id, alertId: alert.id, batchId,
      });
      await prisma.alertDelivery.create({
        data: { alertId: alert.id, channel: 'whatsapp', recipient: u.whatsappPhone!, status: 'QUEUED' },
      }).catch(() => {});
      anyQueued = true;
    }
  }

  // CRITICAL FIX: drain immediately so critical alerts reach phones in seconds,
  // not at the next cron (up to 9 hours later). Fire-and-forget so log
  // submission isn't blocked on the WhatsApp API.
  if (anyQueued) {
    void import('./whatsapp.service')
      .then(m => m.drainQueue(20))
      .catch(() => { /* queue survives; cron will retry */ });
  }
}
