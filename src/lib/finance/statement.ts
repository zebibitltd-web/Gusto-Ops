/** Customer statement: running ledger of invoices and payments, plus how old the unpaid balance is. */
export interface StmtSale { invoiceNo: string; date: string; dueDate: string; totalAmount: number; paidAmount: number }
export interface StmtPayment { date: string; amount: number; method: string; reference: string | null; invoiceNo: string }
export interface StmtRow { date: string; text: string; debit: number; credit: number; balance: number }
export interface Aging { current: number; d1_30: number; d31_60: number; d61plus: number; total: number }

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** `from` is yyyy-mm-dd; everything before it is rolled into one opening balance row. Same-day order: invoices before payments. */
export function buildLedger(sales: StmtSale[], payments: StmtPayment[], from: string): { opening: number; rows: StmtRow[]; closing: number } {
  type E = { date: string; order: number; text: string; debit: number; credit: number };
  const entries: E[] = [
    ...sales.map(s => ({ date: s.date.slice(0, 10), order: 0, text: `Invoice ${s.invoiceNo}`, debit: s.totalAmount, credit: 0 })),
    ...payments.map(p => ({ date: p.date.slice(0, 10), order: 1, text: `Payment (${p.method})${p.reference ? ` ${p.reference}` : ''} for ${p.invoiceNo}`, debit: 0, credit: p.amount })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order || a.text.localeCompare(b.text));
  let bal = 0;
  const rows: StmtRow[] = [];
  let opening = 0;
  for (const e of entries) {
    bal = r2(bal + e.debit - e.credit);
    if (e.date < from) { opening = bal; continue; }
    rows.push({ date: e.date, text: e.text, debit: e.debit, credit: e.credit, balance: bal });
  }
  return { opening: r2(opening), rows, closing: r2(bal) };
}

const dayNum = (k: string) => Math.floor(Date.parse(`${k.slice(0, 10)}T00:00:00Z`) / 86_400_000);

export function agingBuckets(sales: StmtSale[], asOf: string): Aging {
  const a: Aging = { current: 0, d1_30: 0, d31_60: 0, d61plus: 0, total: 0 };
  for (const s of sales) {
    const bal = r2(s.totalAmount - s.paidAmount);
    if (bal <= 0.004) continue;
    const late = dayNum(asOf) - dayNum(s.dueDate);
    if (late <= 0) a.current += bal; else if (late <= 30) a.d1_30 += bal; else if (late <= 60) a.d31_60 += bal; else a.d61plus += bal;
    a.total += bal;
  }
  return { current: r2(a.current), d1_30: r2(a.d1_30), d31_60: r2(a.d31_60), d61plus: r2(a.d61plus), total: r2(a.total) };
}
