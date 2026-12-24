'use client';
import { useEffect, useState } from 'react';
import type jsPDF from 'jspdf';
import { notify } from '@/lib/ui/dialogs';
import { paymentsWithBalance, formatNgn, receiptNo } from '@/lib/documents/money';
import { buildInvoicePdf, buildReceiptPdf, invoiceFileName, receiptFileName, loadLogo, type DocData } from '@/lib/documents/pdf';

type Action = 'download' | 'share' | 'preview';

const I = {
  down: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V4" />,
  share: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.7 13.3l6.6 3.3m0-9.2L8.7 10.7M18 19a3 3 0 100-6 3 3 0 000 6zM6 15a3 3 0 100-6 3 3 0 000 6zm12-4a3 3 0 100-6 3 3 0 000 6z" />,
  eye: <><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z" /></>,
};
const Icon = ({ children }: { children: React.ReactNode }) => <svg aria-hidden className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">{children}</svg>;

/** Runs one document action. The logo is preloaded, so generating a PDF is instant and the preview tab is opened inside the click. */
function useDocActions(data: DocData) {
  const [logo, setLogo] = useState<Awaited<ReturnType<typeof loadLogo>>>(null);
  const [busy, setBusy] = useState(false);
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    let live = true;
    loadLogo(data.farm.logoUrl).then(l => { if (live) setLogo(l); });
    try { setCanShare(typeof navigator !== 'undefined' && !!navigator.canShare && navigator.canShare({ files: [new File([''], 'x.pdf', { type: 'application/pdf' })] })); } catch { setCanShare(false); }
    return () => { live = false; };
  }, [data.farm.logoUrl]);

  async function run(make: (l: typeof logo) => jsPDF | null, name: string, title: string, action: Action) {
    if (busy) return;
    setBusy(true);
    // Open the tab first (inside the click) so the browser does not treat it as a popup.
    const tab = action === 'preview' ? window.open('', '_blank') : null;
    try {
      const l = logo ?? (data.farm.logoUrl ? await loadLogo(data.farm.logoUrl) : null);
      const doc = make(l);
      if (!doc) throw new Error('Document data missing');
      if (action === 'share') {
        const file = new File([doc.output('blob')], name, { type: 'application/pdf' });
        try { await navigator.share({ files: [file], title }); } catch (e) { if ((e as Error).name !== 'AbortError') doc.save(name); }
      } else if (action === 'preview') {
        const url = URL.createObjectURL(doc.output('blob'));
        if (tab) tab.location.href = url; else doc.save(name);
        setTimeout(() => URL.revokeObjectURL(url), 120_000);
      } else {
        doc.save(name);
      }
    } catch {
      tab?.close();
      notify('Could not create the PDF. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return { run, busy, canShare };
}

function Group({ busy, canShare, onAction, label }: { busy: boolean; canShare: boolean; onAction: (a: Action) => void; label: string }) {
  const btn = 'inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 min-h-[40px]';
  return (
    <div role="group" aria-label={label} className="inline-flex divide-x divide-slate-200 rounded-lg border border-slate-200 bg-white overflow-hidden">
      <button type="button" disabled={busy} onClick={() => onAction('download')} className={btn}><Icon>{I.down}</Icon>{busy ? 'Preparing…' : 'PDF'}</button>
      <button type="button" disabled={busy} onClick={() => onAction('preview')} className={btn} aria-label={`${label}: preview or print`}><Icon>{I.eye}</Icon><span className="hidden sm:inline">Print</span></button>
      {canShare && <button type="button" disabled={busy} onClick={() => onAction('share')} className={btn}><Icon>{I.share}</Icon><span className="hidden sm:inline">Share</span></button>}
    </div>
  );
}

export function InvoiceActions({ data }: { data: DocData }) {
  const { run, busy, canShare } = useDocActions(data);
  return <Group label="Invoice" busy={busy} canShare={canShare} onAction={a => run(l => buildInvoicePdf(data, l), invoiceFileName(data), `Invoice ${data.sale.invoiceNo}`, a)} />;
}

export function PaymentsTable({ data }: { data: DocData }) {
  const { run, busy, canShare } = useDocActions(data);
  const rows = paymentsWithBalance(data.sale.totalAmount, data.payments);
  if (rows.length === 0) return <p className="text-sm text-slate-500">No payments yet.</p>;
  return (
    <div className="overflow-x-auto w-full">
      <table className="data-table">
        <thead><tr><th>Date</th><th>Method</th><th>Reference</th><th className="text-right">Amount</th><th className="text-right">Balance</th><th className="text-right">Receipt</th></tr></thead>
        <tbody>
          {rows.map(p => (
            <tr key={p.id}>
              <td className="whitespace-nowrap">{p.date}</td>
              <td>{p.method}</td>
              <td>{p.reference ?? '—'}</td>
              <td className="text-right font-medium whitespace-nowrap">{formatNgn(p.amount)}</td>
              <td className="text-right text-slate-500 whitespace-nowrap">{formatNgn(p.balanceAfter)}</td>
              <td className="text-right">
                <Group label={`Receipt ${receiptNo(data.sale.invoiceNo, p.n)}`} busy={busy} canShare={canShare}
                  onAction={a => run(l => buildReceiptPdf(data, p.id, l), receiptFileName(data, p.n), `Receipt ${receiptNo(data.sale.invoiceNo, p.n)}`, a)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
