import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { notFound, redirect } from 'next/navigation';
import { PaymentForm } from '@/app/components/forms/PaymentForm';
import { getActiveNotices } from '@/lib/notices';
import { SaleApprovalActions } from './SaleApprovalActions';
import { InvoiceButton } from './InvoiceButton';
import { LinkHarvestForm } from './LinkHarvestForm';
import { BackButton } from '@/app/components/ui/BackButton';
import { TraceabilityTimeline } from '@/app/components/TraceabilityTimeline';

export default async function SaleDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const s = await prisma.sale.findUnique({
    where: { id },
    include: { 
      buyer: true, 
      lines: true, 
      payments: true, 
      batch: { 
        include: { 
          pond: { include: { site: true } }, 
          onboarding: true, 
          harvests: { orderBy: { date: 'asc' } }, 
          logs: { select: { feedActualKg: true } } 
        } 
      }, 
      referralSite: true 
    },
  });
  
  const saleSiteId = s?.batch ? s.batch.pond.siteId : s?.referralSiteId;
  if (!s || !saleSiteId || !scope.siteIds.includes(saleSiteId)) notFound();

  const farm = await prisma.farm.findUnique({ where: { id: scope.farmId } });
  const outstanding = s.totalAmount - s.paidAmount;
  const footers = await getActiveNotices({ farmId: scope.farmId, type: 'INVOICE_FOOTER', roles: ['BUYER', 'OWNER', 'MANAGER'] as any }).catch(() => []);

  return (
    <div className="space-y-6 max-w-2xl animate-fade-in">
      <BackButton href={"/sales"} label="Sales" />

      <div className="page-header">
        <div>
          <h1 className="page-title">{s.invoiceNo}</h1>
          <p className="page-subtitle">{s.buyer.name} · {new Date(s.date).toISOString().split('T')[0]}</p>
        </div>
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
          <span className={`badge ${
            s.status === 'PAID' ? 'badge-success' : 
            s.status === 'OVERDUE' || s.status === 'REJECTED' ? 'badge-danger' : 
            s.status === 'PENDING_APPROVAL' ? 'badge-info' : 'badge-warning'
          }`}>{s.status.toLowerCase().replace('_', ' ')}</span>
          {farm && <InvoiceButton sale={s} farm={farm} />}
        </div>
      </div>

      {s.status === 'PENDING_APPROVAL' && scope.role !== 'FARM_HAND' && <SaleApprovalActions saleId={s.id} />}

      {s.saleType === 'OWN_FARM' && !s.harvestId && s.status !== 'REJECTED' && scope.role !== 'FARM_HAND' && (
        <LinkHarvestForm saleId={s.id} totalKg={s.lines.reduce((a, l) => a + l.weightKg, 0)} />
      )}

      {s.status === 'REJECTED' && (
        <div className="rounded-lg bg-rose-50 border border-rose-200 p-4 text-sm text-rose-800">
          <strong>Rejected by Manager:</strong> {s.rejectionReason}
        </div>
      )}

      <section className="card p-6">
        <h2 className="font-semibold text-slate-900 mb-3">Invoice summary</h2>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <dt className="text-slate-500 text-xs">Sale Type</dt>
            <dd className="text-slate-900 capitalize">{s.saleType.replace('_', ' ').toLowerCase()}</dd>
          </div>
          <div>
            <dt className="text-slate-500 text-xs">Source</dt>
            <dd className="text-slate-900">
              {s.batch ? `Pond ${s.batch.pond.code}` : (s.referralSite ? `Referral: ${s.referralSite.name}` : 'Trading')}
            </dd>
          </div>
          <div><dt className="text-slate-500 text-xs">Total</dt><dd className="text-slate-900 font-semibold">₦{s.totalAmount.toLocaleString('en-US')}</dd></div>
          <div><dt className="text-slate-500 text-xs">Paid</dt><dd className="text-slate-900">₦{s.paidAmount.toLocaleString('en-US')}</dd></div>
          <div><dt className="text-slate-500 text-xs">Outstanding</dt><dd className={outstanding > 0.01 ? 'text-rose-700 font-semibold' : 'text-emerald-700 font-semibold'}>₦{outstanding.toLocaleString('en-US')}</dd></div>
          {s.brokerageFee > 0 && (
            <div><dt className="text-purple-600 text-xs">Brokerage Fee</dt><dd className="text-purple-700 font-semibold">₦{s.brokerageFee.toLocaleString('en-US')}</dd></div>
          )}
        </dl>
      </section>

      {s.batch ? (
        <TraceabilityTimeline batch={s.batch} />
      ) : (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-sm shadow-sm">
          <strong>Notice:</strong> This is an external (Brokered/Aggregated) sale. Full farm-to-fork traceability is not available for this transaction.
        </div>
      )}

      <section className="card p-6">
        <h2 className="font-semibold text-slate-900 mb-3">Line items</h2>
        <div className="overflow-x-auto w-full"><table className="data-table">
          <thead><tr><th>Grade</th><th className="text-right">Weight</th><th className="text-right">₦/kg</th><th className="text-right">Total</th></tr></thead>
          <tbody>
            {s.lines.map(l => (
              <tr key={l.id}><td>{l.gradeCode}</td><td className="text-right">{l.weightKg} kg</td><td className="text-right">₦{l.unitPrice.toLocaleString('en-US')}</td><td className="text-right font-medium">₦{l.lineTotal.toLocaleString('en-US')}</td></tr>
            ))}
          </tbody>
        </table></div>
      </section>

      <section className="card p-6">
        <h2 className="font-semibold text-slate-900 mb-3">Payments</h2>
        {s.payments.length === 0 ? <p className="text-sm text-slate-500">None yet.</p> : (
          <div className="overflow-x-auto w-full"><table className="data-table">
            <thead><tr><th>Date</th><th>Method</th><th>Reference</th><th className="text-right">Amount</th></tr></thead>
            <tbody>
              {s.payments.map(p => (
                <tr key={p.id}><td>{new Date(p.date).toISOString().split('T')[0]}</td><td>{p.method}</td><td>{p.reference ?? '—'}</td><td className="text-right font-medium">₦{p.amount.toLocaleString('en-US')}</td></tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>

      {s.status !== 'PENDING_APPROVAL' && s.status !== 'REJECTED' && outstanding > 0.01 && (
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
