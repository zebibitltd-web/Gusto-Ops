import { describe, it, expect } from 'vitest';
import { planStockedCorrection } from './stocked-correction';
import type { ScoreInput } from './scorecard';

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const batch = (o: Partial<ScoreInput> = {}): ScoreInput => ({
  id: 'b', label: 'B', pond: 'P', site: 'S', stage: 'NURSERY', status: 'ACTIVE', parentBatchId: null, lotId: null, supplierName: null, hatchDate: null,
  purchasePricePerFish: null, stockingDate: d('2026-09-14'), stocked: 3000, avgStartWeightG: 1, transferredOut: 0, transfersOut: [], harvestedFish: 0,
  harvestMortality: 0, logs: [{ date: d('2026-10-01'), deaths: 100 }], checks: [], onboarding: null, ...o,
});
const R = 'count was wrong';

describe('an onboarded batch whose first count was wrong (Pond 009: stocked 500, onboarding 480, counted 590 later)', () => {
  const ob = { actualDayNumber: 87, actualMeanWeightG: 350, actualSurvivors: 480, priorDeaths: 0 };
  const pond9 = () => batch({ stocked: 500, logs: [], onboarding: ob, checks: [{ dayNumber: 87, meanWeightG: 350, deathsToDate: 0 }] });
  it('correcting only the stocked count cannot raise the fish alive, and the preview says so', () => {
    const p = planStockedCorrection(pond9(), 590, R, false);
    expect(p).toMatchObject({ ok: true, survivorsBefore: 480, survivorsAfter: 480, earlyLossBefore: 20, earlyLossAfter: 110 });
    expect(p.ok && p.notes.join(' ')).toContain('correct it above');
  });
  it('correcting the onboarding count too brings the fish alive to what was counted', () => {
    const p = planStockedCorrection(pond9(), 590, R, false, 590);
    expect(p).toMatchObject({ ok: true, survivorsBefore: 480, survivorsAfter: 590, earlyLossAfter: 0 });
  });
  it('deaths logged after the onboarding still come off the corrected count', () => {
    const b = batch({ stocked: 500, logs: [{ date: d('2026-12-20'), deaths: 7 }], onboarding: ob, checks: [{ dayNumber: 87, meanWeightG: 350, deathsToDate: 0 }] });
    expect(planStockedCorrection(b, 590, R, false, 590)).toMatchObject({ ok: true, survivorsAfter: 583 });
  });
  it('the onboarding count alone can be corrected, and the stocked count cannot sit below it', () => {
    expect(planStockedCorrection(pond9(), 500, R, false, 495)).toMatchObject({ ok: true, survivorsAfter: 495 });
    expect(planStockedCorrection(pond9(), 500, R, false, 600)).toMatchObject({ ok: false, code: 'validation' });
  });
  it('refuses an onboarding count on a batch without one, a bad count, and fish already sent on beyond it', () => {
    expect(planStockedCorrection(batch(), 3200, R, false, 3000)).toMatchObject({ ok: false });
    expect(planStockedCorrection(pond9(), 590, R, false, 0)).toMatchObject({ ok: false });
    expect(planStockedCorrection({ ...pond9(), transferredOut: 300, harvestedFish: 200 }, 590, R, false, 400)).toMatchObject({ ok: false });
  });
  it('nothing changes: refused', () => {
    expect(planStockedCorrection(pond9(), 500, R, false, 480)).toMatchObject({ ok: false });
  });
});

describe('planStockedCorrection', () => {
  it('raising the count raises the fish alive by the same amount', () => {
    const p = planStockedCorrection(batch(), 3500, R, false);
    expect(p).toMatchObject({ ok: true, delta: 500, survivorsBefore: 2900, survivorsAfter: 3400 });
  });
  it('lowering it lowers the fish alive, never below what is already accounted for', () => {
    expect(planStockedCorrection(batch(), 2500, R, false)).toMatchObject({ ok: true, survivorsAfter: 2400 });
    expect(planStockedCorrection(batch(), 90, R, true)).toMatchObject({ ok: false, code: 'validation' }); // 100 already dead
  });
  it('fish already sent on or harvested set the floor too', () => {
    const b = batch({ transferredOut: 1000, harvestedFish: 500 });
    expect(planStockedCorrection(b, 1500, R, true)).toMatchObject({ ok: false });
    expect(planStockedCorrection(b, 1600, R, true)).toMatchObject({ ok: true, survivorsAfter: 0 });
  });
  it('refuses a closed batch, a transferred batch, the same number, a bad number and a missing reason', () => {
    expect(planStockedCorrection(batch({ status: 'CLOSED' }), 3200, R, false)).toMatchObject({ ok: false, code: 'conflict' });
    expect(planStockedCorrection(batch({ parentBatchId: 'p' }), 3200, R, false)).toMatchObject({ ok: false, code: 'conflict' });
    expect(planStockedCorrection(batch(), 3000, R, false)).toMatchObject({ ok: false, code: 'validation' });
    expect(planStockedCorrection(batch(), 3200.5, R, false)).toMatchObject({ ok: false });
    expect(planStockedCorrection(batch(), 0, R, false)).toMatchObject({ ok: false });
    expect(planStockedCorrection(batch(), 2_000_000, R, true)).toMatchObject({ ok: false });
    expect(planStockedCorrection(batch(), 3200, ' x ', false)).toMatchObject({ ok: false, code: 'validation' });
  });
  it('a change over 25% needs confirmation', () => {
    expect(planStockedCorrection(batch(), 4000, R, false)).toMatchObject({ ok: false, code: 'validation' });
    expect(planStockedCorrection(batch(), 4000, R, true)).toMatchObject({ ok: true, large: true });
    expect(planStockedCorrection(batch(), 3600, R, false)).toMatchObject({ ok: true, large: false });
  });
  it('on an onboarded batch the fish alive stay at the counted figure and only the early loss moves', () => {
    const ob = { actualDayNumber: 40, actualMeanWeightG: 4, actualSurvivors: 2000, priorDeaths: 0 };
    const p = planStockedCorrection(batch({ logs: [], onboarding: ob }), 3300, R, true);
    expect(p).toMatchObject({ ok: true, survivorsBefore: 2000, survivorsAfter: 2000, earlyLossBefore: 1000, earlyLossAfter: 1300 });
    expect(planStockedCorrection(batch({ logs: [], onboarding: ob }), 1900, R, true)).toMatchObject({ ok: false });
  });
  it('mentions the invoice value when a price is known', () => {
    const p = planStockedCorrection(batch({ purchasePricePerFish: 27 }), 3500, R, false);
    expect(p.ok && p.notes.join(' ')).toContain('₦94,500');
  });
});
