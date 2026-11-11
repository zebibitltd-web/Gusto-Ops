import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { daysBetween } from '@/lib/utils/date';

export default async function BatchesPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const batches = await prisma.batch.findMany({
    where: { pond: { site: { id: { in: scope.siteIds } } } },
    include: { pond: true },
    orderBy: { createdAt: 'desc' },
  });

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Batches</h1>
          <p className="page-subtitle">All grow-out cycles across your ponds</p>
        </div>
        <Link href="/batches/new" className="btn">+ New batch</Link>
      </div>

      {batches.length === 0 ? (
        <div className="card p-12 text-center">
          <div className="empty-state-icon mx-auto">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" /></svg>
          </div>
          <div className="empty-state-title">No batches yet</div>
          <div className="empty-state-desc mx-auto">Create your first batch to start tracking a grow-out cycle.</div>
          <Link href="/batches/new" className="btn mt-4">Create batch</Link>
        </div>
      ) : (
        <div className="grid gap-3">
          {batches.map(b => {
            const day = daysBetween(b.stockingDate, new Date()) + 1;
            const isActive = b.status === 'ACTIVE' || b.status === 'HARVESTING';
            return (
              <Link key={b.id} href={`/batches/${b.id}`} className="card p-5 flex items-center justify-between gap-4 group hover:shadow-md hover:-translate-y-0.5 transition-all">
                <div className="flex items-center gap-4 min-w-0">
                  <div className={`w-12 h-12 rounded-xl flex items-center justify-center text-lg font-bold flex-shrink-0 ${isActive ? 'bg-teal-50 text-teal-700' : 'bg-slate-100 text-slate-500'}`}>{b.pond.code}</div>
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">{b.fingerlingsStocked} fish · {b.feedBrand} {b.proteinPct}%</div>
                    <div className="text-xs text-slate-500 mt-0.5">Stocked {new Date(b.stockingDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}{isActive && ` · Day ${day}`}</div>
                  </div>
                </div>
                <div className="flex items-center gap-3 flex-shrink-0">
                  <span className={`badge ${b.status === 'ACTIVE' ? 'badge-success' : b.status === 'HARVESTING' ? 'badge-warning' : 'badge-neutral'}`}>{b.status.toLowerCase()}</span>
                  <svg className="w-4 h-4 text-slate-400 group-hover:text-slate-600 group-hover:translate-x-0.5 transition-all" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
