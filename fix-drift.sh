#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "▶ Diagnosing drift..."
echo "  Current branch: $(git branch --show-current)"
echo ""

# Step 1: Check if migration file exists anywhere in git history
MIGRATION_NAME="20261114054602_expenses"
MIGRATION_PATH="prisma/migrations/$MIGRATION_NAME/migration.sql"
FOUND_IN_BRANCH=""

if [ -f "$MIGRATION_PATH" ]; then
  echo "  ✓ Migration file already present locally"
  FOUND_IN_BRANCH="local"
else
  echo "  ✗ Migration file not present locally"
  echo "  Looking through git branches..."
  for branch in $(git branch -a 2>/dev/null | sed 's/[* ]//g' | grep -v HEAD); do
    if git ls-tree -r "$branch" --name-only 2>/dev/null | grep -q "$MIGRATION_PATH"; then
      echo "  ✓ Found in branch: $branch"
      git checkout "$branch" -- "prisma/migrations/$MIGRATION_NAME/" 2>/dev/null || true
      FOUND_IN_BRANCH="$branch"
      break
    fi
  done
fi

# Step 2: If not found, recreate from the known schema
if [ -z "$FOUND_IN_BRANCH" ]; then
  echo "  → Recreating migration file from Batch B's schema changes"
  mkdir -p "prisma/migrations/$MIGRATION_NAME"
  cat > "$MIGRATION_PATH" << 'EOF_SQL'
-- CreateTable
CREATE TABLE "Expense" (
    "id" TEXT NOT NULL,
    "farmId" TEXT NOT NULL,
    "siteId" TEXT,
    "category" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "note" TEXT,
    "date" TIMESTAMP(3) NOT NULL,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Expense_farmId_date_idx" ON "Expense"("farmId", "date");

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EOF_SQL
  echo "  ✓ Migration file recreated"
fi

# Step 3: Ensure schema.prisma has the Expense model
echo ""
echo "▶ Verifying schema.prisma has the Expense model..."
if grep -q "^model Expense " prisma/schema.prisma; then
  echo "  ✓ Expense model present"
else
  echo "  ✗ Expense model missing — Batch B's schema change was lost from main"
  echo "  → Adding Expense model back..."
  
  # Add relations to Farm, Site, User
  sed -i '/^model Farm {/,/^}/ s/  vendors        Vendor\[\]/  vendors        Vendor[]\n  expenses       Expense[]/' prisma/schema.prisma
  sed -i '/^model Site {/,/^}/ s/  attendance    AttendanceLog\[\]/  attendance    AttendanceLog[]\n  expenses      Expense[]/' prisma/schema.prisma
  sed -i '/^model User {/,/^}/ s/  attendance     AttendanceLog\[\]/  attendance     AttendanceLog[]\n  expenses       Expense[]/' prisma/schema.prisma
  
  # Append the model
  cat >> prisma/schema.prisma << 'EOF_MODEL'

model Expense {
  id           String   @id @default(cuid())
  farmId       String
  farm         Farm     @relation(fields: [farmId], references: [id])
  siteId       String?
  site         Site?    @relation(fields: [siteId], references: [id])
  category     String
  amount       Float
  note         String?
  date         DateTime
  recordedById String
  recordedBy   User     @relation(fields: [recordedById], references: [id])
  createdAt    DateTime @default(now())
  @@index([farmId, date])
}
EOF_MODEL
  echo "  ✓ Expense model added back to schema.prisma"
fi

# Step 4: Mark the migration as applied (DB already has it)
echo ""
echo "▶ Marking $MIGRATION_NAME as applied..."
npx prisma migrate resolve --applied "$MIGRATION_NAME" 2>&1 | grep -v "already" || echo "  ✓ Marked as applied"

# Step 5: Verify
echo ""
echo "▶ Verifying migration status..."
npx prisma migrate status 2>&1 | tail -5

# Step 6: Generate Prisma Client
echo ""
echo "▶ Regenerating Prisma Client..."
npx prisma generate > /dev/null
echo "  ✓ Done"

echo ""
echo "════════════════════════════════════════════════════════"
echo "  ✓ Drift resolved"
echo "════════════════════════════════════════════════════════"
echo ""
echo "  Next steps:"
echo "    1. Verify schema.prisma has the wastageKg line (added by Batch C's partial run):"
echo "       grep wastageKg prisma/schema.prisma"
echo "    2. If wastageKg IS present:"
echo "       npx prisma migrate dev --name closeout_wastage"
echo "    3. If wastageKg is NOT present:"
echo "       Re-run ./apply-batch-c.sh (delete the existing branch first)"
echo ""