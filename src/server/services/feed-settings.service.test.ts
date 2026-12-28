import { describe, it, expect, vi } from 'vitest';

const m = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ prisma: { config: { findUnique: m.findUnique, upsert: vi.fn() } } }));

import { getFeedSettings } from './feed-settings.service';

describe('getFeedSettings', () => {
  it('reads the stored settings outside a page render every time, so an action never sees a stale copy', async () => {
    m.findUnique.mockResolvedValueOnce({ valueJson: { sortTriggerWeightG: 250 } }).mockResolvedValueOnce({ valueJson: { sortTriggerWeightG: 400 } });
    expect((await getFeedSettings('f1')).sortTriggerWeightG).toBe(250);
    expect((await getFeedSettings('f1')).sortTriggerWeightG).toBe(400);
    expect(m.findUnique).toHaveBeenCalledTimes(2);
  });
});
