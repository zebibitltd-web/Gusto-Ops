import { describe, it, expect, vi, beforeEach } from 'vitest';

const { db, baseline, gate } = vi.hoisted(() => ({
  db: {
    batch: { findUnique: vi.fn() },
    harvestEvent: { findUnique: vi.fn(), findMany: vi.fn() },
    dailyLog: { findUnique: vi.fn() },
  },
  baseline: vi.fn(),
  gate: vi.fn(),
}));
vi.mock('@/lib/prisma', () => ({ prisma: db }));
vi.mock('@/lib/audit', () => ({ audit: vi.fn() }));
vi.mock('@/lib/automation/baseline', () => ({ getBatchBaseline: (...a: unknown[]) => baseline(...a) }));
vi.mock('./batch-state.service', () => ({ getBatchFeedState: vi.fn().mockResolvedValue({ weight: { weightG: 500 } }) }));
vi.mock('./alerts.service', () => ({ raiseAlerts: vi.fn() }));
vi.mock('./weigh-in-gate.service', () => ({ assertWeighInGate: (...a: unknown[]) => gate(...a) }));

import { submitLog } from './daily-log.service';
import { recordHarvest } from './harvest.service';

const batch = (o: Record<string, unknown> = {}) => ({ id: 'b', status: 'ACTIVE', stockingDate: new Date('2026-09-01T00:00:00Z'), pond: { siteId: 's1' }, ...o });
const log = { batchId: 'b', date: '2026-12-20', meal: 'AM' as const, feedActualKg: 5, deaths: 0 };
const harvest = { batchId: 'b', date: '2026-12-20', type: 'PARTIAL' as const, liveWeightKg: 100, fishCount: 200, lines: [{ gradeCode: 'A', count: 200, weightKg: 100, unitPrice: 2000 }] };

beforeEach(() => { vi.clearAllMocks(); gate.mockResolvedValue(undefined); db.harvestEvent.findUnique.mockResolvedValue(null); db.harvestEvent.findMany.mockResolvedValue([]); db.dailyLog.findUnique.mockResolvedValue(null); baseline.mockResolvedValue({ survivors: 4500, daysSinceBaseline: 2, meanWeightG: 500 }); });

describe('submitLog guards', () => {
  it('rejects a batch that does not exist', async () => { db.batch.findUnique.mockResolvedValue(null); await expect(submitLog(log, 'u', ['s1'])).rejects.toMatchObject({ status: 404 }); });
  it('rejects a site the user cannot see', async () => { db.batch.findUnique.mockResolvedValue(batch()); await expect(submitLog(log, 'u', ['other'])).rejects.toMatchObject({ status: 403 }); });
  it('rejects a closed batch', async () => { db.batch.findUnique.mockResolvedValue(batch({ status: 'CLOSED' })); await expect(submitLog(log, 'u', ['s1'])).rejects.toMatchObject({ status: 409 }); });
  it('rejects a log dated in the future', async () => { db.batch.findUnique.mockResolvedValue(batch()); await expect(submitLog({ ...log, date: '2099-01-01' }, 'u', ['s1'])).rejects.toMatchObject({ status: 400 }); });
  it('rejects a log dated before stocking', async () => { db.batch.findUnique.mockResolvedValue(batch()); await expect(submitLog({ ...log, date: '2026-08-01' }, 'u', ['s1'])).rejects.toMatchObject({ status: 400 }); });
  it('asks to confirm an implausible number of deaths', async () => { db.batch.findUnique.mockResolvedValue(batch()); await expect(submitLog({ ...log, deaths: 3000 }, 'u', ['s1'])).rejects.toMatchObject({ appCode: 'DEATHS_CHECK' }); });
});

describe('submitLog weigh-in gate', () => {
  it('asks the gate before it accepts a new log, with the log date and meal', async () => {
    db.batch.findUnique.mockResolvedValue(batch());
    await submitLog({ ...log, deaths: 3000 }, 'u', ['s1']).catch(() => {});
    expect(gate).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' }), '2026-12-20', expect.any(Date), 'AM');
  });
  it('stops the log when the batch is overdue for its weigh-in', async () => {
    db.batch.findUnique.mockResolvedValue(batch());
    gate.mockRejectedValue(Object.assign(new Error('Weigh-in overdue'), { status: 409, appCode: 'WEIGH_IN_REQUIRED' }));
    await expect(submitLog(log, 'u', ['s1'])).rejects.toMatchObject({ status: 409, appCode: 'WEIGH_IN_REQUIRED' });
  });
});

describe('recordHarvest guards', () => {
  it('rejects a closed batch', async () => { db.batch.findUnique.mockResolvedValue(batch({ status: 'ARCHIVED' })); await expect(recordHarvest(harvest, 'u', ['s1'])).rejects.toMatchObject({ status: 409 }); });
  it('rejects grade weights that do not add up to the live weight', async () => {
    db.batch.findUnique.mockResolvedValue(batch());
    await expect(recordHarvest({ ...harvest, lines: [{ gradeCode: 'A', count: 100, weightKg: 60, unitPrice: 2000 }] }, 'u', ['s1'])).rejects.toMatchObject({ status: 400 });
  });
  it('blocks harvesting more fish than remain', async () => {
    db.batch.findUnique.mockResolvedValue(batch()); baseline.mockResolvedValue({ survivors: 100, daysSinceBaseline: 2, meanWeightG: 500 });
    await expect(recordHarvest(harvest, 'u', ['s1'])).rejects.toMatchObject({ appCode: 'OVERCOUNT' });
  });
  it('flags an exact repeat of the same harvest', async () => {
    db.batch.findUnique.mockResolvedValue(batch()); db.harvestEvent.findMany.mockResolvedValue([{ date: new Date('2026-12-20T00:00:00Z'), fishCount: 200, liveWeightKg: 100 }]);
    await expect(recordHarvest(harvest, 'u', ['s1'])).rejects.toMatchObject({ appCode: 'DUPLICATE' });
  });
});
