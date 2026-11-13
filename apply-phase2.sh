#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

# ============================================================
# Gusto Ops — Phase 2: security hardening
# ============================================================
# Fixes:
#   - WhatsApp webhook HMAC verification + size cap + dedupe
#   - recordPayment cross-tenant + FOR UPDATE row lock
#   - Role gates on /api/sales, /api/payments, /api/harvests
#   - changePin rate limit
#   - Cron fail-closed CRON_SECRET
#   - uploads/sign await rateLimit (blocker for Phase 5)
#   - Cross-tenant fixes in 6 admin/buyers actions
#
# Requires: WHATSAPP_APP_SECRET in Vercel prod before merging
# ============================================================

# ============================================================
# Preflight
# ============================================================
echo "▶ Preflight"

[ -f package.json ] || { echo "✗ Not in repo root"; exit 1; }
[ -f prisma/schema.prisma ] || { echo "✗ Not in repo root"; exit 1; }

if [ -n "$(git status --porcelain)" ]; then
  echo "✗ Working tree has uncommitted changes:"
  git status --short
  echo "  Commit or stash first, then re-run."
  exit 1
fi

CURRENT_BRANCH=$(git branch --show-current)
if [ "$CURRENT_BRANCH" = "main" ]; then
  git checkout -b fix/phase2-security
  echo "  ✓ Created branch fix/phase2-security"
elif [ "$CURRENT_BRANCH" != "fix/phase2-security" ]; then
  echo "✗ Currently on '$CURRENT_BRANCH'. Switch to main or fix/phase2-security."
  exit 1
else
  echo "  ✓ Already on fix/phase2-security"
fi

echo "▶ Regenerating Prisma Client (avoids stale-type false errors)"
npx prisma generate >/dev/null
echo "  ✓ Prisma Client regenerated"

echo ""
echo "▶ Applying 15 files"
echo ""

# ============================================================
# 1. Webhook HMAC + size cap + dedupe
# ============================================================
echo "  [1/15] api/whatsapp/webhook/route.ts"
cat > src/app/api/whatsapp/webhook/route.ts << 'EOF_WEBHOOK'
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

      await prisma.whatsAppMessage.create({
        data: {
          direction: 'INBOUND', toPhone: from, kind: 'text', body: text,
          status: 'DELIVERED', sentAt: new Date(), providerId: waId,
        },
      }).catch(() => {});

      if (/^(hi|help)$/i.test(text.trim())) {
        await prisma.whatsAppMessage.create({
          data: {
            direction: 'OUTBOUND', toPhone: from, kind: 'text',
            body: 'Gusto Ops: reply with pond code (e.g. P1) for status.',
            status: 'QUEUED',
          },
        });
      }
    }
  }

  await drainQueue(25);
  return NextResponse.json({ ok: true });
}
EOF_WEBHOOK

# ============================================================
# 2. sale.service.ts — recordPayment with FOR UPDATE + site check
# ============================================================
echo "  [2/15] server/services/sale.service.ts"
cat > src/server/services/sale.service.ts << 'EOF_SALE'
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import crypto from 'crypto';

export interface SaleInput {
  clientId?: string;
  batchId: string; buyerId: string; harvestId?: string;
  date: string; paymentTermsDays: number;
  lines: { gradeCode: string; weightKg: number; unitPrice: number }[];
}

