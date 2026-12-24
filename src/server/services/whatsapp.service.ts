import { prisma } from '@/lib/prisma';
import { getProvider } from '@/lib/whatsapp';
import { TEMPLATES, type TemplateKey } from '@/lib/whatsapp/templates';

export async function enqueueText(to: string, body: string, meta?: { userId?: string; batchId?: string; alertId?: string }) {
  return prisma.whatsAppMessage.create({
    data: { toPhone: to, kind: 'text', body, payload: meta ?? {}, ...meta },
  });
}

export async function enqueueTemplate(to: string, key: TemplateKey, params: string[], meta?: { userId?: string; batchId?: string; alertId?: string }) {
  return prisma.whatsAppMessage.create({
    data: {
      toPhone: to, kind: 'template', templateName: TEMPLATES[key].name,
      body: params.join(' | '), payload: { params, key }, ...meta,
    },
  });
}

/** Reminders are only useful on the day. Anything still queued after `hours` is marked failed instead of being sent late. */
export async function expireStaleQueue(hours = 24) {
  const cutoff = new Date(Date.now() - hours * 3_600_000);
  const r = await prisma.whatsAppMessage.updateMany({
    where: { status: 'QUEUED', direction: 'OUTBOUND', createdAt: { lt: cutoff } },
    data: { status: 'FAILED', lastError: `expired: not sent within ${hours} h` },
  });
  return r.count;
}

export async function drainQueue(limit = 25) {
  const expired = await expireStaleQueue(24).catch(() => 0);
  const provider = getProvider();
  if (!provider) return { sent: 0, failed: 0, expired, skipped: 'no-provider' as const };

  // SKIP LOCKED prevents duplicate sends if two drainQueue calls run concurrently
  const due = await prisma.$queryRaw<Array<{
    id: string; toPhone: string; kind: string; templateName: string | null;
    body: string; payload: unknown; attempts: number;
  }>>`
    UPDATE "WhatsAppMessage" wm
    SET "nextRetryAt" = NOW() + INTERVAL '5 minutes'
    FROM (
      SELECT id FROM "WhatsAppMessage"
      WHERE status = 'QUEUED' AND direction = 'OUTBOUND' AND "nextRetryAt" <= NOW()
      ORDER BY "createdAt" ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    ) sub
    WHERE wm.id = sub.id
    RETURNING wm.id, wm."toPhone", wm.kind, wm."templateName", wm.body, wm.payload, wm.attempts
  `;

  let sent = 0, failed = 0;
  for (const m of due) {
    try {
      const r = m.kind === 'template' && m.templateName
        ? await provider.sendTemplate(m.toPhone, m.templateName, 'en', (m.payload as any)?.params ?? [])
        : await provider.sendText(m.toPhone, m.body);
      await prisma.whatsAppMessage.update({
        where: { id: m.id },
        data: { status: 'SENT', sentAt: new Date(), providerId: r.id, lastError: null },
      });
      sent++;
    } catch (e) {
      const attempts = m.attempts + 1;
      const backoff = Math.min(30_000 * 2 ** attempts, 3_600_000);
      const terminal = attempts >= 5;
      await prisma.whatsAppMessage.update({
        where: { id: m.id },
        data: {
          attempts,
          status: terminal ? 'FAILED' : 'QUEUED',
          lastError: (e as Error).message.slice(0, 500),
          nextRetryAt: terminal ? new Date(9_999_999_999_000) : new Date(Date.now() + backoff),
        },
      });
      failed++;
    }
  }
  return { sent, failed };
}
