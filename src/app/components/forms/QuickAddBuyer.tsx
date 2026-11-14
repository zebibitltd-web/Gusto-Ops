'use client';
import { useState } from 'react';
import { createBuyer } from '@/app/actions/buyers';
import { useRouter } from 'next/navigation';

export function QuickAddBuyer() {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', type: 'wholesaler', creditLimit: '0' });
  const router = useRouter();

  if (!open) return <button type="button" onClick={() => setOpen(true)} className="text-sm text-teal-600 hover:underline">+ Add New Buyer</button>;

  return (
    <div className="border border-slate-200 rounded-lg p-3 mt-2 bg-slate-50 space-y-2">
      <input placeholder="Buyer Name" value={form.name} onChange={e => setForm({...form, name: e.target.value})} className="input text-sm" />
      <input placeholder="Phone" value={form.phone} onChange={e => setForm({...form, phone: e.target.value})} className="input text-sm" />
      <button onClick={async () => {
        const res = await createBuyer({ ...form, creditLimit: Number(form.creditLimit) });
        if (res.ok) { setOpen(false); router.refresh(); }
      }} className="btn-sm w-full">Save Buyer</button>
    </div>
  );
}
