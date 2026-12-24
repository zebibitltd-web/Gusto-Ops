'use client';
import { useState } from 'react';
import { importBuyers, importVendors } from '@/app/actions/imports';
import { BackButton } from '@/app/components/ui/BackButton';

export default function ImportsPage() {
  const [csv, setCsv] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function handleBuyer() {
    setBusy(true); setMsg('');
    const res = await importBuyers(csv);
    setBusy(false);
    setFailed(!res.ok);
    setMsg(res.ok ? `Imported ${res.data?.count} buyers${res.data?.skipped ? `. ${res.data.skipped} already on file were skipped` : ''}.` : (res.message || 'Error'));
  }

  async function handleVendor() {
    setBusy(true); setMsg('');
    const res = await importVendors(csv);
    setBusy(false);
    setFailed(!res.ok);
    setMsg(res.ok ? `Imported ${res.data?.count} vendors${res.data?.skipped ? `. ${res.data.skipped} already on file were skipped` : ''}.` : (res.message || 'Error'));
  }

  return (
    <div className="space-y-6 max-w-2xl mx-auto animate-fade-in">
      <BackButton href={"/admin"} label="Admin" />
      <div className="page-header"><h1 className="page-title">Bulk Import</h1></div>
      <div className="card p-6 space-y-4">
        <p className="text-sm text-slate-600">Paste CSV data below. For Buyers: <code>Name,Type,Phone,CreditLimit</code>. For Vendors: <code>Name,Type,Phone</code>. The first row is the header. Every row is checked first: if any row is wrong nothing is imported, and the message says which row. Names already on file are skipped.</p>
        <textarea value={csv} onChange={e => setCsv(e.target.value)} className="input font-mono text-xs" rows={6} placeholder={'Name,Type,Phone,CreditLimit\nLagos Wholesale,wholesaler,+2348011111111,500000'} />
        <div className="flex gap-2">
          <button onClick={handleBuyer} disabled={busy || !csv.trim()} className="btn">Import as Buyers</button>
          <button onClick={handleVendor} disabled={busy || !csv.trim()} className="btn-secondary">Import as Vendors</button>
        </div>
        {msg && <p className={`text-sm font-semibold ${failed ? 'text-rose-700' : 'text-teal-700'}`} role="status">{msg}</p>}
      </div>
    </div>
  );
}
