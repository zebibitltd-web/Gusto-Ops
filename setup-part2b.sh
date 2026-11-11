#!/usr/bin/env bash
set -euo pipefail

echo "Gusto Ops v3 — Part 2b (14 API routes)"
[ -f "src/server/services/daily-log.service.ts" ] || { echo "✗ Run setup-part2a.sh first"; exit 1; }
echo "✓ Part 2a detected"

mkdir -p src/app/api/logs
mkdir -p src/app/api/growth
mkdir -p src/app/api/harvests
mkdir -p src/app/api/sales
mkdir -p src/app/api/payments
mkdir -p src/app/api/closeout
mkdir -p src/app/api/inputs
mkdir -p src/app/api/tasks/complete
mkdir -p src/app/api/uploads/sign
mkdir -p src/app/api/cron/daily
mkdir -p src/app/api/whatsapp/webhook
mkdir -p src/app/api/batches
mkdir -p "src/app/api/batches/[id]/onboard"
mkdir -p "src/app/api/batches/[id]/inputs/backfill"

# ============================================================
# POST /api/logs
# ============================================================
cat > src/app/api/logs/route.ts <<'R_LOG'
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { submitLog } from '@/server/services/daily-log.service';

export const runtime = 'nodejs';

const schema = z.object({
  batchId: z.string(),
  date: z.string(),
  meal: z.enum(['AM', 'PM']),
  feedActualKg: z.number().nonnegative().max(100),
  ph: z.number().min(0).max(14).optional(),
  tanMgL: z.number().nonnegative().max(100).optional(),
  doMgL: z.number().nonnegative().max(30).optional(),
  flowHp: z.number().nonnegative().optional(),
  deaths: z.number().int().nonnegative().max(10000).default(0),
  notes: z.string().max(500).optional(),
  photoUrl: z.string().url().optional(),
});

export async function POST(req: Request) {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });

  try {
    const data = await submitLog(p.data, scope.userId, scope.siteIds);
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e.status ?? 500 });
  }
}
R_LOG

# ============================================================
# POST /api/growth
# ============================================================
cat > src/app/api/growth/route.ts <<'R_GR'
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { submitGrowth } from '@/server/services/growth.service';

export const runtime = 'nodejs';

const schema = z.object({
  batchId: z.string(),
  dayNumber: z.number().int().positive(),
  weights: z.array(z.number().positive()).min(10).max(100),
  deathsToDate: z.number().int().nonnegative(),
});

export async function POST(req: Request) {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });

  try {
    const data = await submitGrowth(p.data, scope.userId, scope.siteIds);
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e.status ?? 500 });
  }
}
R_GR

# ============================================================
# POST /api/harvests
# ============================================================
cat > src/app/api/harvests/route.ts <<'R_HV'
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
R_HV

# ============================================================
# POST /api/sales
# ============================================================
cat > src/app/api/sales/route.ts <<'R_SL'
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
R_SL

# ============================================================
# POST /api/payments
# ============================================================
cat > src/app/api/payments/route.ts <<'R_PA'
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

  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });

  try {
    const data = await recordPayment(
      { ...p.data, clientId: req.headers.get('Idempotency-Key') ?? undefined },
      scope.userId,
    );
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e.status ?? 500 });
  }
}
R_PA

# ============================================================
# POST /api/closeout
# ============================================================
cat > src/app/api/closeout/route.ts <<'R_CO'
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { computeCloseOut } from '@/server/services/closeout.service';

export const runtime = 'nodejs';

const schema = z.object({ batchId: z.string() });

export async function POST(req: Request) {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (scope.role === 'FARM_HAND') return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });

  try {
    const data = await computeCloseOut(p.data.batchId, scope.userId, scope.siteIds);
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e.status ?? 500 });
  }
}
R_CO

# ============================================================
# POST /api/inputs
# ============================================================
cat > src/app/api/inputs/route.ts <<'R_IN'
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { recordInput } from '@/server/services/input.service';

export const runtime = 'nodejs';

const schema = z.object({
  siteId: z.string(),
  vendorId: z.string(),
  batchId: z.string().optional(),
  itemType: z.enum(['FINGERLINGS', 'FEED', 'MEDICATION', 'CHEMICALS', 'EQUIPMENT', 'PACKAGING', 'ICE', 'TRANSPORT', 'OTHER']),
  itemName: z.string().min(1).max(120),
  quantity: z.number().positive(),
  unit: z.string().min(1).max(20),
  unitPrice: z.number().nonnegative(),
  deliveryDate: z.string(),
  receiptNo: z.string().max(60).optional(),
  notes: z.string().max(500).optional(),
  photoUrl: z.string().url().optional(),
  isBackfill: z.boolean().optional(),
  source: z.enum(['receipt', 'estimate']).optional(),
  dueDate: z.string().optional(),
});

export async function POST(req: Request) {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (scope.role === 'FARM_HAND') return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });

  try {
    const data = await recordInput(
      { ...p.data, clientId: req.headers.get('Idempotency-Key') ?? undefined },
      scope.userId, scope.siteIds,
    );
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e.status ?? 500 });
  }
}
R_IN

# ============================================================
# POST /api/tasks/complete
# ============================================================
cat > src/app/api/tasks/complete/route.ts <<'R_TC'
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';

const schema = z.object({
  taskId: z.string(),
  notes: z.string().optional(),
  photoUrl: z.string().url().optional(),
});

