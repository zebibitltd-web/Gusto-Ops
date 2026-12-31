import { apiError } from '@/lib/api-error';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { recordExpense } from '@/server/services/expense.service';
import { isValidReceiptUrl } from '@/lib/finance/receipt-photo';
import { revalidatePath } from 'next/cache';

export const runtime = 'nodejs';

const schema = z.object({
  category: z.string().min(1).max(50),
  amount: z.number().positive().max(1e10).transform((n) => Math.round((n + Number.EPSILON) * 100) / 100).refine((n) => n > 0, 'Amount must be at least ₦0.01'),
  note: z.string().max(500).optional().nullable(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  pondId: z.string().optional().nullable(),
  siteId: z.string().optional().nullable(),
  receiptUrl: z.string().max(500).optional().nullable(),
});

export async function POST(req: Request) {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });
  if (p.data.receiptUrl && !isValidReceiptUrl(p.data.receiptUrl, process.env.CLOUDINARY_CLOUD_NAME)) {
    return NextResponse.json({ error: 'That receipt photo is not valid. Upload it again.' }, { status: 400 });
  }
  try {
    const e = await recordExpense(scope, p.data, req.headers.get('Idempotency-Key'));
    revalidatePath('/expenses'); revalidatePath('/dashboard'); revalidatePath('/analytics');
    return NextResponse.json({ id: e.id });
  } catch (e) {
    return apiError(e);
  }
}
