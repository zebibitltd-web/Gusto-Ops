#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "▶ Preflight"

# Only block on tracked-file modifications. The script itself is untracked.
if git status --porcelain | grep -vE '^\?\?' | grep -q .; then
  echo "✗ Working tree has modified tracked files:"
  git status --short | grep -vE '^\?\?'
  exit 1
fi

CURRENT_BRANCH=$(git branch --show-current)
if [ "$CURRENT_BRANCH" = "main" ]; then
  git checkout -b fix/phase3-integrity
  echo "  ✓ Created branch fix/phase3-integrity"
elif [ "$CURRENT_BRANCH" != "fix/phase3-integrity" ]; then
  echo "✗ Currently on '$CURRENT_BRANCH'. Switch to main."
  exit 1
fi

echo "▶ Regenerating Prisma Client"
npx prisma generate >/dev/null
echo "  ✓ Prisma Client regenerated"

echo ""
echo "▶ Applying Phase 3 code fixes (6 files)"
echo ""

# 1. daily-log.service.ts (E2 - death delta)
echo "  [1/6] server/services/daily-log.service.ts"
cat > src/server/services/daily-log.service.ts << 'EOF_LOG'
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { plannedFeedForDay, recommendedFeedKg } from '@/lib/automation/feed';
import { evaluateWater } from '@/lib/automation/alerts';
import { getBatchBaseline } from '@/lib/automation/baseline';
import { raiseAlerts } from './alerts.service';

export interface LogInput {
  batchId: string; date: string; meal: 'AM' | 'PM';
  feedActualKg: number; ph?: number; tanMgL?: number; doMgL?: number; flowHp?: number;
  deaths: number; notes?: string; photoUrl?: string;
}

export async function submitLog(input: LogInput, userId: string, siteIds: string[]) {
  const batch = await prisma.batch.findUnique({
    where: { id: input.batchId }, include: { pond: true },
  });
  if (!batch) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!siteIds.includes(batch.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });

  const baseline = await getBatchBaseline(input.batchId);
  if (!baseline) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!baseline.hasBaseline && baseline.dayNumber > 7) {
    throw Object.assign(
      new Error(`Batch stocked ${baseline.dayNumber} days ago has no baseline. Complete onboarding first.`),
      { status: 428 },
    );
  }

  // E2 Fix: Calculate death delta so editing a log doesn't double-subtract
  const existing = await prisma.dailyLog.findUnique({
    where: { batchId_date_meal: { batchId: input.batchId, date: new Date(input.date), meal: input.meal } },
    select: { deaths: true },
  });
  const priorDeaths = existing?.deaths ?? 0;
  const deathDelta = input.deaths - priorDeaths;
  const survivorsAfterToday = Math.max(baseline.survivors - deathDelta, 0);

  const day = baseline.dayNumber;
  const plan = plannedFeedForDay(day);
  const feedTarget = input.meal === 'AM' ? plan.amKg : plan.pmKg;

  const log = await prisma.dailyLog.upsert({
    where: { batchId_date_meal: { batchId: input.batchId, date: new Date(input.date), meal: input.meal } },
    create: {
      batchId: input.batchId, date: new Date(input.date), meal: input.meal,
      pelletSizeMm: plan.pelletMm, feedTargetKg: feedTarget, feedActualKg: input.feedActualKg,
      ph: input.ph ?? null, tanMgL: input.tanMgL ?? null, doMgL: input.doMgL ?? null,
      flowHp: input.flowHp ?? null, deaths: input.deaths, notes: input.notes ?? null,
      photoUrl: input.photoUrl ?? null, enteredById: userId, syncedAt: new Date(),
    },
    update: {
      feedActualKg: input.feedActualKg, ph: input.ph ?? null, tanMgL: input.tanMgL ?? null,
      doMgL: input.doMgL ?? null, flowHp: input.flowHp ?? null, deaths: input.deaths,
      notes: input.notes ?? null, photoUrl: input.photoUrl ?? null, syncedAt: new Date(),
    },
  });

  const drafts = evaluateWater(
    { ph: input.ph, tanMgL: input.tanMgL, doMgL: input.doMgL },
    day, input.deaths, survivorsAfterToday,
  );
  await raiseAlerts(input.batchId, drafts, { pondCode: batch.pond.code });
  await audit('DailyLog', log.id, 'upsert', userId, null, log);

  return {
    id: log.id, alerts: drafts.length,
    recommendedKg: recommendedFeedKg({ survivors: survivorsAfterToday, meanWeightG: baseline.meanWeightG, day }).kg,
    baselineStale: baseline.daysSinceBaseline > 21,
    daysSinceBaseline: baseline.daysSinceBaseline,
  };
}
EOF_LOG

# 2. harvest.service.ts (G4 - idempotent status)
echo "  [2/6] server/services/harvest.service.ts"
cat > src/server/services/harvest.service.ts << 'EOF_HARV'
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';

export interface HarvestInput {
  batchId: string; date: string; type: 'PARTIAL' | 'FINAL';
  method?: string; fishCount: number; liveWeightKg: number;
  deliveredWeightKg?: number; harvestMortalityCount?: number; cullWeightKg?: number;
  lines: { gradeCode: string; count: number; weightKg: number; unitPrice: number }[];
  photoUrl?: string; clientId?: string;
}

