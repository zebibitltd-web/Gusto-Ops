import { apiError } from '@/lib/api-error';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { recordInput } from '@/server/services/input.service';

export const runtime = 'nodejs';

const schema = z.object({
  vendorId: z.string(),
  itemType: z.enum(['FINGERLINGS', 'FEED', 'MEDICATION', 'CHEMICALS', 'EQUIPMENT', 'PACKAGING', 'ICE', 'TRANSPORT', 'OTHER']),
  itemName: z.string().min(1).max(120),
  quantity: z.number().positive(),
  unit: z.string().min(1).max(20),
  unitPrice: z.number().nonnegative(),
  deliveryDate: z.string(),
  receiptNo: z.string().max(60).optional(),
  notes: z.string().max(500).optional(),
  photoUrl: z.string().url().startsWith("https://res.cloudinary.com/").optional(),
  source: z.enum(['receipt', 'estimate']).default('receipt'),
  dueDate: z.string().optional(),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (scope.role === 'FARM_HAND') return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });

  const batch = await prisma.batch.findUnique({ where: { id }, include: { pond: true } });
  if (!batch) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  if (!scope.siteIds.includes(batch.pond.siteId)) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }

  if (new Date(p.data.deliveryDate) > new Date()) {
    return NextResponse.json(
      { error: 'Backfilled receipts must have a past delivery date.' },
      { status: 400 },
    );
  }

  try {
    const data = await recordInput(
      {
        ...p.data,
        batchId: id,
        siteId: batch.pond.siteId,
        isBackfill: true,
        clientId: req.headers.get('Idempotency-Key') ?? undefined,
      },
      scope.userId,
      scope.siteIds,
    );
    return NextResponse.json(data);
  } catch (e) {
    return apiError(e);
  }
}
