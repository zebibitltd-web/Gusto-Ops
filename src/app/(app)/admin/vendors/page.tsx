import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { VendorsClient } from './VendorsClient';
import { BackButton } from '@/app/components/ui/BackButton';

export const dynamic = 'force-dynamic';

export default async function VendorsAdminPage() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  if (session.user.role !== 'OWNER') redirect('/dashboard');

  const vendors = await prisma.vendor.findMany({
    where: { farmId: session.user.farmId },
    orderBy: [{ active: 'desc' }, { name: 'asc' }],
  });

  return (
    <div className="space-y-6 animate-fade-in">
      <BackButton href={"/admin"} label="Admin" />
      <div className="page-header">
        <div>
          <h1 className="page-title">Vendors</h1>
          <p className="page-subtitle">Suppliers for fingerlings, feed, medication, and supplies</p>
        </div>
      </div>
      <VendorsClient
        vendors={vendors.map(v => ({
          id: v.id, name: v.name, type: v.type, phone: v.phone,
          email: v.email, address: v.address, active: v.active,
        }))}
      />
    </div>
  );
}
