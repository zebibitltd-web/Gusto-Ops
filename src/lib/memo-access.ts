/**
 * Who may see a memo thread: it must be in the person's farm, addressed to their role (or everyone) or started by them, and
 * if it is tied to a site, be one of the sites they can access. Owners see every thread in the farm.
 */
interface Scope { farmId: string; userId: string; role: string; siteIds: string[] }

export function memoThreadWhere(scope: Scope) {
  if (scope.role === 'OWNER') return { farmId: scope.farmId };
  return {
    farmId: scope.farmId,
    AND: [
      { OR: [{ createdById: scope.userId }, { targetRole: 'ALL' }, { targetRole: scope.role }] },
      { OR: [{ siteId: null }, { siteId: { in: scope.siteIds } }] },
    ],
  };
}

export function canAccessThread(t: { farmId: string; createdById: string; targetRole: string; siteId: string | null }, scope: Scope): boolean {
  if (t.farmId !== scope.farmId) return false;
  if (scope.role === 'OWNER') return true;
  const roleOk = t.createdById === scope.userId || t.targetRole === 'ALL' || t.targetRole === scope.role;
  const siteOk = !t.siteId || scope.siteIds.includes(t.siteId);
  return roleOk && siteOk;
}
