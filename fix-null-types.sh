#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "▶ Fixing src/lib/sites.ts..."
cat > src/lib/sites.ts << 'EOF_SITES'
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
EOF_SITES

echo "▶ Fixing src/app/(app)/admin/users/page.tsx..."
# Fix the site.code fallback for Owners
sed -i "s/siteCode: u.site.code/siteCode: u.site?.code || 'Farm-Wide'/" "src/app/(app)/admin/users/page.tsx"

echo "▶ Running typecheck..."
if npm run typecheck; then
  echo ""
  echo "════════════════════════════════════════════════════════"
  echo "  ✓ Null types fixed and typecheck passed!"
  echo "════════════════════════════════════════════════════════"
else
  echo "✗ typecheck FAILED"
  exit 1
fi