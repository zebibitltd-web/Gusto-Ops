import { prisma } from '@/lib/prisma';
import { todayUTC } from '@/lib/utils/date';
import { enqueueText } from './whatsapp.service';

export async function generateUpcomingTasks() {
  const templates = await prisma.taskTemplate.findMany({ where: { active: true } });
  const today = todayUTC();
  let created = 0;
  for (const t of templates) {
    if (t.recurrence === 'EVERY_N_DAYS' && t.intervalDays && t.intervalDays > 0) {
      for (let d = 0; d <= 14; d++) {
        const cand = new Date(today.getTime() + d * 86_400_000);
        const since = Math.floor((cand.getTime() - t.createdAt.getTime()) / 86_400_000);
        if (since >= 0 && since % t.intervalDays === 0) {
          const r = await prisma.task.upsert({
            where: { templateId_dueAt: { templateId: t.id, dueAt: cand } },
            create: { templateId: t.id, siteId: t.siteId, pondId: t.pondId, title: t.title, description: t.description, type: t.type, dueAt: cand },
            update: {},
          }).catch(() => null);
          if (r) created++;
        }
      }
    } else if (t.recurrence === 'WEEKLY' && t.dayOfWeek != null) {
      for (let d = 0; d <= 14; d++) {
        const cand = new Date(today.getTime() + d * 86_400_000);
        if (cand.getUTCDay() === t.dayOfWeek) {
          const r = await prisma.task.upsert({
            where: { templateId_dueAt: { templateId: t.id, dueAt: cand } },
            create: { templateId: t.id, siteId: t.siteId, pondId: t.pondId, title: t.title, description: t.description, type: t.type, dueAt: cand },
            update: {},
          }).catch(() => null);
          if (r) created++;
        }
      }
    }
  }
  return created;
}

export async function generateBatchTasks(batchId: string) {
  const batch = await prisma.batch.findUnique({ where: { id: batchId }, include: { pond: true } });
  if (!batch) return 0;

  // DYNAMIC SCHEDULE: Weigh every 14 days until the target cycle day
  const weighDays = [];
  const target = batch.targetCycleDays || 133;
  for (let day = 14; day <= target; day += 14) {
    weighDays.push(day);
  }

  const today = todayUTC();
  let created = 0;
  for (const day of weighDays) {
    const dueAt = new Date(batch.stockingDate.getTime() + day * 86_400_000);
    const isPast = dueAt < today;
    const existing = await prisma.task.findFirst({
      where: { batchId, type: 'WEIGH', dueAt: { gte: new Date(dueAt.getTime() - 86_400_000), lte: new Date(dueAt.getTime() + 86_400_000) } },
    });
    if (existing) continue;
    await prisma.task.create({
      data: {
        siteId: batch.pond.siteId, pondId: batch.pondId, batchId,
        title: `Weigh 20 fish — Day ${day}`, description: 'Sample 20 fish.',
        type: 'WEIGH', dueAt, status: isPast ? 'OVERDUE' : 'PENDING',
      },
    });
    if (!isPast) created++;
  }
  return created;
}

export async function sendTaskReminders() {
  const now = new Date();
  const lookahead36h = new Date(now.getTime() + 36 * 3_600_000);
  const lookahead3Days = new Date(now.getTime() + 72 * 3_600_000);

  const due = await prisma.task.findMany({
    where: {
      status: 'PENDING',
      AND: [
        {
          OR: [
            { type: { not: 'WEIGH' }, dueAt: { lte: lookahead36h, gte: new Date(now.getTime() - 86_400_000) } },
            { type: 'WEIGH', dueAt: { lte: lookahead3Days, gte: new Date(now.getTime() - 86_400_000) } }
          ]
        },
        {
          OR: [{ reminderSentAt: null }, { reminderSentAt: { lt: new Date(now.getTime() - 86_400_000) } }]
        }
      ]
    },
    include: { site: { include: { farm: { include: { users: true } } } }, pond: true, batch: { select: { cohortCode: true } } },
    take: 50,
  });

  let sent = 0;
  for (const task of due) {
    const recips = task.site.farm.users.filter(
      u => u.whatsappOptIn && u.whatsappPhone && (
        u.role === 'OWNER' || 
        (u.siteId === task.siteId && u.role === 'MANAGER') ||
        u.id === task.assignedToId
      ),
    );
    if (recips.length === 0) continue;

    let urgency = '🟢 Upcoming';
    if (task.dueAt < now) urgency = '🔴 OVERDUE';
    else if (task.dueAt < lookahead36h) urgency = '🟡 Due Today/Tomorrow';
    else if (task.type === 'WEIGH') urgency = '⚖️ 3-Day Weigh Warning';

    const pondLabel = task.pond ? `Pond ${task.pond.code} · ` : '';
    const batchLabel = task.batch?.cohortCode ? `[${task.batch.cohortCode}] ` : '';
    const msg = `${urgency}\n${pondLabel}${batchLabel}${task.title}\nDue: ${task.dueAt.toLocaleString('en-GB', { timeZone: 'Africa/Lagos' })}`;
    
    for (const u of recips) {
      await enqueueText(u.whatsappPhone!, msg, { userId: u.id, batchId: task.batchId ?? undefined });
      sent++;
    }
    await prisma.task.update({ where: { id: task.id }, data: { reminderSentAt: now } });
  }
  return sent;
}

export async function markOverdueTasks() {
  const cutoff = new Date(Date.now() - 86_400_000);
  const toMark = await prisma.task.findMany({
    where: { status: 'PENDING', dueAt: { lt: cutoff } },
    include: { site: { include: { farm: { include: { users: true } } } }, pond: true },
  });

  if (toMark.length === 0) return 0;

  await prisma.task.updateMany({
    where: { id: { in: toMark.map(t => t.id) } },
    data: { status: 'OVERDUE' },
  });

  for (const task of toMark) {
    const recips = task.site.farm.users.filter(u => {
      if (!u.whatsappOptIn || !u.whatsappPhone) return false;
      if (u.id === task.assignedToId) return true;
      if (u.role === 'OWNER') return true;
      if (u.siteId === task.siteId && u.role === 'MANAGER') return true;
      return false;
    });

    const seenPhones = new Set<string>();
    const unique = recips.filter(u => {
      if (seenPhones.has(u.whatsappPhone!)) return false;
      seenPhones.add(u.whatsappPhone!);
      return true;
    });

    const pondLabel = task.pond ? `Pond ${task.pond.code} · ` : '';
    const msg = `🔴 OVERDUE\n${pondLabel}${task.title}\nDue: ${task.dueAt.toLocaleString('en-GB', { timeZone: 'Africa/Lagos' })}`;

    for (const u of unique) {
      await enqueueText(u.whatsappPhone!, msg, { userId: u.id, batchId: task.batchId ?? undefined });
    }
  }
  return toMark.length;
}
