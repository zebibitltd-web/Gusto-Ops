'use client';
import { useState } from 'react';

const KINDS = [
  { kind: 'sales', title: 'Sales and invoices', help: 'One row per invoice: buyer, total, paid, balance, status. Voided and rejected sales are included and marked.', range: true },
  { kind: 'payments', title: 'Payments received', help: 'Every payment from buyers, with reversed payments marked and their reasons.', range: true },
  { kind: 'expenses', title: 'Expenses', help: 'Every expense with category, pond, who logged it, status and the receipt photo link.', range: true },
  { kind: 'vendor-receipts', title: 'Vendor receipts (feed, inputs)', help: 'Deliveries with quantity, price, paid and balance. Voided receipts are marked.', range: true },
  { kind: 'receivables', title: 'Money owed by buyers (today)', help: 'One row per open invoice with days overdue. Dates do not apply.', range: false },
];

export function ExportsClient({ today }: { today: string }) {
  const y = today.slice(0, 4), m = today.slice(5, 7);
  const first = `${y}-${m}-01`;
  const prevEnd = new Date(Date.parse(`${first}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const [from, setFrom] = useState(`${y}-01-01`);
  const [to, setTo] = useState(today);
  const bad = !from || !to || from > to;

  return (
    <div className="space-y-4">
      <div className="card p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-xl">
        <div><label className="label" htmlFor="from">From</label><input id="from" className="input" type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} /></div>
        <div><label className="label" htmlFor="to">To</label><input id="to" className="input" type="date" value={to} min={from} onChange={e => setTo(e.target.value)} /></div>
        <div className="sm:col-span-2 flex flex-wrap gap-2 text-xs">
          <button type="button" className="btn-sm" onClick={() => { setFrom(first); setTo(today); }}>This month</button>
          <button type="button" className="btn-sm" onClick={() => { setFrom(`${prevEnd.slice(0, 7)}-01`); setTo(prevEnd); }}>Last month</button>
          <button type="button" className="btn-sm" onClick={() => { setFrom(`${y}-01-01`); setTo(today); }}>This year</button>
        </div>
        {bad && <p className="sm:col-span-2 text-xs text-rose-600">Choose a start date that is not after the end date.</p>}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {KINDS.map(k => (
          <section key={k.kind} className="card p-4 space-y-2">
            <h2 className="font-semibold text-slate-900">{k.title}</h2>
            <p className="text-sm text-slate-600">{k.help}</p>
            {k.range && bad
              ? <span className="btn-secondary inline-block opacity-50">Download CSV</span>
              : <a className="btn-secondary inline-block" href={k.range ? `/api/exports/${k.kind}?from=${from}&to=${to}` : `/api/exports/${k.kind}`}>Download CSV</a>}
          </section>
        ))}
      </div>
    </div>
  );
}
