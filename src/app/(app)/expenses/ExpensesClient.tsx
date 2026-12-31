'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Dialog } from '@/app/components/ui/Dialog';
import { useOnlineMutation } from '@/lib/offline/useMutation';
import { updateExpense, decideExpense, reverseExpense, getExpenseHistory, attachExpenseReceipt, removeExpenseReceipt, type ExpenseEvent } from '@/app/actions/expenses';
import { canEditExpense, canDecideExpense, canReverseExpense } from '@/lib/finance/expense-rules';
import { canAttachReceipt } from '@/lib/finance/receipt-photo';
import { ImageUploader } from '@/app/components/ui/ImageUploader';
import { confirmAction } from '@/lib/ui/dialogs';
import { DatePicker } from '@/app/components/ui/DatePicker';
import { useListView, ListToolbar, ShowMore, CollapsibleCard } from '@/app/components/ui/ListView';
import { todayLagos } from '@/lib/utils/date-input';

export interface ExpenseRow {
  id: string; category: string; amount: number; note: string | null; status: 'PENDING' | 'APPROVED' | 'REJECTED';
  date: string; createdAt: string; site: string | null; pondId: string | null; pond: string | null;
  recordedById: string; recordedBy: string; decidedBy: string | null; decidedAt: string | null; decisionNote: string | null;
  receiptUrl: string | null;
}
const CATEGORIES = ['Diesel / Fuel', 'Electricity', 'Salaries', 'Pond Repairs', 'Transport', 'Other'];
const naira = (n: number) => `₦${n.toLocaleString('en-US')}`;
const badge = (s: string) => `badge ${s === 'APPROVED' ? 'badge-success' : s === 'PENDING' ? 'badge-warning' : 'badge-danger'}`;
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export function ExpensesClient({ initialExpenses, ponds, role, userId, approvedTotal, pendingCount }: { initialExpenses: ExpenseRow[]; ponds: { id: string; code: string }[]; role: string; userId: string; approvedTotal: number; pendingCount: number }) {
  const router = useRouter();
  const today = todayLagos();
  const [form, setForm] = useState({ category: CATEGORIES[0], amount: '', note: '', date: today, pondId: '', receiptUrl: '' });
  const { submit } = useOnlineMutation<{ id: string }>('/api/expenses');
  const [busy, setBusy] = useState(false);
  const [uploaderKey, setUploaderKey] = useState(0);
  const [msg, setMsg] = useState('');
  const [filter, setFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('ALL');

  const [sel, setSel] = useState<ExpenseRow | null>(null);
  const [events, setEvents] = useState<ExpenseEvent[] | null>(null);
  const [mode, setMode] = useState<'view' | 'edit' | 'reject' | 'reverse'>('view');
  const [dmsg, setDmsg] = useState('');
  const [edit, setEdit] = useState({ category: '', amount: '', note: '', date: '', pondId: '' });
  const [reason, setReason] = useState('');

  const actor = { id: userId, role };
  const isManager = role === 'OWNER' || role === 'MANAGER';
  const filtered = initialExpenses.filter(e => filter === 'ALL' || e.status === filter);
  const total = approvedTotal;
  const view = useListView<ExpenseRow>(filtered, { text: e => `${e.category} ${e.note ?? ''} ${e.recordedBy} ${e.pond ? `pond ${e.pond}` : 'farm-wide'} ${e.date} ${e.amount}` });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const res = await submit({ ...form, amount: Number(form.amount), pondId: form.pondId || null, receiptUrl: form.receiptUrl || null });
    setBusy(false);
    if (res.error) { setMsg(res.error === 'session_expired' ? 'Sign in again' : res.error); return; }
    setForm({ ...form, amount: '', note: '', receiptUrl: '' }); setUploaderKey(k => k + 1);
    if (res.queued) setMsg('Saved on this phone. It will be sent when the signal returns (see Sync).');
    router.refresh();
  }

  async function open(e: ExpenseRow) {
    setSel(e); setMode('view'); setDmsg(''); setReason(''); setEvents(null);
    setEdit({ category: e.category, amount: String(e.amount), note: e.note ?? '', date: e.date, pondId: e.pondId ?? '' });
    const h = await getExpenseHistory(e.id);
    setEvents(h.ok ? h.data.events : []);
  }
  async function run(fn: () => Promise<{ ok: boolean; message?: string }>) {
    setBusy(true); setDmsg('');
    const r = await fn();
    setBusy(false);
    if (r.ok) { setSel(null); router.refresh(); } else setDmsg(r.message ?? 'Failed');
  }

  const st = sel ? { status: sel.status, recordedById: sel.recordedById } : null;
  const mayEdit = st ? canEditExpense(st, actor).ok : false;
  const mayDecide = st ? canDecideExpense(st, actor).ok : false;
  const mayAttach = sel ? canAttachReceipt({ status: sel.status, recordedById: sel.recordedById }, actor).ok : false;
  const mayReverse = st ? canReverseExpense(st, actor).ok : false;

  const Tab = ({ id, label, cls }: { id: typeof filter; label: string; cls: string }) =>
    <button onClick={() => setFilter(id)} className={`px-4 py-2 text-sm font-medium rounded-lg whitespace-nowrap ${filter === id ? cls : 'text-slate-600'}`}>{label}</button>;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4">
        <div className="stat-card"><div className="stat-label">Total Approved Expenses</div><div className="stat-value text-rose-700">{naira(total)}</div></div>
        <div className="stat-card"><div className="stat-label">Awaiting approval</div><div className="stat-value">{pendingCount}</div></div>
      </div>

      <CollapsibleCard title="Log new expense" defaultOpen={initialExpenses.length === 0}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div><label className="label">Category</label><select value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} className="input">{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></div>
          <div><label className="label">Amount (₦)</label><input required type="number" min="1" placeholder="0" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} className="input" /></div>
          <div><label className="label">Date</label><DatePicker value={form.date} max={today} className="input" required onChange={(v) => setForm({ ...form, date: v })} /></div>
          <div><label className="label">Pond Allocation</label><select value={form.pondId} onChange={e => setForm({ ...form, pondId: e.target.value })} className="input"><option value="">— Farm-wide —</option>{ponds.map(p => <option key={p.id} value={p.id}>Pond {p.code}</option>)}</select></div>
          <div className="md:col-span-2"><label className="label">Note</label><input placeholder="e.g. Filled generator" value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} className="input" /></div>
          <div className="md:col-span-3"><ImageUploader key={uploaderKey} label="Receipt photo (optional)" onUploaded={(url) => setForm(f => ({ ...f, receiptUrl: url }))} /></div>
        </div>
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Add Expense'}</button>
        {msg && <p className={`text-sm ${msg.startsWith('Saved') ? 'text-emerald-700' : 'text-rose-600'}`}>{msg}</p>}
      </form>
      </CollapsibleCard>

      <div className="flex gap-2 border-b border-slate-200 pb-2 overflow-x-auto">
        <Tab id="PENDING" label={`Pending Approval${pendingCount ? ` (${pendingCount})` : ''}`} cls="bg-amber-50 text-amber-700" />
        <Tab id="APPROVED" label="Approved" cls="bg-emerald-50 text-emerald-700" />
        <Tab id="REJECTED" label="Rejected" cls="bg-rose-50 text-rose-700" />
        <Tab id="ALL" label="All" cls="bg-slate-100 text-slate-900" />
      </div>

      <ListToolbar view={view} items={filtered} placeholder="Search category, note, pond or person" />

      {filtered.length === 0 && <div className="card p-8 text-center text-sm text-slate-500">No expenses in this view.</div>}

      <div className="md:hidden space-y-3">
        {view.rows.map(e => (
          <button key={e.id} onClick={() => open(e)} className="card p-4 w-full text-left">
            <div className="flex justify-between items-start">
              <div><div className="font-semibold text-slate-900">{e.category}{e.receiptUrl && <span title="Receipt photo attached" className="ml-1 text-teal-600">📎</span>}</div><div className="text-xs text-slate-500">{e.pond ? `Pond ${e.pond}` : 'Farm-wide'} · {e.date}</div></div>
              <span className={badge(e.status)}>{e.status}</span>
            </div>
            {e.note && <p className="text-xs text-slate-600 mt-2 line-clamp-2">{e.note}</p>}
            <div className="flex justify-between items-end mt-3 pt-3 border-t border-slate-100"><div className="text-xs text-slate-500">{e.recordedBy}</div><div className="font-bold text-rose-700">{naira(e.amount)}</div></div>
          </button>
        ))}
      </div>

      <div className="hidden md:block card overflow-hidden">
        <div className="overflow-x-auto w-full"><table className="data-table">
          <thead><tr><th>Date</th><th>Category</th><th>Note</th><th>Allocation</th><th>Logged By</th><th>Status</th><th className="text-right">Amount</th></tr></thead>
          <tbody>
            {view.rows.map(e => (
              <tr key={e.id} onClick={() => open(e)} className="cursor-pointer hover:bg-slate-50">
                <td>{e.date}</td><td className="font-medium">{e.category}{e.receiptUrl && <span title="Receipt photo attached" className="ml-1 text-teal-600">📎</span>}</td>
                <td className="text-xs text-slate-500 max-w-[220px] truncate">{e.note ?? '—'}</td>
                <td className="text-slate-500 text-xs">{e.pond ? `Pond ${e.pond}` : 'Farm-wide'}</td>
                <td>{e.recordedBy}</td><td><span className={badge(e.status)}>{e.status}</span></td>
                <td className="text-right font-bold text-rose-700">{naira(e.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </div>
      <ShowMore view={view} noun="expenses" />

      <Dialog isOpen={!!sel} onClose={() => setSel(null)} title={sel ? `${sel.category} · ${naira(sel.amount)}` : ''}>
        {sel && (
          <div className="space-y-4">
            {mode === 'view' && (
              <>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                  <div><dt className="text-xs text-slate-500">Status</dt><dd><span className={badge(sel.status)}>{sel.status}</span></dd></div>
                  <div><dt className="text-xs text-slate-500">Date</dt><dd>{sel.date}</dd></div>
                  <div><dt className="text-xs text-slate-500">Allocation</dt><dd>{sel.pond ? `Pond ${sel.pond}` : 'Farm-wide'}{sel.site ? ` · ${sel.site}` : ''}</dd></div>
                  <div><dt className="text-xs text-slate-500">Logged by</dt><dd>{sel.recordedBy}<span className="block text-xs text-slate-500">{when(sel.createdAt)}</span></dd></div>
                  {sel.decidedBy && <div><dt className="text-xs text-slate-500">{sel.status === 'REJECTED' ? 'Rejected by' : 'Approved by'}</dt><dd>{sel.decidedBy}{sel.decidedAt && <span className="block text-xs text-slate-500">{when(sel.decidedAt)}</span>}</dd></div>}
                </dl>
                <div><div className="text-xs text-slate-500">Note</div><p className="text-sm text-slate-800 whitespace-pre-wrap">{sel.note || 'No note.'}</p></div>
                <div>
                  <div className="text-xs text-slate-500 mb-1">Receipt photo</div>
                  {sel.receiptUrl ? (
                    <div className="space-y-2">
                      <a href={sel.receiptUrl} target="_blank" rel="noopener noreferrer"><img src={sel.receiptUrl} alt="Receipt" loading="lazy" className="w-full max-h-72 object-contain rounded-lg border border-slate-200 bg-slate-50" /></a>
                      {isManager && <button type="button" disabled={busy} className="text-xs text-rose-600 hover:underline" onClick={async () => { if (await confirmAction('Remove this receipt photo? The change is recorded in the history.', { title: 'Remove photo', confirmLabel: 'Remove', danger: true })) run(() => removeExpenseReceipt({ id: sel.id })); }}>Remove photo</button>}
                    </div>
                  ) : mayAttach ? (
                    <ImageUploader label="" onUploaded={(url) => { if (url) run(() => attachExpenseReceipt({ id: sel.id, url })); }} />
                  ) : <p className="text-sm text-slate-500">No receipt photo.</p>}
                </div>
                {sel.decisionNote && <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-sm"><span className="text-xs text-slate-500 block">Decision note</span>{sel.decisionNote}</div>}
                <div>
                  <div className="text-xs text-slate-500 mb-1">History</div>
                  {events === null ? <p className="text-xs text-slate-500">Loading…</p> : events.length === 0 ? <p className="text-xs text-slate-500">No history recorded.</p> : (
                    <ul className="space-y-1 text-xs text-slate-700">{events.map((ev, i) => <li key={i}><span className="font-medium">{ev.action}</span> by {ev.by} · {when(ev.at)}{ev.detail ? ` · ${ev.detail}` : ''}</li>)}</ul>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                  {mayDecide && <button className="btn" disabled={busy} onClick={() => run(() => decideExpense({ id: sel.id, decision: 'APPROVE' }))}>Approve</button>}
                  {mayDecide && <button className="btn-secondary text-rose-600" onClick={() => { setMode('reject'); setReason(''); }}>Reject…</button>}
                  {mayEdit && <button className="btn-secondary" onClick={() => setMode('edit')}>Edit</button>}
                  {mayReverse && <button className="btn-secondary text-rose-600" onClick={() => { setMode('reverse'); setReason(''); }}>Reverse…</button>}
                  {!mayEdit && !mayDecide && !mayReverse && isManager && <p className="text-xs text-slate-500">Rejected expenses are final. Log a new one if needed.</p>}
                </div>
              </>
            )}

            {mode === 'edit' && (
              <form className="space-y-3" onSubmit={e => { e.preventDefault(); run(() => updateExpense({ id: sel.id, category: edit.category, amount: Number(edit.amount), note: edit.note || undefined, date: edit.date, pondId: edit.pondId || null })); }}>
                <div className="grid grid-cols-2 gap-3">
                  <div><label className="label">Category</label><select className="input" value={edit.category} onChange={e => setEdit({ ...edit, category: e.target.value })}>{[...new Set([edit.category, ...CATEGORIES])].map(c => <option key={c}>{c}</option>)}</select></div>
                  <div><label className="label">Amount (₦)</label><input type="number" min="1" className="input" value={edit.amount} onChange={e => setEdit({ ...edit, amount: e.target.value })} /></div>
                  <div><label className="label">Date</label><DatePicker value={edit.date} max={today} className="input" onChange={(v) => setEdit({ ...edit, date: v })} /></div>
                  <div><label className="label">Pond</label><select className="input" value={edit.pondId} onChange={e => setEdit({ ...edit, pondId: e.target.value })}><option value="">— Farm-wide —</option>{ponds.map(p => <option key={p.id} value={p.id}>Pond {p.code}</option>)}</select></div>
                  <div className="col-span-2"><label className="label">Note</label><input className="input" value={edit.note} onChange={e => setEdit({ ...edit, note: e.target.value })} /></div>
                </div>
                <div className="flex gap-2"><button className="btn flex-1" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button><button type="button" className="btn-secondary" onClick={() => setMode('view')}>Back</button></div>
              </form>
            )}

            {(mode === 'reject' || mode === 'reverse') && (
              <form className="space-y-3" onSubmit={e => { e.preventDefault(); run(() => mode === 'reject' ? decideExpense({ id: sel.id, decision: 'REJECT', note: reason }) : reverseExpense({ id: sel.id, reason })); }}>
                <p className="text-xs text-slate-600">{mode === 'reject' ? 'The submitter will see this reason.' : 'The expense stops counting in costs. The record and reason are kept for audit.'}</p>
                <div><label className="label">Reason (required)</label><input className="input" value={reason} onChange={e => setReason(e.target.value)} autoFocus /></div>
                <div className="flex gap-2"><button className="btn flex-1 bg-rose-600 hover:bg-rose-700" disabled={busy || reason.trim().length < 3}>{mode === 'reject' ? 'Reject expense' : 'Reverse expense'}</button><button type="button" className="btn-secondary" onClick={() => setMode('view')}>Back</button></div>
              </form>
            )}
            {dmsg && <p className="text-sm text-rose-600">{dmsg}</p>}
          </div>
        )}
      </Dialog>
    </div>
  );
}
