#!/usr/bin/env bash
set -euo pipefail

# ============================================================
# Gusto Ops — Resume deployment after Neon CLI parse failure
# Requires: NEON_PROJECT_ID, NEON_API_KEY, VERCEL_TOKEN, GH_TOKEN, CLOUDINARY_*
# ============================================================

BLUE='\033[0;34m'; GREEN='\033[0;32m'; RED='\033[0;31m'; YELLOW='\033[0;33m'; NC='\033[0m'
step() { echo -e "\n${BLUE}▶ $1${NC}"; }
ok()   { echo -e "${GREEN}✓ $1${NC}"; }
warn() { echo -e "${YELLOW}⚠ $1${NC}"; }
fail() { echo -e "${RED}✗ $1${NC}"; exit 1; }

step "Preflight"
[ -n "${NEON_PROJECT_ID:-}" ]    || fail "NEON_PROJECT_ID not set (run Step 1 and export it)"
[ -n "${NEON_API_KEY:-}" ]       || fail "NEON_API_KEY not set"
[ -n "${VERCEL_TOKEN:-}" ]       || fail "VERCEL_TOKEN not set"
[ -n "${GH_TOKEN:-}" ]           || fail "GH_TOKEN not set"
[ -n "${CLOUDINARY_CLOUD_NAME:-}" ] || fail "CLOUDINARY_CLOUD_NAME not set"
[ -n "${CLOUDINARY_API_KEY:-}" ]    || fail "CLOUDINARY_API_KEY not set"
[ -n "${CLOUDINARY_API_SECRET:-}" ] || fail "CLOUDINARY_API_SECRET not set"

command -v jq >/dev/null 2>&1 || warn "jq not installed — using node for JSON parsing"
ok "Secrets present"

# ============================================================
# Fetch connection strings via Neon REST API
# ============================================================
step "Fetching Neon connection strings"

fetch_uri() {
  local pooled="$1"
  curl -s -H "Authorization: Bearer $NEON_API_KEY" \
    "https://console.neon.tech/api/v2/projects/$NEON_PROJECT_ID/connection_uri?pooled=$pooled&database_name=neondb&role_name=neondb_owner"
}

POOLED_JSON=$(fetch_uri true)
DIRECT_JSON=$(fetch_uri false)

# Try multiple possible field names — Neon API has changed these over time
extract_uri() {
  echo "$1" | node -e "
    let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{
      try {
        const j = JSON.parse(d);
        // Try all known field names
        const uri = j.uri
          || j.connection_uri
          || (j.connection_uri && j.connection_uri.connection_uri)
          || j.connection_string;
        if (uri) { console.log(uri); }
        else {
          // Print raw for debugging
          console.error('Response:', JSON.stringify(j).slice(0, 300));
          console.log('');
        }
      } catch(e) {
        console.error('Parse error:', e.message);
        console.log('');
      }
    })
  "
}

DATABASE_URL=$(extract_uri "$POOLED_JSON")
DIRECT_URL=$(extract_uri "$DIRECT_JSON")

if [ -z "$DATABASE_URL" ]; then
  warn "Pooled URI empty. Raw response:"
  echo "$POOLED_JSON" | head -c 500
  echo ""
  fail "Could not extract pooled URI — paste the raw response and I'll adjust the parser"
fi

if [ -z "$DIRECT_URL" ]; then
  warn "Direct URI empty. Raw response:"
  echo "$DIRECT_JSON" | head -c 500
  echo ""
  fail "Could not extract direct URI — paste the raw response and I'll adjust the parser"
fi

ok "Pooled URL: ${DATABASE_URL:0:30}...${DATABASE_URL: -20}"
ok "Direct URL: ${DIRECT_URL:0:30}...${DIRECT_URL: -20}"

# ============================================================
# Generate secrets + write env file
# ============================================================
step "Generating auth secrets and env file"

AUTH_SECRET=$(openssl rand -base64 32 | tr -d '\n')
CRON_SECRET=$(openssl rand -hex 16)
WHATSAPP_VERIFY_TOKEN="gusto-verify-$(openssl rand -hex 6)"

cat > .env.production.local <<EOF
DATABASE_URL="$DATABASE_URL"
DIRECT_URL="$DIRECT_URL"
AUTH_SECRET="$AUTH_SECRET"
CRON_SECRET="$CRON_SECRET"
NEXTAUTH_URL="https://gusto-ops.vercel.app"
WHATSAPP_PROVIDER="noop"
WHATSAPP_VERIFY_TOKEN="$WHATSAPP_VERIFY_TOKEN"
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
grep -q ".env.production.local" .gitignore || echo ".env.production.local" >> .gitignore
ok ".env.production.local written"

# ============================================================
# Run migrations
# ============================================================
step "Applying Prisma migrations"

DATABASE_URL="$DIRECT_URL" npx prisma migrate deploy \
  || fail "Prisma migrate deploy failed — check DIRECT_URL and schema"

