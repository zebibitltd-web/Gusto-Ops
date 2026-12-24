import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { drainQueue } from '@/server/services/whatsapp.service';

export const runtime = 'nodejs';

const MAX_BODY_BYTES = 1_000_000;

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
  } catch {
    return false;
  }
}

export async function GET(req: Request) {
  const u = new URL(req.url);
  const mode = u.searchParams.get('hub.mode');
  const token = u.searchParams.get('hub.verify_token');
  const challenge = u.searchParams.get('hub.challenge');

  const expected = process.env.WHATSAPP_VERIFY_TOKEN;
  if (!expected) {
    console.error('[webhook] WHATSAPP_VERIFY_TOKEN not configured');
    return new NextResponse('not configured', { status: 500 });
  }

  if (mode === 'subscribe' && token && timingSafeEqual(token, expected)) {
    return new NextResponse(challenge ?? '');
  }
  return new NextResponse('forbidden', { status: 403 });
}

export async function POST(req: Request) {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret) {
    console.error('[webhook] WHATSAPP_APP_SECRET not configured — rejecting all requests');
    return new NextResponse('not configured', { status: 500 });
  }

  // Read raw body first — must HMAC the exact bytes Meta sent
  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) {
    return new NextResponse('payload too large', { status: 413 });
  }

  const sig = req.headers.get('x-hub-signature-256') ?? '';
  const expected = 'sha256=' + crypto
    .createHmac('sha256', secret)
    .update(raw)
    .digest('hex');
  if (!timingSafeEqual(sig, expected)) {
    return new NextResponse('forbidden', { status: 403 });
  }

  let body: any;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: true });
  }

  const entries = Array.isArray(body?.entry) ? body.entry : [];
  if (entries.length > 50) return NextResponse.json({ ok: true });

  for (const e of entries) {
    const changes = Array.isArray(e?.changes) ? e.changes : [];
    for (const c of changes) {
      const msg = c?.value?.messages?.[0];
      if (!msg?.id) continue;
      const waId = String(msg.id);
      const from = `+${msg.from}`;
      const text = msg.text?.body ?? '';

      // Idempotency: use WhatsApp's message id as providerId (existing schema field)
      const existing = await prisma.whatsAppMessage
        .findFirst({ where: { providerId: waId, direction: 'INBOUND' } })
        .catch(() => null);
      if (existing) continue;

      try {
        await prisma.whatsAppMessage.create({
          data: {
            direction: 'INBOUND', toPhone: from, kind: 'text', body: text,
            status: 'DELIVERED', sentAt: new Date(), providerId: waId,
          },
        });
      } catch (e: any) {
        if (e.code !== 'P2002') console.error('[webhook] DB error:', e);
      }

      if (/^(hi|help)$/i.test(text.trim())) {
        await prisma.whatsAppMessage.create({
          data: {
            direction: 'OUTBOUND', toPhone: from, kind: 'text',
            body: 'Gusto Ops: alerts and task reminders arrive here. To record logs, sales or weigh-ins, open the Gusto Ops app.',
            status: 'QUEUED',
          },
        });
      }
    }
  }

  await drainQueue(25);
  return NextResponse.json({ ok: true });
}
