#!/usr/bin/env bash
set -euo pipefail

# ============================================================
# Gusto Ops — End-to-end deployment automation
# ============================================================
# Prerequisites: NEON_API_KEY, VERCEL_TOKEN, GH_TOKEN, CLOUDINARY_* env vars
# Usage: bash deploy.sh
# ============================================================

BLUE='\033[0;34m'; GREEN='\033[0;32m'; RED='\033[0;31m'; YELLOW='\033[0;33m'; NC='\033[0m'
step() { echo -e "\n${BLUE}▶ $1${NC}"; }
ok()   { echo -e "${GREEN}✓ $1${NC}"; }
warn() { echo -e "${YELLOW}⚠ $1${NC}"; }
fail() { echo -e "${RED}✗ $1${NC}"; exit 1; }

# ============================================================
# 1. Preflight — verify secrets and CLIs
# ============================================================
step "Preflight checks"

[ -n "${NEON_API_KEY:-}" ]       || fail "NEON_API_KEY not set. Create at https://console.neon.tech → Account Settings → API Keys"
[ -n "${VERCEL_TOKEN:-}" ]       || fail "VERCEL_TOKEN not set. Create at https://vercel.com/account/tokens"
[ -n "${GH_TOKEN:-}" ]           || fail "GH_TOKEN not set. Create at https://github.com/settings/tokens"
[ -n "${CLOUDINARY_CLOUD_NAME:-}" ] || fail "CLOUDINARY_CLOUD_NAME not set"
[ -n "${CLOUDINARY_API_KEY:-}" ]    || fail "CLOUDINARY_API_KEY not set"
[ -n "${CLOUDINARY_API_SECRET:-}" ] || fail "CLOUDINARY_API_SECRET not set"

command -v node   >/dev/null || fail "Node not installed"
command -v vercel >/dev/null || fail "Vercel CLI not installed (npm i -g vercel@latest)"
command -v neon   >/dev/null || fail "Neon CLI not installed (npm i -g neon)"
command -v gh     >/dev/null || fail "GitHub CLI not installed"

NODE_MAJOR=$(node -v | sed 's/v\([0-9]*\).*/\1/')
[ "$NODE_MAJOR" -ge 20 ] || fail "Node 20+ required (found $(node -v))"

[ -f "package.json" ] || fail "Must run from Gusto-Ops project root (package.json not found)"
grep -q '"next"' package.json || fail "package.json missing 'next' dependency"
ok "All prerequisites met"

# ============================================================
# 2. Verify git state
# ============================================================
step "Verifying git state"

git rev-parse --is-inside-work-tree >/dev/null || fail "Not a git repository"

# Check for the Gitlink that broke the last deploy
if git ls-files -s | grep -q '^160000.*Gusto-Ops'; then
  fail "Nested git repo 'Gusto-Ops' detected as gitlink. Run: git rm --cached Gusto-Ops && rm -rf Gusto-Ops && git commit -m 'Remove nested repo' && bash deploy.sh"
fi

if [ -d ".git" ] && ! git diff-index --quiet HEAD --; then
  warn "Uncommitted changes present. They will be committed automatically."
fi
ok "Git state clean"

# ============================================================
# 3. Provision Neon database
# ============================================================
step "Provisioning Neon database"

export NEON_API_KEY
PROJECT_NAME="gusto-ops-$(date +%Y%m%d-%H%M)"

# Use Neon CLI to create a project (this also creates the default database + role)
NEON_PROJECT_JSON=$(neon projects create --name "$PROJECT_NAME" --output json 2>/dev/null) \
  || fail "Neon project creation failed. Check NEON_API_KEY and account limits."

NEON_PROJECT_ID=$(echo "$NEON_PROJECT_JSON" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).id))")
[ -n "$NEON_PROJECT_ID" ] || fail "Could not parse Neon project ID"

ok "Neon project created: $PROJECT_NAME ($NEON_PROJECT_ID)"

# Fetch both connection strings (pooled + direct)
# Pooled URL is used by the app at runtime
# Direct URL is used by Prisma CLI for migrations
NEON_CONN_JSON=$(neon connection-string --project-id "$NEON_PROJECT_ID" --output json 2>/dev/null) \
  || fail "Could not fetch Neon connection strings"

DATABASE_URL=$(echo "$NEON_CONN_JSON" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const j=JSON.parse(d);console.log(j.connection_uri_pooled||j.pooled||j.uri||'')})")
DIRECT_URL=$(echo "$NEON_CONN_JSON" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const j=JSON.parse(d);console.log(j.connection_uri||j.direct||j.uri||'')})")

# Fallback: Neon CLI sometimes returns only one URI; construct both from project metadata
if [ -z "$DATABASE_URL" ] || [ -z "$DIRECT_URL" ]; then
  warn "Auto-parsing failed — fetching URIs individually"
  DATABASE_URL=$(neon connection-string "$NEON_PROJECT_ID" --pooled 2>/dev/null | tr -d '\r\n')
  DIRECT_URL=$(neon connection-string "$NEON_PROJECT_ID" 2>/dev/null | tr -d '\r\n')
