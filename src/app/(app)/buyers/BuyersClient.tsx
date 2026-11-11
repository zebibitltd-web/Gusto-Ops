'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createBuyer, updateBuyerCredit } from '@/app/actions/buyers';

interface BuyerRow {
  id: string;
  name: string;
  type: string;
  phone: string | null;
  creditLimit: number;
  saleCount: number;
  totalSpent: number;
  outstanding: number;
  lastPurchaseAt: string | null;
}

const TYPES = ['wholesaler', 'retailer', 'restaurant', 'institution', 'consumer'] as const;

export function BuyersClient({ buyers }: { buyers: BuyerRow[] }) {
  const router = useRouter();
  const [show, setShow] = useState(buyers.length === 0);
  const [form, setForm] = useState({
    name: '',
    type: 'wholesaler' as typeof TYPES[number],
    phone: '',
    creditLimit: '0',
  });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const res = await createBuyer({
      name: form.name,
      type: form.type,
      phone: form.phone || undefined,
      creditLimit: Number(form.creditLimit) || 0,
    });
    setBusy(false);
    if (!res.ok) {
      setMsg(`Error: ${res.message}`);
      return;
    }
    setMsg('Buyer created.');
    setForm({ name: '', type: 'wholesaler', phone: '', creditLimit: '0' });
    router.refresh();
  }

  async function editCredit(buyer: BuyerRow) {
    const input = prompt(`Credit limit for ${buyer.name} (₦):`, String(buyer.creditLimit));
    if (input === null) return;
    const n = Number(input);
    if (isNaN(n) || n < 0) {
      alert('Invalid amount');
      return;
    }
    const res = await updateBuyerCredit({ buyerId: buyer.id, creditLimit: n });
    if (!res.ok) alert(`Error: ${res.message}`);
    else router.refresh();
  }

  return (
    <div className="space-y-4">
      {msg && (
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-800">
          {msg}
        </div>
      )}

      {show ? (
        <form onSubmit={save} className="card p-6 space-y-3">
          <h2 className="font-semibold text-slate-900">Add buyer</h2>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Name</label>
              <input
                value={form.name}
                onChange={e => setForm({ ...form, name: e.target.value })}
                className="input"
                required
                maxLength={120}
              />
            </div>
            <div>
              <label className="label">Type</label>
              <select
                value={form.type}
                onChange={e => setForm({ ...form, type: e.target.value as any })}
                className="input"
              >
                {TYPES.map(t => (
                  <option key={t} value={t}>
                    {t[0].toUpperCase() + t.slice(1)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Phone</label>
              <input
                value={form.phone}
                onChange={e => setForm({ ...form, phone: e.target.value })}
                className="input"
                maxLength={30}
                placeholder="+234..."
              />
            </div>
            <div>
              <label className="label">Credit limit (₦)</label>
              <input
                type="number"
                value={form.creditLimit}
                onChange={e => setForm({ ...form, creditLimit: e.target.value })}
                className="input"
                min={0}
              />
            </div>
          </div>
          <div className="flex gap-2">
            <button className="btn" disabled={busy}>
              {busy ? 'Creating…' : 'Create buyer'}
            </button>
            {buyers.length > 0 && (
              <button type="button" className="btn-ghost" onClick={() => setShow(false)}>
                Cancel
              </button>
            )}
          </div>
        </form>
      ) : (
        <button className="btn" onClick={() => setShow(true)}>
          + Add buyer
        </button>
      )}

      {buyers.length > 0 && (
        <div className="card overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Type</th>
                  <th>Contact</th>
                  <th className="text-right">Sales</th>
                  <th className="text-right">Total spent</th>
                  <th className="text-right">Outstanding</th>
                  <th className="text-right">Credit limit</th>
                  <th>Last purchase</th>
                </tr>
              </thead>
              <tbody>
                {buyers.map(b => (
                  <tr key={b.id}>
                    <td className="font-medium text-slate-900">{b.name}</td>
                    <td className="text-slate-600">{b.type}</td>
                    <td className="text-slate-600 text-xs">{b.phone ?? '—'}</td>
                    <td className="text-right text-slate-600">{b.saleCount}</td>
                    <td className="text-right font-medium text-slate-900">
                      ₦{b.totalSpent.toLocaleString()}
                    </td>
                    <td
                      className={`text-right font-medium ${
                        b.outstanding > 0 ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      ₦{b.outstanding.toLocaleString()}
                    </td>
                    <td className="text-right">
                      <button
                        onClick={() => editCredit(b)}
                        className="text-xs text-teal-700 hover:underline"
                      >
                        ₦{b.creditLimit.toLocaleString()}
                      </button>
                    </td>
                    <td className="text-slate-600 text-xs">
                      {b.lastPurchaseAt
                        ? new Date(b.lastPurchaseAt).toLocaleDateString('en-GB')
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
