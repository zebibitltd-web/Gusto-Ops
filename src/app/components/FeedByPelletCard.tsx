import type { PelletBand } from '@/lib/finance/feed-by-pellet';

export function FeedByPelletCard({ bands }: { bands: PelletBand[] }) {
  if (bands.length === 0) return null;
  const kg = bands.reduce((a, b) => a + b.kg, 0), cost = bands.reduce((a, b) => a + b.cost, 0);
  return (
    <div className="card p-5">
      <h3 className="font-semibold text-slate-900">Feed by pellet size</h3>
      <p className="text-xs text-slate-500 mb-2">From the feed logs. 6 mm is the base size; 9 mm appears once it has been bought and logged.</p>
      <table className="data-table w-full text-sm">
        <thead><tr><th data-summary>Pellet</th><th className="text-right" data-summary>Feed (kg)</th><th className="text-right" data-summary>Cost</th><th className="text-right">₦/kg</th></tr></thead>
        <tbody>
          {bands.map(b => (
            <tr key={b.pelletMm}><td>{b.pelletMm} mm</td><td className="text-right">{b.kg.toLocaleString()}</td><td className="text-right">₦{b.cost.toLocaleString()}</td><td className="text-right">{b.costPerKg != null ? `₦${b.costPerKg.toLocaleString()}` : '—'}</td></tr>
          ))}
          {bands.length > 1 && <tr className="font-semibold"><td>Total</td><td className="text-right">{Math.round(kg * 10) / 10}</td><td className="text-right">₦{cost.toLocaleString()}</td><td className="text-right">{kg > 0 && cost > 0 ? `₦${Math.round(cost / kg).toLocaleString()}` : '—'}</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
