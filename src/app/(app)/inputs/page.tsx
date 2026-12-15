import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { daysBetween } from '@/lib/utils/date';
import { InputReceiptForm } from '@/app/components/forms/InputReceiptForm';
import Link from 'next/link';
import { ReceiptsTable } from './ReceiptsTable';
import { todayLagos } from '@/lib/utils/date-input';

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
      take: 100 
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
        <ReceiptsTable
          today={todayLagos()}
          receipts={receipts.map(r => ({
            id: r.id, date: r.deliveryDate.toISOString().slice(0, 10), vendor: r.vendor.name, itemType: r.itemType, itemName: r.itemName,
            quantity: r.quantity, remaining: r.remainingQty ?? r.quantity, unit: r.unit, unitPrice: r.unitPrice, total: r.totalAmount,
            paid: r.paidAmount, status: r.paymentStatus, batch: r.batch ? r.batch.pond.code : null, voided: !!r.voidedAt, voidReason: r.voidReason,
          }))}
        />
      </section>
    </div>
  );
}
