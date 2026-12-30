import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { ExpensesClient } from './ExpensesClient';
import { BackButton } from '@/app/components/ui/BackButton';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 100;

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  const isHand = scope.role === 'FARM_HAND';
  const sp = await searchParams;

  // Farm hands see only what they logged; managers see their sites plus farm-wide items.
  const where = {
    farmId: scope.farmId,
    ...(isHand ? { recordedById: scope.userId } : { OR: [{ siteId: { in: scope.siteIds } }, { siteId: null }] }),
  };
  // Totals come from the database over every expense in scope, not from the rows on this page.
  const [count, approved, pendingCount] = await Promise.all([
    prisma.expense.count({ where }),
    prisma.expense.aggregate({ where: { ...where, status: 'APPROVED' }, _sum: { amount: true } }),
    prisma.expense.count({ where: { ...where, status: 'PENDING' } }),
  ]);
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(sp.page)) || 1));

  const [expenses, ponds] = await Promise.all([
    prisma.expense.findMany({
      where,
      include: { site: { select: { code: true } }, pond: { select: { code: true } }, recordedBy: { select: { name: true } } },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.pond.findMany({ where: { siteId: { in: scope.siteIds } }, select: { id: true, code: true }, orderBy: { code: 'asc' } }),
  ]);

  const deciderIds = [...new Set(expenses.map(e => e.approvedById).filter((x): x is string => !!x))];
  const deciders = deciderIds.length ? await prisma.user.findMany({ where: { id: { in: deciderIds } }, select: { id: true, name: true } }) : [];
  const decider = new Map(deciders.map(u => [u.id, u.name]));

  return (
    <div className="space-y-6 max-w-4xl mx-auto animate-fade-in">
      <BackButton href="/dashboard" label="Dashboard" mobileOnly />
      <div className="page-header">
        <div>
          <h1 className="page-title">Operational Expenses</h1>
          <p className="page-subtitle">Track diesel, salaries, repairs, and other farm costs. Tap any row for details.</p>
        </div>
      </div>
      <ExpensesClient
        role={scope.role}
        userId={scope.userId}
        approvedTotal={approved._sum.amount ?? 0}
        pendingCount={pendingCount}
        ponds={ponds}
        initialExpenses={expenses.map(e => ({
          id: e.id, category: e.category, amount: e.amount, note: e.note, status: e.status,
          date: e.date.toISOString().slice(0, 10), createdAt: e.createdAt.toISOString(),
          site: e.site?.code ?? null, pondId: e.pondId, pond: e.pond?.code ?? null,
          recordedById: e.recordedById, recordedBy: e.recordedBy?.name ?? 'System',
          decidedBy: e.approvedById ? (decider.get(e.approvedById) ?? null) : null,
          decidedAt: e.approvedAt ? e.approvedAt.toISOString() : null, decisionNote: e.decisionNote,
          receiptUrl: e.receiptUrl,
        }))}
      />
      {pages > 1 && (
        <nav className="flex items-center justify-between" aria-label="Pages">
          {page > 1 ? <Link href={`/expenses?page=${page - 1}`} className="btn-secondary">← Newer</Link> : <span />}
          <span className="text-xs text-slate-500">Page {page} of {pages}</span>
          {page < pages ? <Link href={`/expenses?page=${page + 1}`} className="btn-secondary">Older →</Link> : <span />}
        </nav>
      )}
    </div>
  );
}
