#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "▶ Step 1: Removing duplicate wastageKg line"
# Remove consecutive duplicate lines that are exactly the wastageKg declaration
awk '
  /^  wastageKg[[:space:]]+Float/ {
    if (seen) next
    seen = 1
  }
  { print }
' prisma/schema.prisma > prisma/schema.prisma.tmp
mv prisma/schema.prisma.tmp prisma/schema.prisma

# Verify only one wastageKg remains
COUNT=$(grep -c "wastageKg" prisma/schema.prisma)
echo "  wastageKg occurrences: $COUNT"
if [ "$COUNT" != "1" ]; then
  echo "✗ Expected exactly 1 wastageKg line, found $COUNT. Paste schema.prisma BatchCloseOut model."
  exit 1
fi

echo ""
echo "▶ Step 2: Verifying migrate status"
npx prisma migrate status 2>&1 | tail -3

echo ""
echo "▶ Step 3: Generating Prisma Client"
npx prisma generate >/dev/null
echo "  ✓ Client regenerated"

echo ""
echo "▶ Step 4: Applying Batch C code files"

# Verify we're on the right branch; if not, use current
CURRENT=$(git branch --show-current)
echo "  Working on branch: $CURRENT"

# --- closeout.service.ts ---
echo "  [1/5] server/services/closeout.service.ts"
cat > src/server/services/closeout.service.ts << 'EOF_CLOSEOUT'
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { fcr } from '@/lib/automation/metrics';

export async function computeCloseOut(batchId: string, userId: string, siteIds: string[], wastageKg: number = 0) {
  const b = await prisma.batch.findUnique({
    where: { id: batchId },
    include: {
      pond: true, logs: true, checks: { orderBy: { dayNumber: 'desc' }, take: 1 },
      harvests: { include: { lines: true, costs: true } }, sales: true, costs: true,
      onboarding: true, inputReceipts: true,
    },
  });
  if (!b) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!siteIds.includes(b.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });
  if (b.status === 'CLOSED') throw Object.assign(new Error('Batch already closed'), { status: 409 });

  const systemFeedKg = b.logs.reduce((a, l) => a + (l.feedActualKg ?? 0), 0);
  const backfilledFeedKg = b.inputReceipts
    .filter(i => i.itemType === 'FEED' && i.isBackfill && i.unit === 'kg')
    .reduce((a, i) => a + i.quantity, 0);
  const priorFeedKg = backfilledFeedKg > 0 ? backfilledFeedKg : (b.onboarding?.priorFeedKg ?? 0);
  const totalFeed = systemFeedKg + priorFeedKg;

  const inputCost = b.inputReceipts.reduce((a, i) => a + i.totalAmount, 0);
  const miscCost = b.costs.reduce((a, c) => a + c.amount, 0);
  const harvestCost = b.harvests.reduce((a, h) => a + h.costs.reduce((x, c) => x + c.amount, 0), 0);
  const cost = inputCost + miscCost + harvestCost;

  const harvestedKg = b.harvests.reduce((a, h) => a + h.liveWeightKg, 0);

  const harvestDeaths = b.harvests.reduce((a, h) => a + h.harvestMortalityCount, 0);
  const dailyDeaths = b.logs.reduce((a, l) => a + l.deaths, 0);
  const priorDeaths = b.onboarding?.priorDeaths ?? 0;
  const survivors = Math.max(b.fingerlingsStocked - b.fishTransferredOut - (dailyDeaths + harvestDeaths + priorDeaths), 0);
  const mean = b.checks[0]?.meanWeightG ?? b.onboarding?.actualMeanWeightG ?? b.avgStartWeightG;

  const mortalityBiomass = (harvestDeaths * mean) / 1000;
  const initialBiomass = (b.fingerlingsStocked * b.avgStartWeightG) / 1000;
  const gain = harvestedKg + mortalityBiomass - initialBiomass;
  const finalFcr = gain > 0 ? fcr(totalFeed, gain) : 0;
  const revenue = b.sales.reduce((a, s) => a + s.totalAmount, 0) + (b.onboarding?.priorRevenue ?? 0);

  const expectedKg = (survivors * mean) / 1000;
  const gapKg = expectedKg - (harvestedKg + wastageKg);

  return prisma.$transaction(async (tx) => {
    const co = await tx.batchCloseOut.upsert({
      where: { batchId },
      create: {
        batchId, closeDate: new Date(), totalHarvestedKg: harvestedKg, totalRevenue: revenue,
        totalCost: cost, finalFcr, finalSurvivalPct: (survivors / b.fingerlingsStocked) * 100,
        costPerKg: harvestedKg > 0 ? cost / harvestedKg : 0, breakEvenPrice: harvestedKg > 0 ? cost / harvestedKg : 0,
        reconciliationGapKg: gapKg, closedById: userId, wastageKg,
      },
      update: {
        totalHarvestedKg: harvestedKg, totalRevenue: revenue, totalCost: cost, finalFcr,
        finalSurvivalPct: (survivors / b.fingerlingsStocked) * 100, reconciliationGapKg: gapKg, wastageKg,
      },
    });

    await tx.batch.update({
      where: { id: batchId },
      data: { status: 'CLOSED', closedAt: co.closeDate },
    });

    await tx.task.updateMany({
      where: { batchId, status: { in: ['PENDING', 'OVERDUE', 'IN_PROGRESS'] } },
      data: { status: 'SKIPPED', notes: 'Batch closed out' },
    });

    await audit('BatchCloseOut', batchId, 'upsert', userId, null, co, undefined, tx);
    return co;
  });
}
EOF_CLOSEOUT

