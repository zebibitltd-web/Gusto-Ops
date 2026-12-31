import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { findMissingRuns } from '@/server/services/cron-watch.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(req: Request) {
  // ?check=cron answers 503 when a scheduled job has not run. Point an uptime monitor (UptimeRobot, BetterStack) at it.
  const wantCron = new URL(req.url).searchParams.get('check') === 'cron';
  try {
    // Uses user.count which goes through $extends retry wrapper.
    // $queryRaw does NOT go through the wrapper — avoid it here.
    await prisma.user.count();
    if (wantCron) {
      const missing = await findMissingRuns();
      const stale = missing.length > 0 && (await prisma.cronRun.count()) > 0;
      if (stale) {
        return NextResponse.json({ ok: false, db: 'up', cron: 'stale', missing: missing.map(m => m.label) }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
      }
    }
    return NextResponse.json(
      {
        ok: true,
        db: 'up',
        version: '3.0.0',
        ts: new Date().toISOString(),
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (e) {
    console.error('[health] database check failed:', e);
    return NextResponse.json(
      {
        ok: false,
        db: 'down',
      },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
