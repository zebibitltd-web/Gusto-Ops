import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { UsersClient } from './UsersClient';
import { BackButton } from '@/app/components/ui/BackButton';

export const dynamic = 'force-dynamic';

export default async function UsersAdminPage() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  if (session.user.role !== 'OWNER') redirect('/dashboard');

  const [users, sites] = await Promise.all([
    prisma.user.findMany({
      where: { farmId: session.user.farmId },
      include: { site: true },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.site.findMany({
      where: { farmId: session.user.farmId, active: true },
      orderBy: { code: 'asc' },
    }),
  ]);

  return (
    <div className="space-y-6 animate-fade-in">
      <BackButton href={"/admin"} label="Admin" />
      <div className="page-header">
        <div>
          <h1 className="page-title">Users</h1>
          <p className="page-subtitle">Create users, reset PINs, deactivate accounts. New users must change PIN on first login.</p>
        </div>
      </div>
      <UsersClient
        users={users.map(u => ({
          id: u.id, name: u.name, phone: u.phone, role: u.role,
          active: u.active, siteCode: u.site?.code || 'Farm-Wide', siteId: u.siteId,
          mustChangePin: u.mustChangePin, whatsappPhone: u.whatsappPhone,
          createdAt: u.createdAt.toISOString(),
        }))}
        sites={sites.map(s => ({ id: s.id, code: s.code, name: s.name }))}
        currentUserId={session.user.id}
      />
    </div>
  );
}