export async function createSale(input: SaleInput, userId: string, siteIds: string[]) {
  const batch = await prisma.batch.findUnique({ where: { id: input.batchId }, include: { pond: true } });
  if (!batch) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!siteIds.includes(batch.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });

  if (input.harvestId) {
    const harvest = await prisma.harvestEvent.findUnique({
      where: { id: input.harvestId },
      select: { batchId: true },
    });
    if (!harvest || harvest.batchId !== input.batchId) {
      throw Object.assign(new Error('Harvest does not belong to this batch'), { status: 400 });
    }
  }

  if (input.clientId) {
    const existing = await prisma.sale.findUnique({ where: { clientId: input.clientId } });
    if (existing) return existing;
  }

  const total = input.lines.reduce((a, l) => a + l.weightKg * l.unitPrice, 0);
  const dueDate = new Date(input.date);
  dueDate.setDate(dueDate.getDate() + input.paymentTermsDays);
  const invoiceNo = `INV-${input.batchId.slice(0, 6).toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  try {
    return await prisma.$transaction(async (tx) => {
      const sale = await tx.sale.create({
        data: {
          clientId: input.clientId ?? null,
          batchId: input.batchId, harvestId: input.harvestId ?? null, buyerId: input.buyerId,
          invoiceNo, date: new Date(input.date), dueDate, totalAmount: total,
          paidAmount: input.paymentTermsDays === 0 ? total : 0,
          paymentTermsDays: input.paymentTermsDays,
          status: input.paymentTermsDays === 0 ? 'PAID' : 'UNPAID',
          lines: { create: input.lines.map(l => ({ ...l, lineTotal: l.weightKg * l.unitPrice })) },
        },
      });
      if (input.paymentTermsDays === 0) {
        await tx.payment.create({
          data: {
            clientId: input.clientId ? `${input.clientId}-cash` : null,
            saleId: sale.id, date: new Date(input.date), amount: total,
            method: 'cash', recordedById: userId,
          },
        });
      }
      await audit('Sale', sale.id, 'create', userId, null, sale, undefined, tx);
      return sale;
    });
  } catch (e: any) {
    if (e.code === 'P2002' && input.clientId) {
      const existing = await prisma.sale.findUnique({ where: { clientId: input.clientId } });
      if (existing) return existing;
    }
    throw e;
  }
}

export async function recordPayment(
  input: { clientId?: string; saleId: string; date: string; amount: number; method: string; reference?: string },
  userId: string,
  siteIds: string[],
) {
  return await prisma.$transaction(async (tx) => {
    // Lock the sale row + get site for tenancy check
    const rows = await tx.$queryRaw<Array<{
      paidAmount: number; totalAmount: number; siteId: string;
    }>>`
      SELECT s."paidAmount", s."totalAmount", p."siteId"
      FROM "Sale" s
      JOIN "Batch" b ON b.id = s."batchId"
      JOIN "Pond" p ON p.id = b."pondId"
      WHERE s.id = ${input.saleId}
      FOR UPDATE OF s
    `;
    const sale = rows[0];
    if (!sale) throw Object.assign(new Error('Sale not found'), { status: 404 });
    if (!siteIds.includes(sale.siteId)) {
      throw Object.assign(new Error('Forbidden'), { status: 403 });
    }
    if (sale.paidAmount + input.amount > sale.totalAmount + 0.01) {
      throw Object.assign(new Error('Payment exceeds invoice balance'), { status: 400 });
    }

    if (input.clientId) {
      const existing = await tx.payment.findUnique({ where: { clientId: input.clientId } });
      if (existing) return existing;
    }

    const p = await tx.payment.create({
      data: {
        clientId: input.clientId ?? null, saleId: input.saleId,
        date: new Date(input.date), amount: input.amount,
        method: input.method, reference: input.reference, recordedById: userId,
      },
    });
    const newPaid = sale.paidAmount + input.amount;
    const status = newPaid >= sale.totalAmount - 0.01 ? 'PAID' : 'PARTIAL';
    await tx.sale.update({ where: { id: input.saleId }, data: { paidAmount: newPaid, status } });
    await audit('Payment', p.id, 'create', userId, null, p, undefined, tx);
    return p;
  });
}
EOF_SALE

# ============================================================
# 3. payments/route.ts — pass siteIds + role gate
# ============================================================
echo "  [3/15] api/payments/route.ts"
cat > src/app/api/payments/route.ts << 'EOF_PAY'
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { recordPayment } from '@/server/services/sale.service';

export const runtime = 'nodejs';

const schema = z.object({
  saleId: z.string(),
  date: z.string(),
  amount: z.number().positive(),
  method: z.string(),
  reference: z.string().optional(),
});

export async function POST(req: Request) {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (scope.role === 'FARM_HAND') return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });

  try {
    const data = await recordPayment(
      { ...p.data, clientId: req.headers.get('Idempotency-Key') ?? undefined },
      scope.userId,
      scope.siteIds,
    );
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e.status ?? 500 });
  }
}
EOF_PAY

# ============================================================
# 4. sales/route.ts — role gate
# ============================================================
echo "  [4/15] api/sales/route.ts"
cat > src/app/api/sales/route.ts << 'EOF_SALES'
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { createSale } from '@/server/services/sale.service';

export const runtime = 'nodejs';

const schema = z.object({
  batchId: z.string(),
  buyerId: z.string(),
  harvestId: z.string().optional(),
  date: z.string(),
  paymentTermsDays: z.number().int().min(0).max(365),
  lines: z.array(z.object({
    gradeCode: z.string(),
    weightKg: z.number().positive(),
    unitPrice: z.number().positive(),
  })).min(1),
});

export async function POST(req: Request) {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (scope.role === 'FARM_HAND') return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });

  try {
    const data = await createSale(
      { ...p.data, clientId: req.headers.get('Idempotency-Key') ?? undefined },
      scope.userId, scope.siteIds,
    );
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e.status ?? 500 });
  }
}
EOF_SALES

# ============================================================
# 5. harvests/route.ts — role gate
# ============================================================
echo "  [5/15] api/harvests/route.ts"
cat > src/app/api/harvests/route.ts << 'EOF_HARV'
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { recordHarvest } from '@/server/services/harvest.service';

export const runtime = 'nodejs';

const schema = z.object({
  batchId: z.string(),
  date: z.string(),
  type: z.enum(['PARTIAL', 'FINAL']),
  method: z.string().optional(),
  fishCount: z.number().int().positive(),
  liveWeightKg: z.number().positive(),
  deliveredWeightKg: z.number().positive().optional(),
  harvestMortalityCount: z.number().int().nonnegative().optional(),
  cullWeightKg: z.number().nonnegative().optional(),
  photoUrl: z.string().url().optional(),
  lines: z.array(z.object({
    gradeCode: z.string().min(1),
    count: z.number().int().nonnegative(),
    weightKg: z.number().positive(),
    unitPrice: z.number().positive(),
  })).min(1),
});

export async function POST(req: Request) {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (scope.role === 'FARM_HAND') return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });

  try {
    const data = await recordHarvest(
      { ...p.data, clientId: req.headers.get('Idempotency-Key') ?? undefined },
      scope.userId, scope.siteIds,
    );
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e.status ?? 500 });
  }
}
EOF_HARV

# ============================================================
# 6. change-pin.ts — rate limit
# ============================================================
echo "  [6/15] actions/change-pin.ts"
cat > src/app/actions/change-pin.ts << 'EOF_CHPIN'
'use server';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';

const schema = z
  .object({
    currentPin: z.string().min(4).max(12),
    newPin: z.string().min(4).max(12),
    confirmPin: z.string().min(4).max(12),
  })
  .refine(d => d.newPin === d.confirmPin, { message: 'PINs do not match', path: ['confirmPin'] })
  .refine(d => d.newPin !== d.currentPin, { message: 'New PIN must differ from current', path: ['newPin'] });

export async function changePin(input: unknown): Promise<ActionResult<{ ok: true }>> {
  const session = await auth();
  if (!session?.user) return err('unauthorized', 'Sign in required');

  // Rate limit to prevent brute-force of current PIN via stolen session
  const { ok: rlOk } = await rateLimit(`chpin:${session.user.id}`, 5, 60_000);
  if (!rlOk) return err('rate_limited', 'Too many attempts — try again in 60 seconds');

  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message, String(p.error.issues[0].path[0] ?? ''));

  const user = await prisma.user.findUnique({ where: { id: session.user.id } });
  if (!user) return err('not_found', 'User missing');
  if (!(await bcrypt.compare(p.data.currentPin, user.pinHash))) {
    return err('bad_pin', 'Current PIN incorrect', 'currentPin');
  }

  const pinHash = await bcrypt.hash(p.data.newPin, 10);
  await prisma.user.update({ where: { id: user.id }, data: { pinHash, mustChangePin: false } });
  await audit('User', user.id, 'change_pin', user.id, null, { changedAt: new Date() });
  return ok({ ok: true });
}
EOF_CHPIN

# ============================================================
# 7. cron/daily/route.ts — fail-closed
# ============================================================
echo "  [7/15] api/cron/daily/route.ts"
cat > src/app/api/cron/daily/route.ts << 'EOF_CRON'
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { watHour, watDateKey, todayUTC } from '@/lib/utils/date';
import { drainQueue } from '@/server/services/whatsapp.service';
import { generateUpcomingTasks, sendTaskReminders, markOverdueTasks } from '@/server/services/task.service';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const expected = process.env.CRON_SECRET;
  if (!expected || expected.length < 16) {
    console.error('[cron] CRON_SECRET not configured or too short');
    return NextResponse.json({ error: 'misconfigured' }, { status: 500 });
  }
  const auth = req.headers.get('authorization') ?? '';
  if (auth !== `Bearer ${expected}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const hour = watHour();
  const dateKey = watDateKey();
  const today = todayUTC();
  const results: Record<string, unknown> = { hour, dateKey };

  const [generated, reminded, overdueTasks] = await Promise.all([
    generateUpcomingTasks().catch(() => 0),
    sendTaskReminders().catch(() => 0),
    markOverdueTasks().catch(() => 0),
  ]);
  results.tasks = { generated, reminded, overdueTasks };

  if (hour >= 10 && hour < 19) {
    const key = `${dateKey}:AM`;
    const claimed = await prisma.cronRun
      .create({ data: { job: 'missed_am', dateKey: key } })
      .then(() => true)
      .catch((e: any) => e.code !== 'P2002');
    if (claimed) {
      const active = await prisma.batch.findMany({ where: { status: 'ACTIVE' } });
      for (const b of active) {
        const log = await prisma.dailyLog.findFirst({ where: { batchId: b.id, date: today, meal: 'AM' } });
        if (!log) await prisma.alert.create({
          data: { batchId: b.id, type: 'MISSED_LOG', severity: 'WARNING', message: 'AM log not submitted by 10:00 WAT' },
        });
      }
      results.amChecked = active.length;
    }
  }

  if (hour >= 19 || hour < 6) {
    const key = `${dateKey}:PM`;
    const claimed = await prisma.cronRun
      .create({ data: { job: 'missed_pm', dateKey: key } })
      .then(() => true)
      .catch((e: any) => e.code !== 'P2002');
    if (claimed) {
      const active = await prisma.batch.findMany({ where: { status: 'ACTIVE' } });
      for (const b of active) {
        const log = await prisma.dailyLog.findFirst({ where: { batchId: b.id, date: today, meal: 'PM' } });
        if (!log) await prisma.alert.create({
          data: { batchId: b.id, type: 'MISSED_LOG', severity: 'WARNING', message: 'PM log not submitted by 19:00 WAT' },
        });
      }
      const overdue = await prisma.sale.findMany({
        where: { status: { in: ['UNPAID', 'PARTIAL', 'OVERDUE'] }, dueDate: { lt: new Date() } },
      });
      for (const s of overdue) {
        await prisma.sale.update({ where: { id: s.id }, data: { status: 'OVERDUE' } });
        await prisma.alert.create({ data: { type: 'OVERDUE_RECEIVABLE', severity: 'WARNING', message: `Invoice ${s.invoiceNo} overdue` } });
      }
      results.pmChecked = active.length;
      results.overdue = overdue.length;
    }
  }

  results.whatsapp = await drainQueue(25);
  return NextResponse.json({ ok: true, ...results });
}
EOF_CRON

