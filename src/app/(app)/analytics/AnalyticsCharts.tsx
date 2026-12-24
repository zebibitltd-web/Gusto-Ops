'use client';
import { PieChart, Pie, Cell, ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, Legend, CartesianGrid } from 'recharts';

const SLICE_COLORS = ['#0d9488', '#2563eb', '#d97706', '#7c3aed', '#64748b'];
const naira = (n: number) => `₦${Math.round(n).toLocaleString('en-US')}`;
const compact = (n: number) => (Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : Math.abs(n) >= 1e3 ? `${Math.round(n / 1e3)}k` : String(Math.round(n)));

export function CostPie({ slices }: { slices: { key: string; label: string; amount: number }[] }) {
  const data = slices.filter(s => s.amount > 0);
  const total = data.reduce((a, s) => a + s.amount, 0);
  if (total <= 0) return <p className="text-sm text-slate-500 py-10 text-center">No costs recorded in this period.</p>;
  return (
    <div className="grid sm:grid-cols-2 gap-4 items-center">
      <div className="h-56" role="img" aria-label={`Cost breakdown: ${data.map(s => `${s.label} ${Math.round((s.amount / total) * 100)}%`).join(', ')}`}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="amount" nameKey="label" innerRadius="55%" outerRadius="90%" paddingAngle={1} stroke="none">
              {data.map((s, i) => <Cell key={s.key} fill={SLICE_COLORS[i % SLICE_COLORS.length]} />)}
            </Pie>
            <Tooltip formatter={(v) => naira(Number(v))} contentStyle={{ fontSize: 12 }} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      {/* The legend carries the numbers too, so nothing depends on colour alone. */}
      <ul className="space-y-2 text-sm">
        {data.map((s, i) => (
          <li key={s.key} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2 min-w-0"><span className="w-3 h-3 rounded-sm shrink-0" style={{ background: SLICE_COLORS[i % SLICE_COLORS.length] }} /><span className="truncate text-slate-700">{s.label}</span></span>
            <span className="text-right text-slate-900 font-medium whitespace-nowrap">{naira(s.amount)} <span className="text-xs text-slate-500">({Math.round((s.amount / total) * 100)}%)</span></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function RevenueVsCosts({ buckets }: { buckets: { label: string; revenue: number; collected: number; costs: number }[] }) {
  if (buckets.length === 0 || buckets.every(b => b.revenue === 0 && b.costs === 0 && b.collected === 0)) {
    return <p className="text-sm text-slate-500 py-10 text-center">No sales or costs in this period.</p>;
  }
  return (
    <div className="h-72" role="img" aria-label="Revenue, costs and cash collected for each period">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={buckets} margin={{ left: 0, right: 8, top: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
          <XAxis dataKey="label" tick={{ fontSize: 11 }} />
          <YAxis tick={{ fontSize: 11 }} tickFormatter={compact} width={48} />
          <Tooltip formatter={(v) => naira(Number(v))} contentStyle={{ fontSize: 12 }} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          <Bar dataKey="revenue" name="Revenue (sales)" fill="#0d9488" radius={[3, 3, 0, 0]} />
          <Bar dataKey="costs" name="Costs" fill="#d97706" radius={[3, 3, 0, 0]} />
          <Line type="monotone" dataKey="collected" name="Cash collected" stroke="#2563eb" strokeWidth={2} dot={{ r: 3 }} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