export async function recordHarvest(input: HarvestInput, userId: string, siteIds: string[]) {
  const batch = await prisma.batch.findUnique({ where: { id: input.batchId }, include: { pond: true } });
  if (!batch) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!siteIds.includes(batch.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });

  const lineSum = input.lines.reduce((a, l) => a + l.weightKg, 0);
  if (Math.abs(lineSum - input.liveWeightKg) > Math.max(input.liveWeightKg * 0.01, 0.5)) {
    throw Object.assign(new Error('Grade weights must sum to live weight (±1%)'), { status: 400 });
  }

  if (input.clientId) {
    const existing = await prisma.harvestEvent.findUnique({ where: { clientId: input.clientId } });
    if (existing) return existing;
  }

  const avgWeightG = (input.liveWeightKg * 1000) / Math.max(input.fishCount, 1);

  try {
    return await prisma.$transaction(async (tx) => {
      const h = await tx.harvestEvent.create({
        data: {
          clientId: input.clientId ?? null,
          batchId: input.batchId, date: new Date(input.date), type: input.type, method: input.method,
          fishCount: input.fishCount, liveWeightKg: input.liveWeightKg,
          deliveredWeightKg: input.deliveredWeightKg ?? null, avgWeightG,
          harvestMortalityCount: input.harvestMortalityCount ?? 0,
          cullWeightKg: input.cullWeightKg ?? 0,
          photoUrl: input.photoUrl ?? null, enteredById: userId,
          lines: { create: input.lines.map(l => ({ ...l, lineTotal: l.weightKg * l.unitPrice })) },
        },
      });

      // G4 Fix: Do not regress batch status if already CLOSED. Only set HARVESTING if currently ACTIVE.
      if (batch.status === 'ACTIVE') {
        await tx.batch.update({
          where: { id: input.batchId },
          data: { status: 'HARVESTING' },
        });
      }

      await audit('HarvestEvent', h.id, 'create', userId, null, h, undefined, tx);
      return h;
    });
  } catch (e: any) {
    if (e.code === 'P2002' && input.clientId) {
      const existing = await prisma.harvestEvent.findUnique({ where: { clientId: input.clientId } });
      if (existing) return existing;
    }
    throw e;
  }
}
EOF_HARV

# 3. input.service.ts (H1 - feed fallback removal)
echo "  [3/6] server/services/input.service.ts"
cat > src/server/services/input.service.ts << 'EOF_IN'
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';

export interface InputInput {
  siteId: string;
  vendorId: string;
  batchId?: string;
  itemType: 'FINGERLINGS' | 'FEED' | 'MEDICATION' | 'CHEMICALS' | 'EQUIPMENT' | 'PACKAGING' | 'ICE' | 'TRANSPORT' | 'OTHER';
  itemName: string;
  feedProductId?: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  deliveryDate: string;
  receiptNo?: string;
  notes?: string;
  photoUrl?: string;
  isBackfill?: boolean;
  source?: 'receipt' | 'estimate';
  dueDate?: string;
  clientId?: string;
}

export async function recordInput(input: InputInput, userId: string, allowedSiteIds: string[]) {
  if (!allowedSiteIds.includes(input.siteId)) {
    throw Object.assign(new Error('Forbidden'), { status: 403 });
  }

  if (input.isBackfill && input.itemType === 'FEED' && input.unit !== 'kg') {
    throw Object.assign(new Error('Backfilled feed must be in kg.'), { status: 400 });
  }

  // H1 Fix: Require feedProductId for live FEED receipts
  if (input.itemType === 'FEED' && !input.isBackfill && !input.feedProductId) {
    throw Object.assign(new Error('feedProductId is required for FEED receipts'), { status: 400 });
  }

  if (input.isBackfill && input.itemType === 'FEED' && input.batchId) {
    const onboarding = await prisma.batchOnboarding.findUnique({ where: { batchId: input.batchId } });
    if (onboarding && onboarding.priorFeedKg > 0) {
      throw Object.assign(
        new Error(`This batch already has ${onboarding.priorFeedKg} kg of prior feed as an estimate. Reset it first.`),
        { status: 409 },
      );
    }
  }

  if (input.clientId) {
    const existing = await prisma.inputReceipt.findUnique({ where: { clientId: input.clientId } });
    if (existing) return existing;
  }

  const totalAmount = input.quantity * input.unitPrice;

  try {
    return await prisma.$transaction(async (tx) => {
      const receipt = await tx.inputReceipt.create({
        data: {
          clientId: input.clientId ?? null,
          siteId: input.siteId,
          vendorId: input.vendorId,
          batchId: input.batchId ?? null,
          feedProductId: input.feedProductId ?? null,
          itemType: input.itemType,
          itemName: input.itemName,
          quantity: input.quantity,
          unit: input.unit,
          unitPrice: input.unitPrice,
          totalAmount,
          deliveryDate: new Date(input.deliveryDate),
          receiptNo: input.receiptNo ?? null,
          notes: input.notes ?? null,
          photoUrl: input.photoUrl ?? null,
          recordedById: userId,
          isBackfill: input.isBackfill ?? false,
          backfilledAt: input.isBackfill ? new Date() : null,
          source: input.source ?? 'receipt',
          dueDate: input.dueDate ? new Date(input.dueDate) : null,
        },
      });

      // H1 Fix: Validate farm ownership before incrementing stock
      if (input.itemType === 'FEED' && input.feedProductId) {
        const feed = await tx.feedProduct.findUnique({ where: { id: input.feedProductId } });
        const site = await tx.site.findUnique({ where: { id: input.siteId }, select: { farmId: true } });
        if (!feed || !site || feed.farmId !== site.farmId) {
          throw Object.assign(new Error('Feed product does not belong to this farm'), { status: 400 });
        }
        
        const kgAdded = input.unit === 'bag'
          ? input.quantity * feed.kgPerBag
          : input.unit === 'kg'
          ? input.quantity
          : 0;
          
        if (kgAdded > 0) {
          await tx.feedProduct.update({
            where: { id: feed.id },
            data: { stockKg: { increment: kgAdded } },
          });
        }
      }

      await audit('InputReceipt', receipt.id, input.isBackfill ? 'backfill' : 'create', userId, null, receipt, undefined, tx);
      return receipt;
    });
  } catch (e: any) {
    if (e.code === 'P2002' && input.clientId) {
      const existing = await prisma.inputReceipt.findUnique({ where: { clientId: input.clientId } });
      if (existing) return existing;
    }
    throw e;
  }
}
EOF_IN

