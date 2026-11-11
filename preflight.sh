#!/usr/bin/env bash
cd ~/gusto-ops
PASS=0; FAIL=0; FAILED=()

check() {
  local name="$1"; local cmd="$2"
  if eval "$cmd" >/dev/null 2>&1; then
    printf "  ✅ %s\n" "$name"; PASS=$((PASS+1))
  else
    printf "  ❌ %s\n" "$name"; FAIL=$((FAIL+1)); FAILED+=("$name")
  fi
}

echo "════════════════════════════════════════════════════════"
echo "  Gusto Ops — Pre-deploy verification"
echo "════════════════════════════════════════════════════════"

echo ""
echo "→ Versions"
check "Next.js 16.4.x"       "grep -q '\"next\": \"16.4' package.json"
check "Prisma 6.19.3"        "grep -q '\"prisma\": \"6.19.3\"' package.json"
check "Client 6.19.3"        "grep -q '\"@prisma/client\": \"6.19.3\"' package.json"
check "No adapter-pg"        "! grep -q 'adapter-pg' package.json"
check "No @types/pg override" "! grep -q '@types/pg' package.json"

echo ""
echo "→ Foundation"
check "prisma/schema.prisma" "test -f prisma/schema.prisma"
check "src/lib/prisma.ts"    "test -f src/lib/prisma.ts"
check "src/auth.ts"          "test -f src/auth.ts"
check "src/proxy.ts"         "test -f src/proxy.ts"
check "src/app/layout.tsx"   "test -f src/app/layout.tsx"
check "next.config.ts"       "test -f next.config.ts"
check "No prisma.config.ts"  "! test -f prisma.config.ts"

echo ""
echo "→ Audit fixes applied"
check "audit(tx) param"      "grep -q 'tx?: Prisma.TransactionClient' src/lib/audit.ts"
check "Site scoping"         "grep -q 'scope.siteIds' 'src/app/(app)/dashboard/page.tsx'"
check "Login rate limit"     "grep -q 'rateLimit' src/auth.ts"
check "Alerts drain"         "grep -q 'drainQueue' src/server/services/alerts.service.ts"
check "Closeout in tx"       "grep -q 'prisma.\$transaction' src/server/services/closeout.service.ts"
check "Batch create in tx"   "grep -q 'prisma.\$transaction' src/server/services/batch.service.ts"

echo ""
echo "→ Seed file (Prisma 6 compatible)"
check "Seed no adapter"      "! grep -q 'adapter-pg' prisma/seed.ts"
check "Seed no PrismaPg"     "! grep -q 'PrismaPg' prisma/seed.ts"

echo ""
echo "→ Tailwind 4"
check "globals.css @theme"   "grep -q '@theme' src/app/globals.css"
check "No @apply badge"      "! grep -q '@apply badge' src/app/globals.css"

echo ""
echo "→ Task system"
check "Task actions"         "test -f src/app/actions/tasks.ts"
check "Task templates"       "test -f src/app/actions/task-templates.ts"
check "Task list page"       "test -f 'src/app/(app)/tasks/page.tsx'"
check "Task list client"     "test -f 'src/app/(app)/tasks/TasksClient.tsx'"
check "Task detail page"     "test -f 'src/app/(app)/tasks/[id]/page.tsx'"
check "Task detail client"   "test -f 'src/app/(app)/tasks/[id]/TaskDetailClient.tsx'"
check "Task new page"        "test -f 'src/app/(app)/tasks/new/page.tsx'"
check "Templates page"       "test -f 'src/app/(app)/tasks/templates/page.tsx'"
check "Templates client"     "test -f 'src/app/(app)/tasks/templates/TemplatesClient.tsx'"
check "TaskForm component"   "test -f src/app/components/forms/TaskForm.tsx"

echo ""
echo "→ Buyers (Manager + Owner)"
check "Buyers action"        "test -f src/app/actions/buyers.ts"
check "Buyers page"          "test -f 'src/app/(app)/buyers/page.tsx'"
check "Buyers client"        "test -f 'src/app/(app)/buyers/BuyersClient.tsx'"
check "No admin-buyers"      "! test -f src/app/actions/admin-buyers.ts"
check "No admin/buyers dir"  "! test -d 'src/app/(app)/admin/buyers'"

echo ""
echo "→ Input form feed dropdown"
check "Input form feedProducts" "grep -q 'feedProducts' src/app/components/forms/InputReceiptForm.tsx"
check "Input page passes feeds" "grep -q 'feedProducts={' 'src/app/(app)/inputs/page.tsx'"
check "API accepts feedProductId" "grep -q 'feedProductId' src/app/api/inputs/route.ts"
check "Service links feed"      "grep -q 'feedProductId: input.feedProductId' src/server/services/input.service.ts"
check "Schema has pelletSizeMm" "grep -q 'pelletSizeMm' prisma/schema.prisma"
check "Schema has inputReceipts" "grep -q 'inputReceipts' prisma/schema.prisma"

echo ""
echo "→ Admin"
check "Admin dashboard"      "test -f 'src/app/(app)/admin/page.tsx'"
check "Admin users"          "test -f 'src/app/(app)/admin/users/page.tsx'"
check "Admin vendors"        "test -f 'src/app/(app)/admin/vendors/page.tsx'"
check "Admin farms"          "test -f 'src/app/(app)/admin/farms/page.tsx'"
check "Admin feed products"  "test -f 'src/app/(app)/admin/feed-products/page.tsx'"
check "Admin content"        "test -f 'src/app/(app)/admin/content/page.tsx'"

echo ""
echo "→ Docs"
check "README.md"            "test -f README.md"
check "DEPLOY.md"            "test -f DEPLOY.md"
check ".env.example"         "test -f .env.example"

echo ""
echo "→ Environment"
check ".env exists"          "test -f .env"
check "DATABASE_URL set"     "grep -q '^DATABASE_URL=\"postgresql' .env"
check "DIRECT_URL set"       "grep -q '^DIRECT_URL=\"postgresql' .env"
check "AUTH_SECRET set"      "! grep -q 'generate-with' .env"
check "CRON_SECRET set"      "! grep -q 'any-random-string' .env"

echo ""
echo "→ Build artifacts"
check "Prisma client generated" "test -f node_modules/.prisma/client/index.d.ts"
check "No .next cache"          "! test -d .next"

echo ""
echo "════════════════════════════════════════════════════════"
echo "  Result: $PASS passed, $FAIL failed"
if [ $FAIL -gt 0 ]; then
  echo "  Failed checks:"
  for f in "${FAILED[@]}"; do echo "    - $f"; done
  echo ""
  echo "  Send this list — I'll deliver each missing file."
  exit 1
fi
echo "  ✅ Ready to deploy"
echo "════════════════════════════════════════════════════════"