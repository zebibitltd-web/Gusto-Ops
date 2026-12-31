import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { BackButton } from '@/app/components/ui/BackButton';
import { watDateKey } from '@/lib/utils/date';
import { buildLedger, agingBuckets } from '@/lib/finance/statement';
import { StatementButton } from './StatementButton';
import { BuyerPaymentForm } from './BuyerPaymentForm';
import { isVoided } from '@/lib/finance/sale-void';

export default async function BuyerDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const buyer = await prisma.buyer.findUnique({
    where: { id, farmId: scope.farmId },
    include: { sales: { orderBy: { date: 'desc' }, include: { batch: { select: { pond: { select: { siteId: true } } } }, payments: { where: { reversedAt: null }, orderBy: { date: 'asc' } } } } },
  });
  if (!buyer) notFound();

  // Only approved invoices count: sales waiting for approval, rejected or voided ones are not money owed.
  // Only invoices at the user's own sites (same rule as the invoice page, which opens nothing else).
  const mine = buyer.sales.filter(s => { const site = s.batch?.pond.siteId ?? s.referralSiteId; return !!site && scope.siteIds.includes(site); });
  const live = mine.filter(s => s.status !== 'PENDING_APPROVAL' && s.status !== 'REJECTED');
  const totalSpent = live.reduce((a, s) => a + s.totalAmount, 0);
  const outstanding = live.reduce((a, s) => a + (s.totalAmount - s.paidAmount), 0);
  const isManager = scope.role !== 'FARM_HAND';
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const open = live.filter(s => s.totalAmount - s.paidAmount > 0.004).map(s => ({ id: s.id, invoiceNo: s.invoiceNo, balance: Math.round((s.totalAmount - s.paidAmount) * 100) / 100, dueDate: iso(s.dueDate), date: iso(s.date) }));
  const farm = isManager ? await prisma.farm.findUnique({ where: { id: scope.farmId }, select: { name: true, location: true, logoUrl: true } }) : null;
  const today = watDateKey();
  const stSales = live.map(s => ({ invoiceNo: s.invoiceNo, date: iso(s.date), dueDate: iso(s.dueDate), totalAmount: s.totalAmount, paidAmount: s.paidAmount }));
  const stPays = live.flatMap(s => s.payments.map(p => ({ date: iso(p.date), amount: p.amount, method: p.method, reference: p.reference, invoiceNo: s.invoiceNo })));
  const stFrom = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  const ledger = buildLedger(stSales, stPays, stFrom);
  const statement = farm ? { farm, buyer: { name: buyer.name, phone: buyer.phone }, asOf: today, from: stFrom, opening: ledger.opening, rows: ledger.rows, closing: ledger.closing, aging: agingBuckets(stSales, today) } : null;
  const creditUsedPct = buyer.creditLimit > 0 ? (outstanding / buyer.creditLimit) * 100 : 0;

  return (
    <div className="space-y-6 max-w-4xl mx-auto animate-fade-in">
      <BackButton href={"/buyers"} label="Buyers" />
      <div className="page-header">
        <div>
          <h1 className="page-title">{buyer.name}</h1>
          <p className="page-subtitle">{buyer.type} · {buyer.phone || 'No phone'}</p>
        </div>
        {statement ? <StatementButton data={statement} logoUrl={farm!.logoUrl} /> : <Link href="/buyers" className="btn-secondary">Back to Buyers</Link>}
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

      {isManager && <BuyerPaymentForm buyerId={buyer.id} open={open} />}

      <section className="card p-5">
        <h2 className="font-semibold text-slate-900 mb-3">Purchase History</h2>
        <div className="overflow-x-auto w-full"><table className="data-table">
          <thead><tr><th>Invoice</th><th>Date</th><th className="text-right">Amount</th><th className="text-right">Paid</th><th>Status</th></tr></thead>
          <tbody>
            {mine.map(s => (
              <tr key={s.id}>
                <td><Link href={`/sales/${s.id}`} className="text-teal-700 hover:underline">{s.invoiceNo}</Link></td>
                <td>{new Date(s.date).toLocaleDateString('en-GB')}</td>
                <td className="text-right">₦{s.totalAmount.toLocaleString()}</td>
                <td className="text-right">₦{s.paidAmount.toLocaleString()}</td>
                <td><span className={`badge ${s.status === 'PAID' ? 'badge-success' : isVoided(s) || s.status === 'REJECTED' ? 'badge-neutral' : 'badge-warning'}`}>{isVoided(s) ? 'VOIDED' : s.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </section>
    </div>
  );
}
