import type { Metadata } from 'next';
import { prisma } from '@/lib/prisma';
import { readVerifyCode } from '@/lib/verify-code';
import { isVoided } from '@/lib/finance/sale-void';
import { DEFAULT_SPECIES } from '@/lib/documents/pdf';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Invoice check', robots: { index: false, follow: false } };

const day = (d: Date) => d.toLocaleDateString('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' });
const kg = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });

function Shell({ tone, title, children }: { tone: 'ok' | 'bad'; title: string; children?: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8">
      <div className="mx-auto max-w-md space-y-4">
        <div className={`rounded-2xl border p-5 ${tone === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-900'}`}>
          <p className="text-lg font-bold">{title}</p>
        </div>
        {children}
        <p className="text-center text-xs text-slate-400">Invoice check. Prices and buyer details are never shown here.</p>
      </div>
    </main>
  );
}

/** Public page behind the QR code on invoices. Only traceability facts are shown. */
export default async function VerifyPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const id = readVerifyCode(decodeURIComponent(code));
  const bad = <Shell tone="bad" title="This invoice could not be verified">
    <p className="text-sm text-slate-600 px-1">The code is not valid. If this came from a printed invoice, check the invoice number with the farm.</p>
  </Shell>;
  if (!id) return bad;

  const s = await prisma.sale.findUnique({
    where: { id },
    include: {
      buyer: { select: { farmId: true } }, lines: { select: { weightKg: true } },
      batch: { select: { cohortCode: true, stockingDate: true, pond: { select: { code: true, site: { select: { name: true } } } }, harvests: { select: { id: true, date: true, liveWeightKg: true } } } },
      referralSite: { select: { name: true } },
    },
  });
  if (!s || s.status === 'PENDING_APPROVAL') return bad;
  const farm = await prisma.farm.findUnique({ where: { id: s.buyer.farmId }, select: { name: true, location: true, logoUrl: true } });

  if (s.status === 'REJECTED') {
    return <Shell tone="bad" title={isVoided(s) ? 'This invoice has been voided' : 'This invoice is not valid'}>
      <p className="text-sm text-slate-600 px-1">Invoice {s.invoiceNo} from {farm?.name ?? 'the farm'} was cancelled and must not be accepted. Contact the farm for the correct invoice.</p>
    </Shell>;
  }

  const own = s.saleType === 'OWN_FARM' && !!s.batch;
  const harvest = own && s.harvestId ? s.batch!.harvests.find(h => h.id === s.harvestId) ?? null : null;
  const totalKg = s.lines.reduce((a, l) => a + l.weightKg, 0);
  const rows: [string, string | null][] = own
    ? [['Farm / site', s.batch!.pond.site.name], ['Pond', s.batch!.pond.code], ['Batch code', s.batch!.cohortCode],
       ['Stocked', day(s.batch!.stockingDate)], ['Harvest date', harvest ? day(harvest.date) : null], ['Harvest total', harvest ? `${kg(harvest.liveWeightKg)} kg live weight` : null]]
    : [['Supply route', s.referralSite ? `Supplied through ${s.referralSite.name}` : 'Traded product, not produced on the farm'], ['Farm of origin', null]];

  return (
    <Shell tone="ok" title="Original Invoice">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
        {farm?.logoUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={farm.logoUrl} alt={farm.name} className="h-14 w-auto max-w-[200px] object-contain" />
        )}
        <div>
          <p className="text-xs text-slate-500">Issued by</p>
          <p className="font-semibold text-slate-900">{farm?.name}</p>
          {farm?.location && <p className="text-sm text-slate-500">{farm.location}</p>}
        </div>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div><dt className="text-xs text-slate-500">Invoice</dt><dd className="font-medium text-slate-900">{s.invoiceNo}</dd></div>
          <div><dt className="text-xs text-slate-500">Date</dt><dd className="font-medium text-slate-900">{day(s.date)}</dd></div>
          <div><dt className="text-xs text-slate-500">Species</dt><dd className="font-medium text-slate-900">{DEFAULT_SPECIES}</dd></div>
          <div><dt className="text-xs text-slate-500">Quantity</dt><dd className="font-medium text-slate-900">Live fish, {kg(totalKg)} kg</dd></div>
        </dl>
      </section>
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-xs font-semibold tracking-wide text-slate-500 mb-3">WHERE THE FISH CAME FROM</h2>
        <dl className="space-y-2 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4"><dt className="text-slate-500">{k}</dt>
              <dd className={v ? 'font-medium text-slate-900 text-right' : 'italic text-slate-400'}>{v ?? 'Not recorded'}</dd></div>
          ))}
        </dl>
      </section>
    </Shell>
  );
}
