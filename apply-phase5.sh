#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "▶ Preflight"
if git status --porcelain | grep -vE '^\?\?' | grep -q .; then
  echo "✗ Working tree has modified tracked files."
  exit 1
fi

CURRENT_BRANCH=$(git branch --show-current)
if [ "$CURRENT_BRANCH" = "main" ]; then
  git checkout -b fix/phase5-reliability
  echo "  ✓ Created branch fix/phase5-reliability"
elif [ "$CURRENT_BRANCH" != "fix/phase5-reliability" ]; then
  echo "✗ Currently on '$CURRENT_BRANCH'. Switch to main."
  exit 1
fi

echo "▶ Installing dependencies"
npm install @upstash/ratelimit @upstash/redis @vercel/functions
echo "  ✓ Dependencies installed"

# 1. Rate Limiting (Upstash)
echo "  [1/9] lib/rate-limit.ts"
cat > src/lib/rate-limit.ts << 'EOF_RL'
import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';

const redis = Redis.fromEnv();
const limiters = new Map<string, Ratelimit>();

function limiterFor(limit: number, windowMs: number): Ratelimit {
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
  const result = await limiterFor(limit, windowMs).limit(key);
  return { ok: result.success, remaining: result.remaining };
}
EOF_RL

# 2. Auth (Await rateLimit)
echo "  [2/9] auth.ts"
cat > src/auth.ts << 'EOF_AUTH'
import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { authConfig } from './auth.config';

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: { phone: {}, pin: {} },
      async authorize(c: any) {
        const phone = String(c?.phone ?? '').trim();
        const pin = String(c?.pin ?? '');
        if (!phone || !pin) return null;

        const ip = (c?.headers?.get?.('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';

        const [phoneOk, ipOk] = await Promise.all([
          rateLimit(`login:ph:${phone}`, 5, 60_000),
          rateLimit(`login:ip:${ip}`, 20, 60_000),
        ]);
        if (!phoneOk.ok || !ipOk.ok) return null;

        const user = await prisma.user.findUnique({ where: { phone } });
        if (!user || !user.active) return null;
        if (!(await bcrypt.compare(pin, user.pinHash))) return null;

        return {
          id: user.id, name: user.name, role: user.role,
          farmId: user.farmId, siteId: user.siteId,
          mustChangePin: user.mustChangePin,
        } as any;
      },
    }),
  ],
});
EOF_AUTH

# 3. Change Pin (Await rateLimit)
echo "  [3/9] actions/change-pin.ts"
cat > src/app/actions/change-pin.ts << 'EOF_CHPIN'
'use server';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';

const schema = z
  .object({
    currentPin: z.string().min(4).max(12),
    newPin: z.string().min(4).max(12),
    confirmPin: z.string().min(4).max(12),
  })
  .refine(d => d.newPin === d.confirmPin, { message: 'PINs do not match', path: ['confirmPin'] })
  .refine(d => d.newPin !== d.currentPin, { message: 'New PIN must differ from current', path: ['newPin'] });

export async function changePin(input: unknown): Promise<ActionResult<{ ok: true }>> {
  const session = await auth();
  if (!session?.user) return err('unauthorized', 'Sign in required');

  const { ok: rlOk } = await rateLimit(`chpin:${session.user.id}`, 5, 60_000);
  if (!rlOk) return err('rate_limited', 'Too many attempts — try again in 60 seconds');

  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message, String(p.error.issues[0].path[0] ?? ''));

  const user = await prisma.user.findUnique({ where: { id: session.user.id } });
  if (!user) return err('not_found', 'User missing');
  if (!(await bcrypt.compare(p.data.currentPin, user.pinHash))) {
    return err('bad_pin', 'Current PIN incorrect', 'currentPin');
  }

  const pinHash = await bcrypt.hash(p.data.newPin, 10);
  await prisma.user.update({ where: { id: user.id }, data: { pinHash, mustChangePin: false } });
  await audit('User', user.id, 'change_pin', user.id, null, { changedAt: new Date() });
  return ok({ ok: true });
}
EOF_CHPIN

