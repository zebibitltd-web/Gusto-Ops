import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { UtilitiesClient } from './UtilitiesClient';
import { isValidMonth, monthBounds } from '@/lib/finance/utilities';
import { previewFixedBills } from '@/server/services/utilities.service';
import { todayLagos } from '@/lib/utils/date-input';
import { BackButton } from '@/app/components/ui/BackButton';

export const dynamic = 'force-dynamic';

export default async function UtilitiesPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month } = await searchParams;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role === 'FARM_HAND') redirect('/dashboard');

  const thisMonth = todayLagos().slice(0, 7);
  const selectedMonth = month && isValidMonth(month) ? month : thisMonth;
  const { start, end } = monthBounds(selectedMonth);

  const [bills, events, sites, ponds, preview] = await Promise.all([
    prisma.pondBill.findMany({
      where: { pond: { siteId: { in: scope.siteIds } }, month: selectedMonth },
      include: { pond: { select: { code: true, site: { select: { code: true } } } } },
      orderBy: [{ pond: { site: { code: 'asc' } } }, { pond: { code: 'asc' } }, { type: 'asc' }],
    }),
    prisma.sharedExpense.findMany({
      where: { siteId: { in: scope.siteIds }, date: { gte: new Date(start), lt: new Date(end + 86_400_000) } },
      include: { site: { select: { code: true } } },
      orderBy: { date: 'desc' },
    }),
    prisma.site.findMany({ where: { id: { in: scope.siteIds }, active: true }, select: { id: true, code: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.pond.findMany({
      where: { siteId: { in: scope.siteIds } },
      select: { id: true, code: true, site: { select: { code: true } }, rates: { where: { isTest: false }, select: { type: true } } },
      orderBy: [{ site: { code: 'asc' } }, { code: 'asc' }],
    }),
    previewFixedBills(scope.siteIds, selectedMonth),
  ]);

  return (
    <div className="space-y-6 max-w-5xl mx-auto animate-fade-in">
      <BackButton href={"/admin"} label="Admin" />
      <div className="page-header">
        <div>
          <h1 className="page-title">Utilities & Billing</h1>
          <p className="page-subtitle">Rent and power are billed per pond for the days it has an active batch</p>
        </div>
      </div>
      <UtilitiesClient
        currentMonth={selectedMonth}
        today={todayLagos()}
        bills={bills.map(b => ({ id: b.id, pond: `${b.pond.site.code} · ${b.pond.code}`, type: b.type, amount: b.amount, status: b.status }))}
        events={events.map(e => ({
          id: e.id, site: e.site.code, type: e.type, amount: e.amount, allocated: e.allocatedAmount,
          date: e.date.toISOString().slice(0, 10), litres: e.litres, notes: e.notes, status: e.status, voidReason: e.voidReason,
        }))}
        sites={sites}
        ponds={ponds.map(p => ({ id: p.id, code: p.code, site: p.site.code, hasRent: p.rates.some(r => r.type === 'RENT'), hasPower: p.rates.some(r => r.type === 'POWER') }))}
        missing={preview.missing}
        expectedFixed={preview.computed.bills.reduce((a, b) => a + b.amount, 0)}
      />
    </div>
  );
}