# ============================================================
# 8. uploads/sign/route.ts — await rateLimit
# ============================================================
echo "  [8/15] api/uploads/sign/route.ts"
cat > src/app/api/uploads/sign/route.ts << 'EOF_SIGN'
import { NextResponse } from 'next/server';
import { getSessionScope } from '@/lib/sites';
import { signUpload } from '@/lib/storage/cloudinary';
import { rateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';

export async function POST() {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const { ok, remaining } = await rateLimit(`sign:${scope.userId}`, 20, 60_000);
  if (!ok) return NextResponse.json({ error: 'too many requests' }, { status: 429 });

  return NextResponse.json(signUpload('gusto'), {
    headers: { 'X-RateLimit-Remaining': String(remaining) },
  });
}
EOF_SIGN

# ============================================================
# 9. admin-users.ts — cross-tenant fixes
# ============================================================
echo "  [9/15] actions/admin-users.ts"
cat > src/app/actions/admin-users.ts << 'EOF_AU'
'use server';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

async function requireOwner(): Promise<
  { error: 'unauthorized' | 'forbidden' } | { userId: string; farmId: string }
> {
  const session = await auth();
  if (!session?.user) return { error: 'unauthorized' };
  if (session.user.role !== 'OWNER') return { error: 'forbidden' };
  return { userId: session.user.id, farmId: session.user.farmId };
}

const createSchema = z.object({
  name: z.string().min(1).max(120),
  phone: z.string().min(6).max(20),
  role: z.enum(['OWNER', 'MANAGER', 'FARM_HAND']),
  pin: z.string().min(4).max(12),
  siteId: z.string().min(1),
  whatsappPhone: z.string().max(20).optional(),
});

export async function createUser(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, g.error === 'forbidden' ? 'Owner only' : 'Sign in');

  const p = createSchema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  // Verify site belongs to this farm
  const site = await prisma.site.findFirst({ where: { id: p.data.siteId, farmId: g.farmId } });
  if (!site) return err('not_found', 'Site not found in your farm');

  try {
    const pinHash = await bcrypt.hash(p.data.pin, 10);
    const user = await prisma.user.create({
      data: {
        farmId: g.farmId,
        siteId: p.data.siteId,
        name: p.data.name,
        phone: p.data.phone,
        role: p.data.role,
        pinHash,
        mustChangePin: true,
        whatsappPhone: p.data.whatsappPhone ?? null,
      },
    });

    if (p.data.role !== 'OWNER') {
      await prisma.siteAccess.upsert({
        where: { userId_siteId: { userId: user.id, siteId: p.data.siteId } },
        update: {},
        create: { userId: user.id, siteId: p.data.siteId },
      });
    }

    await audit('User', user.id, 'create', g.userId, null, {
      name: p.data.name, phone: p.data.phone, role: p.data.role,
    });
    revalidatePath('/admin/users');
    return ok({ id: user.id });
  } catch (e: any) {
    if (e.code === 'P2002') return err('conflict', 'Phone number already exists');
    return err('db_error', 'Internal error');
  }
}