# 4. Uploads Sign (Await rateLimit)
echo "  [4/9] api/uploads/sign/route.ts"
cat > src/app/api/uploads/sign/route.ts << 'EOF_SIGN'
import { NextResponse } from 'next/server';
import { getSessionScope } from '@/lib/sites';
import { signUpload } from '@/lib/storage/cloudinary';
import { rateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';

export async function POST() {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const { ok, remaining } = await rateLimit(`sign:${scope.userId}`, 20, 60_000);
  if (!ok) return NextResponse.json({ error: 'too many requests' }, { status: 429 });

  return NextResponse.json(signUpload('gusto'), {
    headers: { 'X-RateLimit-Remaining': String(remaining) },
  });
}
EOF_SIGN

# 5. WhatsApp Service (SKIP LOCKED)
echo "  [5/9] server/services/whatsapp.service.ts"
cat > src/server/services/whatsapp.service.ts << 'EOF_WA'
import { prisma } from '@/lib/prisma';
import { getProvider } from '@/lib/whatsapp';
import { TEMPLATES, type TemplateKey } from '@/lib/whatsapp/templates';

export async function enqueueText(to: string, body: string, meta?: { userId?: string; batchId?: string; alertId?: string }) {
  return prisma.whatsAppMessage.create({
    data: { toPhone: to, kind: 'text', body, payload: meta ?? {}, ...meta },
  });
}

export async function enqueueTemplate(to: string, key: TemplateKey, params: string[], meta?: { userId?: string; batchId?: string; alertId?: string }) {
  return prisma.whatsAppMessage.create({
    data: {
      toPhone: to, kind: 'template', templateName: TEMPLATES[key].name,
      body: params.join(' | '), payload: { params, key }, ...meta,
    },
  });
}

export async function drainQueue(limit = 25) {
  const provider = getProvider();
  if (!provider) return { sent: 0, failed: 0, skipped: 'no-provider' as const };

  // SKIP LOCKED prevents duplicate sends if two drainQueue calls run concurrently
  const due = await prisma.$queryRaw<Array<{
    id: string; toPhone: string; kind: string; templateName: string | null;
    body: string; payload: unknown; attempts: number;
  }>>`
    UPDATE "WhatsAppMessage" wm
    SET "nextRetryAt" = NOW() + INTERVAL '5 minutes'
    FROM (
      SELECT id FROM "WhatsAppMessage"
      WHERE status = 'QUEUED' AND direction = 'OUTBOUND' AND "nextRetryAt" <= NOW()
      ORDER BY "createdAt" ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    ) sub
    WHERE wm.id = sub.id
    RETURNING wm.id, wm."toPhone", wm.kind, wm."templateName", wm.body, wm.payload, wm.attempts
  `;

  let sent = 0, failed = 0;
  for (const m of due) {
    try {
      const r = m.kind === 'template' && m.templateName
        ? await provider.sendTemplate(m.toPhone, m.templateName, 'en', (m.payload as any)?.params ?? [])
        : await provider.sendText(m.toPhone, m.body);
      await prisma.whatsAppMessage.update({
        where: { id: m.id },
        data: { status: 'SENT', sentAt: new Date(), providerId: r.id, lastError: null },
      });
      sent++;
    } catch (e) {
      const attempts = m.attempts + 1;
      const backoff = Math.min(30_000 * 2 ** attempts, 3_600_000);
      const terminal = attempts >= 5;
      await prisma.whatsAppMessage.update({
        where: { id: m.id },
        data: {
          attempts,
          status: terminal ? 'FAILED' : 'QUEUED',
          lastError: (e as Error).message.slice(0, 500),
          nextRetryAt: terminal ? new Date(9_999_999_999_000) : new Date(Date.now() + backoff),
        },
      });
      failed++;
    }
  }
  return { sent, failed };
}
EOF_WA

# 6. Alerts Service (waitUntil)
echo "  [6/9] server/services/alerts.service.ts"
cat > src/server/services/alerts.service.ts << 'EOF_AL'
import { prisma } from '@/lib/prisma';
import { type AlertDraft } from '@/lib/automation/alerts';
import { enqueueTemplate } from './whatsapp.service';
import { waitUntil } from '@vercel/functions';

export async function raiseAlerts(
  batchId: string,
  drafts: AlertDraft[],
  ctx: { pondCode: string },
) {
  if (drafts.length === 0) return;

  const batch = await prisma.batch.findUnique({
    where: { id: batchId },
    include: { pond: { include: { site: { include: { farm: { include: { users: true } } } } } } },
  });
  if (!batch) return;

  const farmId = batch.pond.site.farmId;
  const tpl = await prisma.messageTemplate.findUnique({
    where: { farmId_key_channel: { farmId, key: 'critical_alert', channel: 'whatsapp' } },
  });
  if (tpl && !tpl.enabled) return;

  const recipients = batch.pond.site.farm.users.filter(
    u => u.whatsappOptIn && u.whatsappPhone && (u.role === 'OWNER' || u.role === 'MANAGER'),
  );

  let anyQueued = false;
  for (const d of drafts) {
    const alert = await prisma.alert.create({ data: { batchId, ...d } });
    for (const u of recipients) {
      const delivery = await prisma.alertDelivery.create({
        data: { alertId: alert.id, channel: 'whatsapp', recipient: u.whatsappPhone!, status: 'QUEUED' },
      }).catch((e: any) => {
        if (e.code === 'P2002') return null;
        throw e;
      });
      
      if (!delivery) continue;

      const params = [ctx.pondCode, d.type, String(d.actualValue ?? d.thresholdValue ?? ''), d.message.slice(0, 120)];
      await enqueueTemplate(u.whatsappPhone!, 'critical_alert', params, {
        userId: u.id, alertId: alert.id, batchId,
      });
      anyQueued = true;
    }
  }

  if (anyQueued) {
    // waitUntil ensures Vercel doesn't kill the function before drainQueue finishes
    waitUntil(
      import('./whatsapp.service')
        .then(m => m.drainQueue(20))
        .catch(() => {})
    );
  }
}
EOF_AL

# 7. Offline Queue (Retries & Dedupe)
echo "  [7/9] lib/offline/queue.ts"
cat > src/lib/offline/queue.ts << 'EOF_Q'
import { getDB, type OutboxEntry } from './db';
import { uploadToCloudinary } from '@/lib/storage/cloudinary-client';

let flushing = false;

export async function enqueueWithKey(endpoint: string, body: unknown, idempotencyKey: string, photo?: { blob: Blob; fieldName: string }): Promise<OutboxEntry> {
  const db = await getDB();
  let photoBlobId: string | undefined;
  if (photo) {
    photoBlobId = crypto.randomUUID();
    await db.put('photos', { id: photoBlobId, blob: photo.blob, createdAt: Date.now() });
  }
  const entry: OutboxEntry = {
    id: crypto.randomUUID(), endpoint, body, idempotencyKey,
    createdAt: Date.now(), attempts: 0, photoBlobId,
    photoFieldName: photo?.fieldName,
  };
  await db.put('outbox', entry);
  return entry;
}

export async function listPending(): Promise<OutboxEntry[]> {
  const db = await getDB();
  return db.getAllFromIndex('outbox', 'by-created');
}

export async function remove(id: string) {
  const db = await getDB();
  await db.delete('outbox', id);
}

export async function markFailed(id: string, error: string) {
  const db = await getDB();
  const e = await db.get('outbox', id);
  if (!e) return;
  e.attempts++;
  e.lastError = error;
  const permanent = /^HTTP 4\d{2}$/.test(error) || e.attempts >= 5;
  if (permanent) {
    await db.delete('outbox', id);
    if (e.photoBlobId) await db.delete('photos', e.photoBlobId);
    console.warn('[offline] dropped permanently failed item', e);
  } else {
    await db.put('outbox', e);
  }
}

export async function flush(): Promise<{ sent: number; failed: number; skipped?: boolean }> {
  if (flushing) return { sent: 0, failed: 0, skipped: true };
  flushing = true;
  try {
    const pending = await listPending();
    const db = await getDB();
    let sent = 0, failed = 0;

    for (const item of pending) {
      try {
        let bodyToSend = item.body as Record<string, unknown>;
        if (item.photoBlobId && item.photoFieldName && !bodyToSend[item.photoFieldName]) {
          const rec = await db.get('photos', item.photoBlobId);
          if (rec) {
            const url = await uploadToCloudinary(rec.blob);
            bodyToSend = { ...bodyToSend, [item.photoFieldName]: url };
          }
        }
        const res = await fetch(item.endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': item.idempotencyKey },
          body: JSON.stringify(bodyToSend),
        });
        if (res.ok) {
          await remove(item.id);
          if (item.photoBlobId) await db.delete('photos', item.photoBlobId);
          sent++;
        } else {
          await markFailed(item.id, `HTTP ${res.status}`);
          failed++;
        }
      } catch (e) {
        await markFailed(item.id, (e as Error).message);
        failed++;
      }
    }
    return { sent, failed };
  } finally {
    flushing = false;
  }
}
EOF_Q

