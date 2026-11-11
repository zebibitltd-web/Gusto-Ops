import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { drainQueue } from '@/server/services/whatsapp.service';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const u = new URL(req.url);
  if (u.searchParams.get('hub.mode') === 'subscribe'
    && u.searchParams.get('hub.verify_token') === process.env.WHATSAPP_VERIFY_TOKEN) {
    return new NextResponse(u.searchParams.get('hub.challenge') ?? '');
  }
  return new NextResponse('forbidden', { status: 403 });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  for (const e of body?.entry ?? []) {
    for (const c of e.changes ?? []) {
      const msg = c?.value?.messages?.[0];
      if (!msg) continue;
      const from = `+${msg.from}`;
      const text = msg.text?.body ?? '';
      await prisma.whatsAppMessage.create({
        data: { direction: 'INBOUND', toPhone: from, kind: 'text', body: text, status: 'DELIVERED', sentAt: new Date() },
      }).catch(() => {});
      if (/^(hi|help)$/i.test(text.trim())) {
        await prisma.whatsAppMessage.create({
          data: { direction: 'OUTBOUND', toPhone: from, kind: 'text', body: 'Gusto Ops: reply with pond code (e.g. P1) for status.', status: 'QUEUED' },
        });
      }
    }
  }
  await drainQueue(25);
  return NextResponse.json({ ok: true });
}
