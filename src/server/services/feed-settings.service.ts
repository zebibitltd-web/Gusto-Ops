import { prisma } from '@/lib/prisma';
import { FEED_SETTINGS_KEY, normalizeFeedSettings, type FeedSettings } from '@/lib/automation/feed-settings';

export async function getFeedSettings(farmId: string): Promise<FeedSettings> {
  const row = await prisma.config.findUnique({ where: { farmId_key: { farmId, key: FEED_SETTINGS_KEY } } });
  return normalizeFeedSettings(row?.valueJson);
}

export async function saveFeedSettings(farmId: string, raw: unknown): Promise<FeedSettings> {
  const value = normalizeFeedSettings(raw);
  await prisma.config.upsert({
    where: { farmId_key: { farmId, key: FEED_SETTINGS_KEY } },
    create: { farmId, key: FEED_SETTINGS_KEY, valueJson: value as object },
    update: { valueJson: value as object },
  });
  return value;
}
