import { cache } from 'react';
import { prisma } from '@/lib/prisma';
import { FEED_SETTINGS_KEY, normalizeFeedSettings, type FeedSettings } from '@/lib/automation/feed-settings';

/**
 * Read once per page render: a page that shows several batches asks for the same farm settings many times.
 * Outside a page render (server actions, API routes, tests) React's cache does not store anything, so a read there is always fresh.
 */
export const getFeedSettings = cache(async (farmId: string): Promise<FeedSettings> => {
  const row = await prisma.config.findUnique({ where: { farmId_key: { farmId, key: FEED_SETTINGS_KEY } } });
  return normalizeFeedSettings(row?.valueJson);
});

export async function saveFeedSettings(farmId: string, raw: unknown): Promise<FeedSettings> {
  const value = normalizeFeedSettings(raw);
  await prisma.config.upsert({
    where: { farmId_key: { farmId, key: FEED_SETTINGS_KEY } },
    create: { farmId, key: FEED_SETTINGS_KEY, valueJson: value as object },
    update: { valueJson: value as object },
  });
  return value;
}