export async function POST(req: Request) {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });

  const task = await prisma.task.findUnique({ where: { id: p.data.taskId } });
  if (!task || !scope.siteIds.includes(task.siteId)) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }

  const updated = await prisma.task.update({
    where: { id: p.data.taskId },
    data: {
      status: 'COMPLETED',
      completedAt: new Date(),
      completedById: scope.userId,
      notes: p.data.notes,
      photoUrl: p.data.photoUrl,
    },
  });
  return NextResponse.json(updated);
}
R_TC

# ============================================================
# POST /api/uploads/sign
# ============================================================
cat > src/app/api/uploads/sign/route.ts <<'R_SG'
import { NextResponse } from 'next/server';
import { getSessionScope } from '@/lib/sites';
import { signUpload } from '@/lib/storage/cloudinary';
import { rateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';

export async function POST() {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const { ok, remaining } = rateLimit(`sign:${scope.userId}`, 20, 60_000);
  if (!ok) return NextResponse.json({ error: 'too many requests' }, { status: 429 });

  return NextResponse.json(signUpload('gusto'), {
    headers: { 'X-RateLimit-Remaining': String(remaining) },
  });
}
R_SG

# ============================================================
# GET /api/cron/daily
# ============================================================
cat > src/app/api/cron/daily/route.ts <<'R_CR'
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { watHour, watDateKey, todayUTC } from '@/lib/utils/date';
import { drainQueue } from '@/server/services/whatsapp.service';
import { generateUpcomingTasks, sendTaskReminders, markOverdueTasks } from '@/server/services/task.service';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  if (req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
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
    const already = await prisma.cronRun.findUnique({ where: { job_dateKey: { job: 'missed_am', dateKey: key } } }).catch(() => null);
    if (!already) {
      const active = await prisma.batch.findMany({ where: { status: 'ACTIVE' } });
      for (const b of active) {
        const log = await prisma.dailyLog.findFirst({ where: { batchId: b.id, date: today, meal: 'AM' } });
        if (!log) await prisma.alert.create({
          data: { batchId: b.id, type: 'MISSED_LOG', severity: 'WARNING', message: 'AM log not submitted by 10:00 WAT' },
        });
      }
      await prisma.cronRun.create({ data: { job: 'missed_am', dateKey: key } }).catch(() => {});
      results.amChecked = active.length;
    }
  }

  if (hour >= 19 || hour < 6) {
    const key = `${dateKey}:PM`;
    const already = await prisma.cronRun.findUnique({ where: { job_dateKey: { job: 'missed_pm', dateKey: key } } }).catch(() => null);
    if (!already) {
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
      await prisma.cronRun.create({ data: { job: 'missed_pm', dateKey: key } }).catch(() => {});
      results.pmChecked = active.length;
      results.overdue = overdue.length;
    }
  }

  results.whatsapp = await drainQueue(25);
  return NextResponse.json({ ok: true, ...results });
}
R_CR

# ============================================================
# WhatsApp webhook
# ============================================================
cat > src/app/api/whatsapp/webhook/route.ts <<'R_WH'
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
R_WH

# ============================================================
# POST /api/batches
# ============================================================
cat > src/app/api/batches/route.ts <<'R_BA'
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { createBatch } from '@/server/services/batch.service';

export const runtime = 'nodejs';

const schema = z.object({
  pondId: z.string(),
  stockingDate: z.string(),
  fingerlingsStocked: z.number().int().positive(),
  avgStartWeightG: z.number().positive(),
  feedBrand: z.string().min(1),
  proteinPct: z.number().min(0).max(100),
  parentBatchId: z.string().optional(),
});

export async function POST(req: Request) {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (scope.role === 'FARM_HAND') return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });

  try {
    const data = await createBatch(p.data, scope.userId, scope.siteIds);
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e.status ?? 500 });
  }
}
R_BA

# ============================================================
# POST /api/batches/[id]/onboard — Next.js 16 async params
# ============================================================
cat > "src/app/api/batches/[id]/onboard/route.ts" <<'R_OB'
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { onboardBatch } from '@/server/services/batch.service';

export const runtime = 'nodejs';

const schema = z.object({
  meanWeightG: z.number().positive(),
  survivors: z.number().int().positive(),
  priorFeedKg: z.number().nonnegative().optional(),
  priorDeaths: z.number().int().nonnegative().optional(),
  priorRevenue: z.number().nonnegative().optional(),
  notes: z.string().max(500).optional(),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (scope.role === 'FARM_HAND') return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });

  try {
    const data = await onboardBatch({ batchId: id, ...p.data }, scope.userId, scope.siteIds);
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e.status ?? 500 });
  }
}
R_OB

# ============================================================
# POST /api/batches/[id]/inputs/backfill — Next.js 16 async params
# ============================================================
cat > "src/app/api/batches/[id]/inputs/backfill/route.ts" <<'R_BF'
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
  photoUrl: z.string().url().optional(),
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
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e.status ?? 500 });
  }
}
R_BF

echo ""
echo "════════════════════════════════════════════"
echo "✓ Part 2b complete — 14 API routes"
echo "════════════════════════════════════════════"
echo ""
echo "Verify:"
echo "  npm run typecheck    # must be zero errors"
echo "  npm run dev"
echo ""
echo "Test the fixed endpoints:"
echo "  • POST /api/inputs should return in <1s (no more deadlock)"
echo "  • GET /api/health should return {ok:true}"
echo ""
echo "Part 3 next: all UI pages + forms"