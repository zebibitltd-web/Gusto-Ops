'use client';
import { useState } from 'react';
import { createBuyer } from '@/app/actions/buyers';
import { useRouter } from 'next/navigation';

export function QuickAddBuyer() {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', type: 'wholesaler', creditLimit: '0' });
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!open) return <button type="button" onClick={() => setOpen(true)} className="text-sm text-teal-600 hover:underline">+ Add New Buyer</button>;

  return (
    <div className="border border-slate-200 rounded-lg p-3 mt-2 bg-slate-50 space-y-2">
      <input placeholder="Buyer Name" value={form.name} onChange={e => setForm({...form, name: e.target.value})} className="input text-sm" />
      <input placeholder="Phone" value={form.phone} onChange={e => setForm({...form, phone: e.target.value})} className="input text-sm" />
      <input placeholder="Credit limit (₦). 0 = no limit set" type="number" min={0} value={form.creditLimit} onChange={e => setForm({ ...form, creditLimit: e.target.value })} className="input text-sm" />
      {err && <p className="text-xs text-rose-600">{err}</p>}
      <button type="button" disabled={busy} onClick={async () => {
        if (busy) return;
        if (!form.name.trim()) { setErr('Enter the buyer name.'); return; }
        setBusy(true); setErr(null);
        const res = await createBuyer({ ...form, name: form.name.trim(), creditLimit: Number(form.creditLimit) || 0 });
        setBusy(false);
        if (res.ok) { setOpen(false); router.refresh(); } else setErr(res.message);
      }} className="btn-sm w-full">{busy ? 'Saving…' : 'Save Buyer'}</button>
    </div>
  );
}
