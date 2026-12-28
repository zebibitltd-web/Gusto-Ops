import { describe, it, expect, vi, beforeEach } from 'vitest';

const db = vi.hoisted(() => ({
  growthCheck: { findFirst: vi.fn() },
  auditLog: { findFirst: vi.fn() },
  dailyLog: { findUnique: vi.fn() },
  harvestEvent: { findFirst: vi.fn() },
}));
vi.mock('@/lib/prisma', () => ({ prisma: db }));

import { assertWeighInGate, getWeighInStatus } from './weigh-in-gate.service';

const batch = { id: 'b1', stage: 'GROW_OUT', stockingDate: new Date('2026-11-11T00:00:00.000Z') };
const at = (ymd: string) => new Date(`${ymd}T12:00:00.000Z`);

beforeEach(() => {
  vi.resetAllMocks();
  db.growthCheck.findFirst.mockResolvedValue({ dayNumber: 28 }); // due day 42
  db.auditLog.findFirst.mockResolvedValue(null);
  db.dailyLog.findUnique.mockResolvedValue(null);
  db.harvestEvent.findFirst.mockResolvedValue(null);
});

describe('assertWeighInGate', () => {
  it('lets a log through while the weigh-in is current', async () => {
    // 2026-12-14 is day 34: due in 8 days
    await expect(assertWeighInGate(batch, '2026-12-14', at('2026-12-14'), 'AM')).resolves.toBeUndefined();
    expect(db.auditLog.findFirst).not.toHaveBeenCalled();
  });
  it('lets a log through one day overdue (grace period)', async () => {
    // day 43 = 2026-12-23: 1 day overdue
    await expect(assertWeighInGate(batch, '2026-12-23', at('2026-12-23'), 'AM')).resolves.toBeUndefined();
  });
  it('refuses a new log two days overdue with WEIGH_IN_REQUIRED (409)', async () => {
    // day 44 = 2026-12-24
    await expect(assertWeighInGate(batch, '2026-12-24', at('2026-12-24'), 'AM')).rejects.toMatchObject({ status: 409, appCode: 'WEIGH_IN_REQUIRED' });
  });
  it('lets it through when a manager overrode that day', async () => {
    db.auditLog.findFirst.mockResolvedValue({ id: 'a1' });
    await expect(assertWeighInGate(batch, '2026-12-27', at('2026-12-27'), 'AM')).resolves.toBeUndefined();
    expect(db.auditLog.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ entityId: 'b1', action: 'weigh_in_override', afterJson: { path: ['validOn'], equals: '2026-12-27' } }),
    }));
  });
  it('an override for one day does not cover another day', async () => {
    db.auditLog.findFirst.mockImplementation(async (a: any) => (a.where.afterJson.equals === '2026-12-27' ? { id: 'a1' } : null));
    await expect(assertWeighInGate(batch, '2026-12-28', at('2026-12-28'), 'AM')).rejects.toMatchObject({ appCode: 'WEIGH_IN_REQUIRED' });
  });
  it('still allows correcting a log that is already saved', async () => {
    db.dailyLog.findUnique.mockResolvedValue({ id: 'l1' });
    await expect(assertWeighInGate(batch, '2026-12-27', at('2026-12-27'), 'PM')).resolves.toBeUndefined();
  });
  it('is cleared by a growth check on a recent day', async () => {
    db.growthCheck.findFirst.mockResolvedValue({ dayNumber: 47 });
    await expect(assertWeighInGate(batch, '2026-12-27', at('2026-12-27'), 'AM')).resolves.toBeUndefined();
  });
  it('a batch never weighed is blocked two days after the first interval', async () => {
    db.growthCheck.findFirst.mockResolvedValue(null); // due day 14
    await expect(assertWeighInGate(batch, '2026-11-26', at('2026-11-26'), 'AM')).rejects.toMatchObject({ appCode: 'WEIGH_IN_REQUIRED' }); // day 16
    await expect(assertWeighInGate(batch, '2026-11-25', at('2026-11-25'), 'AM')).resolves.toBeUndefined(); // day 15
  });
});

describe('getWeighInStatus', () => {
  it('uses the nursery interval for nursery batches', async () => {
    db.growthCheck.findFirst.mockResolvedValue({ dayNumber: 28 });
    const s = await getWeighInStatus({ ...batch, stage: 'NURSERY' }, at('2026-12-27'));
    expect(s).toMatchObject({ intervalDays: 7, dueDay: 35, state: 'BLOCKED' });
  });
});

describe('after a partial harvest', () => {
  it('asks for a weigh-in 2 days after the harvest, ahead of the regular due day', async () => {
    // last check day 28 (due day 42). Harvest on 2026-12-12 = day 32, so the weigh-in is due day 34 = 2026-12-14.
    db.harvestEvent.findFirst.mockResolvedValue({ date: new Date('2026-12-12T00:00:00.000Z') });
    const st = await getWeighInStatus(batch, at('2026-12-14'));
    expect(st.afterHarvest).toBe(true);
    expect(st.state).toBe('DUE_TODAY');
    await expect(assertWeighInGate(batch, '2026-12-16', at('2026-12-16'), 'AM')).rejects.toMatchObject({ status: 409, appCode: 'WEIGH_IN_REQUIRED' });
  });
  it('only looks at partial harvests on or before the day being judged', async () => {
    await getWeighInStatus(batch, at('2026-12-14'));
    expect(db.harvestEvent.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ type: 'PARTIAL', date: { lte: at('2026-12-14') } }) }));
  });
});
