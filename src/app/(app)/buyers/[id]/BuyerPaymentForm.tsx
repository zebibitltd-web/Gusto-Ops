'use client';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useOnlineMutation } from '@/lib/offline/useMutation';
import { DatePicker } from '@/app/components/ui/DatePicker';
import { todayLagos } from '@/lib/utils/date-input';
import { allocatePayment, type OpenInvoice } from '@/lib/finance/allocate-payment';

const naira = (n: number) => `₦${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

/** One payment from this buyer, spread over their open invoices (oldest due first). */
export function BuyerPaymentForm({ buyerId, open }: { buyerId: string; open: OpenInvoice[] }) {
  const router = useRouter();
  const { submit, online } = useOnlineMutation<{ count: number }>('/api/buyer-payments');
  const [form, setForm] = useState({ date: todayLagos(), amount: '', method: 'transfer', reference: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [dup, setDup] = useState<string | null>(null);

  const plan = useMemo(() => (Number(form.amount) > 0 ? allocatePayment(Number(form.amount), open) : null), [form.amount, open]);
  if (open.length === 0) return null;

  async function send(confirmDuplicate?: boolean) {
    setBusy(true); setMsg(null);
    const r = await submit({ buyerId, date: form.date, amount: Number(form.amount), method: form.method, reference: form.reference.trim() || undefined, confirmDuplicate: confirmDuplicate ? true : undefined });
    setBusy(false);
    if (r.code === 'DUPLICATE') { setDup(r.error ?? 'This looks like a duplicate.'); return; }
    setDup(null);
    if (r.error) { setMsg({ ok: false, text: r.error === 'session_expired' ? 'Sign in again' : r.error }); return; }
    setMsg({ ok: true, text: r.queued ? 'Saved on this phone. It will be sent when the signal returns.' : `Payment recorded across ${r.data?.count ?? 1} invoice${(r.data?.count ?? 1) === 1 ? '' : 's'}.` });
    setForm(f => ({ ...f, amount: '', reference: '' }));
    router.refresh();
  }

  return (
    <form onSubmit={e => { e.preventDefault(); if (plan?.ok) send(); }} className="card p-5 space-y-3">
      <div>
        <h2 className="font-semibold text-slate-900">Record a payment from {open.length > 1 ? 'this buyer' : 'the buyer'}</h2>
        <p className="text-xs text-slate-500">{online ? 'Online' : 'Offline, will be queued'} · One amount covers the oldest unpaid invoices first. Each invoice gets its own receipt.</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div><label className="label">Date</label><DatePicker value={form.date} className="input" required onChange={v => setForm({ ...form, date: v })} /></div>
        <div><label className="label">Amount (₦)</label><input type="number" step="any" min="0" className="input" required value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} /></div>
        <div><label className="label">Method</label>
          <select className="input" value={form.method} onChange={e => setForm({ ...form, method: e.target.value })}><option value="cash">Cash</option><option value="transfer">Bank transfer</option><option value="pos">POS</option></select></div>
        <div><label className="label">Reference</label><input className="input" value={form.reference} onChange={e => setForm({ ...form, reference: e.target.value })} placeholder="optional" /></div>
      </div>
      {plan && !plan.ok && <p className="text-sm text-rose-600">{plan.message}</p>}
      {plan?.ok && (
        <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-sm">
          <div className="text-xs font-medium text-slate-600 mb-1">This will pay</div>
          <ul className="space-y-0.5">{plan.allocations.map(a => <li key={a.saleId} className="flex justify-between"><span>{a.invoiceNo}</span><span className="font-medium">{naira(a.amount)}</span></li>)}</ul>
        </div>
      )}
      {dup && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 space-y-2">
          <p>{dup}</p>
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => send(true)}>It is a different payment. Record it</button>
        </div>
      )}
      {msg && <p className={`text-sm ${msg.ok ? 'text-emerald-700' : 'text-rose-600'}`} role="status">{msg.text}</p>}
      <button className="btn" disabled={busy || !plan?.ok}>{busy ? 'Saving…' : 'Record payment'}</button>
    </form>
  );
}