fi

[ -n "$DATABASE_URL" ] || fail "DATABASE_URL empty — check Neon CLI output manually"
[ -n "$DIRECT_URL" ]   || fail "DIRECT_URL empty — check Neon CLI output manually"

ok "Connection strings retrieved"

# ============================================================
# 4. Generate auth secrets
# ============================================================
step "Generating authentication secrets"

AUTH_SECRET=$(openssl rand -base64 32 | tr -d '\n')
CRON_SECRET=$(openssl rand -hex 16)

ok "AUTH_SECRET and CRON_SECRET generated"

# ============================================================
# 5. Write .env.production.local for local verification
# ============================================================
step "Writing production environment file"

cat > .env.production.local <<EOF
DATABASE_URL="$DATABASE_URL"
DIRECT_URL="$DIRECT_URL"
AUTH_SECRET="$AUTH_SECRET"
CRON_SECRET="$CRON_SECRET"
NEXTAUTH_URL="https://gusto-ops.vercel.app"
WHATSAPP_PROVIDER="noop"
WHATSAPP_VERIFY_TOKEN="gusto-verify-$(openssl rand -hex 6)"
WA_TPL_CRITICAL="gusto_critical_alert"
WA_TPL_MISSED="gusto_missed_log"
WA_TPL_DIGEST="gusto_daily_digest"
WA_TPL_OVERDUE="gusto_overdue_invoice"
WA_TPL_GAP="gusto_biomass_gap"
CLOUDINARY_CLOUD_NAME="$CLOUDINARY_CLOUD_NAME"
CLOUDINARY_API_KEY="$CLOUDINARY_API_KEY"
CLOUDINARY_API_SECRET="$CLOUDINARY_API_SECRET"
EOF

chmod 600 .env.production.local
# Make sure it never gets committed
grep -q ".env.production.local" .gitignore || echo ".env.production.local" >> .gitignore

ok ".env.production.local written and gitignored"

# ============================================================
# 6. Run migrations against Neon BEFORE deploying
# ============================================================
step "Applying Prisma migrations to Neon"

# Use DIRECT_URL for migrations (Neon's non-pooled endpoint)
DATABASE_URL="$DIRECT_URL" npx prisma migrate deploy \
  || fail "Prisma migrate deploy failed — check DIRECT_URL and schema"

npx prisma generate >/dev/null 2>&1 || warn "prisma generate had warnings"

ok "Migrations applied, Prisma Client generated"

# ============================================================
# 7. Seed the database (first deploy only)
# ============================================================
step "Seeding initial data"