export async function toggleUserActive(input: {
  userId: string;
  active: boolean;
}): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  if (input.userId === g.userId && !input.active) {
    return err('forbidden', 'Cannot deactivate your own account');
  }
  try {
    await prisma.user.update({
      where: { id: input.userId, farmId: g.farmId },
      data: { active: input.active },
    });
    await audit('User', input.userId, input.active ? 'activate' : 'deactivate', g.userId, null, null);
    revalidatePath('/admin/users');
    return ok({ id: input.userId });
  } catch (e: any) {
    if (e.code === 'P2025') return err('not_found', 'User not found');
    return err('db_error', 'Internal error');
  }
}

export async function resetUserPin(input: {
  userId: string;
  newPin: string;
}): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  const schema = z.object({ userId: z.string(), newPin: z.string().min(4).max(12) });
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  try {
    const pinHash = await bcrypt.hash(p.data.newPin, 10);
    await prisma.user.update({
      where: { id: p.data.userId, farmId: g.farmId },
      data: { pinHash, mustChangePin: true },
    });
    await audit('User', p.data.userId, 'reset_pin', g.userId, null, null);
    return ok({ id: p.data.userId });
  } catch (e: any) {
    if (e.code === 'P2025') return err('not_found', 'User not found');
    return err('db_error', 'Internal error');
  }
}
EOF_AU

