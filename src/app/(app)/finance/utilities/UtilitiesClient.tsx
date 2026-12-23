'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { EmptyState } from '@/app/components/EmptyState';
import { generateMonthlyBills, logSharedExpense, voidSharedExpense, setPondRatesBulk, markBillPaid, previewBillBackfill, runBillBackfill } from '@/app/actions/utilities';
import { DatePicker, MonthPicker } from '@/app/components/ui/DatePicker';

interface Bill { id: string; pond: string; type: string; amount: number; status: string }
interface Ev { id: string; site: string; type: string; amount: number; allocated: number; date: string; litres: number | null; notes: string | null; status: string; voidReason: string | null }
interface PondRow { id: string; code: string; site: string; hasRent: boolean; hasPower: boolean }

const naira = (n: number) => `₦${Math.round(n).toLocaleString('en-US')}`;
const TYPE_LABEL: Record<string, string> = { RENT: 'Rent', POWER: 'Power', DIESEL: 'Diesel', POWER_ACTUAL: 'Diesel', WATER: 'Water', LABOR: 'Labor', DEPRECIATION: 'Depreciation' };

export function UtilitiesClient(props: {
  currentMonth: string; today: string; bills: Bill[]; events: Ev[];
  sites: { id: string; code: string; name: string }[]; ponds: PondRow[];
  missing: { pond: string; type: string }[]; expectedFixed: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [shared, setShared] = useState({ siteId: props.sites[0]?.id ?? '', type: 'DIESEL', amount: '', date: props.today, litres: '', notes: '' });
  const [rate, setRate] = useState({ type: 'RENT', amount: '', effectiveFrom: props.today, pondIds: [] as string[] });

  const [bf, setBf] = useState<{ month: string; expectedTotal: number; billedTotal: number; missingRates: number }[] | null>(null);
  const say = (ok: boolean, text: string) => setMsg({ ok, text });
  const missingByPond = [...new Set(props.missing.map(m => m.pond))];

  async function run<T>(fn: () => Promise<{ ok: true; data: T } | { ok: false; message: string }>, done: (d: T) => string) {
    setBusy(true); setMsg(null);
    const res = await fn();
    setBusy(false);
    if (res.ok) { say(true, done(res.data)); router.refresh(); } else say(false, res.message);
  }

  const generate = () => run(() => generateMonthlyBills(props.currentMonth), d =>
    `Bills updated: ${d.created} new, ${d.updated} changed, ${d.unchanged} unchanged${d.skippedPaid ? `, ${d.skippedPaid} paid (left as is)` : ''}${d.removed ? `, ${d.removed} removed` : ''}.${d.missing.length ? ` ${d.missing.length} pond/rate combos have no rate and were not billed.` : ''}`);

  const submitShared = (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirm(`Log ${naira(Number(shared.amount))} ${TYPE_LABEL[shared.type]} on ${shared.date}? It will be split across ponds with an active batch on that date.`)) return;
    run(() => logSharedExpense({ siteId: shared.siteId, type: shared.type, amount: Number(shared.amount), date: shared.date, litres: shared.litres ? Number(shared.litres) : undefined, notes: shared.notes || undefined }),
      d => d.allocated ? 'Expense logged and allocated to active ponds.' : 'Expense logged, but no pond had an active batch that day, so it is held as unallocated site overhead.')
      .then(() => setShared(s => ({ ...s, amount: '', litres: '', notes: '' })));
  };

  const submitRates = (e: React.FormEvent) => {
    e.preventDefault();
    if (rate.pondIds.length === 0) { say(false, 'Select at least one pond.'); return; }
    if (!confirm(`Set ${TYPE_LABEL[rate.type]} to ${naira(Number(rate.amount))}/month from ${rate.effectiveFrom} on ${rate.pondIds.length} pond(s)?`)) return;
    run(() => setPondRatesBulk({ pondIds: rate.pondIds, type: rate.type, amount: Number(rate.amount), effectiveFrom: rate.effectiveFrom }), d => `Rate set on ${d.count} pond(s)${d.skipped ? ` (${d.skipped} already had this rate)` : ''}. Now press Generate to update bills.`);
  };

  const voidEvent = (id: string) => {
    const reason = prompt('Reason for voiding this expense?');
    if (!reason) return;
    run(() => voidSharedExpense({ id, reason }), () => 'Expense voided and allocations recalculated.');
  };

  const pay = (id: string) => { if (confirm('Mark this bill as PAID?')) run(() => markBillPaid(id), () => 'Marked as paid.'); };

  const togglePond = (id: string) => setRate(r => ({ ...r, pondIds: r.pondIds.includes(id) ? r.pondIds.filter(x => x !== id) : [...r.pondIds, id] }));
  const selectMissing = () => setRate(r => ({ ...r, pondIds: props.ponds.filter(p => (r.type === 'RENT' ? !p.hasRent : !p.hasPower)).map(p => p.id) }));

  const pending = props.bills.filter(b => b.status === 'PENDING').reduce((a, b) => a + b.amount, 0);
  const paid = props.bills.filter(b => b.status === 'PAID').reduce((a, b) => a + b.amount, 0);
  const unallocated = props.events.filter(e => e.status === 'ACTIVE').reduce((a, e) => a + (e.amount - e.allocated), 0);

  return (
    <div className="space-y-6">
      <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200 flex items-center justify-between">
        <div><label className="text-sm font-semibold text-slate-900 block">Month</label><p className="text-xs text-slate-500">View any month, past or current</p></div>
        <MonthPicker value={props.currentMonth} className="input max-w-[200px]" onChange={(v) => v && router.push(`/finance/utilities?month=${v}`)} />
      </div>

      {missingByPond.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm">
          <strong className="text-amber-900">Missing rates.</strong>{' '}
          <span className="text-amber-800">These ponds had an active batch this month but no rent and/or power rate, so they are NOT being billed: {missingByPond.join(', ')}. Set their rates below.</span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="stat-card border-amber-200 bg-amber-50/50"><div className="stat-label text-amber-800">Pending ({props.currentMonth})</div><div className="stat-value text-amber-900">{naira(pending)}</div></div>
        <div className="stat-card border-emerald-200 bg-emerald-50/50"><div className="stat-label text-emerald-800">Paid ({props.currentMonth})</div><div className="stat-value text-emerald-900">{naira(paid)}</div></div>
        <div className="stat-card"><div className="stat-label">Unallocated overhead</div><div className="stat-value">{naira(unallocated)}</div></div>
      </div>

      {msg && <p className={`text-sm font-medium p-3 rounded-lg border ${msg.ok ? 'text-teal-700 bg-teal-50 border-teal-200' : 'text-rose-700 bg-rose-50 border-rose-200'}`}>{msg.text}</p>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="card p-5">
          <h2 className="font-semibold text-slate-900 mb-2">1. Rent & power bills</h2>
          <p className="text-xs text-slate-500 mb-3">Each pond is billed monthly rate ÷ days in the month, for every day it had an active batch (stocking day to closing day). Empty ponds are not billed. The current month accrues up to today. Paid bills are never changed. Expected this month: <strong>{naira(props.expectedFixed)}</strong>.</p>
          <button onClick={generate} disabled={busy} className="btn w-full">{busy ? 'Working…' : 'Generate / refresh bills'}</button>
          <button onClick={async () => { setBusy(true); setMsg(null); const r = await previewBillBackfill(); setBusy(false); if (r.ok) setBf(r.data.rows); else say(false, r.message); }} disabled={busy} className="btn-secondary w-full mt-2">Backfill earlier months…</button>
          {bf && (
            <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
              <p className="mb-2 text-slate-600">Every month since the first stocking. Months that already match are skipped; paid bills are never changed.</p>
              <table className="w-full"><thead><tr className="text-left text-slate-500"><th>Month</th><th className="text-right">Should be</th><th className="text-right">Billed</th></tr></thead>
                <tbody>{bf.map(r => <tr key={r.month} className={Math.abs(r.expectedTotal - r.billedTotal) > 0.005 ? 'font-semibold' : 'text-slate-400'}><td>{r.month}{r.missingRates ? ' ⚠' : ''}</td><td className="text-right">{naira(r.expectedTotal)}</td><td className="text-right">{naira(r.billedTotal)}</td></tr>)}</tbody></table>
              {bf.some(r => r.missingRates > 0) && <p className="mt-2 text-amber-700">⚠ Some months have active ponds with no rent/power rate (a rate dated after stocking, or none set). Those ponds are not billed for that part.</p>}
              <div className="flex gap-2 mt-3">
                <button className="btn flex-1" disabled={busy || !bf.some(r => Math.abs(r.expectedTotal - r.billedTotal) > 0.005)} onClick={async () => { setBusy(true); const r = await runBillBackfill(); setBusy(false); if (r.ok) { say(true, `Backfilled ${r.data.months} month(s): ${r.data.created} bills created, ${r.data.updated} updated.`); setBf(null); router.refresh(); } else say(false, r.message); }}>Create the missing bills</button>
                <button className="btn-secondary" onClick={() => setBf(null)}>Close</button>
              </div>
            </div>
          )}
        </div>

        <div className="card p-5">
          <h2 className="font-semibold text-slate-900 mb-2">2. Set rates (Manager/Owner)</h2>
          <form onSubmit={submitRates} className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div><label className="label">Type</label><select className="input" value={rate.type} onChange={e => setRate({ ...rate, type: e.target.value, pondIds: [] })}><option value="RENT">Rent / month</option><option value="POWER">Power / month</option></select></div>
              <div><label className="label">₦ / month</label><input required type="number" min="0" className="input" value={rate.amount} onChange={e => setRate({ ...rate, amount: e.target.value })} /></div>
              <div><label className="label">From</label><DatePicker value={rate.effectiveFrom} className="input" required onChange={(v) => setRate({ ...rate, effectiveFrom: v })} /></div>
            </div>
            <div className="flex items-center justify-between"><span className="label">Ponds</span><button type="button" onClick={selectMissing} className="text-xs text-teal-700 hover:underline">Select ponds with no {TYPE_LABEL[rate.type].toLowerCase()} rate</button></div>
            <div className="max-h-32 overflow-y-auto grid grid-cols-3 gap-1 text-xs border border-slate-200 rounded-lg p-2">
              {props.ponds.map(p => (
                <label key={p.id} className="flex items-center gap-1"><input type="checkbox" checked={rate.pondIds.includes(p.id)} onChange={() => togglePond(p.id)} />{p.site} · {p.code}{(rate.type === 'RENT' ? p.hasRent : p.hasPower) ? '' : ' ⚠'}</label>
              ))}
            </div>
            <button disabled={busy || !rate.amount} className="btn w-full">Save rate</button>
          </form>
        </div>
      </div>

      <div className="card p-5">
        <h2 className="font-semibold text-slate-900 mb-1">3. Log a site expense (diesel, water, labor)</h2>
        <p className="text-xs text-slate-500 mb-3">Diesel is an emergency expense: split equally across the ponds that had an active batch at that site on the date. Water, labor and depreciation split by biomass.</p>
        <form onSubmit={submitShared} className="grid grid-cols-2 md:grid-cols-6 gap-3 items-end">
          {props.sites.length > 1 && <div><label className="label">Site</label><select className="input" value={shared.siteId} onChange={e => setShared({ ...shared, siteId: e.target.value })}>{props.sites.map(s => <option key={s.id} value={s.id}>{s.code}</option>)}</select></div>}
          <div><label className="label">Type</label><select className="input" value={shared.type} onChange={e => setShared({ ...shared, type: e.target.value })}><option value="DIESEL">Diesel (emergency)</option><option value="WATER">Water pumping</option><option value="LABOR">Shared labor</option><option value="DEPRECIATION">Depreciation</option></select></div>
          <div><label className="label">Amount (₦)</label><input required type="number" min="1" className="input" value={shared.amount} onChange={e => setShared({ ...shared, amount: e.target.value })} /></div>
          <div><label className="label">Date</label><DatePicker value={shared.date} max={props.today} className="input" required onChange={(v) => setShared({ ...shared, date: v })} /></div>
          {shared.type === 'DIESEL' && <div><label className="label">Litres</label><input type="number" min="0" step="0.1" className="input" value={shared.litres} onChange={e => setShared({ ...shared, litres: e.target.value })} /></div>}
          <div><label className="label">Notes</label><input className="input" value={shared.notes} onChange={e => setShared({ ...shared, notes: e.target.value })} placeholder="e.g. NEPA outage" /></div>
          <button disabled={busy || !shared.amount} className="btn">Log</button>
        </form>
        {props.events.length > 0 && (
          <div className="overflow-x-auto mt-4"><table className="data-table">
            <thead><tr><th>Date</th><th>Site</th><th>Type</th><th className="text-right">Amount</th><th className="text-right">Allocated</th><th>Note</th><th></th></tr></thead>
            <tbody>{props.events.map(e => (
              <tr key={e.id} className={e.status === 'VOIDED' ? 'opacity-50 line-through' : ''}>
                <td>{e.date}</td><td>{e.site}</td><td>{TYPE_LABEL[e.type] ?? e.type}{e.litres ? ` · ${e.litres} L` : ''}</td>
                <td className="text-right">{naira(e.amount)}</td>
                <td className="text-right">{e.status === 'VOIDED' ? 'voided' : e.allocated > 0 ? naira(e.allocated) : <span className="text-amber-700">unallocated</span>}</td>
                <td className="text-xs text-slate-500">{e.status === 'VOIDED' ? `Void: ${e.voidReason}` : e.notes}</td>
                <td className="text-right">{e.status === 'ACTIVE' && <button onClick={() => voidEvent(e.id)} disabled={busy} className="text-xs text-rose-600 hover:underline">Void</button>}</td>
              </tr>))}</tbody>
          </table></div>
        )}
      </div>

      <div className="card overflow-hidden">
        <div className="p-4 border-b border-slate-200 bg-slate-50"><h2 className="font-semibold text-slate-900">Bills for {props.currentMonth}</h2></div>
        <div className="overflow-x-auto"><table className="data-table">
          <thead><tr><th>Pond</th><th>Type</th><th className="text-right">Amount</th><th>Status</th><th className="text-right">Actions</th></tr></thead>
          <tbody>
            {props.bills.map(b => (
              <tr key={b.id}>
                <td className="font-semibold text-slate-900">{b.pond}</td>
                <td>{TYPE_LABEL[b.type] ?? b.type}</td>
                <td className="text-right font-bold">{naira(b.amount)}</td>
                <td><span className={`badge ${b.status === 'PAID' ? 'badge-success' : 'badge-warning'}`}>{b.status}</span></td>
                <td className="text-right">{b.status === 'PENDING' && <button onClick={() => pay(b.id)} disabled={busy} className="text-xs text-emerald-600 hover:underline">Mark paid</button>}</td>
              </tr>
            ))}
            {props.bills.length === 0 && <tr><td colSpan={5} className="p-8"><EmptyState title="No bills yet" message={`Set rates, then press Generate for ${props.currentMonth}.`} icon="⚡" /></td></tr>}
          </tbody>
        </table></div>
      </div>
    </div>
  );
}