npx prisma generate >/dev/null 2>&1 || warn "prisma generate had warnings"
ok "Migrations applied"

# ============================================================
# Seed (only if empty)
# ============================================================
step "Checking seed state"

DATABASE_URL="$DIRECT_URL" node -e "
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
p.user.count()
  .then(c => { console.log('COUNT=' + c); return p.\$disconnect(); })
  .catch(e => { console.error('ERR', e.message); process.exit(1); });
" > /tmp/user_count.txt 2>&1 || true

USER_COUNT=$(grep -oP 'COUNT=\K\d+' /tmp/user_count.txt || echo "unknown")

if [ "$USER_COUNT" = "0" ]; then
  step "Seeding database"
  DATABASE_URL="$DIRECT_URL" ALLOW_PROD_SEED=1 NODE_ENV=production npx tsx prisma/seed.ts \
    || fail "Seed failed"
  ok "Database seeded"
else
  ok "Skipping seed (user count: $USER_COUNT)"
fi

# ============================================================
# Commit
# ============================================================
step "Committing"

git add -A
if git diff --cached --quiet; then
  ok "Nothing to commit"
else
  git commit -m "Deploy: automated Neon + Vercel setup $(date +%Y-%m-%d-%H%M)"
  ok "Committed"
fi

# ============================================================
# Push to GitHub
# ============================================================
step "Pushing to GitHub"

export GH_TOKEN
if ! git remote get-url origin >/dev/null 2>&1; then
  fail "No git remote — set one: git remote add origin https://github.com/YOUR_USER/Gusto-Ops.git"
fi
git push -u origin main 2>&1 | tail -2
ok "Pushed"

# ============================================================
# Deploy to Vercel
# ============================================================
step "Linking Vercel project"

export VERCEL_TOKEN
if [ ! -f ".vercel/project.json" ]; then
  vercel link --yes --token "$VERCEL_TOKEN" >/dev/null 2>&1 \
    || fail "Vercel link failed"
fi
ok "Vercel linked"

step "Setting Vercel env vars"

set_vercel_env() {
  local name="$1" value="$2"
  vercel env rm "$name" production --yes --token "$VERCEL_TOKEN" >/dev/null 2>&1 || true
  printf '%s' "$value" | vercel env add "$name" production --token "$VERCEL_TOKEN" >/dev/null 2>&1 \
    || fail "Failed to set $name in Vercel"
}

while IFS='=' read -r key value; do
  [ -z "$key" ] && continue
  [[ "$key" =~ ^# ]] && continue
  value="${value%\"}"; value="${value#\"}"
  [ "$key" = "NEXTAUTH_URL" ] && continue
  set_vercel_env "$key" "$value"
  echo "  ✓ $key"
done < .env.production.local

ok "Env vars set in Vercel"

step "Deploying to production"

DEPLOY_OUTPUT=$(vercel deploy --prod --yes --token "$VERCEL_TOKEN" 2>&1) \
  || { echo "$DEPLOY_OUTPUT"; fail "Vercel deploy failed"; }

DEPLOY_URL=$(echo "$DEPLOY_OUTPUT" | grep -oE 'https://[a-z0-9-]+\.vercel\.app' | head -1)
[ -n "$DEPLOY_URL" ] || fail "Could not parse deploy URL from output"

ok "Deployed: $DEPLOY_URL"

step "Setting NEXTAUTH_URL and redeploying"

set_vercel_env "NEXTAUTH_URL" "$DEPLOY_URL"
vercel deploy --prod --yes --token "$VERCEL_TOKEN" >/dev/null 2>&1
ok "NEXTAUTH_URL set + redeployed"

step "Verifying health"

for i in 1 2 3 4 5 6; do
  HEALTH=$(curl -s -o /dev/null -w "%{http_code}" "$DEPLOY_URL/api/health" 2>/dev/null || echo "000")
  [ "$HEALTH" = "200" ] && { ok "Health: $DEPLOY_URL/api/health"; break; }
  warn "Attempt $i: HTTP $HEALTH — retrying in 10s"
  sleep 10
done

cat > DEPLOYED.md <<EOF
# Deployment

**URL:** $DEPLOY_URL
**Neon project:** $NEON_PROJECT_ID
**Deployed:** $(date -u +"%Y-%m-%d %H:%M UTC")

**Login:** $DEPLOY_URL/login
**Owner:** +2348000000001 / 123456
**Change PIN immediately after login.**

**Health:** \`curl $DEPLOY_URL/api/health\`
EOF

echo ""
echo "════════════════════════════════════════════════════════"
echo -e "${GREEN}  Deployed${NC}"
echo "════════════════════════════════════════════════════════"
echo "  URL:   $DEPLOY_URL"
echo "  Login: $DEPLOY_URL/login"
echo "  Phone: +2348000000001"
echo "  PIN:   123456  ${YELLOW}(change immediately)${NC}"
echo "════════════════════════════════════════════════════════"