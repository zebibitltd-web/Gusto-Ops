import { auth } from '@/auth';
import { prisma } from './prisma';

export interface SessionScope {
  userId: string;
  farmId: string;
  siteId: string | null;
  role: 'OWNER' | 'MANAGER' | 'FARM_HAND';
  siteIds: string[];
}

export async function getSessionScope(): Promise<SessionScope | null> {
  const session = await auth();
  if (!session?.user) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, farmId: true, siteId: true, role: true, active: true },
  });
  if (!user || !user.active) return null;

  let siteIds: string[];
  if (user.role === 'OWNER') {
    const sites = await prisma.site.findMany({ where: { farmId: user.farmId, active: true }, select: { id: true } });
    siteIds = sites.map(s => s.id);
  } else {
    const access = await prisma.siteAccess.findMany({ where: { userId: user.id }, select: { siteId: true } });
    if (access.length > 0) {
      siteIds = access.map(a => a.siteId);
    } else {
      siteIds = user.siteId ? [user.siteId] : [];
    }
  }

  return { userId: user.id, farmId: user.farmId, siteId: user.siteId, role: user.role as any, siteIds };
}
