import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { redirect } from 'next/navigation';
import { BuyersClient } from './BuyersClient';

export const dynamic = 'force-dynamic';

export default async function BuyersPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role === 'FARM_HAND') redirect('/dashboard');

  const buyers = await prisma.buyer.findMany({
    where: { farmId: scope.farmId },
    include: {
      _count: { select: { sales: true } },
      sales: {
        select: { totalAmount: true, paidAmount: true, status: true, date: true },
        orderBy: { date: 'desc' },
      },
    },
    orderBy: { name: 'asc' },
  });

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Buyers</h1>
          <p className="page-subtitle">
            Manage buyers, credit limits, and track purchase history
          </p>
        </div>
      </div>
      <BuyersClient
        buyers={buyers.map(b => {
          const totalSpent = b.sales.reduce((a, s) => a + s.totalAmount, 0);
          const outstanding = b.sales.reduce((a, s) => a + (s.totalAmount - s.paidAmount), 0);
          const lastSale = b.sales[0];
          return {
            id: b.id,
            name: b.name,
            type: b.type,
            phone: b.phone,
            creditLimit: b.creditLimit,
            saleCount: b._count.sales,
            totalSpent,
            outstanding,
            lastPurchaseAt: lastSale ? lastSale.date.toISOString() : null,
          };
        })}
      />
    </div>
  );
}
