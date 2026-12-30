'use client';
import { confirmAction, promptText, notify } from '@/lib/ui/dialogs';
import { reverseInputPaymentAction } from '@/app/actions/payment-reversal';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Dialog } from '@/app/components/ui/Dialog';
import { EmptyState } from '@/app/components/EmptyState';
import { editInputReceipt, payInputReceipt, voidInputReceipt } from '@/app/actions/receipts';
import { fmtQty, cleanQty } from '@/lib/qty';
import { DatePicker } from '@/app/components/ui/DatePicker';
import { useListView, ListToolbar, ShowMore } from '@/app/components/ui/ListView';

export interface ReceiptRow {
  id: string; date: string; vendor: string; itemType: string; itemName: string;
  quantity: number; remaining: number; unit: string; unitPrice: number; total: number; paid: number;
  status: string; batch: string | null; voided: boolean; voidReason: string | null;
  payments: { id: string; date: string; amount: number; method: string; reference: string | null; reversed: boolean; reason: string | null }[];
}

const naira = (n: number) => `₦${Math.round(n * 100) / 100 >= 1000 ? Math.round(n).toLocaleString('en-US') : (Math.round(n * 100) / 100).toLocaleString('en-US')}`;
const badge = (s: string) => `badge ${s === 'PAID' ? 'badge-success' : s === 'PARTIAL' ? 'badge-warning' : 'badge-neutral'}`;

