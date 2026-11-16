#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "▶ 1. Updating Schema (Adding ExpenseStatus)"
# Add enum
if ! grep -q "enum ExpenseStatus" prisma/schema.prisma; then
  cat >> prisma/schema.prisma << 'EOF'
enum ExpenseStatus {
  PENDING
  APPROVED
  REJECTED
}
EOF
fi

# Add status field to Expense model
if ! grep -q "status       ExpenseStatus" prisma/schema.prisma; then
  sed -i '/model Expense {/,/}/ s/  createdAt    DateTime @default(now())/  createdAt    DateTime @default(now())\n  status       ExpenseStatus @default(APPROVED)/' prisma/schema.prisma
fi

echo "  ▶ Running migration..."
npx prisma migrate dev --name expense_status --skip-generate
npx prisma generate
echo "  ✓ Database updated"

echo "▶ 2. Fixing TypeScript Error in Dashboard"
sed -i 's/expenses: expenses._sum.amount ?? 0/expenses: expenses._sum?.amount ?? 0/' "src/app/(app)/dashboard/page.tsx"

echo "▶ Running typecheck..."
if npm run typecheck; then
  echo "✓ Typecheck passed!"
else
  echo "✗ Typecheck failed. Do NOT push."
  exit 1
fi