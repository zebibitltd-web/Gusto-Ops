import { EmptyState } from '@/app/components/EmptyState';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import Link from 'next/link';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default async function SalesPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const sales = await prisma.sale.findMany({
    where: { 
      OR: [
        { batch: { pond: { site: { id: { in: scope.siteIds } } } } },
        { referralSiteId: { in: scope.siteIds } }
      ]
    },
    include: { buyer: true, batch: { include: { pond: true } }, referralSite: true },
    orderBy: { date: 'desc' },
    take: 100,
  });

  const approvedSales = sales.filter(s => s.status !== 'PENDING_APPROVAL' && s.status !== 'REJECTED');
  const totalRevenue = approvedSales.reduce((a, s) => a + s.totalAmount, 0);
  const totalCollected = approvedSales.reduce((a, s) => a + s.paidAmount, 0);
  const outstanding = totalRevenue - totalCollected;

  return (
    <div className="space-y-6 animate-fade-in max-w-5xl mx-auto">
      <div className="page-header">
        <div>
          <h1 className="page-title">Sales</h1>
          <p className="page-subtitle">{sales.length} invoice{sales.length !== 1 ? 's' : ''}</p>
        </div>
        <Link href="/sales/new" className="btn">+ New sale</Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="stat-card"><div className="stat-label">Total Revenue</div><div className="stat-value">₦{totalRevenue.toLocaleString('en-US')}</div></div>
        <div className="stat-card"><div className="stat-label">Collected</div><div className="stat-value text-emerald-700">₦{totalCollected.toLocaleString('en-US')}</div></div>
        <div className="stat-card"><div className="stat-label">Outstanding</div><div className="stat-value text-rose-700">₦{outstanding.toLocaleString('en-US')}</div></div>
      </div>

      <div className="md:hidden space-y-3">
        {sales.map(s => {
          const siteLabel = s.batch ? s.batch.pond.code : (s.referralSite ? `Referral: ${s.referralSite.name}` : 'Trading');
          return (
            <Link key={s.id} href={`/sales/${s.id}`} className="card p-4 block">
              <div className="flex justify-between items-start mb-2">
                <div>
                  <div className="font-semibold text-slate-900">{s.invoiceNo}</div>
                  <div className="text-xs text-slate-500">{s.buyer.name} · {siteLabel}</div>
                </div>
                <span className={`badge ${s.status === 'PAID' ? 'badge-success' : s.status === 'OVERDUE' || s.status === 'REJECTED' ? 'badge-danger' : s.status === 'PENDING_APPROVAL' ? 'badge-info' : 'badge-warning'}`}>
                  {s.status.replace('_', ' ')}
                </span>
              </div>
              <div className="flex justify-between items-end mt-4 pt-3 border-t border-slate-100">
                <div className="text-xs text-slate-500">{new Date(s.date).toISOString().split('T')[0]}</div>
                <div className="text-right">
                  <div className="font-bold text-slate-900">₦{s.totalAmount.toLocaleString('en-US')}</div>
                  <div className="text-xs text-rose-600">Out: ₦{(s.totalAmount - s.paidAmount).toLocaleString('en-US')}</div>
                </div>
              </div>
            </Link>
          );
        })}
        {sales.length === 0 && <EmptyState title="No sales recorded" message="Create a sale to start tracking revenue." icon="💰" />}
      </div>

      <div className="hidden md:block card overflow-hidden p-0">
        <div className="overflow-x-auto w-full"><table className="data-table">
          <thead><tr><th>Invoice</th><th>Date</th><th>Buyer</th><th>Source</th><th className="text-right">Total</th><th className="text-right">Paid</th><th>Status</th></tr></thead>
          <tbody>
            {sales.map(s => {
              const siteLabel = s.batch ? s.batch.pond.code : (s.referralSite ? `Referral: ${s.referralSite.name}` : 'Trading');
              return (
                <tr key={s.id}>
                  <td><Link href={`/sales/${s.id}`} className="font-medium text-teal-700 hover:underline">{s.invoiceNo}</Link></td>
                  <td>{new Date(s.date).toISOString().split('T')[0]}</td>
                  <td>{s.buyer.name}</td>
                  <td>{siteLabel}</td>
                  <td className="text-right font-medium">₦{s.totalAmount.toLocaleString('en-US')}</td>
                  <td className="text-right">₦{s.paidAmount.toLocaleString('en-US')}</td>
                  <td>
                    <span className={`badge ${s.status === 'PAID' ? 'badge-success' : s.status === 'OVERDUE' || s.status === 'REJECTED' ? 'badge-danger' : s.status === 'PENDING_APPROVAL' ? 'badge-info' : 'badge-warning'}`}>{s.status.replace('_', ' ')}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      </div>
    </div>
  );
}

