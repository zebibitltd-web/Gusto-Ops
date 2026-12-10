import { EmptyState } from '@/app/components/EmptyState';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { daysBetween } from '@/lib/utils/date';
import { InputReceiptForm } from '@/app/components/forms/InputReceiptForm';
import Link from 'next/link';

export const dynamic = 'force-dynamic';

export default async function InputsPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role === 'FARM_HAND') redirect('/dashboard');

  const [vendors, batches, feedProducts, receipts] = await Promise.all([
    prisma.vendor.findMany({ where: { farmId: scope.farmId, active: true }, orderBy: { name: 'asc' } }),
    prisma.batch.findMany({ where: { pond: { siteId: { in: scope.siteIds } }, status: { in: ['ACTIVE', 'HARVESTING'] } }, include: { pond: true }, orderBy: { createdAt: 'desc' } }),
    prisma.feedProduct.findMany({ where: { farmId: scope.farmId }, orderBy: { name: 'asc' } }),
    prisma.inputReceipt.findMany({ 
      where: { siteId: { in: scope.siteIds } }, 
      include: { vendor: true, batch: { include: { pond: true } } }, 
      orderBy: { deliveryDate: 'desc' }, 
      take: 50 
    }),
  ]);

  return (
    <div className="space-y-6 max-w-5xl mx-auto animate-fade-in">
      <div className="page-header flex justify-between items-center">
        <div>
          <h1 className="page-title">Inputs</h1>
          <p className="page-subtitle">Vendor receipts for fingerlings, feed, and supplies</p>
        </div>
        <Link href="/dashboard" className="btn-secondary hidden md:block">Back to Dashboard</Link>
      </div>

      <section className="card p-6">
        <h2 className="font-semibold text-slate-900 mb-4">Record input</h2>
        <InputReceiptForm
          siteId={scope.siteId || scope.siteIds[0] || ''}
          vendors={vendors.map(v => ({ id: v.id, name: v.name, type: v.type }))}
          batches={batches.map(b => ({ id: b.id, label: `${b.pond.code} · Day ${daysBetween(b.stockingDate, new Date()) + 1}` }))}
          feedProducts={feedProducts.map(f => ({ id: f.id, name: f.name, brand: f.brand, proteinPct: f.proteinPct, pelletSizeMm: f.pelletSizeMm ?? 0, kgPerBag: f.kgPerBag, costPerKg: f.costPerKg, stockKg: f.stockKg }))}
        />
      </section>

      <section className="space-y-4">
        <h2 className="font-semibold text-slate-900">Recent receipts</h2>
        
        {/* MOBILE CARDS */}
        <div className="md:hidden space-y-3">
          {receipts.map(r => {
            const remaining = r.remainingQty ?? r.quantity;
            return (
              <div key={r.id} className="card p-4">
                <div className="flex justify-between items-start mb-2">
                  <div>
                    <div className="font-semibold text-slate-900">{r.itemName}</div>
                    <div className="text-xs text-slate-500">{r.vendor.name} · {new Date(r.deliveryDate).toISOString().split('T')[0]}</div>
                  </div>
                  <span className={`badge ${r.paymentStatus === 'PAID' ? 'badge-success' : r.paymentStatus === 'PARTIAL' ? 'badge-warning' : 'badge-neutral'}`}>{r.paymentStatus}</span>
                </div>
                <div className="flex justify-between items-end mt-4 pt-3 border-t border-slate-100">
                  <div className="text-xs text-slate-500">{r.batch ? r.batch.pond.code : 'Unassigned'}</div>
                  <div className="text-right">
                    <div className="text-xs text-slate-500">{remaining} / {r.quantity} {r.unit} left</div>
                    <div className="font-bold text-slate-900">₦{r.totalAmount.toLocaleString('en-US')}</div>
                  </div>
                </div>
              </div>
            );
          })}
          {receipts.length === 0 && <EmptyState title="No inputs recorded" message="Log your feed, fingerlings, and medications to track costs." icon="📦" />}
        </div>

        {/* DESKTOP TABLE */}
        <div className="hidden md:block card overflow-hidden p-0">
          <div className="overflow-x-auto w-full"><table className="data-table">
            <thead><tr><th>Date</th><th>Vendor</th><th>Item</th><th className="text-right">Qty</th><th className="text-right">Remaining</th><th className="text-right">Total</th><th>Batch</th><th>Status</th></tr></thead>
            <tbody>
              {receipts.map(r => {
                const remaining = r.remainingQty ?? r.quantity;
                return (
                  <tr key={r.id}>
                    <td>{new Date(r.deliveryDate).toISOString().split('T')[0]}</td>
                    <td>{r.vendor.name}</td>
                    <td>{r.itemType} — {r.itemName}</td>
                    <td className="text-right">{r.quantity} {r.unit}</td>
                    <td className="text-right font-medium text-teal-700">{remaining} {r.unit}</td>
                    <td className="text-right">₦{r.totalAmount.toLocaleString('en-US')}</td>
                    <td>{r.batch ? r.batch.pond.code : '—'}</td>
                    <td><span className={`badge ${r.paymentStatus === 'PAID' ? 'badge-success' : r.paymentStatus === 'PARTIAL' ? 'badge-warning' : 'badge-neutral'}`}>{r.paymentStatus.toLowerCase()}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        </div>
      </section>
    </div>
  );
}
