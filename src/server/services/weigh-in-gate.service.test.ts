import { describe, it, expect, vi, beforeEach } from 'vitest';

const db = vi.hoisted(() => ({ growthCheck: { findFirst: vi.fn() }, harvestEvent: { findFirst: vi.fn() } }));
vi.mock('@/lib/prisma', () => ({ prisma: db }));
import { getWeighInStatus } from './weigh-in-gate.service';

const batch = { id: 'b1', stage: 'GROW_OUT', stockingDate: new Date('2026-11-11T00:00:00.000Z') };
const at = (ymd: string) => new Date(`${ymd}T12:00:00.000Z`);
beforeEach(() => { vi.resetAllMocks(); db.growthCheck.findFirst.mockResolvedValue({ dayNumber: 28 }); db.harvestEvent.findFirst.mockResolvedValue(null); }); // due day 42

describe('getWeighInStatus', () => {
  it('judges the batch on its own day number', async () => {
    expect((await getWeighInStatus(batch, at('2026-12-14'))).state).toBe('OK'); // day 34
    expect((await getWeighInStatus(batch, at('2026-12-22'))).state).toBe('DUE_TODAY'); // day 42
    expect((await getWeighInStatus(batch, at('2026-12-24'))).state).toBe('OVERDUE'); // day 44
    expect((await getWeighInStatus(batch, at('2026-12-28'))).state).toBe('STALE'); // day 48
  });
  it('a batch never weighed is due after the first interval', async () => {
    db.growthCheck.findFirst.mockResolvedValue(null);
    expect((await getWeighInStatus(batch, at('2026-11-25'))).state).toBe('OVERDUE'); // day 15, due day 14
  });
  it('is cleared by a recent growth check', async () => {
    db.growthCheck.findFirst.mockResolvedValue({ dayNumber: 47 });
    expect((await getWeighInStatus(batch, at('2026-12-27'))).state).toBe('OK');
  });
});