export function ReceiptsTable({ receipts, today }: { receipts: ReceiptRow[]; today: string }) {
  const router = useRouter();
  const filters = [
    { key: 'all', label: 'All', test: () => true },
    { key: 'unpaid', label: 'Unpaid', test: (r: ReceiptRow) => !r.voided && r.status !== 'PAID' },
    { key: 'instock', label: 'In stock', test: (r: ReceiptRow) => !r.voided && r.remaining > 0 },
    { key: 'voided', label: 'Voided', test: (r: ReceiptRow) => r.voided },
  ];
  const view = useListView<ReceiptRow>(receipts, { text: r => `${r.vendor} ${r.itemType} ${r.itemName} ${r.batch ?? ''} ${r.date}`, filters });
  const [sel, setSel] = useState<ReceiptRow | null>(null);
  const [tab, setTab] = useState<'edit' | 'pay' | 'void'>('edit');
  const [busy, setBusy] = useState(false);
  const [dupAsk, setDupAsk] = useState(false);
  const [msg, setMsg] = useState('');
  const [f, setF] = useState({ quantity: '', unitPrice: '', deliveryDate: '', payAmount: '', payDate: today, method: 'TRANSFER', reference: '', reason: '' });

  function open(r: ReceiptRow) {
    setSel(r); setTab('edit'); setMsg('');
    setF({ quantity: String(r.quantity), unitPrice: String(r.unitPrice), deliveryDate: r.date, payAmount: String(Math.max(r.total - r.paid, 0)), payDate: today, method: 'TRANSFER', reference: '', reason: '' });
  }
  async function run(fn: () => Promise<{ ok: boolean; message?: string; code?: string }>) {
    if (busy) return;
    setBusy(true); setMsg(''); setDupAsk(false);
    const r = await fn();
    setBusy(false);
    if (r.ok) { setSel(null); router.refresh(); } else { setMsg(r.message ?? 'Failed'); setDupAsk(r.code === 'duplicate'); }
  }

  async function reversePay(id: string, amount: number) {
    if (busy) return;
    const reason = await promptText(`Why is this ${naira(amount)} payment being reversed? The record is kept and the amount becomes outstanding again.`, { title: 'Reverse payment', confirmLabel: 'Continue', required: true, placeholder: 'e.g. entered twice, wrong receipt' });
    if (!reason || reason.trim().length < 3) return;
    if (!(await confirmAction(`Reverse the ${naira(amount)} payment?`, { title: 'Reverse payment', confirmLabel: 'Reverse', danger: true }))) return;
    setBusy(true); setMsg('');
    const r = await reverseInputPaymentAction({ paymentId: id, reason: reason.trim() });
    setBusy(false);
    if (r.ok) { notify('Payment reversed.', 'success'); setSel(null); router.refresh(); } else setMsg(r.message);
  }

  const used = sel ? cleanQty(Math.max(sel.quantity - sel.remaining, 0)) : 0;
  const newTotal = (Number(f.quantity) || 0) * (Number(f.unitPrice) || 0);
  const outstanding = sel ? Math.max(sel.total - sel.paid, 0) : 0;

  if (receipts.length === 0) return <EmptyState title="No inputs recorded" message="Log your feed, fingerlings, and medications to track costs." icon="📦" />;

  return (
    <>
      <div className="mb-3"><ListToolbar view={view} items={receipts} filters={filters} placeholder="Search vendor, item, batch or date" /></div>
      <div className="card overflow-hidden p-0">
        <div className="overflow-x-auto w-full"><table className="data-table">
          <thead><tr><th>Date</th><th>Vendor</th><th data-summary>Item</th><th className="text-right">Qty</th><th className="text-right">Left</th><th className="text-right" data-summary>Total</th><th>Batch</th><th data-summary>Status</th><th></th></tr></thead>
          <tbody>
            {view.rows.map(r => (
              <tr key={r.id} className={r.voided ? 'opacity-50' : ''}>
                <td>{r.date}</td><td>{r.vendor}</td>
                <td className={r.voided ? 'line-through' : ''}>{r.itemType} — {r.itemName}{r.voided && <span className="ml-2 text-xs text-rose-600 no-underline">voided: {r.voidReason}</span>}</td>
                <td className="text-right">{fmtQty(r.quantity)} {r.unit}</td>
                <td className="text-right font-medium text-teal-700">{fmtQty(r.remaining)} {r.unit}</td>
                <td className="text-right">{naira(r.total)}</td>
                <td>{r.batch ?? '—'}</td>
                <td><span className={badge(r.status)}>{r.voided ? 'voided' : r.status.toLowerCase()}</span></td>
                <td className="text-right">{!r.voided && <button onClick={() => open(r)} className="text-xs text-sky-600 hover:underline">Manage</button>}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </div>
      <ShowMore view={view} noun="receipts" />

      <Dialog isOpen={!!sel} onClose={() => setSel(null)} title={sel ? `${sel.itemName} · ${sel.vendor}` : ''}>
        {sel && (
          <div className="space-y-4">
            <div className="flex gap-2 text-sm">
              {(['edit', 'pay', 'void'] as const).map(t => (
                <button key={t} onClick={() => { setTab(t); setMsg(''); }} className={`px-3 py-1 rounded-lg ${tab === t ? 'bg-teal-50 text-teal-700 font-medium' : 'text-slate-600 hover:bg-slate-50'}`}>{t === 'edit' ? 'Correct' : t === 'pay' ? 'Payment' : 'Void'}</button>
              ))}
            </div>

            {tab === 'edit' && (
              <form className="space-y-3" onSubmit={e => { e.preventDefault(); run(() => editInputReceipt({ id: sel.id, quantity: Number(f.quantity), unitPrice: Number(f.unitPrice), deliveryDate: f.deliveryDate })); }}>
                <div className="grid grid-cols-2 gap-3">
                  <div><label className="label">Quantity ({sel.unit})</label><input type="number" step="any" min="0" className="input" value={f.quantity} onChange={e => setF({ ...f, quantity: e.target.value })} /></div>
                  <div><label className="label">Unit price (₦)</label><input type="number" step="any" min="0" className="input" value={f.unitPrice} onChange={e => setF({ ...f, unitPrice: e.target.value })} /></div>
                  <div className="col-span-2"><label className="label">Delivery date</label><DatePicker value={f.deliveryDate} max={today} className="input" onChange={(v) => setF({ ...f, deliveryDate: v })} /></div>
                </div>
                <p className="text-xs text-slate-600">New total: <strong>{naira(newTotal)}</strong>{sel.paid > 0 && <> · already paid {naira(sel.paid)}</>}</p>
                {used > 0 && <p className="text-xs text-amber-700">{fmtQty(used)} {sel.unit} already used: quantity cannot go below this. A price change re-prices the feed already fed from this receipt, so batch costs update.</p>}
                <button className="btn w-full" disabled={busy}>{busy ? 'Saving…' : 'Save correction'}</button>
              </form>
            )}

            {tab === 'pay' && (
              <form className="space-y-3" onSubmit={e => { e.preventDefault(); run(() => payInputReceipt({ id: sel.id, amount: Number(f.payAmount), date: f.payDate, method: f.method, reference: f.reference || undefined })); }}>
                <p className="text-sm text-slate-600">Total {naira(sel.total)} · paid {naira(sel.paid)} · <strong>outstanding {naira(outstanding)}</strong></p>
                {outstanding > 0 ? (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div><label className="label">Amount (₦)</label><input type="number" step="any" min="0" className="input" value={f.payAmount} onChange={e => setF({ ...f, payAmount: e.target.value })} /></div>
                      <div><label className="label">Date</label><DatePicker value={f.payDate} max={today} className="input" onChange={(v) => setF({ ...f, payDate: v })} /></div>
                      <div><label className="label">Method</label><select className="input" value={f.method} onChange={e => setF({ ...f, method: e.target.value })}><option value="TRANSFER">Transfer</option><option value="CASH">Cash</option><option value="POS">POS</option><option value="CHEQUE">Cheque</option><option value="OTHER">Other</option></select></div>
                      <div><label className="label">Reference</label><input className="input" value={f.reference} onChange={e => setF({ ...f, reference: e.target.value })} /></div>
                    </div>
                    {dupAsk && (
                      <button type="button" className="btn-secondary w-full" disabled={busy}
                        onClick={() => run(() => payInputReceipt({ id: sel.id, amount: Number(f.payAmount), date: f.payDate, method: f.method, reference: f.reference || undefined, confirmDuplicate: true }))}>
                        This is a separate payment. Record it
                      </button>
                    )}
                    <div className="flex gap-2">
                      <button className="btn flex-1" disabled={busy}>Record payment</button>
                      <button type="button" className="btn-secondary flex-1" disabled={busy} onClick={() => run(() => payInputReceipt({ id: sel.id, amount: outstanding, date: f.payDate, method: f.method, reference: f.reference || undefined }))}>Mark paid in full</button>
                    </div>
                  </>
                ) : <p className="text-sm text-emerald-700">Fully paid.</p>}
                {sel.payments.length > 0 && (
                  <div className="border-t border-slate-100 pt-3">
                    <div className="text-xs font-medium text-slate-600 mb-1">Payments recorded</div>
                    <ul className="space-y-1 text-xs">
                      {sel.payments.map(p => p.reversed ? (
                        <li key={p.id} className="text-slate-500"><span className="line-through">{naira(p.amount)} · {p.method} · {p.date}</span> · reversed: {p.reason}</li>
                      ) : (
                        <li key={p.id} className="flex items-center justify-between gap-2 text-slate-700">
                          <span>{naira(p.amount)} · {p.method} · {p.date}{p.reference ? ` · ${p.reference}` : ''}</span>
                          <button type="button" disabled={busy} onClick={() => reversePay(p.id, p.amount)} className="text-rose-600 hover:underline disabled:opacity-50 min-h-[36px]">Reverse</button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </form>
            )}

            {tab === 'void' && (
              <form className="space-y-3" onSubmit={async e => { e.preventDefault(); if (await confirmAction('Void this receipt? It will no longer count in stock or costs.', { title: 'Void receipt', confirmLabel: 'Void', danger: true })) run(() => voidInputReceipt({ id: sel.id, reason: f.reason })); }}>
                <p className="text-xs text-slate-600">Only if unused and unpaid. Kept for audit.</p>
                <div><label className="label">Reason (required)</label><input className="input" value={f.reason} onChange={e => setF({ ...f, reason: e.target.value })} placeholder="e.g. duplicate entry" /></div>
                <button className="btn w-full bg-rose-600 hover:bg-rose-700" disabled={busy || f.reason.trim().length < 3}>Void receipt</button>
              </form>
            )}
            {msg && <p className="text-sm text-rose-600">{msg}</p>}
          </div>
        )}
      </Dialog>
    </>
  );
}
