'use client';
import {
  LineChart, Line, BarChart, Bar, ComposedChart,
  XAxis, YAxis, Tooltip, Legend, ReferenceLine,
  ResponsiveContainer, CartesianGrid,
} from 'recharts';
import type { ChartData } from '@/server/services/chart-data.service';

const C = {
  teal: '#0d9488', amber: '#d97706', red: '#dc2626',
  green: '#16a34a', slate: '#64748b', blue: '#2563eb',
};

export function DashboardCharts({ data }: { data: ChartData }) {
  if (!data.hasData) {
    return (
      <div className="card p-8 text-center">
        <p className="text-sm text-slate-500">No data yet. Submit a daily log or growth check to start seeing trends.</p>
      </div>
    );
  }
  return (
    <div className="grid md:grid-cols-2 gap-4">
      <GrowthChart data={data.growth} />
      <FcrChart data={data.fcr} target={data.fcrTarget} />
      <FeedChart data={data.feed} />
      <MortalityChart data={data.mortality} />
      <WaterChart data={data.water} />
    </div>
  );
}

function ChartCard({ title, hint, children, tall }: { title: string; hint?: string; children: React.ReactNode; tall?: boolean }) {
  return (
    <div className={`card p-5 ${tall ? 'md:col-span-2' : ''}`}>
      <div className="mb-3">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        {hint && <p className="text-xs text-slate-500 mt-0.5">{hint}</p>}
      </div>
      <div className="h-56">{children}</div>
    </div>
  );
}

function Empty({ msg }: { msg: string }) {
  return <div className="h-full flex items-center justify-center text-sm text-slate-500">{msg}</div>;
}

function GrowthChart({ data }: { data: ChartData['growth'] }) {
  if (data.filter(p => p.actual != null).length < 1) return <ChartCard title="Growth vs plan"><Empty msg="No growth checks yet" /></ChartCard>;
  return (
    <ChartCard title="Growth vs plan" hint="Actual mean weight vs phase target">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
          <XAxis dataKey="day" tick={{ fontSize: 11 }} />
          <YAxis tick={{ fontSize: 11 }} />
          <Tooltip contentStyle={{ fontSize: 12 }} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          <Line type="monotone" dataKey="target" stroke={C.slate} strokeDasharray="4 4" dot={false} name="Target (g)" />
          <Line type="monotone" dataKey="actual" stroke={C.teal} dot={{ r: 3 }} connectNulls name="Actual (g)" />
        </LineChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

function FcrChart({ data, target }: { data: ChartData['fcr']; target: number }) {
  if (data.filter(p => p.fcr != null).length < 1) return <ChartCard title="FCR trend"><Empty msg="Needs at least 1 growth check" /></ChartCard>;
  return (
    <ChartCard title="FCR trend" hint={`Cumulative FCR since baseline vs ${target.toFixed(2)} target`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
          <XAxis dataKey="day" tick={{ fontSize: 11 }} />
          <YAxis tick={{ fontSize: 11 }} domain={['auto', 'auto']} />
          <Tooltip contentStyle={{ fontSize: 12 }} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          <ReferenceLine y={target} stroke={C.amber} strokeDasharray="4 4" label={{ value: `Target ${target.toFixed(2)}`, fontSize: 10, fill: C.amber, position: 'insideTopRight' }} />
          <Line type="monotone" dataKey="fcr" stroke={C.teal} dot={{ r: 3 }} connectNulls name="FCR" />
        </LineChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

function FeedChart({ data }: { data: ChartData['feed'] }) {
  if (data.length < 2) return <ChartCard title="Feed target vs actual"><Empty msg="Need 2+ days of logs" /></ChartCard>;
  return (
    <ChartCard title="Feed target vs actual" hint="Last 14 days, kg per day">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
          <XAxis dataKey="date" tick={{ fontSize: 10 }} tickFormatter={d => d.slice(5)} />
          <YAxis tick={{ fontSize: 11 }} />
          <Tooltip contentStyle={{ fontSize: 12 }} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          <Bar dataKey="target" fill={C.slate} name="Target" radius={[4, 4, 0, 0]} />
          <Bar dataKey="actual" fill={C.teal} name="Actual" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

function MortalityChart({ data }: { data: ChartData['mortality'] }) {
  if (data.length === 0) return <ChartCard title="Mortality"><Empty msg="No deaths recorded" /></ChartCard>;
  return (
    <ChartCard title="Mortality" hint="Daily bars + cumulative line">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
          <XAxis dataKey="date" tick={{ fontSize: 10 }} tickFormatter={d => d.slice(5)} />
          <YAxis yAxisId="left" tick={{ fontSize: 11 }} />
          <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11 }} />
          <Tooltip contentStyle={{ fontSize: 12 }} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          <Bar yAxisId="left" dataKey="daily" fill={C.red} name="Daily" radius={[4, 4, 0, 0]} />
          <Line yAxisId="right" type="monotone" dataKey="cumulative" stroke={C.amber} dot={false} name="Cumulative" />
        </ComposedChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

function WaterChart({ data }: { data: ChartData['water'] }) {
  if (data.length < 2) return <ChartCard title="Water quality"><Empty msg="Need 2+ days of readings" /></ChartCard>;
  return (
    <ChartCard title="Water quality" hint="pH / TAN / DO · daily averages, last 30 days" tall>
      <div className="grid grid-cols-3 gap-3 h-full">
        <Mini data={data} dataKey="ph" color={C.blue} label="pH" refY={7.5} refLabel="7.5" />
        <Mini data={data} dataKey="tan" color={C.amber} label="TAN (mg/L)" refY={1} refLabel="1.0" />
        <Mini data={data} dataKey="do" color={C.green} label="DO (mg/L)" refY={3} refLabel="3.0" />
      </div>
    </ChartCard>
  );
}

function Mini({ data, dataKey, color, label, refY, refLabel }: {
  data: ChartData['water']; dataKey: 'ph' | 'tan' | 'do';
  color: string; label: string; refY: number; refLabel: string;
}) {
  return (
    <div>
      <div className="text-xs font-medium text-slate-600 mb-1">{label}</div>
      <ResponsiveContainer width="100%" height={160}>
        <LineChart data={data}>
          <XAxis dataKey="date" tick={{ fontSize: 9 }} tickFormatter={d => d.slice(5)} />
          <YAxis tick={{ fontSize: 9 }} domain={['auto', 'auto']} />
          <Tooltip contentStyle={{ fontSize: 11 }} />
          <ReferenceLine y={refY} stroke={C.slate} strokeDasharray="3 3" label={{ value: refLabel, fontSize: 9, fill: C.slate, position: 'insideTopRight' }} />
          <Line type="monotone" dataKey={dataKey} stroke={color} dot={false} connectNulls />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
