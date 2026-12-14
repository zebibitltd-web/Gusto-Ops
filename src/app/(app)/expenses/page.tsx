import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { ExpensesClient } from './ExpensesClient';

export const dynamic = 'force-dynamic';

export default async function ExpensesPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  const isHand = scope.role === 'FARM_HAND';

  const [expenses, ponds] = await Promise.all([
    prisma.expense.findMany({
      // Farm hands see only what they logged; managers see their sites plus farm-wide items (previously everyone saw the whole farm).
      where: {
        farmId: scope.farmId,
        ...(isHand ? { recordedById: scope.userId } : { OR: [{ siteId: { in: scope.siteIds } }, { siteId: null }] }),
      },
      include: { site: { select: { code: true } }, pond: { select: { code: true } }, recordedBy: { select: { name: true } } },
      orderBy: { date: 'desc' },
      take: 200,
    }),
    prisma.pond.findMany({ where: { siteId: { in: scope.siteIds } }, select: { id: true, code: true }, orderBy: { code: 'asc' } }),
  ]);

  const deciderIds = [...new Set(expenses.map(e => e.approvedById).filter((x): x is string => !!x))];
  const deciders = deciderIds.length ? await prisma.user.findMany({ where: { id: { in: deciderIds } }, select: { id: true, name: true } }) : [];
  const decider = new Map(deciders.map(u => [u.id, u.name]));

  return (
    <div className="space-y-6 max-w-4xl mx-auto animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Operational Expenses</h1>
          <p className="page-subtitle">Track diesel, salaries, repairs, and other farm costs. Tap any row for details.</p>
        </div>
      </div>
      <ExpensesClient
        role={scope.role}
        userId={scope.userId}
        ponds={ponds}
        initialExpenses={expenses.map(e => ({
          id: e.id, category: e.category, amount: e.amount, note: e.note, status: e.status,
          date: e.date.toISOString().slice(0, 10), createdAt: e.createdAt.toISOString(),
          site: e.site?.code ?? null, pondId: e.pondId, pond: e.pond?.code ?? null,
          recordedById: e.recordedById, recordedBy: e.recordedBy?.name ?? 'System',
          decidedBy: e.approvedById ? (decider.get(e.approvedById) ?? null) : null,
          decidedAt: e.approvedAt ? e.approvedAt.toISOString() : null, decisionNote: e.decisionNote,
        }))}
      />
    </div>
  );
}
