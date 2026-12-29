import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
  const tx = {
    growthCheck: { upsert: vi.fn() },
    task: { findMany: vi.fn(), update: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
  };
  const db = {
    batch: { findUnique: vi.fn() }, growthCheck: { findFirst: vi.fn() }, dailyLog: { aggregate: vi.fn() },
    batchOnboarding: { findUnique: vi.fn() }, feedSchedule: { findMany: vi.fn() }, feedHold: { findMany: vi.fn() },
    $transaction: vi.fn(),
  };
  return { tx, db };
});
vi.mock('@/lib/prisma', () => ({ prisma: h.db }));
vi.mock('@/lib/audit', () => ({ audit: vi.fn() }));
vi.mock('./batch-state.service', () => ({ getBatchFeedState: vi.fn().mockResolvedValue({ ration: { targetDailyKg: 1, referenceDailyKg: 1 }, band: 'x' }) }));
vi.mock('./performance.service', () => ({ getBatchPerformance: vi.fn().mockResolvedValue(null) }));
vi.mock('@/lib/utils/date', async (orig) => ({ ...(await orig<typeof import('@/lib/utils/date')>()), todayFarm: () => new Date('2026-12-29T00:00:00Z') }));

import { submitGrowth } from './growth.service';

const open = (title: string, id: string) => ({ id, title, notes: null });

beforeEach(() => {
  vi.clearAllMocks();
  // stocked 14 Sep, so 29 Dec is day 107
  h.db.batch.findUnique.mockResolvedValue({ id: 'b1', status: 'ACTIVE', stage: 'GROW_OUT', stockingDate: new Date('2026-09-14T00:00:00Z'), fingerlingsStocked: 600, pondId: 'p1', pond: { siteId: 's1' } });
  h.db.growthCheck.findFirst.mockResolvedValue(null);
  h.db.dailyLog.aggregate.mockResolvedValue({ _sum: { deaths: 0 } });
  h.db.batchOnboarding.findUnique.mockResolvedValue(null);
  h.db.feedSchedule.findMany.mockResolvedValue([]);
  h.db.feedHold.findMany.mockResolvedValue([]);
  h.db.$transaction.mockImplementation(async (fn: (t: typeof h.tx) => unknown) => fn(h.tx));
  h.tx.growthCheck.upsert.mockResolvedValue({ id: 'c1' });
  h.tx.task.findFirst.mockResolvedValue(null);
});

const weights = Array.from({ length: 20 }, (_, i) => 400 + i * 2);
const call = () => submitGrowth({ batchId: 'b1', dayNumber: 107, deathsToDate: 11, weights, confirm: true }, 'u1', ['s1']);
const updates = () => h.tx.task.update.mock.calls.map(c => c[0]);

describe('submitGrowth settles weigh tasks', () => {
  it('closes the overdue day-98 task as late and leaves the next one open (Pond 009)', async () => {
    h.tx.task.findMany.mockResolvedValue([open('Weigh 20 fish — Day 98', 't98'), open('Weigh 20 fish — Day 112', 't112')]);
    await call();
    expect(updates()).toHaveLength(1);
    expect(updates()[0]).toMatchObject({ where: { id: 't98' }, data: { status: 'SKIPPED', completedById: 'u1' } });
    expect(updates()[0].data.notes).toContain('Late: closed by the growth check on day 107');
  });
  it('completes a task that was weighed close to on time', async () => {
    h.tx.task.findMany.mockResolvedValue([open('Weigh 20 fish — Day 105', 't105')]);
    await call();
    expect(updates()[0]).toMatchObject({ where: { id: 't105' }, data: { status: 'COMPLETED' } });
  });
  it('touches no task when none is due yet', async () => {
    h.tx.task.findMany.mockResolvedValue([open('Weigh 20 fish — Day 126', 't126')]);
    await call();
    expect(h.tx.task.update).not.toHaveBeenCalled();
  });
});
