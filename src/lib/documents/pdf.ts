import { drawQr } from './qr';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { describeLine } from '@/lib/finance/juvenile-sale';
import { formatNgn, amountInWords, paymentsWithBalance, receiptNo, type PaymentLike } from './money';

export interface DocFarm { name: string; location: string | null; logoUrl: string | null }
export interface DocSale {
  invoiceNo: string; date: string; dueDate: string; paymentTermsDays: number; status: string; source: string;
  totalAmount: number; paidAmount: number;
  buyer: { name: string; phone: string | null };
  lines: { gradeCode: string; weightKg: number; unitPrice: number; lineTotal: number; priceBasis?: string | null; fishCount?: number | null }[];
  trace: DocTrace;
  /** Signed code for the public verification page (see verify-code.ts). Without it no QR is printed. */
  verifyCode?: string;
}
/** Where the fish came from. `null` fields mean "not recorded" and are printed as such, never left blank. */
export interface DocTrace {
  kind: 'OWN_FARM' | 'EXTERNAL';
  site: string | null; pond: string | null; batchCode: string | null; stocked: string | null;
  harvestDate: string | null; harvestKg: number | null; species: string; form: string;
}
export const DEFAULT_SPECIES = 'African catfish (Clarias gariepinus)';
export interface DocData { farm: DocFarm; sale: DocSale; payments: PaymentLike[]; notes: string[] }
export interface Logo { dataUrl: string; w: number; h: number }

export const TEAL: [number, number, number] = [13, 148, 136];
export const INK: [number, number, number] = [15, 23, 42];
export const MUTED: [number, number, number] = [100, 116, 139];
export const LINE: [number, number, number] = [226, 232, 240];
export const M = 15; // page margin, mm

export const day = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' });
const kg = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const METHOD: Record<string, string> = { CASH: 'Cash', TRANSFER: 'Bank transfer', POS: 'POS', CHEQUE: 'Cheque', MOBILE: 'Mobile money' };
const methodLabel = (m: string) => METHOD[m] ?? m.charAt(0) + m.slice(1).toLowerCase().replace(/_/g, ' ');

const logoCache = new Map<string, Promise<Logo | null>>();

/** Fetch the farm logo and re-encode it as PNG (jsPDF cannot embed WebP). Returns null on any failure: documents still render. */
export function loadLogo(url: string | null | undefined): Promise<Logo | null> {
  if (!url || typeof window === 'undefined') return Promise.resolve(null);
  const hit = logoCache.get(url);
  if (hit) return hit;
  const p = (async (): Promise<Logo | null> => {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 8000);
      const res = await fetch(url, { mode: 'cors', signal: ctrl.signal }).finally(() => clearTimeout(t));
      if (!res.ok) return null;
      const bmp = await createImageBitmap(await res.blob());
      const scale = Math.min(1, 600 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
      c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
      return { dataUrl: c.toDataURL('image/png'), w: c.width, h: c.height };
    } catch { return null; }
  })();
  logoCache.set(url, p);
  p.then(v => { if (!v) logoCache.delete(url); });
  return p;
}

/** Letterhead: the logo on its own row (aspect ratio kept, boxed to 56 x 22 mm), with the farm name and location stacked beneath it. Returns the y below it. */
export function letterhead(doc: jsPDF, farm: DocFarm, logo: Logo | null, maxRight: number, y = 12): number {
  let cy = y + 5;
  if (logo) {
    const k = Math.min(56 / logo.w, 22 / logo.h);
    const w = logo.w * k, h = logo.h * k;
    try { doc.addImage(logo.dataUrl, 'PNG', M, y, w, h); cy = y + h + 6; } catch { /* name only */ }
  }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(...INK);
  const nameLines = (doc.splitTextToSize(farm.name || 'Farm', Math.max(maxRight - M, 30)) as string[]).slice(0, 2);
  doc.text(nameLines, M, cy);
  let bottom = cy + (nameLines.length - 1) * 5.5;
  if (farm.location) {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...MUTED);
    bottom += 5;
    doc.text((doc.splitTextToSize(farm.location, Math.max(maxRight - M, 30)) as string[])[0], M, bottom);
  }
  return bottom + 5;
}

