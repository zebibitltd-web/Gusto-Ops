/** Money helpers for buyer-facing documents. jsPDF's built-in fonts have no naira sign, so documents use "NGN". */
export function formatNgn(n: number): string {
  const v = Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
  return `NGN ${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function below1000(n: number): string {
  const parts: string[] = [];
  if (n >= 100) { parts.push(`${ONES[Math.floor(n / 100)]} hundred`); n %= 100; if (n) parts.push('and'); }
  if (n >= 20) { parts.push(TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '')); }
  else if (n > 0) parts.push(ONES[n]);
  return parts.join(' ');
}

function wholeInWords(n: number): string {
  if (n === 0) return 'zero';
  const scales: [number, string][] = [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']];
  const parts: string[] = [];
  for (const [size, name] of scales) {
    if (n >= size) { parts.push(`${below1000(Math.floor(n / size))} ${name}`); n %= size; }
  }
  if (n > 0) {
    // "one million and fifty" reads correctly when the remainder is under 100.
    parts.push(parts.length && n < 100 ? `and ${below1000(n)}` : below1000(n));
  }
  return parts.join(', ').replace(/, and /g, ' and ');
}

/** 1250000.5 -> "One million, two hundred and fifty thousand naira, fifty kobo only". */
export function amountInWords(amount: number): string {
  const total = Math.round(Math.abs(amount) * 100);
  const naira = Math.floor(total / 100), kobo = total % 100;
  let text = `${wholeInWords(naira)} naira`;
  if (kobo) text += `, ${wholeInWords(kobo)} kobo`;
  text = `${text} only`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export interface PaymentLike { id: string; date: string; amount: number; method: string; reference: string | null }

/** Payments oldest first, each with the invoice balance after it was applied. Stable for same-day payments. */
export function paymentsWithBalance<T extends PaymentLike>(total: number, payments: T[]): (T & { n: number; balanceAfter: number })[] {
  const sorted = [...payments].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  let paid = 0;
  return sorted.map((p, i) => {
    paid += p.amount;
    return { ...p, n: i + 1, balanceAfter: Math.max(Math.round((total - paid) * 100) / 100, 0) };
  });
}

export const receiptNo = (invoiceNo: string, n: number) => `RCT-${invoiceNo.replace(/^INV-?/i, '')}-${String(n).padStart(2, '0')}`;
