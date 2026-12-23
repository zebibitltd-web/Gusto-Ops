'use client';
import { useState } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';
import { DatePicker } from '@/app/components/ui/DatePicker';
import { todayLagos } from '@/lib/utils/date-input';

export function PaymentForm({ saleId, outstanding }: { saleId: string; outstanding: number }) {
  const { submit, online, pending } = useOnlineMutation<{ id: string }>('/api/payments');
  const [form, setForm] = useState({ date: todayLagos(), amount: '', method: 'transfer', reference: '' });
  const [msg, setMsg] = useState<string | null>(null);
  const [dupMsg, setDupMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function send(confirmDuplicate?: boolean) {
    setBusy(true); setMsg(null);
    const res = await submit({ saleId, date: form.date, amount: Number(form.amount) || 0, method: form.method, reference: form.reference || undefined, confirmDuplicate: confirmDuplicate ? true : undefined });
    setBusy(false);
    if (res.code === 'DUPLICATE') { setDupMsg(res.error ?? 'This looks like a duplicate payment.'); return; }
    setDupMsg(null);
    setMsg(res.queued ? `Queued offline (${pending + 1})` : res.error ? `Error: ${res.error}` : 'Payment recorded');
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    await send();
  }

  return (
    <form onSubmit={onSubmit} className="card p-6 space-y-3">
      <div className="text-xs text-slate-500">{online ? 'Online' : 'Offline — queued'} · Outstanding: <strong>₦{outstanding.toLocaleString()}</strong></div>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label">Date</label><DatePicker value={form.date} className="input" required onChange={(v) => setForm({ ...form, date: v })} /></div>
        <div><label className="label">Amount (₦)</label><input type="number" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} className="input" required max={outstanding} /></div>
      </div>
      <div>
        <label className="label">Method</label>
        <select value={form.method} onChange={e => setForm({ ...form, method: e.target.value })} className="input">
          <option value="cash">Cash</option>
          <option value="transfer">Bank transfer</option>
          <option value="pos">POS</option>
        </select>
      </div>
      <div><label className="label">Reference</label><input value={form.reference} onChange={e => setForm({ ...form, reference: e.target.value })} className="input" /></div>
      {dupMsg && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2" role="alert">
          <p className="text-sm text-amber-900">{dupMsg}</p>
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => send(true)}>Yes, it is a different payment. Record it</button>
        </div>
      )}
      <button className="btn" disabled={busy}>Record payment</button>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}
