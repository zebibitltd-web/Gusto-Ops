import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { BackButton } from '@/app/components/ui/BackButton';

export default async function BuyerDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const buyer = await prisma.buyer.findUnique({
    where: { id, farmId: scope.farmId },
    include: { sales: { orderBy: { date: 'desc' } } },
  });
  if (!buyer) notFound();

  const totalSpent = buyer.sales.reduce((a, s) => a + s.totalAmount, 0);
  const outstanding = buyer.sales.reduce((a, s) => a + (s.totalAmount - s.paidAmount), 0);
  const creditUsedPct = buyer.creditLimit > 0 ? (outstanding / buyer.creditLimit) * 100 : 0;

  return (
    <div className="space-y-6 max-w-4xl mx-auto animate-fade-in">
      <BackButton href={"/buyers"} label="Buyers" />
      <div className="page-header">
        <div>
          <h1 className="page-title">{buyer.name}</h1>
          <p className="page-subtitle">{buyer.type} · {buyer.phone || 'No phone'}</p>
        </div>
        <Link href="/buyers" className="btn-secondary">Back to Buyers</Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="stat-card"><div className="stat-label">Total Purchases</div><div className="stat-value">₦{totalSpent.toLocaleString()}</div></div>
        <div className="stat-card"><div className="stat-label">Outstanding</div><div className="stat-value text-rose-700">₦{outstanding.toLocaleString()}</div></div>
        <div className="stat-card">
          <div className="stat-label">Credit Used</div>
          <div className="stat-value">{creditUsedPct.toFixed(0)}%</div>
          <div className="stat-sub">{buyer.creditLimit > 0 ? `Limit: ₦${buyer.creditLimit.toLocaleString()}` : 'No limit set. Credit sales are not capped.'}</div>
        </div>
      </div>

      <section className="card p-5">
        <h2 className="font-semibold text-slate-900 mb-3">Purchase History</h2>
        <div className="overflow-x-auto w-full"><table className="data-table">
          <thead><tr><th>Invoice</th><th>Date</th><th className="text-right">Amount</th><th className="text-right">Paid</th><th>Status</th></tr></thead>
          <tbody>
            {buyer.sales.map(s => (
              <tr key={s.id}>
                <td><Link href={`/sales/${s.id}`} className="text-teal-700 hover:underline">{s.invoiceNo}</Link></td>
                <td>{new Date(s.date).toLocaleDateString('en-GB')}</td>
                <td className="text-right">₦{s.totalAmount.toLocaleString()}</td>
                <td className="text-right">₦{s.paidAmount.toLocaleString()}</td>
                <td><span className={`badge ${s.status === 'PAID' ? 'badge-success' : 'badge-warning'}`}>{s.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </section>
    </div>
  );
}
