import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { SaleForm } from '@/app/components/forms/SaleForm';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default async function NewSalePage() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  const [buyers, batch] = await Promise.all([
    prisma.buyer.findMany({ where: { farmId: session.user.farmId }, orderBy: { name: 'asc' } }),
    prisma.batch.findFirst({
      where: { pond: { site: { farmId: session.user.farmId } }, status: { in: ['HARVESTING', 'ACTIVE'] } },
    }),
  ]);

  if (!batch) {
    return (
      <div className="space-y-4 max-w-2xl animate-fade-in">
        <div className="page-header"><h1 className="page-title">New sale</h1></div>
        <div className="card p-6 text-sm text-slate-600">No active or harvesting batch. Create a batch first.</div>
      </div>
    );
  }

  if (buyers.length === 0) {
    return (
      <div className="space-y-4 max-w-2xl animate-fade-in">
        <div className="page-header"><h1 className="page-title">New sale</h1></div>
        <div className="card p-6 text-sm text-slate-600">
          No buyers exist. Ask the owner to add buyers in <code className="bg-slate-100 px-1 rounded">/admin/buyers</code> first.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 max-w-2xl animate-fade-in">
      <div className="page-header"><h1 className="page-title">New sale</h1></div>
      <SaleForm batchId={batch.id} buyers={buyers.map(b => ({ id: b.id, name: b.name }))} />
    </div>
  );
}
