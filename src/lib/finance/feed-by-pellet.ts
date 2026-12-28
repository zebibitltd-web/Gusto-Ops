/** Feed used and its cost, grouped by pellet size (the farm's price bands: 6 mm base, 9 mm when bought). */
export interface PelletLog { pelletSizeMm: number; feedActualKg: number | null; feedCost: number | null }
export interface PelletBand { pelletMm: number; kg: number; cost: number; costPerKg: number | null; logs: number }

export function feedByPellet(logs: PelletLog[]): PelletBand[] {
  const m = new Map<number, { kg: number; cost: number; logs: number }>();
  for (const l of logs) {
    const kg = l.feedActualKg ?? 0;
    if (kg <= 0) continue;
    const key = Math.round(l.pelletSizeMm * 10) / 10;
    const row = m.get(key) ?? { kg: 0, cost: 0, logs: 0 };
    row.kg += kg; row.cost += l.feedCost ?? 0; row.logs += 1;
    m.set(key, row);
  }
  return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([pelletMm, r]) => ({
    pelletMm, kg: Math.round(r.kg * 10) / 10, cost: Math.round(r.cost), logs: r.logs,
    costPerKg: r.cost > 0 && r.kg > 0 ? Math.round(r.cost / r.kg) : null,
  }));
}
