import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import Link from 'next/link';
import { redirect } from 'next/navigation';

export default async function SalesPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const sales = await prisma.sale.findMany({
    where: { batch: { pond: { site: { id: { in: scope.siteIds } } } } },
    include: { buyer: true, batch: { include: { pond: true } } },
    orderBy: { date: 'desc' },
    take: 100,
  });

  const totalRevenue = sales.reduce((a, s) => a + s.totalAmount, 0);
  const totalCollected = sales.reduce((a, s) => a + s.paidAmount, 0);
  const outstanding = totalRevenue - totalCollected;

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Sales</h1>
          <p className="page-subtitle">{sales.length} invoice{sales.length !== 1 ? 's' : ''} · ₦{totalRevenue.toLocaleString()} total</p>
        </div>
        <Link href="/sales/new" className="btn">+ New sale</Link>
      </div>

      {sales.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="stat-card"><div className="stat-label">Total revenue</div><div className="stat-value">₦{totalRevenue.toLocaleString()}</div></div>
          <div className="stat-card"><div className="stat-label">Collected</div><div className="stat-value text-emerald-700">₦{totalCollected.toLocaleString()}</div></div>
          <div className="stat-card"><div className="stat-label">Outstanding</div><div className="stat-value text-rose-700">₦{outstanding.toLocaleString()}</div></div>
        </div>
      )}

      {sales.length === 0 ? (
        <div className="card p-12 text-center">
          <div className="empty-state">
            <div className="empty-state-icon mx-auto"><svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" /></svg></div>
            <div className="empty-state-title">No sales recorded</div>
            <div className="empty-state-desc mx-auto">Record your first sale from a harvested batch.</div>
            <Link href="/sales/new" className="btn mt-4">New sale</Link>
          </div>
        </div>
      ) : (
        <div className="card overflow-hidden p-0">
          <table className="data-table">
            <thead><tr><th>Invoice</th><th>Date</th><th>Buyer</th><th>Pond</th><th className="text-right">Total</th><th className="text-right">Paid</th><th>Status</th></tr></thead>
            <tbody>
              {sales.map(s => (
                <tr key={s.id}>
                  <td><Link href={`/sales/${s.id}`} className="font-medium text-teal-700 hover:underline">{s.invoiceNo}</Link></td>
                  <td>{new Date(s.date).toLocaleDateString('en-GB')}</td>
                  <td>{s.buyer.name}</td>
                  <td>{s.batch.pond.code}</td>
                  <td className="text-right font-medium">₦{s.totalAmount.toLocaleString()}</td>
                  <td className="text-right">₦{s.paidAmount.toLocaleString()}</td>
                  <td><span className={`badge ${s.status === 'PAID' ? 'badge-success' : s.status === 'OVERDUE' ? 'badge-danger' : s.status === 'PARTIAL' ? 'badge-warning' : 'badge-neutral'}`}>{s.status.toLowerCase()}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
