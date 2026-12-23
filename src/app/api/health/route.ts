import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET() {
  try {
    // Uses user.count which goes through $extends retry wrapper.
    // $queryRaw does NOT go through the wrapper — avoid it here.
    await prisma.user.count();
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
