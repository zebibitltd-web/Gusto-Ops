'use client';
import { useState } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';

interface Line { gradeCode: string; weightKg: number; unitPrice: number; }
interface Buyer { id: string; name: string; }

export function SaleForm({ batchId, buyers }: { batchId: string; buyers: Buyer[] }) {
  const { submit, online, pending } = useOnlineMutation<{ id: string; invoiceNo: string }>('/api/sales');
  const [form, setForm] = useState({ buyerId: buyers[0]?.id ?? '', date: new Date().toISOString().slice(0, 10), paymentTermsDays: 0 });
  const [lines, setLines] = useState<Line[]>([{ gradeCode: '0.8-1.0', weightKg: 0, unitPrice: 1300 }]);
  const [msg, setMsg] = useState<string | null>(null);

  const updateLine = (i: number, patch: Partial<Line>) => setLines(ls => ls.map((l, j) => j === i ? { ...l, ...patch } : l));
  const total = lines.reduce((a, l) => a + l.weightKg * l.unitPrice, 0);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const res = await submit({ batchId, ...form, lines: lines.filter(l => l.weightKg > 0) });
    setMsg(res.queued ? `Queued offline (${pending + 1})` : res.error ? `Error: ${res.error}` : `Sale ${res.data?.invoiceNo} created`);
  }

  return (
    <form onSubmit={onSubmit} className="card p-6 space-y-3">
      <div className="text-xs text-slate-500">{online ? 'Online' : 'Offline — queued'}</div>
      <div>
        <label className="label">Buyer</label>
        <select value={form.buyerId} onChange={e => setForm({ ...form, buyerId: e.target.value })} className="input" required>
          {buyers.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label">Date</label><input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} className="input" required /></div>
        <div><label className="label">Terms (days, 0 = cash)</label><input type="number" min={0} value={form.paymentTermsDays} onChange={e => setForm({ ...form, paymentTermsDays: Number(e.target.value) })} className="input" /></div>
      </div>

      <div>
        <div className="flex justify-between items-center mb-2">
          <span className="text-sm font-medium text-slate-700">Grade lines</span>
          <button type="button" onClick={() => setLines(ls => [...ls, { gradeCode: '', weightKg: 0, unitPrice: 0 }])} className="btn-sm">+ Add</button>
        </div>
        {lines.map((l, i) => (
          <div key={i} className="grid grid-cols-12 gap-2 mb-2">
            <input placeholder="Grade" value={l.gradeCode} onChange={e => updateLine(i, { gradeCode: e.target.value })} className="input col-span-4" />
            <input type="number" step="0.1" placeholder="Weight kg" value={l.weightKg || ''} onChange={e => updateLine(i, { weightKg: Number(e.target.value) })} className="input col-span-4" />
            <input type="number" placeholder="₦/kg" value={l.unitPrice || ''} onChange={e => updateLine(i, { unitPrice: Number(e.target.value) })} className="input col-span-4" />
          </div>
        ))}
        <p className="text-sm text-slate-700 mt-2">Total: <strong>₦{total.toLocaleString()}</strong></p>
      </div>

      <button className="btn w-full">Create sale</button>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}