# 4. batch.service.ts (B1 - createBatch lock)
echo "  [4/6] server/services/batch.service.ts"
cat > src/server/services/batch.service.ts << 'EOF_BA'
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { daysBetween, todayUTC } from '@/lib/utils/date';
import { generateBatchTasks } from './task.service';

export async function createBatch(
  input: {
    pondId: string; stockingDate: string; fingerlingsStocked: number;
    avgStartWeightG: number; feedBrand: string; proteinPct: number;
    parentBatchId?: string;
  },
  userId: string,
  siteIds: string[],
) {
  const pond = await prisma.pond.findUnique({ where: { id: input.pondId } });
  if (!pond) throw Object.assign(new Error('Pond not found'), { status: 404 });
  if (!siteIds.includes(pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });

  const batch = await prisma.$transaction(async (tx) => {
    // B1 Fix: Lock pond to prevent concurrent double-batching
    await tx.$queryRaw`SELECT id FROM "Pond" WHERE id = ${pond.id} FOR UPDATE`;
    
    const active = await tx.batch.findFirst({
      where: { pondId: pond.id, status: { in: ['ACTIVE', 'HARVESTING'] } },
    });
    if (active) throw Object.assign(new Error('Pond already has an active batch.'), { status: 409 });

    const b = await tx.batch.create({
      data: {
        pondId: input.pondId, stockingDate: new Date(input.stockingDate),
        fingerlingsStocked: input.fingerlingsStocked,
        avgStartWeightG: input.avgStartWeightG,
        feedBrand: input.feedBrand, proteinPct: input.proteinPct,
        parentBatchId: input.parentBatchId ?? null,
      },
    });
    await audit('Batch', b.id, 'create', userId, null, b, undefined, tx);
    return b;
  });

  await generateBatchTasks(batch.id).catch(() => 0);
  return batch;
}

export async function onboardBatch(
  input: {
    batchId: string; meanWeightG: number; survivors: number;
    priorFeedKg?: number; priorDeaths?: number; priorRevenue?: number; notes?: string;
  },
  userId: string,
  siteIds: string[],
) {
  const batch = await prisma.batch.findUnique({
    where: { id: input.batchId },
    include: { pond: true, onboarding: true },
  });
  if (!batch) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!siteIds.includes(batch.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });
  if (batch.onboarding) throw Object.assign(new Error('Batch already onboarded'), { status: 409 });

  const existingFeedReceipts = await prisma.inputReceipt.count({
    where: { batchId: input.batchId, itemType: 'FEED', isBackfill: true },
  });
  if (existingFeedReceipts > 0 && (input.priorFeedKg ?? 0) > 0) {
    throw Object.assign(
      new Error(`This batch has ${existingFeedReceipts} backfilled feed receipt(s). Leave priorFeedKg at 0.`),
      { status: 409 },
    );
  }

  const dayNumber = daysBetween(batch.stockingDate, todayUTC()) + 1;
  if (dayNumber <= 7) {
    throw Object.assign(new Error('Batch is too recent to need onboarding.'), { status: 400 });
  }
  if (input.meanWeightG <= 0 || input.survivors <= 0) {
    throw Object.assign(new Error('Invalid baseline'), { status: 400 });
  }

  return prisma.$transaction(async (tx) => {
    await tx.batchOnboarding.create({
      data: {
        batchId: batch.id, actualDayNumber: dayNumber,
        actualMeanWeightG: input.meanWeightG, actualSurvivors: input.survivors,
        priorFeedKg: input.priorFeedKg ?? 0,
        priorDeaths: input.priorDeaths ?? 0,
        priorRevenue: input.priorRevenue ?? 0,
        notes: input.notes ?? null, onboardedById: userId,
      },
    });
    await tx.growthCheck.upsert({
      where: { batchId_dayNumber: { batchId: batch.id, dayNumber } },
      create: {
        batchId: batch.id, dayNumber, sampleSize: 20,
        meanWeightG: input.meanWeightG, deathsToDate: input.priorDeaths ?? 0,
        checkedById: userId, individualWeights: [input.meanWeightG],
      },
      update: { meanWeightG: input.meanWeightG, deathsToDate: input.priorDeaths ?? 0 },
    });
    await audit('BatchOnboarding', batch.id, 'create', userId, null, { dayNumber, ...input }, undefined, tx);
    return { batchId: batch.id, dayNumber };
  });
}
EOF_BA