function statusPill(doc: jsPDF, status: string, right: number, y: number) {
  const map: Record<string, { t: string; c: [number, number, number] }> = {
    PAID: { t: 'PAID', c: [22, 163, 74] }, PARTIAL: { t: 'PART PAID', c: [217, 119, 6] }, UNPAID: { t: 'UNPAID', c: [100, 116, 139] },
    OVERDUE: { t: 'OVERDUE', c: [220, 38, 38] },
  };
  const s = map[status] ?? { t: status.replace(/_/g, ' '), c: MUTED };
  doc.setFont('helvetica', 'bold'); doc.setFontSize(8);
  const w = doc.getTextWidth(s.t) + 6;
  doc.setDrawColor(...s.c); doc.setLineWidth(0.4); doc.roundedRect(right - w, y, w, 6, 1.5, 1.5, 'S');
  doc.setTextColor(...s.c); doc.text(s.t, right - w / 2, y + 4.2, { align: 'center' });
}

export function pageFooters(doc: jsPDF, farm: DocFarm, label: string) {
  const n = doc.getNumberOfPages(), W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setDrawColor(...LINE); doc.setLineWidth(0.2); doc.line(M, H - 14, W - M, H - 14);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...MUTED);
    doc.text(`${farm.name} · ${label}`, M, H - 9);
    doc.text(`Page ${i} of ${n}`, W - M, H - 9, { align: 'right' });
  }
}

function kv(doc: jsPDF, label: string, value: string, x: number, y: number, valueRight?: number) {
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...MUTED); doc.text(label, x, y);
  doc.setFont('helvetica', 'bold'); doc.setTextColor(...INK);
  if (valueRight) doc.text(value, valueRight, y, { align: 'right' }); else doc.text(value, x + 30, y);
}


/** Origin and harvest details a buyer (or inspector) needs from the paper copy alone. */
function traceBlock(doc: jsPDF, sale: DocSale, y: number): number {
  const t = sale.trace, R = doc.internal.pageSize.getWidth() - M;
  const NR = 'Not recorded';
  const totalKg = sale.lines.reduce((a, l) => a + l.weightKg, 0);
  const rows: [string, string][] = t.kind === 'OWN_FARM'
    ? [
        ['Farm / site', t.site ?? NR], ['Pond', t.pond ?? NR],
        ['Batch code', t.batchCode ?? NR], ['Stocked', t.stocked ? day(t.stocked) : NR],
        ['Harvest date', t.harvestDate ? day(t.harvestDate) : NR], ['Species', t.species],
        ['Product', `${t.form}, ${kg(totalKg)} kg`], ['Harvest total', t.harvestKg != null ? `${kg(t.harvestKg)} kg live weight` : NR],
      ]
    : [
        ['Supply route', sale.source], ['Species', t.species],
        ['Product', `${t.form}, ${kg(totalKg)} kg`], ['Farm of origin', NR],
      ];
  const H = 10 + Math.ceil(rows.length / 2) * 6 + 2;
  if (y + H > doc.internal.pageSize.getHeight() - 20) { doc.addPage(); y = 20; }
  doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.setFillColor(248, 250, 252);
  doc.roundedRect(M, y, R - M, H, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...MUTED); doc.text('TRACEABILITY', M + 4, y + 6);
  rows.forEach(([label, value], i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const x = M + 4 + col * ((R - M) / 2), yy = y + 12.5 + row * 6;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...MUTED); doc.text(label, x, yy);
    doc.setFont('helvetica', value === NR ? 'italic' : 'bold'); doc.setTextColor(...(value === NR ? MUTED : INK));
    doc.text(doc.splitTextToSize(value, (R - M) / 2 - 36)[0] as string, x + 28, yy);
  });
  return y + H + 8;
}

