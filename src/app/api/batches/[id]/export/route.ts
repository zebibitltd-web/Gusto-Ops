import { NextResponse } from 'next/server';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) return new NextResponse('Unauthorized', { status: 401 });

  const batch = await prisma.batch.findUnique({
    where: { id },
    include: { pond: true, logs: { orderBy: { date: 'asc' } }, checks: { orderBy: { dayNumber: 'asc' } }, harvests: true, sales: true }
  });
  if (!batch || !scope.siteIds.includes(batch.pond.siteId)) return new NextResponse('Not found', { status: 404 });

  // Spreadsheet formula injection guard: text that starts with = + - @ is prefixed so it stays text.
  const safe = (v: unknown) => { const t = String(v ?? '').replace(/"/g, '""'); return /^[=+\-@\t\r]/.test(t) ? `"'${t}"` : `"${t}"`; };
  let csv = 'Date,Type,Details,Weight/Amount,Notes\n';
  
  batch.logs.forEach(l => {
    csv += `${new Date(l.date).toISOString().split('T')[0]},Log (${l.meal}),Feed: ${l.feedActualKg}kg | Deaths: ${l.deaths},"pH: ${l.ph||''} TAN: ${l.tanMgL||''} DO: ${l.doMgL||''}",${safe(l.notes)}\n`;
  });
  batch.checks.forEach(c => {
    csv += `${new Date(batch.stockingDate.getTime() + c.dayNumber*86400000).toISOString().split('T')[0]},Growth Check,Day ${c.dayNumber},Mean: ${c.meanWeightG}g (SD ${c.sdG?.toFixed(1)||''}),""\n`;
  });
  batch.harvests.forEach(h => {
    csv += `${new Date(h.date).toISOString().split('T')[0]},Harvest (${h.type}),Fish: ${h.fishCount} | Wt: ${h.liveWeightKg}kg,,${safe(h.notes)}\n`;
  });
  // Sales amounts are financial data: farm hands do not get them in the export.
  if (scope.role !== 'FARM_HAND') batch.sales.forEach(s => {
    csv += `${new Date(s.date).toISOString().split('T')[0]},Sale (${s.invoiceNo}),Amount: NGN ${s.totalAmount},Status: ${s.status},${s.status === 'PENDING_APPROVAL' ? 'Needs Approval' : ''}\n`;
  });

  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv',
      'Content-Disposition': `attachment; filename="batch-${batch.pond.code}-${batch.id.slice(0,6)}.csv"`,
    },
  });
}