# 5. alerts.service.ts (A4 - dedupe)
echo "  [5/6] server/services/alerts.service.ts"
cat > src/server/services/alerts.service.ts << 'EOF_AL'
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
      // A4 Fix: Create AlertDelivery first to prevent duplicate enqueueing under race conditions
      const delivery = await prisma.alertDelivery.create({
        data: { alertId: alert.id, channel: 'whatsapp', recipient: u.whatsappPhone!, status: 'QUEUED' },
      }).catch((e: any) => {
        if (e.code === 'P2002') return null; // Already delivered by another worker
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
    void import('./whatsapp.service')
      .then(m => m.drainQueue(20))
      .catch(() => {});
  }
}
EOF_AL

# 6. batch-transfer.ts (R4 - source/dest locks)
echo "  [6/6] actions/batch-transfer.ts"
cat > src/app/actions/batch-transfer.ts << 'EOF_BT'
'use server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { generateBatchTasks } from '@/server/services/task.service';
import { revalidatePath } from 'next/cache';

async function requireManagerOrOwner() {
  const scope = await getSessionScope();
  if (!scope) return { error: 'unauthorized' as const };
  if (scope.role !== 'OWNER' && scope.role !== 'MANAGER') return { error: 'forbidden' as const };
  return { scope };
}

const schema = z.object({
  fromBatchId: z.string(),
  toPondId: z.string(),
  fishCount: z.number().int().positive(),
  avgWeightG: z.number().positive(),
  transferDate: z.string(),
  reason: z.string().max(500).optional(),
});

export async function transferFish(input: unknown): Promise<ActionResult<{ newBatchId: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error ?? 'forbidden', 'Manager or Owner only');

  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  const source = await prisma.batch.findUnique({
    where: { id: p.data.fromBatchId },
    include: { pond: { include: { site: true } } },
  });
  if (!source) return err('not_found', 'Source batch not found');
  if (!g.scope.siteIds.includes(source.pond.siteId)) return err('forbidden', 'Wrong site');
  if (source.status !== 'ACTIVE') return err('conflict', 'Source batch not active');

  const dest = await prisma.pond.findUnique({
    where: { id: p.data.toPondId },
    include: { site: true, batches: { where: { status: { in: ['ACTIVE', 'HARVESTING'] } } } },
  });
  if (!dest) return err('not_found', 'Destination pond not found');
  if (!g.scope.siteIds.includes(dest.siteId)) return err('forbidden', 'Destination site not in scope');
  if (dest.batches.length > 0) return err('conflict', 'Destination pond has an active batch');

  const deaths = await prisma.dailyLog.aggregate({
    where: { batchId: source.id }, _sum: { deaths: true },
  });
  const harvested = await prisma.harvestEvent.aggregate({
    where: { batchId: source.id }, _sum: { fishCount: true },
  });

  const transferDate = new Date(p.data.transferDate);

  try {
    const result = await prisma.$transaction(async (tx) => {
      // R4 Fix: Lock source and destination to prevent over-transferring or double-batching
      await tx.$queryRaw`SELECT id FROM "Batch" WHERE id = ${source.id} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "Pond" WHERE id = ${dest.id} FOR UPDATE`;

      // Recalculate inside the lock
      const freshSource = await tx.batch.findUnique({ where: { id: source.id }, select: { fishTransferredOut: true } });
      const available = source.fingerlingsStocked - (freshSource?.fishTransferredOut ?? 0) -
        (deaths._sum.deaths ?? 0) - (harvested._sum.fishCount ?? 0);

      if (p.data.fishCount > available) {
        throw Object.assign(new Error(`Only ${available} fish available in source batch`), { status: 400 });
      }
      
      const activeDest = await tx.batch.findFirst({ where: { pondId: dest.id, status: { in: ['ACTIVE', 'HARVESTING'] } } });
      if (activeDest) {
        throw Object.assign(new Error('Destination pond has an active batch'), { status: 409 });
      }

      const newBatch = await tx.batch.create({
        data: {
          pondId: p.data.toPondId,
          stockingDate: transferDate,
          fingerlingsStocked: p.data.fishCount,
          avgStartWeightG: p.data.avgWeightG,
          feedBrand: source.feedBrand,
          proteinPct: source.proteinPct,
          parentBatchId: source.id,
          status: 'ACTIVE',
        },
      });
      
      await tx.batch.update({
        where: { id: source.id },
        data: { fishTransferredOut: { increment: p.data.fishCount } },
      });
      
      await tx.batchTransfer.create({
        data: {
          fromBatchId: source.id, toBatchId: newBatch.id, transferDate,
          fishCount: p.data.fishCount,
          totalWeightKg: (p.data.fishCount * p.data.avgWeightG) / 1000,
          avgWeightG: p.data.avgWeightG,
          reason: p.data.reason ?? null,
          recordedById: g.scope.userId,
        },
      });
      
      await audit('BatchTransfer', newBatch.id, 'create', g.scope.userId, null,
        { from: source.id, to: newBatch.id, count: p.data.fishCount }, undefined, tx);
      return newBatch;
    });

    await generateBatchTasks(result.id).catch(() => 0);
    revalidatePath(`/batches/${source.id}`);
    revalidatePath(`/batches/${result.id}`);
    revalidatePath('/batches');

    return ok({ newBatchId: result.id });
  } catch (e: any) {
    return err('db_error', e.message);
  }
}
EOF_BT

