import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { FeedClient } from './FeedClient';
import { layerKgByProduct } from '@/server/services/feed-stock.service';
import { BackButton } from '@/app/components/ui/BackButton';

export const dynamic = 'force-dynamic';

export default async function FeedProductsPage() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  if (session.user.role !== 'OWNER') redirect('/dashboard');

  const feeds = await prisma.feedProduct.findMany({
    where: { farmId: session.user.farmId },
    orderBy: [{ brand: 'asc' }, { name: 'asc' }],
  });
  const layers = await layerKgByProduct(feeds.map(f => f.id));

  return (
    <div className="space-y-6 animate-fade-in">
      <BackButton href={"/admin"} label="Admin" />
      <div className="page-header">
        <div>
          <h1 className="page-title">Feed products</h1>
          <p className="page-subtitle">Manage feed catalog, unit cost, and stock levels. Stock rises with feed receipts and falls as feed is logged (first-in-first-out).</p>
        </div>
      </div>
      <FeedClient
        feeds={feeds.map(f => ({
          id: f.id, name: f.name, brand: f.brand, proteinPct: f.proteinPct, pelletSizeMm: f.pelletSizeMm,
          kgPerBag: f.kgPerBag, costPerKg: f.costPerKg, stockKg: f.stockKg,
          lowStockThresholdKg: f.lowStockThresholdKg, layerKg: Math.round((layers.get(f.id) ?? 0) * 100) / 100,
        }))}
      />
    </div>
  );
}
