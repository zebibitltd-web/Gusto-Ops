import { describe, it, expect } from 'vitest';
import { feedByPellet } from './feed-by-pellet';

describe('feedByPellet', () => {
  it('groups by pellet size and prices each band per kg', () => {
    const r = feedByPellet([
      { pelletSizeMm: 6, feedActualKg: 10, feedCost: 18_000 },
      { pelletSizeMm: 6, feedActualKg: 10, feedCost: 18_000 },
      { pelletSizeMm: 9, feedActualKg: 5, feedCost: 10_000 },
      { pelletSizeMm: 2, feedActualKg: 1, feedCost: 2_500 },
    ]);
    expect(r.map(x => x.pelletMm)).toEqual([2, 6, 9]);
    expect(r[1]).toMatchObject({ kg: 20, cost: 36_000, costPerKg: 1800, logs: 2 });
    expect(r[2].costPerKg).toBe(2000);
  });
  it('skips meals with no feed and leaves price blank when cost is unknown', () => {
    const r = feedByPellet([{ pelletSizeMm: 6, feedActualKg: 0, feedCost: 0 }, { pelletSizeMm: 4, feedActualKg: 3, feedCost: null }]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ pelletMm: 4, kg: 3, cost: 0, costPerKg: null });
  });
});