# ============================================================
# Schema migration
# ============================================================
echo ""
echo "▶ Applying Schema Changes (Cascades + Indexes)"
cat > prisma/schema.prisma << 'EOF_SCHEMA'
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider  = "postgresql"
  url       = env("DATABASE_URL")
  directUrl = env("DIRECT_URL")
}

model Farm {
  id             String            @id @default(cuid())
  name           String
  location       String?
  timezone       String            @default("Africa/Lagos")
  createdAt      DateTime          @default(now())
  sites          Site[]
  users          User[]
  buyers         Buyer[]
  feedProducts   FeedProduct[]
  configs        Config[]
  notices        Notice[]
  messageTemplates MessageTemplate[]
  vendors        Vendor[]
}

model Site {
  id            String          @id @default(cuid())
  farmId        String
  farm          Farm            @relation(fields: [farmId], references: [id])
  code          String
  name          String
  address       String?
  active        Boolean         @default(true)
  createdAt     DateTime        @default(now())
  ponds         Pond[]
  users         User[]
  siteAccess    SiteAccess[]
  vendors       Vendor[]
  inputs        InputReceipt[]
  tasks         Task[]
  taskTemplates TaskTemplate[]
  @@unique([farmId, code])
  @@index([farmId, active])
}

model SiteAccess {
  id     String @id @default(cuid())
  userId String
  user   User   @relation(fields: [userId], references: [id], onDelete: Cascade)
  siteId String
  site   Site   @relation(fields: [siteId], references: [id], onDelete: Cascade)
  @@unique([userId, siteId])
}

model Pond {
  id            String         @id @default(cuid())
  siteId        String
  site          Site           @relation(fields: [siteId], references: [id])
  code          String
  lengthFt      Float
  widthFt       Float
  depthFt       Float
  surfaceM2     Float
  volumeM3      Float
  batches       Batch[]
  taskTemplates TaskTemplate[]
  tasks         Task[]
  @@unique([siteId, code])
}

enum Role {
  OWNER
  MANAGER
  FARM_HAND
}

model User {
  id             String        @id @default(cuid())
  farmId         String
  farm           Farm          @relation(fields: [farmId], references: [id])
  siteId         String
  site           Site          @relation(fields: [siteId], references: [id])
  name           String
  phone          String        @unique
  role           Role
  pinHash        String
  mustChangePin  Boolean       @default(true)
  whatsappPhone  String?
  whatsappOptIn  Boolean       @default(true)
  active         Boolean       @default(true)
  createdAt      DateTime      @default(now())
  logs           DailyLog[]
  checks         GrowthCheck[]
  harvests       HarvestEvent[]
  payments       Payment[]
  messages       WhatsAppMessage[]
  siteAccess     SiteAccess[]
  assignedTasks  Task[]        @relation("TaskAssignee")
  completedTasks Task[]        @relation("TaskCompleter")
  tasksCreated   Task[]        @relation("TaskCreator")
}

enum BatchStatus {
  ACTIVE
  HARVESTING
  CLOSED
  ARCHIVED
}

model Batch {
  id                 String           @id @default(cuid())
  pondId             String
  pond               Pond             @relation(fields: [pondId], references: [id])
  stockingDate       DateTime
  fingerlingsStocked Int
  fishTransferredOut Int @default(0)
  avgStartWeightG    Float
  feedBrand          String
  proteinPct         Float
  status             BatchStatus      @default(ACTIVE)
  closedAt           DateTime?
  parentBatchId      String?
  parentBatch        Batch?           @relation("BatchLineage", fields: [parentBatchId], references: [id])
  children           Batch[]          @relation("BatchLineage")
  createdAt          DateTime         @default(now())
  logs               DailyLog[]
  checks             GrowthCheck[]
  harvests           HarvestEvent[]
  costs              CostRecord[]
  sales              Sale[]
  alerts             Alert[]
  closeOut           BatchCloseOut?
  inputReceipts      InputReceipt[]
  tasks              Task[]
  onboarding         BatchOnboarding?
  transfersOut       BatchTransfer[]  @relation("TransfersOut")
  transfersIn        BatchTransfer[]  @relation("TransfersIn")
  @@index([pondId, status])
}

model BatchOnboarding {
  id                String   @id @default(cuid())
  batchId           String   @unique
  batch             Batch    @relation(fields: [batchId], references: [id], onDelete: Cascade)
  onboardedAt       DateTime @default(now())
  actualDayNumber   Int
  actualMeanWeightG Float
  actualSurvivors   Int
  priorFeedKg       Float    @default(0)
  priorDeaths       Int      @default(0)
  priorRevenue      Float    @default(0)
  notes             String?
  onboardedById     String
}

