import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { daysBetween } from '@/lib/utils/date';
import { InputReceiptForm } from '@/app/components/forms/InputReceiptForm';

export const dynamic = 'force-dynamic';

export default async function InputsPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role === 'FARM_HAND') redirect('/dashboard');

  const [vendors, batches, feedProducts, receipts] = await Promise.all([
    prisma.vendor.findMany({ where: { farmId: scope.farmId, active: true }, orderBy: { name: 'asc' } }),
    prisma.batch.findMany({
      where: { pond: { siteId: { in: scope.siteIds } }, status: { in: ['ACTIVE', 'HARVESTING'] } },
      include: { pond: true },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.feedProduct.findMany({ where: { farmId: scope.farmId }, orderBy: { name: 'asc' } }),
    prisma.inputReceipt.findMany({
      where: { siteId: { in: scope.siteIds } },
      include: { vendor: true, batch: { include: { pond: true } }, feedProduct: true },
      orderBy: { deliveryDate: 'desc' },
      take: 50,
    }),
  ]);

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Inputs</h1>
          <p className="page-subtitle">Vendor receipts for fingerlings, feed, medication, and supplies</p>
        </div>
      </div>

      <section className="card p-6">
        <h2 className="font-semibold text-slate-900 mb-4">Record input</h2>
        <InputReceiptForm
          siteId={scope.siteId || scope.siteIds[0] || ''}
          vendors={vendors.map(v => ({ id: v.id, name: v.name, type: v.type }))}
          batches={batches.map(b => ({ id: b.id, label: `${b.pond.code} · Day ${daysBetween(b.stockingDate, new Date()) + 1}` }))}
          feedProducts={feedProducts.map(f => ({
            id: f.id, brand: f.brand, name: f.name, proteinPct: f.proteinPct, pelletSizeMm: f.pelletSizeMm,
            pelletSizeMm: f.pelletSizeMm, kgPerBag: f.kgPerBag,
            costPerKg: f.costPerKg, stockKg: f.stockKg,
          }))}
        />
      </section>

      <section className="card p-6">
        <h2 className="font-semibold text-slate-900 mb-4">Recent receipts</h2>
        {receipts.length === 0 ? (
          <p className="text-sm text-slate-500">No inputs recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th><th>Vendor</th><th>Item</th>
                  <th className="text-right">Qty</th><th className="text-right">Total</th>
                  <th>Batch</th><th>Status</th><th>Source</th>
                </tr>
              </thead>
              <tbody>
                {receipts.map(r => (
                  <tr key={r.id}>
                    <td>{new Date(r.deliveryDate).toLocaleDateString('en-GB')}</td>
                    <td>{r.vendor.name}</td>
                    <td>
                      <div>{r.itemType} — {r.itemName}</div>
                      {r.feedProduct && (
                        <div className="text-xs text-slate-500">
                          {r.feedProduct.proteinPct}% protein
                          {r.feedProduct.pelletSizeMm ? ` · ${r.feedProduct.pelletSizeMm}mm` : ''}
                        </div>
                      )}
                    </td>
                    <td className="text-right">{r.quantity} {r.unit}</td>
                    <td className="text-right">₦{r.totalAmount.toLocaleString()}</td>
                    <td>{r.batch ? r.batch.pond.code : '—'}</td>
                    <td>
                      <span className={`badge ${r.paymentStatus === 'PAID' ? 'badge-success' : r.paymentStatus === 'PARTIAL' ? 'badge-warning' : 'badge-neutral'}`}>
                        {r.paymentStatus.toLowerCase()}
                      </span>
                    </td>
                    <td>{r.isBackfill ? <span className="badge-info">backfill</span> : 'live'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