export function buildInvoicePdf(d: DocData, logo: Logo | null, origin?: string): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), R = W - M;
  const { sale, farm } = d;
  const balance = Math.max(sale.totalAmount - sale.paidAmount, 0);

  let y = Math.max(letterhead(doc, farm, logo, R - 55), 38); // keep the divider below the title, number and status pill even with no logo
  doc.setFont('helvetica', 'bold'); doc.setFontSize(22); doc.setTextColor(...TEAL); doc.text('INVOICE', R, 22, { align: 'right' });
  doc.setFontSize(10); doc.setTextColor(...INK); doc.text(sale.invoiceNo, R, 28.5, { align: 'right' });
  statusPill(doc, sale.status, R, 30);
  doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.line(M, y, R, y);

  // Bill-to (left) and invoice details (right)
  y += 8;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...MUTED); doc.text('BILLED TO', M, y);
  doc.setFontSize(12); doc.setTextColor(...INK); doc.text(sale.buyer.name, M, y + 6);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...MUTED);
  if (sale.buyer.phone) doc.text(sale.buyer.phone, M, y + 11.5);
  const terms = sale.paymentTermsDays > 0 ? `Net ${sale.paymentTermsDays} days` : 'Due on receipt';
  kv(doc, 'Invoice date', day(sale.date), 112, y, R);
  kv(doc, 'Due date', day(sale.dueDate), 112, y + 6, R);
  kv(doc, 'Terms', terms, 112, y + 12, R);
  kv(doc, 'Source', sale.source, 112, y + 18, R);

  autoTable(doc, {
    startY: y + 26,
    head: [['#', 'Description', 'Quantity', 'Unit price', 'Amount']],
    body: sale.lines.map((l, i) => {
      const byFish = l.priceBasis === 'FISH' && !!l.fishCount;
      return [String(i + 1), byFish ? `Live juvenile fish, average ${kg((l.weightKg * 1000) / (l.fishCount as number))} g` : `Live fish, grade ${l.gradeCode}`, byFish ? describeLine(l).qty : `${kg(l.weightKg)} kg`, byFish ? `${formatNgn(l.unitPrice)} per fish` : formatNgn(l.unitPrice), formatNgn(l.lineTotal)];
    }),
    theme: 'plain', margin: { left: M, right: M },
    styles: { fontSize: 9, cellPadding: { top: 3, bottom: 3, left: 2, right: 2 }, textColor: INK, lineColor: LINE, lineWidth: { bottom: 0.2 } },
    headStyles: { fillColor: TEAL, textColor: 255, fontStyle: 'bold', lineWidth: 0 },
    columnStyles: { 0: { cellWidth: 10 }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right', fontStyle: 'bold' } },
    didParseCell: h => { if (h.section === 'head' && h.column.index >= 2) h.cell.styles.halign = 'right'; },
  });
  type WithTable = { lastAutoTable: { finalY: number } };
  y = (doc as unknown as WithTable).lastAutoTable.finalY + 8;

  // Totals (right) and amount in words (left)
  const room = 40;
  if (y + room > doc.internal.pageSize.getHeight() - 20) { doc.addPage(); y = 20; }
  const lx = 118;
  kv(doc, 'Total', formatNgn(sale.totalAmount), lx, y, R);
  kv(doc, 'Amount paid', formatNgn(sale.paidAmount), lx, y + 6.5, R);
  doc.setFillColor(...(balance > 0.005 ? ([254, 242, 242] as [number, number, number]) : ([240, 253, 244] as [number, number, number])));
  doc.roundedRect(lx - 4, y + 11, R - lx + 4, 10, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...INK); doc.text('Balance due', lx, y + 17.3);
  doc.setTextColor(...(balance > 0.005 ? ([185, 28, 28] as [number, number, number]) : ([21, 128, 61] as [number, number, number])));
  doc.text(formatNgn(balance), R - 2, y + 17.3, { align: 'right' });
  doc.setFont('helvetica', 'italic'); doc.setFontSize(8.5); doc.setTextColor(...MUTED);
  doc.text(doc.splitTextToSize(`Total in words: ${amountInWords(sale.totalAmount)}`, 95), M, y + 1);
  y += 28;

  y = traceBlock(doc, sale, y);
  if (sale.verifyCode && origin) y = verifyStrip(doc, `${origin.replace(/\/$/, '')}/verify/${sale.verifyCode}`, y);

  if (d.payments.length) {
    const rows = paymentsWithBalance(sale.totalAmount, d.payments);
    if (y + 20 > doc.internal.pageSize.getHeight() - 20) { doc.addPage(); y = 20; }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...MUTED); doc.text('PAYMENTS RECEIVED', M, y);
    autoTable(doc, {
      startY: y + 2,
      head: [['Date', 'Method', 'Reference', 'Amount', 'Balance after']],
      body: rows.map(p => [day(p.date), methodLabel(p.method), p.reference ?? '', formatNgn(p.amount), formatNgn(p.balanceAfter)]),
      theme: 'plain', margin: { left: M, right: M },
      styles: { fontSize: 8.5, cellPadding: 2, textColor: INK, lineColor: LINE, lineWidth: { bottom: 0.2 } },
      headStyles: { fillColor: [241, 245, 249], textColor: MUTED, fontStyle: 'bold', lineWidth: 0 },
      columnStyles: { 3: { halign: 'right' }, 4: { halign: 'right' } },
      didParseCell: h => { if (h.section === 'head' && h.column.index >= 3) h.cell.styles.halign = 'right'; },
    });
    y = (doc as unknown as WithTable).lastAutoTable.finalY + 8;
  }

  if (d.notes.length) {
    const text = doc.splitTextToSize(d.notes.join('\n\n'), R - M);
    const h = text.length * 4 + 4;
    if (y + h > doc.internal.pageSize.getHeight() - 20) { doc.addPage(); y = 20; }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...MUTED); doc.text(text, M, y);
  }

  pageFooters(doc, farm, `Invoice ${sale.invoiceNo}`);
  return doc;
}