model BatchTransfer {
  id            String   @id @default(cuid())
  fromBatchId   String
  fromBatch     Batch    @relation("TransfersOut", fields: [fromBatchId], references: [id], onDelete: Cascade)
  toBatchId     String
  toBatch       Batch    @relation("TransfersIn", fields: [toBatchId], references: [id], onDelete: Cascade)
  transferDate  DateTime
  fishCount     Int
  totalWeightKg Float
  avgWeightG    Float
  reason        String?
  recordedById  String
  createdAt     DateTime @default(now())
  @@index([fromBatchId])
  @@index([toBatchId])
}

enum Meal {
  AM
  PM
}

model DailyLog {
  id            String    @id @default(cuid())
  batchId       String
  batch         Batch     @relation(fields: [batchId], references: [id], onDelete: Cascade)
  date          DateTime  @db.Date
  meal          Meal
  pelletSizeMm  Float
  feedTargetKg  Float
  feedActualKg  Float?
  flowHp        Float?
  ph            Float?
  tanMgL        Float?
  doMgL         Float?
  waterTempC    Float?
  deaths        Int       @default(0)
  notes         String?
  photoUrl      String?
  enteredById   String
  enteredBy     User      @relation(fields: [enteredById], references: [id])
  enteredAt     DateTime  @default(now())
  syncedAt      DateTime?
  @@unique([batchId, date, meal])
  @@index([batchId, date])
}

model GrowthCheck {
  id                String   @id @default(cuid())
  batchId           String
  batch             Batch    @relation(fields: [batchId], references: [id], onDelete: Cascade)
  dayNumber         Int
  sampleSize        Int      @default(20)
  meanWeightG       Float
  sdG               Float?
  individualWeights Json?
  deathsToDate      Int
  checkedById       String
  checkedBy         User     @relation(fields: [checkedById], references: [id])
  checkedAt         DateTime @default(now())
  @@unique([batchId, dayNumber])
}

enum HarvestType {
  PARTIAL
  FINAL
}

model HarvestEvent {
  id                    String         @id @default(cuid())
  clientId              String?        @unique
  batchId               String
  batch                 Batch          @relation(fields: [batchId], references: [id])
  date                  DateTime
  type                  HarvestType
  method                String?
  fishCount             Int
  liveWeightKg          Float
  deliveredWeightKg     Float?
  avgWeightG            Float
  harvestMortalityCount Int            @default(0)
  cullWeightKg          Float          @default(0)
  notes                 String?
  photoUrl              String?
  enteredById           String
  enteredBy             User           @relation(fields: [enteredById], references: [id])
  approvedById          String?
  approvedAt            DateTime?
  lines                 HarvestLine[]
  sales                 Sale[]
  costs                 HarvestCost[]
  createdAt             DateTime       @default(now())
  @@index([batchId, date])
}

model HarvestLine {
  id        String       @id @default(cuid())
  harvestId String
  harvest   HarvestEvent @relation(fields: [harvestId], references: [id], onDelete: Cascade)
  gradeCode String
  count     Int
  weightKg  Float
  unitPrice Float
  lineTotal Float
}

model HarvestCost {
  id        String       @id @default(cuid())
  harvestId String
  harvest   HarvestEvent @relation(fields: [harvestId], references: [id], onDelete: Cascade)
  category  String
  amount    Float
  note      String?
}

model Buyer {
  id          String @id @default(cuid())
  farmId      String
  farm        Farm   @relation(fields: [farmId], references: [id])
  name        String
  phone       String?
  type        String
  creditLimit Float  @default(0)
  sales       Sale[]
}

enum SaleStatus {
  UNPAID
  PARTIAL
  PAID
  OVERDUE
}

model Sale {
  id               String        @id @default(cuid())
  clientId         String?       @unique
  batchId          String
  batch            Batch         @relation(fields: [batchId], references: [id])
  harvestId        String?
  harvest          HarvestEvent? @relation(fields: [harvestId], references: [id])
  buyerId          String
  buyer            Buyer         @relation(fields: [buyerId], references: [id])
  invoiceNo        String        @unique
  date             DateTime
  totalAmount      Float
  paidAmount       Float         @default(0)
  paymentTermsDays Int           @default(0)
  status           SaleStatus    @default(UNPAID)
  dueDate          DateTime
  lines            SaleLine[]
  payments         Payment[]
  createdAt        DateTime      @default(now())
  @@index([status, dueDate])
  @@index([buyerId])
}

model SaleLine {
  id        String @id @default(cuid())
  saleId    String
  sale      Sale   @relation(fields: [saleId], references: [id], onDelete: Cascade)
  gradeCode String
  weightKg  Float
  unitPrice Float
  lineTotal Float
}

model Payment {
  id           String   @id @default(cuid())
  clientId     String?  @unique
  saleId       String
  sale         Sale     @relation(fields: [saleId], references: [id])
  date         DateTime
  amount       Float
  method       String
  reference    String?
  recordedById String
  recordedBy   User     @relation(fields: [recordedById], references: [id])
  createdAt    DateTime @default(now())
  @@index([saleId])
}

model CostRecord {
  id        String   @id @default(cuid())
  batchId   String
  batch     Batch    @relation(fields: [batchId], references: [id])
  category  String
  amount    Float
  note      String?
  date      DateTime
  createdAt DateTime @default(now())
}

