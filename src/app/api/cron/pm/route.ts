import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { watDateKey, todayUTC } from '@/lib/utils/date';
import { drainQueue } from '@/server/services/whatsapp.service';
import { generateUpcomingTasks, sendTaskReminders, markOverdueTasks } from '@/server/services/task.service';
import { checkLowStockAlerts } from '@/server/services/inventory.service';

export const runtime = 'nodejs';

async function verifyCron(req: Request) {
  const expected = process.env.CRON_SECRET;
  if (!expected || expected.length < 16) return false;
  const auth = req.headers.get('authorization') ?? '';
  return auth === `Bearer ${expected}`;
}

export async function GET(req: Request) {
  if (!(await verifyCron(req))) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const dateKey = watDateKey();
  const today = todayUTC();
  const results: Record<string, unknown> = { dateKey };

const [generated, reminded, overdueTasks, lowStockAlerts] = await Promise.all([
  generateUpcomingTasks().catch(() => 0),
  sendTaskReminders().catch(() => 0),
  markOverdueTasks().catch(() => 0),
  checkLowStockAlerts().catch(() => 0),
]);
results.lowStockAlerts = lowStockAlerts;

  const key = `${dateKey}:PM`;
  const claimed = await prisma.cronRun
    .create({ data: { job: 'missed_pm', dateKey: key } })
    .then(() => true)
    .catch((e: any) => e.code !== 'P2002');

  if (claimed) {
    const active = await prisma.batch.findMany({ where: { status: { in: ['ACTIVE', 'HARVESTING'] } } });
    for (const b of active) {
      const log = await prisma.dailyLog.findFirst({ where: { batchId: b.id, date: today, meal: 'PM' } });
      if (!log) await prisma.alert.create({
        data: { batchId: b.id, type: 'MISSED_LOG', severity: 'WARNING', message: 'PM log not submitted by 19:00 WAT' },
      });
    }
    
    // Only invoices that are not yet flagged OVERDUE, so each invoice alerts once (not every evening).
    const overdue = await prisma.sale.findMany({
      where: { status: { in: ['UNPAID', 'PARTIAL'] }, dueDate: { lt: new Date() } },
      include: {
        batch: { select: { id: true, pond: { select: { site: { select: { farmId: true } } } } } },
        referralSite: { select: { farmId: true } },
      },
    });

    // FIX: Wrap in transaction so it doesn't partially fail
    await prisma.$transaction(async (tx) => {
      for (const s of overdue) {
        await tx.sale.update({ where: { id: s.id }, data: { status: 'OVERDUE' } });
        await tx.alert.create({
          data: {
            type: 'OVERDUE_RECEIVABLE', severity: 'WARNING', message: `Invoice ${s.invoiceNo} overdue`,
            batchId: s.batch?.id ?? null,
            farmId: s.batch?.pond.site.farmId ?? s.referralSite?.farmId ?? null,
          },
        });
      }
    });

    results.pmChecked = active.length;
    results.overdue = overdue.length;
  }

  results.whatsapp = await drainQueue(25);
  return NextResponse.json({ ok: true, ...results });
}
