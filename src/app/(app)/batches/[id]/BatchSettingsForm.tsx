'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { updateBatchSettings } from '@/app/actions/batch-settings';

export function BatchSettingsForm({ batchId, stage, targetWeightG, rationFactor, farmFactor, farmTarget }: {
  batchId: string; stage: string; targetWeightG: number | null; rationFactor: number | null; farmFactor: number; farmTarget: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [f, setF] = useState({ stage, target: targetWeightG ? String(targetWeightG) : '', factor: rationFactor ? String(Math.round(rationFactor * 100)) : '' });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const res = await updateBatchSettings({
      batchId, stage: f.stage,
      targetWeightG: f.target ? Number(f.target) : null,
      rationFactor: f.factor ? Number(f.factor) / 100 : null,
    });
    setBusy(false);
    if (res.ok) { setOpen(false); router.refresh(); } else setMsg(res.message);
  }

  if (!open) return <button onClick={() => setOpen(true)} className="btn-sm">Batch settings</button>;
  return (
    <form onSubmit={save} className="mt-3 grid grid-cols-2 md:grid-cols-4 gap-3 items-end rounded-lg border border-slate-200 bg-slate-50 p-4">
      <div><label className="label">Stage</label>
        <select className="input" value={f.stage} onChange={e => setF({ ...f, stage: e.target.value })}>
          <option value="NURSERY">Nursery</option><option value="GROW_OUT">Grow-out</option>
        </select></div>
      <div><label className="label">Target weight (g)</label><input type="number" min="1" className="input" value={f.target} onChange={e => setF({ ...f, target: e.target.value })} placeholder={`farm default ${farmTarget}`} /></div>
      <div><label className="label">Ration (% of FAO)</label><input type="number" min="30" max="120" className="input" value={f.factor} onChange={e => setF({ ...f, factor: e.target.value })} placeholder={`farm ${Math.round(farmFactor * 100)}`} /></div>
      <div className="flex gap-2"><button className="btn flex-1" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button><button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button></div>
      <p className="text-xs text-slate-500 col-span-2 md:col-span-4">Leave target weight or ration blank to use the farm defaults (Feeding settings). Stage changes the weight band, benchmarks and weigh schedule guidance.</p>
      {msg && <p className="text-sm text-rose-600 col-span-2 md:col-span-4">{msg}</p>}
    </form>
  );
}