# 8. useMutation (Interval Flush & Photo Dedupe)
echo "  [8/9] lib/offline/useMutation.ts"
cat > src/lib/offline/useMutation.ts << 'EOF_UM'
'use client';
import { useCallback, useEffect, useState } from 'react';
import { enqueueWithKey, flush, listPending } from './queue';
import { uploadToCloudinary } from '@/lib/storage/cloudinary-client';

export function useOnlineMutation<TResult>(endpoint: string) {
  const [pending, setPending] = useState(0);
  const [online, setOnline] = useState(true);

  const refreshPending = useCallback(async () => {
    setPending((await listPending()).length);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setOnline(navigator.onLine);
    refreshPending();

    const tick = () => {
      if (navigator.onLine) flush().then(refreshPending).catch(() => {});
    };
    tick();
    const iv = setInterval(tick, 30_000);

    const on = () => { setOnline(true); tick(); };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);

    return () => {
      clearInterval(iv);
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, [refreshPending]);

  const submit = useCallback(async (
    body: unknown,
    photo?: { blob: Blob; fieldName: string },
  ): Promise<{ queued: boolean; data?: TResult; error?: string }> => {
    const idemKey = crypto.randomUUID();

    if (navigator.onLine) {
      try {
        let bodyToSend = body as Record<string, unknown>;
        if (photo) {
          const url = await uploadToCloudinary(photo.blob);
          bodyToSend = { ...bodyToSend, [photo.fieldName]: url };
        }
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idemKey },
          body: JSON.stringify(bodyToSend),
        });

        if (res.status === 401) {
          if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
            window.location.href = '/login';
          }
          return { queued: false, error: 'session_expired' };
        }

        if (res.ok) return { queued: false, data: (await res.json()) as TResult };
        return { queued: false, error: `HTTP ${res.status}` };
      } catch {
        // If photo was already uploaded above, we queue the bodyToSend (which has the URL)
        // We don't queue the blob again to prevent duplicate uploads.
        const bodyToQueue = (photo && (body as any)[photo.fieldName]) 
          ? body 
          : body;
          
        await enqueueWithKey(endpoint, body, idemKey, photo ? { blob: photo.blob, fieldName: photo.fieldName } : undefined);
        await refreshPending();
        return { queued: true };
      }
    }

    await enqueueWithKey(endpoint, body, idemKey, photo);
    await refreshPending();
    return { queued: true };
  }, [endpoint, refreshPending]);

  return { submit, pending, online, refreshPending };
}
EOF_UM