# Only seed if the User table is empty
USER_COUNT=$(node -e "
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
p.user.count().then(c => { console.log(c); return p.\$disconnect(); });
" 2>/dev/null || echo "-1")

if [ "$USER_COUNT" = "0" ]; then
  DATABASE_URL="$DIRECT_URL" ALLOW_PROD_SEED=1 NODE_ENV=production npx tsx prisma/seed.ts \
    || fail "Seed failed"
  ok "Database seeded (3 demo users)"
elif [ "$USER_COUNT" -gt 0 ]; then
  ok "Database already seeded ($USER_COUNT users) — skipping"
else
  warn "Could not query user count — run seed manually: ALLOW_PROD_SEED=1 npx tsx prisma/seed.ts"
fi

# ============================================================
# 8. Commit everything
# ============================================================
step "Committing changes"

git add -A
if git diff --cached --quiet; then
  ok "Nothing new to commit"
else
  git commit -m "Deploy: automated Neon + Vercel setup $(date +%Y-%m-%d-%H%M)"
  ok "Committed"
fi

# ============================================================
# 9. Ensure GitHub remote exists and push
# ============================================================
step "Pushing to GitHub"

export GH_TOKEN

# If no remote exists, create the repo with gh CLI
if ! git remote get-url origin >/dev/null 2>&1; then
  REPO_NAME="Gusto-Ops"
  GH_USER=$(gh api user -q .login)
  gh repo create "$GH_USER/$REPO_NAME" --private --source=. --remote=origin --push
  ok "GitHub repo created and pushed: $GH_USER/$REPO_NAME"
else
  git push -u origin main 2>&1 | tail -3
  ok "Pushed to existing remote"
fi

GIT_REMOTE=$(git remote get-url origin)
ok "Remote: $GIT_REMOTE"

# ============================================================
# 10. Deploy to Vercel
# ============================================================
step "Deploying to Vercel"

export VERCEL_TOKEN

# Link or create the project (non-interactive)
if [ ! -f ".vercel/project.json" ]; then
  vercel link --yes --token "$VERCEL_TOKEN" >/dev/null 2>&1 \
    || fail "Vercel link failed — check VERCEL_TOKEN"
  ok "Vercel project linked"
fi

# Set environment variables in Vercel (production)
set_vercel_env() {
  local name="$1" value="$2"
  # Remove if exists, then add
  vercel env rm "$name" production --yes --token "$VERCEL_TOKEN" >/dev/null 2>&1 || true
  echo "$value" | vercel env add "$name" production --token "$VERCEL_TOKEN" >/dev/null 2>&1 \
    || fail "Failed to set $name in Vercel"
}

step "Setting Vercel environment variables"

# Load values from .env.production.local
while IFS='=' read -r key value; do
  [ -z "$key" ] && continue
  [[ "$key" =~ ^# ]] && continue
  # Strip surrounding quotes
  value="${value%\"}"; value="${value#\"}"
  if [ "$key" = "NEXTAUTH_URL" ]; then
    # Will set after deploy when we know the URL
    continue
  fi
  set_vercel_env "$key" "$value"
  echo "  set $key"
done < .env.production.local

ok "Environment variables configured in Vercel"

# ============================================================
# 11. Trigger deployment
# ============================================================
step "Triggering production deployment"

DEPLOY_OUTPUT=$(vercel deploy --prod --yes --token "$VERCEL_TOKEN" 2>&1) \
  || { echo "$DEPLOY_OUTPUT"; fail "Vercel deployment failed — check build logs above"; }

DEPLOY_URL=$(echo "$DEPLOY_OUTPUT" | grep -oE 'https://[a-z0-9-]+\.vercel\.app' | head -1)
[ -n "$DEPLOY_URL" ] || fail "Could not parse deployment URL"

ok "Deployed: $DEPLOY_URL"

# ============================================================
# 12. Set NEXTAUTH_URL now that we know the production URL
# ============================================================
step "Setting NEXTAUTH_URL"

set_vercel_env "NEXTAUTH_URL" "$DEPLOY_URL"

# Redeploy so the env var takes effect
vercel deploy --prod --yes --token "$VERCEL_TOKEN" >/dev/null 2>&1
ok "NEXTAUTH_URL set to $DEPLOY_URL and redeployed"

# ============================================================
# 13. Verify health endpoint
# ============================================================
step "Verifying deployment health"

for i in 1 2 3 4 5; do
  HEALTH=$(curl -s -o /dev/null -w "%{http_code}" "$DEPLOY_URL/api/health" || echo "000")
  if [ "$HEALTH" = "200" ]; then
    ok "Health check passed: $DEPLOY_URL/api/health"
    break
  fi
  warn "Health check attempt $i returned $HEALTH — retrying in 10s"
  sleep 10
done

if [ "$HEALTH" != "200" ]; then
  warn "Health endpoint did not return 200 — check Vercel function logs"
  echo "  URL: $DEPLOY_URL/api/health"
fi

# ============================================================
# 14. Write deployment summary
# ============================================================
step "Writing deployment summary"

cat > DEPLOYED.md <<EOF
# Deployment summary

**Deployed at:** $(date -u +"%Y-%m-%d %H:%M UTC")
**Production URL:** $DEPLOY_URL
**Neon project:** $PROJECT_NAME ($NEON_PROJECT_ID)
**Git remote:** $GIT_REMOTE

## Access

- Login page: $DEPLOY_URL/login
- Seed owner: +2348000000001 / 123456
- **Change this PIN immediately** via /settings/pin

## Next steps

1. Change seeded PINs (OWNER, MANAGER, FARM_HAND)
2. Create real users via /admin/users
3. Set up UptimeRobot: monitor $DEPLOY_URL/api/health every 5 min
4. Configure weekly pg_dump backup (see DEPLOY.md §8)
5. Enable WhatsApp — register 5 Meta templates, wait for approval, then set WHATSAPP_PROVIDER=meta in Vercel

## Environment backup

Full environment saved locally in .env.production.local (gitignored).
Copy to your password manager immediately.

## Verify

\`\`\`bash
curl $DEPLOY_URL/api/health
# Expected: {"ok":true,"db":"up","version":"3.0.0"}
\`\`\`
EOF

ok "Summary written to DEPLOYED.md"

# ============================================================
# Done
# ============================================================
echo ""
echo "════════════════════════════════════════════════════════"
echo -e "${GREEN}  Deployment complete${NC}"
echo "════════════════════════════════════════════════════════"
echo ""
echo "  Production URL: $DEPLOY_URL"
echo "  Login:          $DEPLOY_URL/login"
echo "  Owner phone:    +2348000000001"
echo "  Owner PIN:      123456"
echo ""
echo "  ${YELLOW}Immediate actions:${NC}"
echo "    1. Log in and change all 3 seeded PINs"
echo "    2. Save .env.production.local to your password manager"
echo "    3. Verify health: curl $DEPLOY_URL/api/health"
echo ""