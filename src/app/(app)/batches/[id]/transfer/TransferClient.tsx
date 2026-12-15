'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { transferFish } from '@/app/actions/batch-transfer';
import { DatePicker } from '@/app/components/ui/DatePicker';
import { todayLagos } from '@/lib/utils/date-input';

interface PondOpt { id: string; code: string; siteCode: string; }

export function TransferClient({
  fromBatchId, available, defaultAvgWeightG, ponds,
}: {
  fromBatchId: string;
  available: number;
  defaultAvgWeightG: number;
  ponds: PondOpt[];
}) {
  const router = useRouter();
  const [form, setForm] = useState({
    toPondId: ponds[0]?.id ?? '',
    fishCount: '',
    avgWeightG: defaultAvgWeightG.toFixed(0),
    transferDate: todayLagos(),
    reason: '',
  });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const res = await transferFish({
      fromBatchId, toPondId: form.toPondId,
      fishCount: Number(form.fishCount) || 0,
      avgWeightG: Number(form.avgWeightG) || 0,
      transferDate: form.transferDate,
      reason: form.reason || undefined,
    });
    setBusy(false);
    if (!res.ok) { setMsg(`Error: ${res.message}`); return; }
    // Fish left in the source stays there; the source batch is NOT closed by a transfer.
    router.push(`/batches/${res.data?.newBatchId}`);
  }

  if (ponds.length === 0) {
    return (
      <div className="card p-6 text-sm text-slate-600">
        No empty ponds available. Create a pond in <a href="/admin/farms" className="text-teal-700 underline">/admin/farms</a> first.
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="card p-6 space-y-3">
      <p className="text-xs text-slate-600">The source batch stays open and you can transfer to more ponds later. The cost of the fish moved (feed, fingerlings, inputs) goes with them; the new pond accrues its own rent and power from the transfer date.</p>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">Destination pond</label>
          <select value={form.toPondId} onChange={e => setForm({ ...form, toPondId: e.target.value })} className="input" required>
            {ponds.map(p => <option key={p.id} value={p.id}>{p.siteCode} · {p.code}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Fish count (max {available})</label>
          <input type="number" min={1} max={available} value={form.fishCount} onChange={e => setForm({ ...form, fishCount: e.target.value })} className="input" required />
        </div>
        <div>
          <label className="label">Average weight (g)</label>
          <input type="number" step="0.1" value={form.avgWeightG} onChange={e => setForm({ ...form, avgWeightG: e.target.value })} className="input" required />
        </div>
        <div>
          <label className="label">Transfer date</label>
          <DatePicker value={form.transferDate} className="input" required onChange={(v) => setForm({ ...form, transferDate: v })} />
        </div>
      </div>
      <div>
        <label className="label">Reason (optional)</label>
        <input value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })} className="input" placeholder="Sorting by size, thinning, disease containment" maxLength={500} />
      </div>
      <button className="btn" disabled={busy}>{busy ? 'Transferring…' : 'Transfer fish'}</button>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}
