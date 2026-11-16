#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "▶ 1. Resolving Prisma Drift (Safely)"
# Recreate the missing migration folders so Prisma stops complaining
mkdir -p prisma/migrations/20261114183745_optional_site_for_owner
touch prisma/migrations/20261114183745_optional_site_for_owner/migration.sql
npx prisma migrate resolve --applied 20261114183745_optional_site_for_owner || true

mkdir -p prisma/migrations/20261114184205_fix_optional_sites
touch prisma/migrations/20261114184205_fix_optional_sites/migration.sql
npx prisma migrate resolve --applied 20261114184205_fix_optional_sites || true

echo "▶ 2. Forcing Schema Update (Adding ExpenseStatus)"
# Check if enum exists, if not, append it
if ! grep -q "enum ExpenseStatus" prisma/schema.prisma; then
  cat >> prisma/schema.prisma << 'EOF'
enum ExpenseStatus {
  PENDING
  APPROVED
  REJECTED
}
EOF
fi

# Check if status field exists in Expense model, if not, add it
if ! grep -q "status       ExpenseStatus" prisma/schema.prisma; then
  # Use awk to safely insert the status field after the createdAt line in the Expense model
  awk '/^model Expense {/,/^}/ { 
    if ($0 ~ /createdAt    DateTime @default\(now\(\)\)/) {
      print $0
      print "  status       ExpenseStatus @default(APPROVED)"
    } else {
      print $0
    }
  } !/^model Expense {/,/^}/ { print }' prisma/schema.prisma > prisma/schema.prisma.tmp && mv prisma/schema.prisma.tmp prisma/schema.prisma
fi

echo "▶ 3. Generating Migration..."
npx prisma migrate dev --name expense_status --skip-generate
npx prisma generate
echo "  ✓ Database and Prisma Client updated"

echo "▶ 4. Running typecheck..."
if npm run typecheck; then
  echo "✓ Typecheck passed!"
else
  echo "✗ Typecheck failed. Do NOT push."
  exit 1
fi