/** One payment receipt on A5, showing what was received and what is still owed. */
/** QR so a buyer or inspector can check the invoice and its origin on the farm's own website. */
function verifyStrip(doc: jsPDF, url: string, y: number): number {
  const R = doc.internal.pageSize.getWidth() - M, S = 26;
  if (y + S + 4 > doc.internal.pageSize.getHeight() - 20) { doc.addPage(); y = 20; }
  doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.rect(M, y, S, S, 'S');
  drawQr(doc, url, M, y, S);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...INK); doc.text('Scan to verify this invoice', M + S + 5, y + 8);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...MUTED);
  doc.text(doc.splitTextToSize('Confirms the invoice is genuine and shows the farm, pond, batch and harvest the fish came from. No prices or personal details are shown.', R - M - S - 5), M + S + 5, y + 13.5);
  return y + S + 8;
}

export function buildReceiptPdf(d: DocData, paymentId: string, logo: Logo | null): jsPDF | null {
  const rows = paymentsWithBalance(d.sale.totalAmount, d.payments);
  const p = rows.find(r => r.id === paymentId);
  if (!p) return null;
  const doc = new jsPDF({ unit: 'mm', format: 'a5' });
  const W = doc.internal.pageSize.getWidth(), R = W - M;
  const { sale, farm } = d;
  const no = receiptNo(sale.invoiceNo, p.n);

  let y = letterhead(doc, farm, logo, R);
  doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.line(M, y, R, y);
  y += 9;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(...TEAL); doc.text('PAYMENT RECEIPT', M, y);
  doc.setFontSize(9); doc.setTextColor(...INK); doc.text(no, R, y, { align: 'right' });

  y += 8;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...MUTED); doc.text('RECEIVED FROM', M, y);
  doc.setFontSize(12); doc.setTextColor(...INK); doc.text(sale.buyer.name, M, y + 6);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...MUTED); doc.text(`Date: ${day(p.date)}`, R, y + 6, { align: 'right' });

  y += 13;
  doc.setFillColor(240, 253, 250); doc.roundedRect(M, y, R - M, 18, 2, 2, 'F');
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...MUTED); doc.text('Amount received', M + 4, y + 6);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(17); doc.setTextColor(...TEAL); doc.text(formatNgn(p.amount), M + 4, y + 14);
  y += 22;
  doc.setFont('helvetica', 'italic'); doc.setFontSize(8.5); doc.setTextColor(...MUTED);
  const words = doc.splitTextToSize(amountInWords(p.amount), R - M);
  doc.text(words, M, y); y += words.length * 4 + 4;

  const line = (label: string, value: string, bold = false) => {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...MUTED); doc.text(label, M, y);
    doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setTextColor(...INK); doc.text(value, R, y, { align: 'right' });
    doc.setDrawColor(...LINE); doc.setLineWidth(0.15); doc.line(M, y + 2, R, y + 2); y += 7;
  };
  line('Payment method', methodLabel(p.method));
  if (p.reference) line('Reference', p.reference);
  line('Invoice', sale.invoiceNo);
  if (sale.trace.kind === 'OWN_FARM') line('Batch', sale.trace.batchCode ?? 'Not recorded');
  line('Invoice total', formatNgn(sale.totalAmount));
  line('Paid to date', formatNgn(sale.totalAmount - p.balanceAfter));
  line('Balance after this payment', formatNgn(p.balanceAfter), true);

  doc.setFont('helvetica', 'italic'); doc.setFontSize(9); doc.setTextColor(...MUTED);
  doc.text('Thank you for your business.', M, y + 6);
  pageFooters(doc, farm, `Receipt ${no}`);
  return doc;
}

export const invoiceFileName = (d: DocData) => `${d.sale.invoiceNo}.pdf`;
export const receiptFileName = (d: DocData, n: number) => `${receiptNo(d.sale.invoiceNo, n)}.pdf`;
