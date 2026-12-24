import { describe, it, expect, vi, beforeEach } from 'vitest';

const baseline = vi.fn();
const feedState = vi.fn();
vi.mock('@/lib/automation/baseline', () => ({ getBatchBaseline: (...a: unknown[]) => baseline(...a) }));
vi.mock('./batch-state.service', () => ({ getBatchFeedState: (...a: unknown[]) => feedState(...a) }));

import { resolveFishCount } from './fish-count';

const base = (o: Record<string, unknown> = {}) => ({ survivors: 4500, daysSinceBaseline: 3, meanWeightG: 500, ...o });
const state = (g: number | null) => ({ weight: { weightG: g } });

describe('resolveFishCount', () => {
  beforeEach(() => { baseline.mockReset(); feedState.mockReset(); });

  it('uses a count the person gave, without looking anything up', async () => {
    expect(await resolveFishCount('b', 200, 380)).toEqual({ count: 380, estimated: false });
    expect(baseline).not.toHaveBeenCalled();
  });
  it('estimates from the latest average weight and says it is an estimate', async () => {
    baseline.mockResolvedValue(base()); feedState.mockResolvedValue(state(500));
    expect(await resolveFishCount('b', 200, null)).toEqual({ count: 400, estimated: true });
  });
  it('refuses a stale weigh-in (the Pond 003 case)', async () => {
    baseline.mockResolvedValue(base({ daysSinceBaseline: 105 })); feedState.mockResolvedValue(state(2));
    await expect(resolveFishCount('b', 199, null)).rejects.toMatchObject({ appCode: 'COUNT_NEEDED' });
  });
  it('refuses an estimate that would take nearly every fish left', async () => {
    baseline.mockResolvedValue(base({ survivors: 500 })); feedState.mockResolvedValue(state(400));
    await expect(resolveFishCount('b', 190, null)).rejects.toMatchObject({ appCode: 'COUNT_NEEDED' });
  });
  it('asks for a count when no weight is known', async () => {
    baseline.mockResolvedValue(base()); feedState.mockResolvedValue(state(null));
    await expect(resolveFishCount('b', 100, null)).rejects.toMatchObject({ appCode: 'COUNT_NEEDED' });
  });
});