model FeedProduct {
  id         String @id @default(cuid())
  farmId     String
  farm       Farm   @relation(fields: [farmId], references: [id])
  name       String
  proteinPct Float
  kgPerBag   Float
  costPerKg  Float
  stockKg    Float  @default(0)
  pelletSizeMm   Float?
  inputReceipts  InputReceipt[]
}

enum VendorType {
  FINGERLING_SUPPLIER
  FEED_SUPPLIER
  MEDICATION
  CHEMICALS
  EQUIPMENT
  TRANSPORT
  ICE_PACKAGING
  OTHER
}

model Vendor {
  id        String         @id @default(cuid())
  farmId    String
  farm      Farm           @relation(fields: [farmId], references: [id])
  siteId    String?
  site      Site?          @relation(fields: [siteId], references: [id])
  name      String
  type      VendorType
  phone     String?
  email     String?
  address   String?
  notes     String?
  active    Boolean        @default(true)
  createdAt DateTime       @default(now())
  inputs    InputReceipt[]
  @@index([farmId, type])
  @@index([siteId])
}

enum InputItemType {
  FINGERLINGS
  FEED
  MEDICATION
  CHEMICALS
  EQUIPMENT
  PACKAGING
  ICE
  TRANSPORT
  OTHER
}

enum InputPaymentStatus {
  UNPAID
  PARTIAL
  PAID
}

model InputReceipt {
  id            String             @id @default(cuid())
  clientId      String?            @unique
  siteId        String
  site          Site               @relation(fields: [siteId], references: [id])
  vendorId      String
  vendor        Vendor             @relation(fields: [vendorId], references: [id])
  batchId       String?
  batch         Batch?             @relation(fields: [batchId], references: [id])
  itemType      InputItemType
  itemName      String
  quantity      Float
  unit          String
  unitPrice     Float
  totalAmount   Float
  deliveryDate  DateTime
  receiptNo     String?
  paymentStatus InputPaymentStatus @default(UNPAID)
  paidAmount    Float              @default(0)
  notes         String?
  photoUrl      String?
  recordedById  String
  recordedAt    DateTime           @default(now())
  isBackfill    Boolean            @default(false)
  backfilledAt  DateTime?
  source        String             @default("receipt")
  dueDate       DateTime?
  feedProductId String?
  feedProduct   FeedProduct? @relation(fields: [feedProductId], references: [id])
  payments      InputPayment[]
  @@index([siteId, deliveryDate])
  @@index([batchId])
  @@index([vendorId])
}

model InputPayment {
  id           String       @id @default(cuid())
  inputId      String
  input        InputReceipt @relation(fields: [inputId], references: [id], onDelete: Cascade)
  date         DateTime
  amount       Float
  method       String
  reference    String?
  recordedById String
  createdAt    DateTime     @default(now())
  @@index([inputId])
}

enum TaskType {
  WEIGH
  POND_CLEANING
  SORTING
  MEDICATION
  WATER_TEST
  FEED_DELIVERY
  EQUIPMENT_MAINTENANCE
  HARVEST_PREP
  CUSTOM
}

enum TaskStatus {
  PENDING
  IN_PROGRESS
  COMPLETED
  SKIPPED
  OVERDUE
}

enum RecurrenceRule {
  ONCE
  EVERY_N_DAYS
  WEEKLY
  MONTHLY
  BATCH_ANCHORED
}

model TaskTemplate {
  id            String         @id @default(cuid())
  siteId        String
  site          Site           @relation(fields: [siteId], references: [id])
  pondId        String?
  pond          Pond?          @relation(fields: [pondId], references: [id])
  title         String
  description   String?
  type          TaskType
  recurrence    RecurrenceRule
  intervalDays  Int?
  dayOfWeek     Int?
  dayOfMonth    Int?
  anchorDays    Int[]          @default([])
  leadTimeHours Int            @default(24)
  active        Boolean        @default(true)
  createdAt     DateTime       @default(now())
  tasks         Task[]
  @@index([siteId, active])
}

model Task {
  id             String        @id @default(cuid())
  templateId     String?
  template       TaskTemplate? @relation(fields: [templateId], references: [id])
  siteId         String
  site           Site          @relation(fields: [siteId], references: [id])
  pondId         String?
  pond           Pond?         @relation(fields: [pondId], references: [id])
  batchId        String?
  batch          Batch?        @relation(fields: [batchId], references: [id])
  title          String
  description    String?
  type           TaskType
  dueAt          DateTime
  assignedToId   String?
  assignedTo     User?         @relation("TaskAssignee", fields: [assignedToId], references: [id])
  status         TaskStatus    @default(PENDING)
  completedAt    DateTime?
  completedById  String?
  completedBy    User?         @relation("TaskCompleter", fields: [completedById], references: [id])
  notes          String?
  photoUrl       String?
  reminderSentAt DateTime?
  createdAt      DateTime      @default(now())
  createdById    String?
  createdBy      User?         @relation("TaskCreator", fields: [createdById], references: [id])
  updatedAt      DateTime      @updatedAt @default(now())
  @@unique([templateId, dueAt])
  @@index([siteId, status, dueAt])
  @@index([assignedToId, status])
  @@index([batchId, dueAt])
}

