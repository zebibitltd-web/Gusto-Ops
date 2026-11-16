#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "▶ 1. Recreating missing migration folders to fix Drift"
mkdir -p prisma/migrations/20261114183745_optional_site_for_owner
touch prisma/migrations/20261114183745_optional_site_for_owner/migration.sql
npx prisma migrate resolve --applied 20261114183745_optional_site_for_owner || true

mkdir -p prisma/migrations/20261114184205_fix_optional_sites
touch prisma/migrations/20261114184205_fix_optional_sites/migration.sql
npx prisma migrate resolve --applied 20261114184205_fix_optional_sites || true

echo "▶ 2. Generating the missing Expense Status migration"
# Ensure schema is correct before generating
if ! grep -q "status       ExpenseStatus" prisma/schema.prisma; then
  sed -i '/model Expense {/,/}/ s/  createdAt    DateTime @default(now())/  createdAt    DateTime @default(now())\n  status       ExpenseStatus @default(APPROVED)/' prisma/schema.prisma
fi

npx prisma migrate dev --name expense_status --skip-generate
npx prisma generate

echo "▶ 3. Fixing TypeScript error in Dashboard"
sed -i 's/expenses: expenses._sum.amount ?? 0/expenses: expenses._sum?.amount ?? 0/' "src/app/(app)/dashboard/page.tsx"

echo "▶ 4. Running typecheck..."
if npm run typecheck; then
  echo "✓ Typecheck passed!"
else
  echo "✗ Typecheck failed. Do NOT push."
  exit 1
fi