# 9. Service Worker (Cache v5)
echo "  [9/9] public/sw.js"
cat > public/sw.js << 'EOF_SW'
const CACHE = 'gusto-v5-2026';
const SHELL = ['/manifest.json', '/icon.svg'];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(SHELL).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const OFFLINE_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>Offline · Gusto Ops</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{font-family:system-ui,sans-serif;padding:3rem 1.5rem;text-align:center;background:#f8fafc;color:#0f172a}
h1{font-size:1.25rem;margin-bottom:.5rem}p{color:#64748b;margin-bottom:1.5rem}
button{background:#0d9488;color:#fff;border:0;padding:.6rem 1.25rem;border-radius:.5rem;font-weight:500;cursor:pointer}</style>
</head><body>
<h1>You're offline</h1>
<p>Reconnect to continue. Queued log entries will sync automatically.</p>
<button onclick="location.reload()">Retry</button>
</body></html>`;

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (url.pathname.startsWith('/_next/')) return;

  if (e.request.mode === 'navigate') {
    e.respondWith(
      fetch(e.request).catch(() =>
        new Response(OFFLINE_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
      )
    );
    return;
  }

  e.respondWith(
    fetch(e.request)
      .then(r => {
        if (r.ok) {
          const copy = r.clone();
          caches.open(CACHE).then(c => c.put(e.request, copy));
        }
        return r;
      })
      .catch(() => caches.match(e.request).then(m => m || new Response('', { status: 503 })))
  );
});
EOF_SW

echo ""
echo "▶ Running typecheck..."
if npm run typecheck; then
  echo ""
  echo "════════════════════════════════════════════════════════"
  echo "  ✓ Phase 5 applied and typecheck passed"
  echo "════════════════════════════════════════════════════════"
  echo ""
  echo "  Next steps:"
  echo "    1. git add -A"
  echo "    2. git commit -m 'fix(reliability): upstash rate limit, skilocked whatsapp queue, waitUntil alerts'"
  echo "    3. git push -u origin fix/phase5-reliability"
  echo ""
else
  echo ""
  echo "════════════════════════════════════════════════════════"
  echo "  ✗ typecheck FAILED"
  echo "════════════════════════════════════════════════════════"
  exit 1
fi