# --- api/closeout/route.ts ---
echo "  [2/5] api/closeout/route.ts"
cat > src/app/api/closeout/route.ts << 'EOF_COROUTE'
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { computeCloseOut } from '@/server/services/closeout.service';

export const runtime = 'nodejs';

const schema = z.object({
  batchId: z.string(),
  wastageKg: z.number().nonnegative().default(0),
});

export async function POST(req: Request) {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (scope.role === 'FARM_HAND') return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });

  try {
    const data = await computeCloseOut(p.data.batchId, scope.userId, scope.siteIds, p.data.wastageKg);
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e.status ?? 500 });
  }
}
EOF_COROUTE

# --- batches/[id]/closeout/page.tsx ---
echo "  [3/5] batches/[id]/closeout/page.tsx"
cat > "src/app/(app)/batches/[id]/closeout/page.tsx" << 'EOF_COPAGE'
'use client';
import { useState, use } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';

export default function CloseoutPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { submit } = useOnlineMutation<{ finalFcr: number; finalSurvivalPct: number; reconciliationGapKg: number }>('/api/closeout');
  const [wastage, setWastage] = useState('0');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    const res = await submit({ batchId: id, wastageKg: Number(wastage) || 0 });
    setBusy(false);
    setMsg(res.queued ? 'Queued — will run when online'
      : res.error ? `Error: ${res.error}`
      : `Closed: FCR ${res.data?.finalFcr.toFixed(2)}, survival ${res.data?.finalSurvivalPct.toFixed(1)}%. Gap: ${res.data?.reconciliationGapKg.toFixed(1)}kg`);
  }

  return (
    <div className="space-y-3 max-w-md animate-fade-in">
      <div className="page-header"><h1 className="page-title">Close-out batch</h1></div>
      <div className="card p-6 space-y-4">
        <p className="text-sm text-slate-600">Computes final FCR, survival, and cost/kg. Provide wastage for accurate reconciliation.</p>
        <div>
          <label className="label">Wastage / Unsold dead weight (kg)</label>
          <input type="number" step="0.1" value={wastage} onChange={e => setWastage(e.target.value)} className="input" />
          <p className="text-xs text-slate-500 mt-1">Weight of fish harvested but not sold (spoilage, giveaways).</p>
        </div>
        <button onClick={run} disabled={busy} className="btn w-full">{busy ? 'Processing…' : 'Run close-out'}</button>
        {msg && <div className="text-sm text-teal-800 p-3 bg-teal-50 rounded-lg">{msg}</div>}
      </div>
    </div>
  );
}
EOF_COPAGE

# --- server/services/growth.service.ts ---
echo "  [4/5] server/services/growth.service.ts"
cat > src/server/services/growth.service.ts << 'EOF_GROWTH'
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { sgr, fcr, biomassKg } from '@/lib/automation/metrics';
import { recommendedFeedKg } from '@/lib/automation/feed';

export interface GrowthInput {
  batchId: string; dayNumber: number; weights: number[]; deathsToDate: number;
}

