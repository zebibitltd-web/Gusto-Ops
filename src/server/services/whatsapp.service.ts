import { prisma } from '@/lib/prisma';
import { getProvider } from '@/lib/whatsapp';
import { TEMPLATES, type TemplateKey } from '@/lib/whatsapp/templates';

export async function enqueueText(
  to: string,
  body: string,
  meta?: { userId?: string; batchId?: string; alertId?: string },
) {
  return prisma.whatsAppMessage.create({
    data: { toPhone: to, kind: 'text', body, payload: meta ?? {}, ...meta },
  });
}

export async function enqueueTemplate(
  to: string,
  key: TemplateKey,
  params: string[],
  meta?: { userId?: string; batchId?: string; alertId?: string },
) {
  return prisma.whatsAppMessage.create({
    data: {
      toPhone: to, kind: 'template', templateName: TEMPLATES[key].name,
      body: params.join(' | '), payload: { params, key }, ...meta,
    },
  });
}

export async function drainQueue(limit = 25) {
  const provider = getProvider();
  if (!provider) return { sent: 0, failed: 0, skipped: 'no-provider' as const };

  const due = await prisma.whatsAppMessage.findMany({
    where: { status: 'QUEUED', direction: 'OUTBOUND', nextRetryAt: { lte: new Date() } },
    orderBy: { createdAt: 'asc' }, take: limit,
  });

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
