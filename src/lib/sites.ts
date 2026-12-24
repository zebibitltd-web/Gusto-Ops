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
    select: { id: true, farmId: true, siteId: true, role: true, active: true, mustChangePin: true },
  });
  if (!user || !user.active) return null;
  // A temporary PIN may only be used to set a new one: nothing else (pages, actions, APIs) works until it is changed.
  if (user.mustChangePin) return null;

  let siteIds: string[];

  if (user.role === 'OWNER') {
    // FIX H3: Owners see ALL sites in their farm (including inactive) for historical data
    const sites = await prisma.site.findMany({ where: { farmId: user.farmId }, select: { id: true } });
    siteIds = sites.map(s => s.id);
  } else {
    // FIX C2: Ensure siteAccess belongs to the same farm
    // FIX C3: Only grant access to ACTIVE sites
    const access = await prisma.siteAccess.findMany({ 
      where: { userId: user.id, site: { farmId: user.farmId, active: true } }, 
      select: { siteId: true } 
    });
    
    if (access.length > 0) {
      siteIds = access.map(a => a.siteId);
    } else {
      // Fallback to their primary site if active
      if (user.siteId) {
        const primarySite = await prisma.site.findUnique({ where: { id: user.siteId, active: true } });
        siteIds = primarySite ? [user.siteId] : [];
      } else {
        siteIds = [];
      }
    }
  }

  return { userId: user.id, farmId: user.farmId, siteId: user.siteId, role: user.role as any, siteIds };
}
