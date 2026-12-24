import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { AdminContentClient } from './AdminContentClient';
import { BackButton } from '@/app/components/ui/BackButton';

export const dynamic = 'force-dynamic';

export default async function AdminContentPage() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  if (session.user.role !== 'OWNER') redirect('/dashboard');

  const [notices, templates] = await Promise.all([
    prisma.notice.findMany({
      where: { farmId: session.user.farmId },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.messageTemplate.findMany({
      where: { farmId: session.user.farmId, channel: 'whatsapp' },
      orderBy: { key: 'asc' },
    }),
  ]);

  return (
    <div className="space-y-6 animate-fade-in">
      <BackButton href={"/admin"} label="Admin" />
      <div className="page-header">
        <div>
          <h1 className="page-title">Content & Notifications</h1>
          <p className="page-subtitle">Owner-only. Edits change what users see in the app and what the system sends on WhatsApp.</p>
        </div>
      </div>
      <AdminContentClient
        initialNotices={notices.map(n => ({
          id: n.id, type: n.type, title: n.title, body: n.body,
          audience: n.audience, active: n.active,
          startsAt: n.startsAt ? n.startsAt.toISOString() : null,
          endsAt: n.endsAt ? n.endsAt.toISOString() : null,
          createdAt: n.createdAt.toISOString(),
        }))}
        initialTemplates={templates.map(t => ({
          id: t.id, key: t.key, body: t.body,
          enabled: t.enabled, approved: t.approved,
          updatedAt: t.updatedAt.toISOString(),
        }))}
      />
    </div>
  );
}
