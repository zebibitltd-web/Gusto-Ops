import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { letterhead, pageFooters, TEAL, INK, MUTED, LINE, M, day, type DocFarm, type Logo } from './pdf';
import { formatNgn } from './money';
import type { StmtRow, Aging } from '@/lib/finance/statement';

export interface StatementData {
  farm: DocFarm; buyer: { name: string; phone: string | null };
  asOf: string; from: string; opening: number; rows: StmtRow[]; closing: number; aging: Aging;
}

/** Customer statement (A4): what was invoiced, what was paid, what is still owed and how old it is. */
export function buildStatementPdf(d: StatementData, logo: Logo | null): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), R = W - M;
  let y = letterhead(doc, d.farm, logo, R - 55);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(22); doc.setTextColor(...TEAL); doc.text('STATEMENT', R, 22, { align: 'right' });
  doc.setFontSize(9); doc.setFont('helvetica', 'normal'); doc.setTextColor(...MUTED);
  doc.text(`As of ${day(d.asOf)}`, R, 28.5, { align: 'right' });
  doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.line(M, y, R, y);

  y += 8;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...MUTED); doc.text('ACCOUNT OF', M, y);
  doc.setFontSize(12); doc.setTextColor(...INK); doc.text(d.buyer.name, M, y + 6);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...MUTED);
  if (d.buyer.phone) doc.text(d.buyer.phone, M, y + 11.5);
  doc.text(`Period from ${day(d.from)}`, R, y + 6, { align: 'right' });

  // Balance due box
  y += 18;
  doc.setFillColor(d.closing > 0.004 ? 254 : 240, d.closing > 0.004 ? 242 : 253, d.closing > 0.004 ? 242 : 250);
  doc.roundedRect(M, y, R - M, 16, 2, 2, 'F');
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...MUTED); doc.text('Balance due', M + 4, y + 6.5);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(...(d.closing > 0.004 ? [185, 28, 28] as [number, number, number] : TEAL));
  doc.text(formatNgn(Math.max(d.closing, 0)), M + 4, y + 13);
  y += 22;

  const money = (n: number) => (n === 0 ? '' : formatNgn(n));
  const body: (string | { content: string; styles?: object })[][] = [];
  if (Math.abs(d.opening) > 0.004) body.push([day(d.from), { content: 'Balance brought forward', styles: { fontStyle: 'italic' } }, '', '', formatNgn(d.opening)]);
  for (const r of d.rows) body.push([day(r.date), r.text, money(r.debit), money(r.credit), formatNgn(r.balance)]);
  if (body.length === 0) body.push(['', { content: 'No activity in this period', styles: { fontStyle: 'italic' } }, '', '', formatNgn(0)]);
  autoTable(doc, {
    startY: y, margin: { left: M, right: M },
    head: [['Date', 'Description', 'Invoiced', 'Paid', 'Balance']], body,
    styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 2, textColor: INK, lineColor: LINE },
    headStyles: { fillColor: TEAL, textColor: 255, fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 24 }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right', fontStyle: 'bold' } },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  const after = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y;
  let ay = after + 10;
  if (ay + 30 > doc.internal.pageSize.getHeight() - 20) { doc.addPage(); ay = 20; }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...MUTED); doc.text('HOW OLD THE UNPAID BALANCE IS', M, ay);
  autoTable(doc, {
    startY: ay + 3, margin: { left: M, right: M },
    head: [['Not yet due', '1 to 30 days late', '31 to 60 days late', 'Over 60 days late', 'Total unpaid']],
    body: [[d.aging.current, d.aging.d1_30, d.aging.d31_60, d.aging.d61plus, d.aging.total].map(formatNgn)],
    styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 2, halign: 'right', textColor: INK },
    headStyles: { fillColor: [241, 245, 249], textColor: MUTED, fontStyle: 'bold', halign: 'right' },
  });
  pageFooters(doc, d.farm, `Statement for ${d.buyer.name}`);
  return doc;
}

export const statementFileName = (d: StatementData) =>
  `Statement ${d.buyer.name.replace(/[^A-Za-z0-9 ._-]/g, '').trim() || 'buyer'} ${d.asOf}.pdf`;
