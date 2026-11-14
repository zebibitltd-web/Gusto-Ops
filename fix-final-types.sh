#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "▶ Fixing Inputs Page..."
sed -i "s/siteId={scope.siteId}/siteId={scope.siteId || scope.siteIds[0] || ''}/" "src/app/(app)/inputs/page.tsx"

echo "▶ Fixing Templates Page..."
sed -i "s/defaultSiteId={scope.siteId}/defaultSiteId={scope.siteId || scope.siteIds[0] || ''}/" "src/app/(app)/tasks/templates/page.tsx"

echo "▶ Fixing Attendance Action..."
cat > src/app/actions/attendance.ts << 'EOF_ATT'
'use server';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { todayUTC } from '@/lib/utils/date';
import { revalidatePath } from 'next/cache';

export async function checkIn(): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  
  const targetSiteId = scope.siteId || scope.siteIds[0];
  if (!targetSiteId) return err('validation', 'You are not assigned to a site.');

  const today = todayUTC();
  
  const log = await prisma.attendanceLog.upsert({
    where: { userId_date: { userId: scope.userId, date: today } },
    create: { userId: scope.userId, siteId: targetSiteId, date: today, checkInAt: new Date(), recordedById: scope.userId },
    update: { checkInAt: new Date() },
  });
  
  revalidatePath('/dashboard');
  revalidatePath('/team/performance');
  return ok({ id: log.id });
}

export async function checkOut(): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  const today = todayUTC();
  
  const log = await prisma.attendanceLog.update({
    where: { userId_date: { userId: scope.userId, date: today } },
    data: { checkOutAt: new Date() },
  }).catch(() => null);
  
  if (!log) return err('not_found', 'Not checked in today');
  revalidatePath('/dashboard');
  revalidatePath('/team/performance');
  return ok({ id: log.id });
}
EOF_ATT

echo "▶ Running typecheck..."
if npm run typecheck; then
  echo ""
  echo "════════════════════════════════════════════════════════"
  echo "  ✓ Final types fixed and typecheck passed!"
  echo "════════════════════════════════════════════════════════"
else
  echo "✗ typecheck FAILED"
  exit 1
fi