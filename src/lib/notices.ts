import { prisma } from './prisma';
import { NoticeType, Audience } from '@prisma/client';

export async function getActiveNotices(q: { farmId: string; type: NoticeType; roles: Audience[] }) {
  const now = new Date();
  const audiences = Array.from(new Set([...q.roles, 'ALL' as Audience]));
  return prisma.notice.findMany({
    where: {
      farmId: q.farmId, type: q.type, active: true,
      audience: { in: audiences },
      AND: [
        { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
        { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
      ],
    },
    orderBy: { createdAt: 'desc' },
  });
}

export async function getLoginNotices() {
  const now = new Date();
  return prisma.notice.findMany({
    where: {
      type: 'LOGIN_NOTICE', active: true,
      AND: [
        { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
        { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
      ],
    },
    orderBy: { createdAt: 'desc' },
    take: 3,
  });
}
