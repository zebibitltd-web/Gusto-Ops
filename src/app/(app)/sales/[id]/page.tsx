import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { notFound, redirect } from 'next/navigation';
import { PaymentForm } from '@/app/components/forms/PaymentForm';
import { getActiveNotices } from '@/lib/notices';

export default async function SaleDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const s = await prisma.sale.findUnique({
    where: { id },
    include: { buyer: true, lines: true, payments: true, batch: { include: { pond: true } } },
  });
  if (!s || !scope.siteIds.includes(s.batch.pond.siteId)) notFound();

  const outstanding = s.totalAmount - s.paidAmount;
  const footers = await getActiveNotices({
    farmId: scope.farmId, type: 'INVOICE_FOOTER',
    roles: ['BUYER', 'OWNER', 'MANAGER'] as any,
  }).catch(() => []);

  return (
    <div className="space-y-6 max-w-2xl animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">{s.invoiceNo}</h1>
          <p className="page-subtitle">{s.buyer.name} · {new Date(s.date).toLocaleDateString('en-GB')}</p>
        </div>
        <span className={`badge ${s.status === 'PAID' ? 'badge-success' : s.status === 'OVERDUE' ? 'badge-danger' : s.status === 'PARTIAL' ? 'badge-warning' : 'badge-neutral'}`}>{s.status.toLowerCase()}</span>
      </div>

      <section className="card p-6">
        <h2 className="font-semibold text-slate-900 mb-3">Invoice summary</h2>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div><dt className="text-slate-500 text-xs">Pond</dt><dd className="text-slate-900">{s.batch.pond.code}</dd></div>
          <div><dt className="text-slate-500 text-xs">Total</dt><dd className="text-slate-900 font-semibold">₦{s.totalAmount.toLocaleString()}</dd></div>
          <div><dt className="text-slate-500 text-xs">Paid</dt><dd className="text-slate-900">₦{s.paidAmount.toLocaleString()}</dd></div>
          <div><dt className="text-slate-500 text-xs">Outstanding</dt><dd className={outstanding > 0.01 ? 'text-rose-700 font-semibold' : 'text-emerald-700 font-semibold'}>₦{outstanding.toLocaleString()}</dd></div>
          <div><dt className="text-slate-500 text-xs">Due</dt><dd className="text-slate-900">{new Date(s.dueDate).toLocaleDateString('en-GB')}</dd></div>
        </dl>
      </section>

      <section className="card p-6">
        <h2 className="font-semibold text-slate-900 mb-3">Line items</h2>
        <table className="data-table">
          <thead><tr><th>Grade</th><th className="text-right">Weight</th><th className="text-right">₦/kg</th><th className="text-right">Total</th></tr></thead>
          <tbody>
            {s.lines.map(l => (
              <tr key={l.id}><td>{l.gradeCode}</td><td className="text-right">{l.weightKg} kg</td><td className="text-right">₦{l.unitPrice.toLocaleString()}</td><td className="text-right font-medium">₦{l.lineTotal.toLocaleString()}</td></tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card p-6">
        <h2 className="font-semibold text-slate-900 mb-3">Payments</h2>
        {s.payments.length === 0 ? <p className="text-sm text-slate-500">None yet.</p> : (
          <table className="data-table">
            <thead><tr><th>Date</th><th>Method</th><th>Reference</th><th className="text-right">Amount</th></tr></thead>
            <tbody>
              {s.payments.map(p => (
                <tr key={p.id}><td>{new Date(p.date).toLocaleDateString('en-GB')}</td><td>{p.method}</td><td>{p.reference ?? '—'}</td><td className="text-right font-medium">₦{p.amount.toLocaleString()}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {outstanding > 0.01 && (
        <section><h2 className="font-semibold text-slate-900 mb-3">Record payment</h2><PaymentForm saleId={s.id} outstanding={outstanding} /></section>
      )}

      {footers.length > 0 && (
        <section className="card p-5 text-xs text-slate-600">
          {footers.map(f => <p key={f.id} className="whitespace-pre-wrap">{f.body}</p>)}
        </section>
      )}
    </div>
  );
}
