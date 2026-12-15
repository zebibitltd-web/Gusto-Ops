'use client';
import { useState } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';
import { DatePicker } from '@/app/components/ui/DatePicker';
import { todayLagos } from '@/lib/utils/date-input';

export function PaymentForm({ saleId, outstanding }: { saleId: string; outstanding: number }) {
  const { submit, online, pending } = useOnlineMutation<{ id: string }>('/api/payments');
  const [form, setForm] = useState({ date: todayLagos(), amount: '', method: 'transfer', reference: '' });
  const [msg, setMsg] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const res = await submit({ saleId, date: form.date, amount: Number(form.amount) || 0, method: form.method, reference: form.reference || undefined });
    setMsg(res.queued ? `Queued offline (${pending + 1})` : res.error ? `Error: ${res.error}` : 'Payment recorded');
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
      <button className="btn">Record payment</button>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}
