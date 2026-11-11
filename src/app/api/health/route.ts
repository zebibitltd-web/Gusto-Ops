import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET() {
  try {
    // Uses user.count which goes through $extends retry wrapper.
    // $queryRaw does NOT go through the wrapper — avoid it here.
    const userCount = await prisma.user.count();
    return NextResponse.json(
      {
        ok: true,
        db: 'up',
        version: '3.0.0',
        userCount,
        ts: new Date().toISOString(),
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (e) {
    const err = e as { message?: string; code?: string; name?: string };
    return NextResponse.json(
      {
        ok: false,
        db: 'down',
        error: err.message ?? String(e),
        code: err.code ?? null,
        name: err.name ?? null,
      },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