# ============================================================
# 10. admin-farms.ts — cross-tenant fixes
# ============================================================
echo "  [10/15] actions/admin-farms.ts"
cat > src/app/actions/admin-farms.ts << 'EOF_AF'
'use server';
import { z } from 'zod';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

async function requireOwner(): Promise<
  { error: 'unauthorized' | 'forbidden' } | { userId: string; farmId: string }
> {
  const session = await auth();
  if (!session?.user) return { error: 'unauthorized' };
  if (session.user.role !== 'OWNER') return { error: 'forbidden' };
  return { userId: session.user.id, farmId: session.user.farmId };
}

export async function createSite(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');

  const schema = z.object({
    code: z.string().min(1).max(20),
    name: z.string().min(1).max(120),
    address: z.string().max(200).optional(),
  });
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  try {
    const site = await prisma.site.create({
      data: {
        farmId: g.farmId,
        code: p.data.code.toUpperCase(),
        name: p.data.name,
        address: p.data.address ?? null,
        active: true,
      },
    });
    await audit('Site', site.id, 'create', g.userId, null, site);
    revalidatePath('/admin/farms');
    return ok({ id: site.id });
  } catch (e: any) {
    if (e.code === 'P2002') return err('conflict', 'Site code already exists');
    return err('db_error', 'Internal error');
  }
}

