import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { SaleForm } from '@/app/components/forms/SaleForm';
import { redirect } from 'next/navigation';
import { QuickAddBuyer } from '@/app/components/forms/QuickAddBuyer';

export const dynamic = 'force-dynamic';

export default async function NewSalePage() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  const [buyers, batch] = await Promise.all([
    prisma.buyer.findMany({ where: { farmId: session.user.farmId }, orderBy: { name: 'asc' } }),
    prisma.batch.findFirst({ where: { pond: { site: { farmId: session.user.farmId } }, status: { in: ['HARVESTING', 'ACTIVE'] } } }),
  ]);

  return (
    <div className="space-y-4 max-w-2xl animate-fade-in">
      <div className="page-header"><h1 className="page-title">New sale</h1></div>
      {buyers.length === 0 ? (
        <div className="card p-6">
          <p className="text-sm text-slate-600 mb-3">No buyers exist yet. Add one below.</p>
          <QuickAddBuyer />
        </div>
      ) : (
        <div className="space-y-4">
          <SaleForm batchId={batch?.id || ''} buyers={buyers.map(b => ({ id: b.id, name: b.name }))} />
          <div className="text-center"><QuickAddBuyer /></div>
        </div>
      )}
    </div>
  );
}
