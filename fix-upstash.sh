#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "▶ Fixing rate-limit.ts..."

cat > src/lib/rate-limit.ts << 'EOF_RL'
import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';

let redis: Redis | null = null;
const limiters = new Map<string, Ratelimit>();

function getLimiter(limit: number, windowMs: number): Ratelimit | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (!url || !token) {
    return null;
  }

  if (!redis) {
    try {
      redis = new Redis({ url, token });
    } catch (e) {
      console.error('[rate-limit] Failed to initialize Upstash Redis', e);
      return null;
    }
  }

  const key = `${limit}:${windowMs}`;
  let l = limiters.get(key);
  if (!l) {
    l = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(limit, `${windowMs} ms`),
      analytics: false,
      prefix: 'rl',
    });
    limiters.set(key, l);
  }
  return l;
}

export async function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<{ ok: boolean; remaining: number }> {
  const limiter = getLimiter(limit, windowMs);
  
  if (!limiter) {
    // Fail open if Upstash is not configured
    return { ok: true, remaining: limit };
  }
  
  try {
    const result = await limiter.limit(key);
    return { ok: result.success, remaining: result.remaining };
  } catch (e) {
    console.error('[rate-limit] Redis error', e);
    // Fail open if Redis is down
    return { ok: true, remaining: limit };
  }
}
EOF_RL

echo "▶ Running typecheck..."
if npm run typecheck; then
  echo "✓ Fixed. You can now commit and merge."
else
  echo "✗ Typecheck failed."
  exit 1
fi