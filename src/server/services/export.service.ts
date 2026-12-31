import { prisma } from '@/lib/prisma';
import { toCsv, type Cell, type ExportKind } from '@/lib/export/csv-write';
import { isVoided } from '@/lib/finance/sale-void';

interface Scope { farmId: string; siteIds: string[] }
const MAX_ROWS = 50_000;
const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : '');
const saleScope = (siteIds: string[]) => ({ OR: [{ batch: { pond: { siteId: { in: siteIds } } } }, { referralSiteId: { in: siteIds } }] });

const REV = (status: string) => !['PENDING_APPROVAL', 'REJECTED'].includes(status);
const saleState = (s: { status: string; rejectionReason: string | null }) => isVoided(s) ? 'VOIDED' : s.status;

async function sales(sc: Scope, from: Date, to: Date) {
  const rows = await prisma.sale.findMany({
    where: { buyer: { farmId: sc.farmId }, date: { gte: from, lte: to }, ...saleScope(sc.siteIds) },
    include: { buyer: { select: { name: true } }, batch: { select: { cohortCode: true, pond: { select: { code: true } } } }, lines: { select: { weightKg: true } } },
    orderBy: [{ date: 'asc' }, { invoiceNo: 'asc' }], take: MAX_ROWS,
  });
  return toCsv(
    ['Invoice', 'Date', 'Buyer', 'Type', 'Pond', 'Batch', 'Weight kg', 'Total NGN', 'Paid NGN', 'Balance NGN', 'Terms days', 'Due date', 'Status', 'Counts as revenue', 'Void or reject reason'],
    rows.map((s): Cell[] => [s.invoiceNo, s.date, s.buyer.name, s.saleType, s.batch?.pond.code, s.batch?.cohortCode, s.lines.reduce((a, l) => a + l.weightKg, 0),
      s.totalAmount, s.paidAmount, REV(s.status) ? s.totalAmount - s.paidAmount : 0, s.paymentTermsDays, s.dueDate, saleState(s), REV(s.status), s.rejectionReason]),
  );
}

async function payments(sc: Scope, from: Date, to: Date) {
  const rows = await prisma.payment.findMany({
    where: { date: { gte: from, lte: to }, sale: { buyer: { farmId: sc.farmId }, ...saleScope(sc.siteIds) } },
    include: { sale: { select: { invoiceNo: true, buyer: { select: { name: true } } } } },
    orderBy: [{ date: 'asc' }, { createdAt: 'asc' }], take: MAX_ROWS,
  });
  return toCsv(
    ['Date', 'Invoice', 'Buyer', 'Method', 'Reference', 'Amount NGN', 'Status', 'Reversed on', 'Reversal reason'],
    rows.map((p): Cell[] => [p.date, p.sale.invoiceNo, p.sale.buyer.name, p.method, p.reference, p.amount, p.reversedAt ? 'Reversed (not counted)' : 'Counted', p.reversedAt, p.reverseReason]),
  );
}

async function expenses(sc: Scope, from: Date, to: Date) {
  const rows = await prisma.expense.findMany({
    where: { farmId: sc.farmId, date: { gte: from, lte: to }, OR: [{ siteId: { in: sc.siteIds } }, { siteId: null }] },
    include: { site: { select: { name: true } }, pond: { select: { code: true } }, recordedBy: { select: { name: true } } },
    orderBy: [{ date: 'asc' }, { createdAt: 'asc' }], take: MAX_ROWS,
  });
  return toCsv(
    ['Date', 'Category', 'Site', 'Pond', 'Amount NGN', 'Status', 'Counts as cost', 'Recorded by', 'Note', 'Decision note', 'Receipt photo'],
    rows.map((e): Cell[] => [e.date, e.category, e.site?.name, e.pond?.code, e.amount, e.status, e.status === 'APPROVED', e.recordedBy.name, e.note, e.decisionNote, e.receiptUrl]),
  );
}

async function vendorReceipts(sc: Scope, from: Date, to: Date) {
  const rows = await prisma.inputReceipt.findMany({
    where: { siteId: { in: sc.siteIds }, site: { farmId: sc.farmId }, deliveryDate: { gte: from, lte: to } },
    include: { vendor: { select: { name: true } }, site: { select: { name: true } } },
    orderBy: [{ deliveryDate: 'asc' }, { recordedAt: 'asc' }], take: MAX_ROWS,
  });
  return toCsv(
    ['Delivery date', 'Vendor', 'Site', 'Type', 'Item', 'Quantity', 'Unit', 'Unit price NGN', 'Total NGN', 'Paid NGN', 'Balance NGN', 'Payment status', 'Due date', 'Receipt no', 'Voided', 'Void reason'],
    rows.map((r): Cell[] => [r.deliveryDate, r.vendor.name, r.site.name, r.itemType, r.itemName, r.quantity, r.unit, r.unitPrice, r.totalAmount, r.paidAmount, r.voidedAt ? 0 : r.totalAmount - r.paidAmount, r.paymentStatus, r.dueDate, r.receiptNo, !!r.voidedAt, r.voidReason]),
  );
}

/** Money owed by buyers right now, one row per open invoice. */
async function receivables(sc: Scope, now: Date) {
  const rows = await prisma.sale.findMany({
    where: { buyer: { farmId: sc.farmId }, status: { in: ['UNPAID', 'PARTIAL', 'OVERDUE'] }, ...saleScope(sc.siteIds) },
    include: { buyer: { select: { name: true, phone: true } } },
    orderBy: [{ buyer: { name: 'asc' } }, { dueDate: 'asc' }], take: MAX_ROWS,
  });
  return toCsv(
    ['Buyer', 'Phone', 'Invoice', 'Invoice date', 'Due date', 'Days overdue', 'Total NGN', 'Paid NGN', 'Balance NGN', 'Status'],
    rows.map((s): Cell[] => [s.buyer.name, s.buyer.phone, s.invoiceNo, s.date, s.dueDate, Math.max(0, Math.floor((now.getTime() - s.dueDate.getTime()) / 86_400_000)), s.totalAmount, s.paidAmount, s.totalAmount - s.paidAmount, s.status]),
  );
}

export async function buildExport(kind: ExportKind, sc: Scope, from: Date, to: Date): Promise<string> {
  switch (kind) {
    case 'sales': return sales(sc, from, to);
    case 'payments': return payments(sc, from, to);
    case 'expenses': return expenses(sc, from, to);
    case 'vendor-receipts': return vendorReceipts(sc, from, to);
    case 'receivables': return receivables(sc, new Date());
  }
}

export { day };
