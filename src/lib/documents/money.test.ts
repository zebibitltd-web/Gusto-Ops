import { describe, it, expect } from 'vitest';
import { formatNgn, amountInWords, paymentsWithBalance, receiptNo } from './money';

describe('formatNgn', () => {
  it('uses thousands separators and two decimals', () => { expect(formatNgn(1234567.5)).toBe('NGN 1,234,567.50'); expect(formatNgn(0)).toBe('NGN 0.00'); });
  it('survives bad numbers', () => { expect(formatNgn(NaN)).toBe('NGN 0.00'); });
});

describe('amountInWords', () => {
  it('small amounts', () => {
    expect(amountInWords(0)).toBe('Zero naira only');
    expect(amountInWords(21)).toBe('Twenty-one naira only');
    expect(amountInWords(115)).toBe('One hundred and fifteen naira only');
  });
  it('thousands and millions', () => {
    expect(amountInWords(1500)).toBe('One thousand, five hundred naira only');
    expect(amountInWords(1250000)).toBe('One million, two hundred and fifty thousand naira only');
    expect(amountInWords(1000050)).toBe('One million and fifty naira only');
  });
  it('kobo', () => { expect(amountInWords(199.5)).toBe('One hundred and ninety-nine naira, fifty kobo only'); });
  it('rounding to kobo', () => { expect(amountInWords(10.999)).toBe('Eleven naira only'); });
});

describe('paymentsWithBalance', () => {
  const p = (id: string, date: string, amount: number) => ({ id, date, amount, method: 'CASH', reference: null });
  it('orders by date and tracks the balance', () => {
    const r = paymentsWithBalance(1000, [p('b', '2026-12-05', 300), p('a', '2026-12-01', 500)]);
    expect(r.map(x => [x.n, x.amount, x.balanceAfter])).toEqual([[1, 500, 500], [2, 300, 200]]);
  });
  it('never shows a negative balance', () => { expect(paymentsWithBalance(100, [p('a', '2026-12-01', 150)])[0].balanceAfter).toBe(0); });
});

describe('receiptNo', () => { it('derives from the invoice number', () => { expect(receiptNo('INV-000123', 2)).toBe('RCT-000123-02'); }); });