export async function submitGrowth(input: GrowthInput, userId: string, siteIds: string[]) {
  const batch = await prisma.batch.findUnique({ where: { id: input.batchId }, include: { pond: true } });
  if (!batch) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!siteIds.includes(batch.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });
  if (input.weights.length < 10) throw Object.assign(new Error('Require at least 10 weights'), { status: 400 });

  const mean = input.weights.reduce((a, b) => a + b, 0) / input.weights.length;
  const sd = Math.sqrt(input.weights.reduce((a, b) => a + (b - mean) ** 2, 0) / input.weights.length);

  const check = await prisma.$transaction(async (tx) => {
    const c = await tx.growthCheck.upsert({
      where: { batchId_dayNumber: { batchId: input.batchId, dayNumber: input.dayNumber } },
      create: {
        batchId: input.batchId, dayNumber: input.dayNumber, sampleSize: input.weights.length,
        meanWeightG: mean, sdG: sd, individualWeights: input.weights,
        deathsToDate: input.deathsToDate, checkedById: userId,
      },
      update: {
        sampleSize: input.weights.length, meanWeightG: mean, sdG: sd,
        individualWeights: input.weights, deathsToDate: input.deathsToDate, checkedById: userId,
      },
    });

    const pelletSwitches = [
      { weight: 100, title: 'Switch to 4mm Pellets', desc: 'Fish have hit 100g. Time to increase pellet size to 4mm.' },
      { weight: 250, title: 'Switch to 6mm Pellets', desc: 'Fish have hit 250g. Time to increase pellet size to 6mm.' },
      { weight: 500, title: 'Switch to 9mm Pellets', desc: 'Fish have hit 500g. Time to increase pellet size to 9mm.' },
    ];

    for (const ps of pelletSwitches) {
      if (mean >= ps.weight) {
        const exists = await tx.task.findFirst({
          where: { batchId: input.batchId, title: ps.title },
        });
        if (!exists) {
          await tx.task.create({
            data: {
              siteId: batch.pond.siteId, pondId: batch.pondId, batchId: input.batchId,
              title: ps.title, description: ps.desc, type: 'CUSTOM', dueAt: new Date(),
              status: 'PENDING', createdById: userId,
            },
          });
        }
      }
    }
    return c;
  });

  const prev = await prisma.growthCheck.findFirst({
    where: { batchId: input.batchId, dayNumber: { lt: input.dayNumber } },
    orderBy: { dayNumber: 'desc' },
  });
  const intervalSgr = prev ? sgr(prev.meanWeightG, mean, input.dayNumber - prev.dayNumber) : null;
  const survivors = Math.max(batch.fingerlingsStocked - batch.fishTransferredOut - input.deathsToDate, 0);
  const feed = await prisma.dailyLog.aggregate({ where: { batchId: input.batchId }, _sum: { feedActualKg: true } });
  const gainKg = biomassKg(survivors, mean) - (batch.fingerlingsStocked * batch.avgStartWeightG) / 1000;
  const cumFcr = gainKg > 0 ? fcr(feed._sum.feedActualKg ?? 0, gainKg) : null;
  const rec = recommendedFeedKg({ survivors, meanWeightG: mean, day: input.dayNumber });

  await audit('GrowthCheck', check.id, 'upsert', userId, null, check);
  return { id: check.id, mean, sd, intervalSgr, cumFcr, recommendedDailyKg: rec.kg };
}
EOF_GROWTH

# --- admin/audit/page.tsx ---
echo "  [5/5] admin/audit/page.tsx"
mkdir -p "src/app/(app)/admin/audit"
cat > "src/app/(app)/admin/audit/page.tsx" << 'EOF_AUDIT'
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default async function AuditLogPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role !== 'OWNER') redirect('/dashboard');

  const logs = await prisma.auditLog.findMany({
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

  return (
    <div className="space-y-6 max-w-5xl mx-auto animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">System Audit Log</h1>
          <p className="page-subtitle">Last 100 recorded actions across the farm</p>
        </div>
      </div>
      <div className="card overflow-hidden p-0">
        <table className="data-table">
          <thead><tr><th>Time</th><th>Action</th><th>Entity</th><th>User ID</th><th>Details</th></tr></thead>
          <tbody>
            {logs.map(l => (
              <tr key={l.id}>
                <td className="whitespace-nowrap text-xs text-slate-500">{new Date(l.createdAt).toLocaleString('en-GB')}</td>
                <td><span className={`badge ${l.action.includes('create') ? 'badge-success' : l.action.includes('delete') ? 'badge-danger' : 'badge-info'}`}>{l.action}</span></td>
                <td className="font-medium">{l.entity}</td>
                <td className="text-xs">{l.userId?.slice(0, 8) || 'System'}</td>
                <td className="text-xs text-slate-500 truncate max-w-xs">{l.afterJson ? JSON.stringify(l.afterJson).slice(0, 60) : '—'}</td>
              </tr>
            ))}
            {logs.length === 0 && <tr><td colSpan={5} className="text-center py-4 text-slate-500">No audit logs recorded yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
EOF_AUDIT

# --- Add Audit link to admin dashboard ---
echo "  → Adding Audit Log to admin nav"
if ! grep -q "admin/audit" "src/app/(app)/admin/page.tsx"; then
  sed -i "s|{ href: '/admin/content', title: 'Content', desc: 'Banners and templates' },|{ href: '/admin/content', title: 'Content', desc: 'Banners and templates' },\n    { href: '/admin/audit', title: 'Audit Log', desc: 'System-wide change history' },|" "src/app/(app)/admin/page.tsx"
  echo "  ✓ Audit Log link added"
else
  echo "  ✓ Audit Log link already present"
fi

echo ""
echo "▶ Running typecheck..."
if npm run typecheck; then
  echo ""
  echo "════════════════════════════════════════════════════════"
  echo "  ✓ Batch C completed and typecheck passed!"
  echo "════════════════════════════════════════════════════════"
  echo "  1. git add -A"
  echo "  2. git commit -m 'feat(polish): wastage reconciliation, smart tasks, audit log'"
  echo "  3. git push -u origin feat/batch-c-polish (or current branch)"
  echo ""
else
  echo "✗ typecheck FAILED. Paste the errors."
  exit 1
fi