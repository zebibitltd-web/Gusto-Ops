import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { watHour, watDateKey, todayUTC } from '@/lib/utils/date';
import { drainQueue } from '@/server/services/whatsapp.service';
import { generateUpcomingTasks, sendTaskReminders, markOverdueTasks } from '@/server/services/task.service';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const expected = process.env.CRON_SECRET;
  if (!expected || expected.length < 16) {
    console.error('[cron] CRON_SECRET not configured or too short');
    return NextResponse.json({ error: 'misconfigured' }, { status: 500 });
  }
  const auth = req.headers.get('authorization') ?? '';
  if (auth !== `Bearer ${expected}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const hour = watHour();
  const dateKey = watDateKey();
  const today = todayUTC();
  const results: Record<string, unknown> = { hour, dateKey };

  const [generated, reminded, overdueTasks] = await Promise.all([
    generateUpcomingTasks().catch(() => 0),
    sendTaskReminders().catch(() => 0),
    markOverdueTasks().catch(() => 0),
  ]);
  results.tasks = { generated, reminded, overdueTasks };

  if (hour >= 10 && hour < 19) {
    const key = `${dateKey}:AM`;
    const claimed = await prisma.cronRun
      .create({ data: { job: 'missed_am', dateKey: key } })
      .then(() => true)
      .catch((e: any) => e.code !== 'P2002');
    if (claimed) {
      const active = await prisma.batch.findMany({ where: { status: 'ACTIVE' } });
      for (const b of active) {
        const log = await prisma.dailyLog.findFirst({ where: { batchId: b.id, date: today, meal: 'AM' } });
        if (!log) await prisma.alert.create({
          data: { batchId: b.id, type: 'MISSED_LOG', severity: 'WARNING', message: 'AM log not submitted by 10:00 WAT' },
        });
      }
      results.amChecked = active.length;
    }
  }

  if (hour >= 19 || hour < 6) {
    const key = `${dateKey}:PM`;
    const claimed = await prisma.cronRun
      .create({ data: { job: 'missed_pm', dateKey: key } })
      .then(() => true)
      .catch((e: any) => e.code !== 'P2002');
    if (claimed) {
      const active = await prisma.batch.findMany({ where: { status: 'ACTIVE' } });
      for (const b of active) {
        const log = await prisma.dailyLog.findFirst({ where: { batchId: b.id, date: today, meal: 'PM' } });
        if (!log) await prisma.alert.create({
          data: { batchId: b.id, type: 'MISSED_LOG', severity: 'WARNING', message: 'PM log not submitted by 19:00 WAT' },
        });
      }
      const overdue = await prisma.sale.findMany({
        where: { status: { in: ['UNPAID', 'PARTIAL', 'OVERDUE'] }, dueDate: { lt: new Date() } },
      });
      for (const s of overdue) {
        await prisma.sale.update({ where: { id: s.id }, data: { status: 'OVERDUE' } });
        await prisma.alert.create({ data: { type: 'OVERDUE_RECEIVABLE', severity: 'WARNING', message: `Invoice ${s.invoiceNo} overdue` } });
      }
      results.pmChecked = active.length;
      results.overdue = overdue.length;
    }
  }

  results.whatsapp = await drainQueue(25);
  return NextResponse.json({ ok: true, ...results });
}
