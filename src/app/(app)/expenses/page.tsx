import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { ExpensesClient } from './ExpensesClient';

export const dynamic = 'force-dynamic';

export default async function ExpensesPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const [expenses, ponds] = await Promise.all([
    prisma.expense.findMany({
      where: { farmId: scope.farmId },
      include: { site: { select: { code: true } }, pond: { select: { code: true } }, recordedBy: { select: { name: true } } },
      orderBy: { date: 'desc' },
      take: 100,
    }),
    prisma.pond.findMany({ where: { site: { farmId: scope.farmId } }, select: { id: true, code: true } })
  ]);

  return (
    <div className="space-y-6 max-w-4xl mx-auto animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Operational Expenses</h1>
          <p className="page-subtitle">Track diesel, salaries, repairs, and other farm costs</p>
        </div>
      </div>
      <ExpensesClient initialExpenses={expenses} ponds={ponds} role={scope.role} />
    </div>
  );
}
