import { describe, it, expect } from 'vitest';
import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import { buildInvoicePdf, buildReceiptPdf, type DocData } from './pdf';

const data: DocData = {
  farm: { name: 'Zebibit Aquaculture', location: 'Lagos, Nigeria', logoUrl: null },
  sale: {
    invoiceNo: 'INV-000123', date: '2026-12-10', dueDate: '2026-12-24', paymentTermsDays: 14, status: 'PARTIAL', source: 'Pond 003',
    totalAmount: 1_492_500, paidAmount: 700_000, buyer: { name: 'Mama Put Fresh Fish Ltd', phone: '0803 000 0000' },
    lines: [{ gradeCode: 'A', weightKg: 150, unitPrice: 7500, lineTotal: 1_125_000 }, { gradeCode: 'B', weightKg: 49, unitPrice: 7500, lineTotal: 367_500 }],
    trace: { kind: 'OWN_FARM', site: 'Ikorodu Farm', pond: '003', batchCode: 'IKR-2026-11-A', stocked: '2026-08-02', harvestDate: '2026-12-10', harvestKg: 199, species: 'African catfish (Clarias gariepinus)', form: 'Live fish' },
  },
  payments: [
    { id: 'p1', date: '2026-12-10', amount: 500_000, method: 'TRANSFER', reference: 'GTB-77123' },
    { id: 'p2', date: '2026-12-15', amount: 200_000, method: 'CASH', reference: null },
  ],
  notes: ['Bank: Zebibit Aquaculture, 0123456789, GTBank.\nPlease quote the invoice number on payment.'],
};
const logo = existsSync('/tmp/logo.b64') ? { dataUrl: `data:image/png;base64,${readFileSync('/tmp/logo.b64', 'utf8')}`, w: 400, h: 160 } : null;

describe('pdf documents', () => {
  it('builds a one-page invoice with and without a logo', () => {
    for (const l of [null, logo]) {
      const doc = buildInvoicePdf(data, l);
      expect(doc.getNumberOfPages()).toBe(1);
      expect(doc.output('arraybuffer').byteLength).toBeGreaterThan(2000);
    }
    if (process.env.PDF_OUT) writeFileSync(`${process.env.PDF_OUT}/invoice.pdf`, Buffer.from(buildInvoicePdf(data, logo).output('arraybuffer')));
  });
  it('builds a receipt for a known payment and null for an unknown one', () => {
    const r = buildReceiptPdf(data, 'p2', logo);
    expect(r).not.toBeNull();
    expect(r!.getNumberOfPages()).toBe(1);
    if (process.env.PDF_OUT) writeFileSync(`${process.env.PDF_OUT}/receipt.pdf`, Buffer.from(r!.output('arraybuffer')));
    expect(buildReceiptPdf(data, 'nope', null)).toBeNull();
  });
  it('prints a not-recorded trace for external and incomplete sales without failing', () => {
    const ext = { ...data, sale: { ...data.sale, source: 'Referral: Epe', trace: { ...data.sale.trace, kind: 'EXTERNAL' as const } } };
    expect(buildInvoicePdf(ext, null).getNumberOfPages()).toBe(1);
    const gap = { ...data, sale: { ...data.sale, trace: { ...data.sale.trace, batchCode: null, harvestDate: null, harvestKg: null } } };
    expect(buildInvoicePdf(gap, null).getNumberOfPages()).toBe(1);
    expect(buildReceiptPdf(gap, 'p1', null)).not.toBeNull();
    if (process.env.PDF_OUT) writeFileSync(`${process.env.PDF_OUT}/invoice-gap.pdf`, Buffer.from(buildInvoicePdf(gap, logo).output('arraybuffer')));
  });
  it('prints a juvenile sale by fish count with the price per fish', () => {
    const juvenile = { ...data, sale: { ...data.sale, totalAmount: 300000, lines: [{ gradeCode: 'JUVENILE', weightKg: 60, unitPrice: 300, lineTotal: 300000, priceBasis: 'FISH', fishCount: 1000 }] } };
    const doc = buildInvoicePdf(juvenile, null);
    expect(doc.getNumberOfPages()).toBe(1);
    const text = Buffer.from(doc.output('arraybuffer')).toString('latin1');
    expect(text).toContain('1,000 fish');
    expect(text).toContain('per fish');
  });
  it('handles many lines across pages', () => {
    const many = { ...data, sale: { ...data.sale, lines: Array.from({ length: 60 }, (_, i) => ({ gradeCode: `G${i}`, weightKg: 10, unitPrice: 100, lineTotal: 1000 })) } };
    expect(buildInvoicePdf(many, null).getNumberOfPages()).toBeGreaterThan(1);
  });
});

describe('invoice QR', () => {
  const withCode = { ...data, sale: { ...data.sale, verifyCode: 'abc123.sig' } };
  const text = (d: DocData, origin?: string) => Buffer.from(buildInvoicePdf(d, null, origin).output('arraybuffer')).toString('latin1');
  it('prints the QR block only when there is a code and an origin', () => {
    expect(text(withCode, 'https://ops.example.com')).toContain('Scan to verify this invoice');
    expect(text(withCode)).not.toContain('Scan to verify');
    expect(text(data, 'https://ops.example.com')).not.toContain('Scan to verify');
  });
});
