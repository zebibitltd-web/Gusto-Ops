import { makeVerifyCode } from '@/lib/verify-code';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { notFound, redirect } from 'next/navigation';
import { PaymentForm } from '@/app/components/forms/PaymentForm';
import { getActiveNotices } from '@/lib/notices';
import { SaleApprovalActions } from './SaleApprovalActions';
import { InvoiceActions, PaymentsTable } from './SaleDocuments';
import { DEFAULT_SPECIES, type DocData, type DocTrace } from '@/lib/documents/pdf';
import { LinkHarvestForm } from './LinkHarvestForm';
import { CorrectFishCount } from './CorrectFishCount';
import { VoidSaleButton } from './VoidSaleButton';
import { CorrectHarvestWeight } from '@/app/components/CorrectHarvestWeight';
import { isVoided } from '@/lib/finance/sale-void';
import { BackButton } from '@/app/components/ui/BackButton';
import { TraceabilityTimeline } from '@/app/components/TraceabilityTimeline';
import { describeLine } from '@/lib/finance/juvenile-sale';

export default async function SaleDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const s = await prisma.sale.findUnique({
    where: { id },
    include: { 
      buyer: true, 
      lines: true, 
      payments: { orderBy: [{ date: 'asc' }, { createdAt: 'asc' }] }, 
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

  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const harvest = s.harvestId ? s.batch?.harvests.find(h => h.id === s.harvestId) ?? null : null;
  const trace: DocTrace = s.saleType === 'OWN_FARM' && s.batch
    ? {
        kind: 'OWN_FARM', site: s.batch.pond.site.name, pond: s.batch.pond.code, batchCode: s.batch.cohortCode,
        stocked: iso(s.batch.stockingDate), harvestDate: harvest ? iso(harvest.date) : null, harvestKg: harvest ? harvest.liveWeightKg : null,
        species: DEFAULT_SPECIES, form: 'Live fish',
      }
    : { kind: 'EXTERNAL', site: null, pond: null, batchCode: null, stocked: null, harvestDate: null, harvestKg: null, species: DEFAULT_SPECIES, form: 'Live fish' };
  const traceGaps = s.saleType === 'OWN_FARM' ? [!s.batch?.cohortCode && 'batch code', !harvest && 'harvest record'].filter(Boolean) as string[] : [];
  // Buyer-facing document data. Internal figures (brokerage fee) are deliberately not included.
  const doc: DocData | null = farm ? {
    farm: { name: farm.name, location: farm.location, logoUrl: farm.logoUrl },
    sale: {
      invoiceNo: s.invoiceNo, date: iso(s.date), dueDate: iso(s.dueDate), paymentTermsDays: s.paymentTermsDays, status: s.status,
      source: `${s.batch ? `Pond ${s.batch.pond.code}` : (s.referralSite ? s.referralSite.name : 'Trading')} (${s.saleType.replace('_', ' ').toLowerCase()})`,
      totalAmount: s.totalAmount, paidAmount: s.paidAmount,
      buyer: { name: s.buyer.name, phone: s.buyer.phone },
      lines: s.lines.map(l => ({ gradeCode: l.gradeCode, weightKg: l.weightKg, unitPrice: l.unitPrice, lineTotal: l.lineTotal, priceBasis: l.priceBasis, fishCount: l.fishCount })),
      trace, verifyCode: makeVerifyCode(s.id) ?? undefined,
    },
    payments: s.payments.filter(p => !p.reversedAt).map(p => ({ id: p.id, date: iso(p.date), amount: p.amount, method: p.method, reference: p.reference })),
    notes: footers.map(f => f.body),
  } : null;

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
          {doc && s.status !== 'REJECTED' && s.status !== 'PENDING_APPROVAL' && <InvoiceActions data={doc} />}
        </div>
      </div>

      {s.status === 'PENDING_APPROVAL' && scope.role !== 'FARM_HAND' && <SaleApprovalActions saleId={s.id} />}

      {s.saleType === 'OWN_FARM' && !s.harvestId && s.status !== 'REJECTED' && scope.role !== 'FARM_HAND' && (
        <LinkHarvestForm saleId={s.id} totalKg={s.lines.reduce((a, l) => a + l.weightKg, 0)} />
      )}

      {harvest && scope.role !== 'FARM_HAND' && (
        <CorrectFishCount harvestId={harvest.id} fishCount={harvest.fishCount} estimated={(harvest.notes ?? '').includes('estimated from the latest average weight')} />
      )}

      {harvest && scope.role !== 'FARM_HAND' && s.status !== 'REJECTED' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm">
          <span className="text-slate-700">Harvest weight: <strong>{harvest.liveWeightKg.toLocaleString('en-US')} kg</strong></span>
          <CorrectHarvestWeight harvestId={harvest.id} liveWeightKg={harvest.liveWeightKg} fishCount={harvest.fishCount} />
        </div>
      )}

      {traceGaps.length > 0 && s.status !== 'REJECTED' && scope.role !== 'FARM_HAND' && (
        <div role="status" className="rounded-lg bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-900">
          <strong>Traceability incomplete:</strong> missing {traceGaps.join(' and ')}. The invoice will print "Not recorded" for these.
        </div>
      )}

      {s.status === 'REJECTED' && (
        <div className="rounded-lg bg-rose-50 border border-rose-200 p-4 text-sm text-rose-800">
          {isVoided(s) ? <><strong>Voided:</strong> {s.rejectionReason!.replace(/^Voided: /, '')}. This invoice no longer counts. Enter a new sale if it needs correcting.</> : <><strong>Rejected by Manager:</strong> {s.rejectionReason}</>}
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
          <thead><tr><th>Grade</th><th className="text-right">Quantity</th><th className="text-right">Price</th><th className="text-right">Total</th></tr></thead>
          <tbody>
            {s.lines.map(l => (
              <tr key={l.id}><td>{l.gradeCode === 'JUVENILE' ? 'Juveniles' : l.gradeCode}</td><td className="text-right">{describeLine(l).qty}{l.priceBasis === 'FISH' && <div className="text-xs text-slate-500">{l.weightKg} kg</div>}</td><td className="text-right">{describeLine(l).price}</td><td className="text-right font-medium">₦{l.lineTotal.toLocaleString('en-US')}</td></tr>
            ))}
          </tbody>
        </table></div>
      </section>

      <section className="card p-6">
        <h2 className="font-semibold text-slate-900 mb-3">Payments</h2>
        {doc ? <PaymentsTable data={doc} canReverse={scope.role !== 'FARM_HAND'} reversed={s.payments.filter(p => p.reversedAt).map(p => ({ id: p.id, date: iso(p.date), amount: p.amount, method: p.method, reference: p.reference, reason: p.reverseReason ?? '', at: iso(p.reversedAt!) }))} /> : <p className="text-sm text-slate-500">No payments yet.</p>}
      </section>

      {s.status !== 'PENDING_APPROVAL' && s.status !== 'REJECTED' && outstanding > 0.01 && (
        <section><h2 className="font-semibold text-slate-900 mb-3">Record payment</h2><PaymentForm saleId={s.id} outstanding={outstanding} /></section>
      )}

      {scope.role !== 'FARM_HAND' && ['UNPAID', 'PARTIAL', 'PAID', 'OVERDUE'].includes(s.status) && (
        <VoidSaleButton saleId={s.id} invoiceNo={s.invoiceNo} hasPayments={s.payments.some(p => !p.reversedAt)} />
      )}

      {footers.length > 0 && (
        <section className="card p-5 text-xs text-slate-600">
          {footers.map(f => <p key={f.id} className="whitespace-pre-wrap">{f.body}</p>)}
        </section>
      )}
    </div>
  );
}
