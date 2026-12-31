import { NextResponse } from 'next/server';
import { getSessionScope } from '@/lib/sites';
import { audit } from '@/lib/audit';
import { buildExport } from '@/server/services/export.service';
import { isExportKind, parseRange } from '@/lib/export/csv-write';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Manager/Owner only. GET /api/exports/<sales|payments|expenses|vendor-receipts|receivables>?from=yyyy-mm-dd&to=yyyy-mm-dd */
export async function GET(req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const scope = await getSessionScope();
  if (!scope) return new NextResponse('Unauthorized', { status: 401 });
  if (scope.role === 'FARM_HAND') return new NextResponse('Forbidden', { status: 403 });
  const { kind } = await params;
  if (!isExportKind(kind)) return new NextResponse('Unknown export', { status: 404 });

  const q = new URL(req.url).searchParams;
  const range = parseRange(q.get('from'), q.get('to'));
  if (!range.ok) return new NextResponse(range.message, { status: 400 });

  const csv = await buildExport(kind, scope, range.from, range.to);
  await audit('Export', kind, 'export', scope.userId, null, { from: range.fromKey, to: range.toKey }).catch(() => undefined);
  const name = kind === 'receivables' ? `receivables-${range.toKey}` : `${kind}-${range.fromKey}-to-${range.toKey}`;
  return new NextResponse(csv, {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="gusto-${name}.csv"`, 'Cache-Control': 'no-store' },
  });
}
