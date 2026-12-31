import { describe, it, expect } from 'vitest';
import { canVoidSale, planHarvestUndo, planHarvestWeight, scaleLines, isVoided, VOID_PREFIX } from './sale-void';

const base = { role: 'MANAGER', status: 'UNPAID', livePayments: 0, batchStatus: 'ACTIVE', reason: 'wrong buyer' };
describe('canVoidSale', () => {
  it('allows an approved, unpaid sale', () => { for (const status of ['UNPAID', 'PARTIAL', 'PAID', 'OVERDUE']) expect(canVoidSale({ ...base, status, }).ok).toBe(true); });
  it('needs a manager or owner and a reason', () => {
    expect(canVoidSale({ ...base, role: 'FARM_HAND' })).toMatchObject({ ok: false, status: 403 });
    expect(canVoidSale({ ...base, reason: ' x ' })).toMatchObject({ ok: false, status: 400 });
  });
  it('pending, rejected or already voided sales are not voidable', () => {
    expect(canVoidSale({ ...base, status: 'PENDING_APPROVAL' })).toMatchObject({ ok: false, status: 409 });
    expect(canVoidSale({ ...base, status: 'REJECTED' })).toMatchObject({ ok: false, status: 409 });
  });
  it('live payments must be reversed first', () => {
    const r = canVoidSale({ ...base, status: 'PAID', livePayments: 1 });
    expect(r.ok).toBe(false); expect((r as { message: string }).message).toMatch(/Reverse them first/);
  });
  it('archived batch blocks it', () => { expect(canVoidSale({ ...base, batchStatus: 'ARCHIVED' }).ok).toBe(false); expect(canVoidSale({ ...base, batchStatus: 'CLOSED' }).ok).toBe(true); expect(canVoidSale({ ...base, batchStatus: null }).ok).toBe(true); });
  it('recognises a voided sale', () => {
    expect(isVoided({ status: 'REJECTED', rejectionReason: `${VOID_PREFIX}typo` })).toBe(true);
    expect(isVoided({ status: 'REJECTED', rejectionReason: 'Too low' })).toBe(false);
    expect(isVoided({ status: 'PAID', rejectionReason: null })).toBe(false);
  });
});

describe('planHarvestUndo', () => {
  it('removes a pond-side harvest and reopens the batch when it was the only one', () => {
    expect(planHarvestUndo({ method: 'pond-side', otherLiveSales: 0, costCount: 0 }, 0, 'HARVESTING')).toEqual({ removeHarvest: true, reopenBatch: true });
  });
  it('keeps the batch in harvesting when other harvests exist', () => {
    expect(planHarvestUndo({ method: 'pond-side', otherLiveSales: 0, costCount: 0 }, 1, 'HARVESTING')).toEqual({ removeHarvest: true, reopenBatch: false });
  });
  it('never removes a normal harvest, or one something else depends on', () => {
    expect(planHarvestUndo({ method: null, otherLiveSales: 0, costCount: 0 }, 0, 'HARVESTING').removeHarvest).toBe(false);
    expect(planHarvestUndo({ method: 'pond-side', otherLiveSales: 1, costCount: 0 }, 0, 'HARVESTING').removeHarvest).toBe(false);
    expect(planHarvestUndo({ method: 'pond-side', otherLiveSales: 0, costCount: 2 }, 0, 'HARVESTING').removeHarvest).toBe(false);
  });
});

describe('planHarvestWeight', () => {
  const i = { role: 'OWNER', reason: 'scale misread', oldKg: 200, newKg: 180, fishCount: 400, soldOnHarvestKg: 100, batchHarvestedKg: 200, batchSoldKg: 100, batchStatus: 'HARVESTING' };
  it('accepts a correction above what is invoiced', () => {
    const r = planHarvestWeight(i); expect(r).toMatchObject({ ok: true, factor: 0.9, avgWeightG: 450, unchanged: false });
  });
  it('cannot go below the invoiced weight', () => {
    expect(planHarvestWeight({ ...i, newKg: 80 })).toMatchObject({ ok: false, status: 409 });
  });
  it('cannot drop the batch below everything invoiced', () => {
    expect(planHarvestWeight({ ...i, soldOnHarvestKg: 0, batchSoldKg: 190, newKg: 100, batchHarvestedKg: 200 })).toMatchObject({ ok: false });
  });
  it('tolerates the 1% / 0.5 kg rounding', () => { expect(planHarvestWeight({ ...i, newKg: 99.7 }).ok).toBe(true); });
  it('role, reason, archived, bad numbers, no change', () => {
    expect(planHarvestWeight({ ...i, role: 'FARM_HAND' })).toMatchObject({ ok: false, status: 403 });
    expect(planHarvestWeight({ ...i, reason: 'a' })).toMatchObject({ ok: false, status: 400 });
    expect(planHarvestWeight({ ...i, batchStatus: 'ARCHIVED' })).toMatchObject({ ok: false });
    expect(planHarvestWeight({ ...i, newKg: 0 })).toMatchObject({ ok: false });
    expect(planHarvestWeight({ ...i, newKg: NaN })).toMatchObject({ ok: false });
    expect(planHarvestWeight({ ...i, newKg: 200 })).toMatchObject({ ok: true, unchanged: true });
  });
});

describe('scaleLines', () => {
  it('scales and sums exactly to the new total', () => {
    const w = scaleLines([{ weightKg: 150 }, { weightKg: 49 }], 180 / 199, 180);
    expect(Math.round(w.reduce((a, x) => a + x, 0) * 100) / 100).toBe(180);
  });
  it('handles no lines', () => { expect(scaleLines([], 2, 10)).toEqual([]); });
  it('one line takes the whole new weight', () => { expect(scaleLines([{ weightKg: 33.33 }], 3, 100)).toEqual([100]); });
});
