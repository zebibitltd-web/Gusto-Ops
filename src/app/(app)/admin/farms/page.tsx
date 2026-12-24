import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { FarmsClient } from './FarmsClient';
import { BackButton } from '@/app/components/ui/BackButton';

export const dynamic = 'force-dynamic';

export default async function FarmsPage() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  if (session.user.role !== 'OWNER') redirect('/dashboard');

  const sites = await prisma.site.findMany({
    where: { farmId: session.user.farmId },
    include: {
      ponds: {
        include: { _count: { select: { batches: true } } },
        orderBy: { code: 'asc' },
      },
      _count: { select: { users: true } },
    },
    orderBy: { code: 'asc' },
  });

  return (
    <div className="space-y-6 animate-fade-in">
      <BackButton href={"/admin"} label="Admin" />
      <div className="page-header">
        <div>
          <h1 className="page-title">Farms & Sites</h1>
          <p className="page-subtitle">Manage your sites and ponds. Every site has independent ponds, users, and operations.</p>
        </div>
      </div>
      <FarmsClient
        sites={sites.map(s => ({
          id: s.id, code: s.code, name: s.name, address: s.address, active: s.active,
          userCount: s._count.users,
          ponds: s.ponds.map(p => ({
            id: p.id, code: p.code, lengthFt: p.lengthFt, widthFt: p.widthFt,
            depthFt: p.depthFt, batchCount: p._count.batches,
          })),
        }))}
      />
    </div>
  );
}
