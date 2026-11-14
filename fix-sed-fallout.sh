#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "▶ 1. Fixing Schema (Restoring required siteId for Tasks)"
# Use awk to safely target ONLY the Task and TaskTemplate models
awk '/^model Task {/,/^}/ { gsub(/siteId         String\?/, "siteId         String"); gsub(/site           Site\?         @relation/, "site           Site          @relation"); print; next } { print }' prisma/schema.prisma > prisma/schema.prisma.tmp && mv prisma/schema.prisma.tmp prisma/schema.prisma
awk '/^model TaskTemplate {/,/^}/ { gsub(/siteId         String\?/, "siteId         String"); gsub(/site           Site\?         @relation/, "site           Site          @relation"); print; next } { print }' prisma/schema.prisma > prisma/schema.prisma.tmp && mv prisma/schema.prisma.tmp prisma/schema.prisma

echo "  ▶ Generating migration..."
npx prisma migrate dev --name fix_optional_sites --skip-generate
npx prisma generate
echo "  ✓ Prisma Client regenerated"

echo "▶ 2. Fixing Admin Users Page (Handle null site)"
sed -i "s/siteCode: u.site.code/siteCode: u.site?.code ?? 'Farm-Wide'/" "src/app/(app)/admin/users/page.tsx"

echo "▶ 3. Fixing Inputs Page (Handle Owner null siteId)"
sed -i "s/siteId={scope.siteId}/siteId={scope.siteId || scope.siteIds[0] || ''}/" "src/app/(app)/inputs/page.tsx"

echo "▶ 4. Fixing Task Templates Page (Handle Owner null siteId)"
sed -i "s/defaultSiteId={scope.siteId}/defaultSiteId={scope.siteId || scope.siteIds[0] || ''}/" "src/app/(app)/tasks/templates/page.tsx"

echo "▶ 5. Fixing Attendance Action (Handle Owner null siteId)"
# Using cat to safely replace the checkIn/checkOut functions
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
  if (!targetSiteId) return err('no_site', 'No site assigned to your account.');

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

echo ""
echo "▶ Running typecheck..."
if npm run typecheck; then
  echo ""
  echo "════════════════════════════════════════════════════════"
  echo "  ✓ Fallout fixed and typecheck passed!"
  echo "════════════════════════════════════════════════════════"
  echo "  1. git add -A"
  echo "  2. git commit -m 'fix(admin): decouple owner from specific site, fix task relations'"
  echo "  3. git push -u origin fix/owner-farm-wide"
  echo ""
else
  echo "✗ typecheck FAILED"
  exit 1
fi