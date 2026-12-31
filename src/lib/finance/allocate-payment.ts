/** Spread one lump-sum payment from a buyer over their open invoices, oldest due date first. */
export interface OpenInvoice { id: string; invoiceNo: string; balance: number; dueDate: string; date: string }
export interface Allocation { saleId: string; invoiceNo: string; amount: number }

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function owedTotal(invoices: OpenInvoice[]): number { return r2(invoices.reduce((a, i) => a + Math.max(i.balance, 0), 0)); }

export function allocatePayment(amount: number, invoices: OpenInvoice[]):
  { ok: true; allocations: Allocation[]; owed: number } | { ok: false; message: string; owed: number } {
  const amt = r2(amount);
  const owed = owedTotal(invoices);
  if (!(amt > 0)) return { ok: false, message: 'Enter an amount greater than zero.', owed };
  if (owed <= 0) return { ok: false, message: 'This buyer has no open invoices.', owed };
  if (amt > owed + 0.01) return { ok: false, message: `The payment is more than the ${fmt(owed)} this buyer owes. Enter ${fmt(owed)} or less.`, owed };
  const order = [...invoices].filter(i => i.balance > 0.005).sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.date.localeCompare(b.date) || a.invoiceNo.localeCompare(b.invoiceNo));
  let left = amt;
  const allocations: Allocation[] = [];
  for (const inv of order) {
    if (left <= 0.004) break;
    const take = r2(Math.min(left, inv.balance));
    if (take <= 0) continue;
    allocations.push({ saleId: inv.id, invoiceNo: inv.invoiceNo, amount: take });
    left = r2(left - take);
  }
  return { ok: true, allocations, owed };
}

const fmt = (n: number) => `₦${n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
