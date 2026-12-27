import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { ProfileClient } from './ProfileClient';
import { BackButton } from '@/app/components/ui/BackButton';

export default async function ProfilePage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  const user = await prisma.user.findUnique({ where: { id: scope.userId } });
  if (!user) redirect('/login');

  return (
    <div className="space-y-6 max-w-lg mx-auto animate-fade-in">
      <BackButton href="/dashboard" label="Dashboard" />
      <div className="page-header">
        <h1 className="page-title">My Profile</h1>
      </div>
      <ProfileClient user={{ name: user.name, phone: user.phone, whatsappPhone: user.whatsappPhone, role: user.role }} />
    </div>
  );
}
