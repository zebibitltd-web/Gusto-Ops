import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { TemplatesClient } from './TemplatesClient';

export const dynamic = 'force-dynamic';

export default async function TemplatesPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role === 'FARM_HAND') redirect('/dashboard');

  const [templates, sites, ponds] = await Promise.all([
    prisma.taskTemplate.findMany({
      where: { siteId: { in: scope.siteIds } },
      include: { pond: { select: { code: true } }, site: { select: { code: true } } },
      orderBy: [{ active: 'desc' }, { createdAt: 'desc' }],
    }),
    prisma.site.findMany({
      where: { id: { in: scope.siteIds } },
      orderBy: { code: 'asc' },
      select: { id: true, code: true, name: true },
    }),
    prisma.pond.findMany({
      where: { siteId: { in: scope.siteIds } },
      orderBy: { code: 'asc' },
      select: { id: true, code: true, siteId: true },
    }),
  ]);

  return (
    <div className="space-y-4 animate-fade-in">
      <Link href="/admin" className="text-sm text-slate-500 hover:text-slate-900 inline-flex items-center gap-1">
        ← Admin
      </Link>
      <div className="page-header">
        <div>
          <h1 className="page-title">Task templates</h1>
          <p className="page-subtitle">Recurring task schedules that auto-generate on a cadence</p>
        </div>
      </div>
      <TemplatesClient
        templates={templates.map(t => ({
          id: t.id,
          title: t.title,
          description: t.description,
          type: t.type,
          recurrence: t.recurrence,
          intervalDays: t.intervalDays,
          dayOfWeek: t.dayOfWeek,
          active: t.active,
          pondCode: t.pond?.code ?? null,
          siteCode: t.site.code,
        }))}
        sites={sites}
        ponds={ponds}
        defaultSiteId={scope.siteId || scope.siteIds[0] || ''}
      />
    </div>
  );
}