export async function createPond(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');

  const schema = z.object({
    siteId: z.string(),
    code: z.string().min(1).max(20),
    lengthFt: z.number().positive(),
    widthFt: z.number().positive(),
    depthFt: z.number().positive(),
  });
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  // Verify site belongs to this farm
  const site = await prisma.site.findFirst({ where: { id: p.data.siteId, farmId: g.farmId } });
  if (!site) return err('not_found', 'Site not found in your farm');

  const surfaceM2 = p.data.lengthFt * p.data.widthFt * 0.092903;
  const volumeM3 = surfaceM2 * p.data.depthFt * 0.3048;

  try {
    const pond = await prisma.pond.create({
      data: {
        siteId: p.data.siteId,
        code: p.data.code.toUpperCase(),
        lengthFt: p.data.lengthFt,
        widthFt: p.data.widthFt,
        depthFt: p.data.depthFt,
        surfaceM2,
        volumeM3,
      },
    });
    await audit('Pond', pond.id, 'create', g.userId, null, pond);
    revalidatePath('/admin/farms');
    return ok({ id: pond.id });
  } catch (e: any) {
    if (e.code === 'P2002') return err('conflict', 'Pond code already exists in this site');
    return err('db_error', 'Internal error');
  }
}

export async function toggleSiteActive(input: { siteId: string; active: boolean }): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  try {
    await prisma.site.update({
      where: { id: input.siteId, farmId: g.farmId },
      data: { active: input.active },
    });
    await audit('Site', input.siteId, input.active ? 'activate' : 'deactivate', g.userId, null, null);
    revalidatePath('/admin/farms');
    return ok({ id: input.siteId });
  } catch (e: any) {
    if (e.code === 'P2025') return err('not_found', 'Site not found');
    return err('db_error', 'Internal error');
  }
}
EOF_AF

# ============================================================
# 11. admin-feed-products.ts — cross-tenant fix
# ============================================================
echo "  [11/15] actions/admin-feed-products.ts"
cat > src/app/actions/admin-feed-products.ts << 'EOF_AFP'
'use server';
import { z } from 'zod';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

async function requireOwner(): Promise<
  { error: 'unauthorized' | 'forbidden' } | { userId: string; farmId: string }
> {
  const session = await auth();
  if (!session?.user) return { error: 'unauthorized' };
  if (session.user.role !== 'OWNER') return { error: 'forbidden' };
  return { userId: session.user.id, farmId: session.user.farmId };
}

export async function createFeedProduct(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');

  const schema = z.object({
    name: z.string().min(1).max(120),
    proteinPct: z.number().min(0).max(100),
    kgPerBag: z.number().positive(),
    costPerKg: z.number().nonnegative(),
    stockKg: z.number().nonnegative().default(0),
    pelletSizeMm: z.number().positive().optional(),
  });
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  try {
    const f = await prisma.feedProduct.create({
      data: { farmId: g.farmId, ...p.data },
    });
    await audit('FeedProduct', f.id, 'create', g.userId, null, f);
    revalidatePath('/admin/feed-products');
    revalidatePath('/inputs');
    return ok({ id: f.id });
  } catch (e: any) {
    return err('db_error', 'Internal error');
  }
}

export async function adjustStock(input: { feedProductId: string; stockKg: number }): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  const schema = z.object({ feedProductId: z.string(), stockKg: z.number().nonnegative() });
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  try {
    await prisma.feedProduct.update({
      where: { id: p.data.feedProductId, farmId: g.farmId },
      data: { stockKg: p.data.stockKg },
    });
    await audit('FeedProduct', p.data.feedProductId, 'adjust_stock', g.userId, null, { stockKg: p.data.stockKg });
    revalidatePath('/admin/feed-products');
    return ok({ id: p.data.feedProductId });
  } catch (e: any) {
    if (e.code === 'P2025') return err('not_found', 'Feed product not found');
    return err('db_error', 'Internal error');
  }
}
EOF_AFP

# ============================================================
# 12. admin-notices.ts — cross-tenant fixes
# ============================================================
echo "  [12/15] actions/admin-notices.ts"
cat > src/app/actions/admin-notices.ts << 'EOF_AN'
'use server';
import { z } from 'zod';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

async function requireOwner(): Promise<
  { error: 'unauthorized' | 'forbidden' } | { userId: string; farmId: string }
> {
  const session = await auth();
  if (!session?.user) return { error: 'unauthorized' };
  if (session.user.role !== 'OWNER') return { error: 'forbidden' };
  return { userId: session.user.id, farmId: session.user.farmId };
}

const noticeSchema = z.object({
  id: z.string().optional(),
  type: z.enum(['DASHBOARD_BANNER', 'LOGIN_NOTICE', 'SALES_NOTICE', 'INVOICE_FOOTER', 'BUYER_WHATSAPP']),
  title: z.string().min(1).max(120),
  body: z.string().min(1).max(2000),
  audience: z.enum(['ALL', 'MANAGER', 'FARM_HAND', 'OWNER', 'BUYER']),
  active: z.boolean().default(true),
  startsAt: z.string().nullable().optional(),
  endsAt: z.string().nullable().optional(),
});

