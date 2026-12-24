'use client';
import { useState } from 'react';
import { importBuyers, importVendors } from '@/app/actions/imports';
import { BackButton } from '@/app/components/ui/BackButton';

export default function ImportsPage() {
  const [csv, setCsv] = useState('Name,Type,Phone,CreditLimit\nLagos Wholesale,wholesaler,+2348011111111,500000');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleBuyer() {
    setBusy(true); setMsg('');
    const res = await importBuyers(csv);
    setBusy(false);
    setMsg(res.ok ? `Imported ${res.data?.count} buyers!` : (res.message || 'Error'));
  }

  async function handleVendor() {
    setBusy(true); setMsg('');
    const res = await importVendors(csv);
    setBusy(false);
    setMsg(res.ok ? `Imported ${res.data?.count} vendors!` : (res.message || 'Error'));
  }

  return (
    <div className="space-y-6 max-w-2xl mx-auto animate-fade-in">
      <BackButton href={"/admin"} label="Admin" />
      <div className="page-header"><h1 className="page-title">Bulk Import</h1></div>
      <div className="card p-6 space-y-4">
        <p className="text-sm text-slate-600">Paste CSV data below. For Buyers: <code>Name,Type,Phone,CreditLimit</code>. For Vendors: <code>Name,Type,Phone</code>.</p>
        <textarea value={csv} onChange={e => setCsv(e.target.value)} className="input font-mono text-xs" rows={6} />
        <div className="flex gap-2">
          <button onClick={handleBuyer} disabled={busy} className="btn">Import as Buyers</button>
          <button onClick={handleVendor} disabled={busy} className="btn-secondary">Import as Vendors</button>
        </div>
        {msg && <p className="text-sm font-semibold text-teal-700">{msg}</p>}
      </div>
    </div>
  );
}
