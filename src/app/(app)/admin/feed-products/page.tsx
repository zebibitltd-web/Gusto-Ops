import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { FeedClient } from './FeedClient';

export const dynamic = 'force-dynamic';

export default async function FeedProductsPage() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  if (session.user.role !== 'OWNER') redirect('/dashboard');

  const feeds = await prisma.feedProduct.findMany({
    where: { farmId: session.user.farmId },
    orderBy: { name: 'asc' },
  });

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Feed products</h1>
          <p className="page-subtitle">Manage feed catalog, unit cost, and stock levels. Stock decreases automatically when feed receipts are recorded.</p>
        </div>
      </div>
      <FeedClient
        feeds={feeds.map(f => ({
          id: f.id, name: f.name, proteinPct: f.proteinPct,
          kgPerBag: f.kgPerBag, costPerKg: f.costPerKg, stockKg: f.stockKg,
        }))}
      />
    </div>
  );
}