export async function upsertNotice(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, g.error === 'forbidden' ? 'Owner only' : 'Sign in');

  const p = noticeSchema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  const d = p.data;
  try {
    const notice = d.id
      ? await prisma.notice.update({
          where: { id: d.id, farmId: g.farmId },
          data: {
            type: d.type, title: d.title, body: d.body, audience: d.audience, active: d.active,
            startsAt: d.startsAt ? new Date(d.startsAt) : null,
            endsAt: d.endsAt ? new Date(d.endsAt) : null,
          },
        })
      : await prisma.notice.create({
          data: {
            farmId: g.farmId, type: d.type, title: d.title, body: d.body,
            audience: d.audience, active: d.active,
            startsAt: d.startsAt ? new Date(d.startsAt) : null,
            endsAt: d.endsAt ? new Date(d.endsAt) : null,
            createdById: g.userId,
          },
        });

    await audit('Notice', notice.id, d.id ? 'update' : 'create', g.userId, null, notice);
    revalidatePath('/admin/content');
    revalidatePath('/dashboard');
    revalidatePath('/login');
    return ok({ id: notice.id });
  } catch (e: any) {
    if (e.code === 'P2025') return err('not_found', 'Notice not found');
    return err('db_error', 'Internal error');
  }
}

export async function deleteNotice(id: string): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  try {
    await prisma.notice.delete({ where: { id, farmId: g.farmId } });
    await audit('Notice', id, 'delete', g.userId, null, null);
    revalidatePath('/admin/content');
    revalidatePath('/dashboard');
    revalidatePath('/login');
    return ok({ id });
  } catch (e: any) {
    if (e.code === 'P2025') return err('not_found', 'Notice not found');
    return err('db_error', 'Internal error');
  }
}
EOF_AN

# ============================================================
# 13. admin-vendors.ts — cross-tenant fix
# ============================================================
echo "  [13/15] actions/admin-vendors.ts"
cat > src/app/actions/admin-vendors.ts << 'EOF_AV'
'use server';
import { z } from 'zod';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

async function requireOwner(): Promise<
  { error: 'unauthorized' | 'forbidden' } | { userId: string; farmId: string }
> {
  const session = await auth();
  if (!session?.user) return { error: 'unauthorized' };
  if (session.user.role !== 'OWNER') return { error: 'forbidden' };
  return { userId: session.user.id, farmId: session.user.farmId };
}

const createSchema = z.object({
  name: z.string().min(1).max(120),
  type: z.enum(['FINGERLING_SUPPLIER', 'FEED_SUPPLIER', 'MEDICATION', 'CHEMICALS', 'EQUIPMENT', 'TRANSPORT', 'ICE_PACKAGING', 'OTHER']),
  phone: z.string().max(30).optional(),
  email: z.string().max(120).optional(),
  address: z.string().max(200).optional(),
  notes: z.string().max(500).optional(),
});

export async function createVendor(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  const p = createSchema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  try {
    const vendor = await prisma.vendor.create({
      data: {
        farmId: g.farmId,
        name: p.data.name,
        type: p.data.type,
        phone: p.data.phone ?? null,
        email: p.data.email ?? null,
        address: p.data.address ?? null,
        notes: p.data.notes ?? null,
        active: true,
      },
    });
    await audit('Vendor', vendor.id, 'create', g.userId, null, { name: p.data.name, type: p.data.type });
    revalidatePath('/admin/vendors');
    revalidatePath('/inputs');
    return ok({ id: vendor.id });
  } catch (e: any) {
    return err('db_error', 'Internal error');
  }
}

export async function toggleVendorActive(input: {
  vendorId: string;
  active: boolean;
}): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  try {
    await prisma.vendor.update({
      where: { id: input.vendorId, farmId: g.farmId },
      data: { active: input.active },
    });
    await audit('Vendor', input.vendorId, input.active ? 'activate' : 'deactivate', g.userId, null, null);
    revalidatePath('/admin/vendors');
    revalidatePath('/inputs');
    return ok({ id: input.vendorId });
  } catch (e: any) {
    if (e.code === 'P2025') return err('not_found', 'Vendor not found');
    return err('db_error', 'Internal error');
  }
}
EOF_AV

