import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { daysBetween } from '@/lib/utils/date';

export const dynamic = 'force-dynamic';

export default async function BatchesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const filter = status || 'active';
  
  const whereClause: any = { pond: { site: { id: { in: scope.siteIds } } } };
  if (filter === 'active') whereClause.status = { in: ['ACTIVE', 'HARVESTING'] };
  if (filter === 'closed') whereClause.status = { in: ['CLOSED', 'ARCHIVED'] };

  const batches = await prisma.batch.findMany({
    where: whereClause,
    include: { pond: true },
    orderBy: { createdAt: 'desc' },
  });

  const tabs = [
    { id: 'active', label: 'Active & Harvesting' },
    { id: 'closed', label: 'Closed & Archived' },
    { id: 'all', label: 'All Batches' },
  ];

  return (
    <div className="space-y-6 animate-fade-in max-w-5xl mx-auto">
      <div className="page-header">
        <div>
          <h1 className="page-title">Batches</h1>
          <p className="page-subtitle">Grow-out cycles across your ponds</p>
        </div>
        {scope.role !== 'FARM_HAND' && <Link href="/batches/new" className="btn">+ New batch</Link>}
      </div>

      <div className="flex gap-2 border-b border-slate-200 pb-2 mb-4 overflow-x-auto">
        {tabs.map(t => (
          <Link 
            key={t.id} 
            href={`/batches?status=${t.id}`}
            className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${filter === t.id ? 'bg-teal-50 text-teal-700' : 'text-slate-600 hover:bg-slate-50'}`}
          >
            {t.label}
          </Link>
        ))}
      </div>

      {batches.length === 0 ? (
        <div className="card p-12 text-center flex flex-col items-center justify-center">
          <h3 className="text-lg font-semibold text-slate-900">No batches found</h3>
          <p className="text-sm text-slate-500 mt-1">There are no {filter} batches to display.</p>
        </div>
      ) : (
        <div className="grid gap-3">
          {batches.map(b => {
            const day = daysBetween(b.stockingDate, new Date()) + 1;
            const isActive = b.status === 'ACTIVE' || b.status === 'HARVESTING';
            return (
              <Link key={b.id} href={`/batches/${b.id}`} className="card p-5 flex items-center justify-between gap-4 group">
                <div className="flex items-center gap-4 min-w-0">
                  <div className={`w-12 h-12 rounded-xl flex items-center justify-center text-lg font-bold flex-shrink-0 ${isActive ? 'bg-teal-50 text-teal-700' : 'bg-slate-100 text-slate-500'}`}>{b.pond.code}</div>
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate flex items-center gap-2">

                      {b.fingerlingsStocked} fish · {b.feedBrand} {b.proteinPct}%
                      {/* FALLBACK ADDED HERE */}
                      <span className="badge-info text-[10px] px-1.5 py-0">
                        {b.cohortCode || `ID: ${b.id.slice(0, 6).toUpperCase()}`}
                      </span>                    

</div>
                    <div className="text-xs text-slate-500 mt-0.5">Stocked {new Date(b.stockingDate).toISOString().split('T')[0]}{isActive && ` · Day ${day}`}</div>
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