enum AlertType {
  PH_FLOW_INADEQUATE
  TAN_HIGH
  DO_LOW
  MORTALITY_SPIKE
  MISSED_LOG
  OVERDUE_RECEIVABLE
  BIOMASS_GAP
  GROWTH_LAG
  LOW_FEED_STOCK
  HARVEST_PRICE_DEVIATION
}

enum Severity {
  INFO
  WARNING
  CRITICAL
}

model Alert {
  id               String    @id @default(cuid())
  batchId          String?
  batch            Batch?    @relation(fields: [batchId], references: [id], onDelete: SetNull)
  type             AlertType
  severity         Severity
  message          String
  thresholdValue   Float?
  actualValue      Float?
  acknowledgedById String?
  acknowledgedAt   DateTime?
  createdAt        DateTime  @default(now())
}

model BatchCloseOut {
  id                  String   @id @default(cuid())
  batchId             String   @unique
  batch               Batch    @relation(fields: [batchId], references: [id], onDelete: Cascade)
  closeDate           DateTime
  totalHarvestedKg    Float
  totalRevenue        Float
  totalCost           Float
  finalFcr            Float
  finalSurvivalPct    Float
  costPerKg           Float
  breakEvenPrice      Float
  reconciliationGapKg Float
  closedById          String
  approvedById        String?
  approvedAt          DateTime?
  createdAt           DateTime @default(now())
}

model Config {
  id        String @id @default(cuid())
  farmId    String
  farm      Farm   @relation(fields: [farmId], references: [id])
  key       String
  valueJson Json
  @@unique([farmId, key])
}

model AuditLog {
  id         String   @id @default(cuid())
  entity     String
  entityId   String
  action     String
  beforeJson Json?
  afterJson  Json?
  userId     String?
  ip         String?
  createdAt  DateTime @default(now())
  @@index([entity, entityId])
}

enum WhatsAppDirection {
  INBOUND
  OUTBOUND
}

enum WhatsAppStatus {
  QUEUED
  SENT
  DELIVERED
  READ
  FAILED
}

model WhatsAppMessage {
  id           String            @id @default(cuid())
  userId       String?
  user         User?             @relation(fields: [userId], references: [id])
  direction    WhatsAppDirection @default(OUTBOUND)
  toPhone      String
  kind         String
  templateName String?
  body         String
  payload      Json?
  status       WhatsAppStatus    @default(QUEUED)
  attempts     Int               @default(0)
  lastError    String?
  providerId   String?
  batchId      String?
  alertId      String?
  sentAt       DateTime?
  createdAt    DateTime          @default(now())
  nextRetryAt  DateTime          @default(now())
  @@index([status, nextRetryAt])
  @@index([toPhone, createdAt])
}

model CronRun {
  id        String   @id @default(cuid())
  job       String
  dateKey   String
  createdAt DateTime @default(now())
  @@unique([job, dateKey])
}

model AlertDelivery {
  id        String         @id @default(cuid())
  alertId   String
  channel   String
  recipient String
  status    WhatsAppStatus
  createdAt DateTime       @default(now())
  @@unique([alertId, channel, recipient])
}

enum NoticeType {
  DASHBOARD_BANNER
  LOGIN_NOTICE
  SALES_NOTICE
  INVOICE_FOOTER
  BUYER_WHATSAPP
}

enum Audience {
  ALL
  MANAGER
  FARM_HAND
  OWNER
  BUYER
}

model Notice {
  id          String     @id @default(cuid())
  farmId      String
  farm        Farm       @relation(fields: [farmId], references: [id])
  type        NoticeType
  title       String
  body        String
  audience    Audience   @default(ALL)
  active      Boolean    @default(true)
  startsAt    DateTime?
  endsAt      DateTime?
  createdAt   DateTime   @default(now())
  createdById String
  @@index([farmId, type, active])
}

model MessageTemplate {
  id        String   @id @default(cuid())
  farmId    String
  farm      Farm     @relation(fields: [farmId], references: [id])
  key       String
  channel   String   @default("whatsapp")
  body      String
  enabled   Boolean  @default(true)
  approved  Boolean  @default(false)
  updatedAt DateTime @updatedAt
  @@unique([farmId, key, channel])
}
EOF_SCHEMA

echo "  ▶ Generating migration (cascades_and_indexes)..."
npx prisma migrate dev --name cascades_and_indexes --skip-generate

echo ""
echo "▶ Running typecheck..."
if npm run typecheck; then
  echo ""
  echo "════════════════════════════════════════════════════════"
  echo "  ✓ Phase 3 applied and typecheck passed"
  echo "════════════════════════════════════════════════════════"
  echo ""
  echo "  Files changed (expect ~8):"
  git diff --stat main
  echo ""
  echo "  Next steps:"
  echo "    1. git add -A"
  echo "    2. git commit -m 'fix(integrity): phase 3 schema and locks'"
  echo "    3. git push -u origin fix/phase3-integrity"
  echo "    4. Verify Preview build succeeds (it will run the migration on your preview DB)"
  echo "    5. Merge to main (Production will migrate)"
  echo ""
else
  echo ""
  echo "════════════════════════════════════════════════════════"
  echo "  ✗ typecheck FAILED"
  echo "════════════════════════════════════════════════════════"
  echo "  Do NOT commit. Paste the errors here."
  exit 1
fi