# ============================================================
# 14. buyers.ts — cross-tenant fix
# ============================================================
echo "  [14/15] actions/buyers.ts"
cat > src/app/actions/buyers.ts << 'EOF_BUY'
'use server';
import { z } from 'zod';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

async function requireManagerOrOwner(): Promise<
  { error: 'unauthorized' | 'forbidden' } | { userId: string; farmId: string }
> {
  const session = await auth();
  if (!session?.user) return { error: 'unauthorized' };
  if (session.user.role !== 'OWNER' && session.user.role !== 'MANAGER') {
    return { error: 'forbidden' };
  }
  return { userId: session.user.id, farmId: session.user.farmId };
}

export async function createBuyer(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error ?? 'forbidden', 'Manager or Owner only');

  const schema = z.object({
    name: z.string().min(1).max(120),
    type: z.enum(['wholesaler', 'retailer', 'restaurant', 'institution', 'consumer']),
    phone: z.string().max(30).optional(),
    creditLimit: z.number().min(0).default(0),
  });
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  try {
    const buyer = await prisma.buyer.create({
      data: {
        farmId: g.farmId,
        name: p.data.name,
        type: p.data.type,
        phone: p.data.phone ?? null,
        creditLimit: p.data.creditLimit,
      },
    });
    await audit('Buyer', buyer.id, 'create', g.userId, null, { name: buyer.name });
    revalidatePath('/buyers');
    revalidatePath('/sales/new');
    return ok({ id: buyer.id });
  } catch (e: any) {
    return err('db_error', 'Internal error');
  }
}

export async function updateBuyerCredit(input: {
  buyerId: string;
  creditLimit: number;
}): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error ?? 'forbidden', 'Manager or Owner only');

  const schema = z.object({ buyerId: z.string(), creditLimit: z.number().min(0) });
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  try {
    await prisma.buyer.update({
      where: { id: p.data.buyerId, farmId: g.farmId },
      data: { creditLimit: p.data.creditLimit },
    });
    await audit('Buyer', p.data.buyerId, 'update_credit', g.userId, null, {
      creditLimit: p.data.creditLimit,
    });
    revalidatePath('/buyers');
    return ok({ id: p.data.buyerId });
  } catch (e: any) {
    if (e.code === 'P2025') return err('not_found', 'Buyer not found');
    return err('db_error', 'Internal error');
  }
}
EOF_BUY

# ============================================================
# 15. .env.example — add WHATSAPP_APP_SECRET
# ============================================================
echo "  [15/15] .env.example"
if grep -q '^WHATSAPP_APP_SECRET=' .env.example 2>/dev/null; then
  echo "        (already present, skipping)"
else
  cat >> .env.example << 'EOF_ENV'

# Meta WhatsApp App Secret — used to verify X-Hub-Signature-256 on webhook POSTs.
# Get it from Meta for Developers → your app → Settings → Basic → App Secret
WHATSAPP_APP_SECRET=""
EOF_ENV
fi

# ============================================================
# Typecheck
# ============================================================
echo ""
echo "▶ Typecheck"
if npm run typecheck; then
  echo ""
  echo "════════════════════════════════════════════════════════"
  echo "  ✓ Phase 2 applied, typecheck passed"
  echo "════════════════════════════════════════════════════════"
  echo ""
  echo "  Files changed (expect 15):"
  git diff --stat main
  echo ""
  echo "  REQUIRED BEFORE MERGE:"
  echo "    WHATSAPP_APP_SECRET must be set in Vercel production"
  echo "    (get from Meta for Developers → App Settings → Basic → App Secret)"
  echo ""
  echo "    vercel env add WHATSAPP_APP_SECRET production"
  echo "    vercel env add WHATSAPP_APP_SECRET preview"
  echo ""
  echo "  Next:"
  echo "    1. Verify: vercel env ls production | grep WHATSAPP_APP_SECRET"
  echo "    2. npm run dev → test login + closeout still works"
  echo "    3. git add -A"
  echo "    4. git commit -m 'fix(security): phase 2 hardening'"
  echo "    5. git push -u origin fix/phase2-security"
  echo ""
else
  echo ""
  echo "════════════════════════════════════════════════════════"
  echo "  ✗ typecheck FAILED"
  echo "════════════════════════════════════════════════════════"
  echo ""
  echo "  Do NOT commit. Paste errors here and I'll fix."
  echo ""
  echo "  Rollback: git checkout main && git checkout -- . && git branch -D fix/phase2-security"
  echo ""
  exit 1
fi