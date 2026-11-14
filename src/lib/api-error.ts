import { NextResponse } from 'next/server';

export function apiError(e: unknown): NextResponse {
  const err = e as { status?: number; message?: string; code?: string };
  if (err?.status && err.status >= 400 && err.status < 500) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  if (err?.code === 'P2002') return NextResponse.json({ error: 'conflict' }, { status: 409 });
  if (err?.code === 'P2003') return NextResponse.json({ error: 'constraint_failed' }, { status: 400 });
  if (err?.code === 'P2025') return NextResponse.json({ error: 'not_found' }, { status: 404 });
  if (err?.code?.startsWith?.('P2')) return NextResponse.json({ error: 'database_error' }, { status: 500 });
  
  console.error('[api] unhandled error:', e);
  return NextResponse.json({ error: 'internal_error' }, { status: 500 });
}
