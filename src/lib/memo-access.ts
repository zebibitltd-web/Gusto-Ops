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

/**
 * Who may remove a message: its sender (any role), an Owner (any message in the farm), or a Manager for any message in a thread
 * they can access. A Farm Hand can only remove their own. An already removed message cannot be removed again.
 */
export function canDeleteMessage(
  m: { fromUserId: string; deletedAt?: Date | null },
  t: { farmId: string; createdById: string; targetRole: string; siteId: string | null },
  scope: Scope,
): boolean {
  if (m.deletedAt) return false;
  if (t.farmId !== scope.farmId) return false;
  if (!canAccessThread(t, scope)) return false;
  if (m.fromUserId === scope.userId) return true;
  return scope.role === 'OWNER' || scope.role === 'MANAGER';
}

/** Who may delete a whole thread: its creator, an Owner, or a Manager whose site the thread belongs to. */
export function canDeleteThread(t: { farmId: string; createdById: string; targetRole: string; siteId: string | null }, scope: Scope): boolean {
  if (t.farmId !== scope.farmId) return false;
  if (scope.role === 'OWNER') return true;
  if (t.createdById === scope.userId) return true;
  return scope.role === 'MANAGER' && !!t.siteId && scope.siteIds.includes(t.siteId);
}
