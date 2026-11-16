import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { FarmSettingsClient } from './FarmSettingsClient';

export default async function FarmSettingsPage() {
  const session = await auth();
  if (!session?.user || session.user.role !== 'OWNER') redirect('/dashboard');

  const farm = await prisma.farm.findUnique({ where: { id: session.user.farmId } });
  if (!farm) redirect('/login');

  return (
    <div className="space-y-6 max-w-2xl mx-auto animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Farm Settings</h1>
          <p className="page-subtitle">Manage your farm's identity and system data</p>
        </div>
      </div>
      <FarmSettingsClient farm={farm} />
    </div>
  );
}
