import { describe, it, expect, vi, beforeEach } from 'vitest';
const db = vi.hoisted(() => ({ batch: { findMany: vi.fn() }, alert: { create: vi.fn(), updateMany: vi.fn() } }));
vi.mock('@/lib/prisma', () => ({ prisma: db }));
import { raiseWeighInAlerts } from './weigh-in-alert.service';

const stocking = new Date('2026-11-11T00:00:00.000Z'); // 2026-12-24 is day 44
const b = (o: object = {}) => ({ id: 'b1', stage: 'GROW_OUT', stockingDate: stocking, pond: { code: 'POND 005' }, checks: [{ dayNumber: 28 }], harvests: [], alerts: [], ...o }); // due day 42
const today = new Date('2026-12-24T00:00:00.000Z');
beforeEach(() => { vi.clearAllMocks(); });

describe('raiseWeighInAlerts', () => {
  it('raises a warning for a batch 2 days overdue, naming the pond', async () => {
    db.batch.findMany.mockResolvedValue([b()]);
    expect(await raiseWeighInAlerts(today)).toEqual({ raised: 1, cleared: 0 });
    expect(db.alert.create.mock.calls[0][0].data).toMatchObject({ batchId: 'b1', type: 'WEIGH_IN_OVERDUE', severity: 'WARNING', actualValue: 2 });
    expect(db.alert.create.mock.calls[0][0].data.message).toMatch(/POND 005.*2 days overdue.*continues/);
  });
  it('does not repeat an alert that is already open', async () => {
    db.batch.findMany.mockResolvedValue([b({ alerts: [{ id: 'a1', severity: 'WARNING' }] })]);
    expect(await raiseWeighInAlerts(today)).toEqual({ raised: 0, cleared: 0 });
    expect(db.alert.create).not.toHaveBeenCalled();
  });
  it('escalates to critical at 5 days and closes the warning', async () => {
    db.batch.findMany.mockResolvedValue([b({ checks: [{ dayNumber: 25 }], alerts: [{ id: 'a1', severity: 'WARNING' }] })]); // due 39, day 44 = 5 late
    await raiseWeighInAlerts(today);
    expect(db.alert.create.mock.calls[0][0].data.severity).toBe('CRITICAL');
    expect(db.alert.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: ['a1'] } } }));
  });
  it('closes open alerts once the batch has been weighed', async () => {
    db.batch.findMany.mockResolvedValue([b({ checks: [{ dayNumber: 44 }], alerts: [{ id: 'a1', severity: 'CRITICAL' }] })]);
    expect(await raiseWeighInAlerts(today)).toEqual({ raised: 0, cleared: 1 });
    expect(db.alert.create).not.toHaveBeenCalled();
  });
  it('leaves a batch that is on schedule alone', async () => {
    db.batch.findMany.mockResolvedValue([b({ checks: [{ dayNumber: 40 }] })]);
    expect(await raiseWeighInAlerts(today)).toEqual({ raised: 0, cleared: 0 });
    expect(db.alert.updateMany).not.toHaveBeenCalled();
  });
});
