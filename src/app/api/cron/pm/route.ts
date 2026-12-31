import { NextResponse } from 'next/server';
import { runOncePerDay } from '@/lib/cron-claim';
import { isInvoiceOverdue } from '@/lib/finance/sale-guards';
import { prisma } from '@/lib/prisma';
import { watDateKey, todayFarm } from '@/lib/utils/date';
import { raiseCronAlerts } from '@/server/services/cron-watch.service';
import { drainQueue } from '@/server/services/whatsapp.service';
import { generateUpcomingTasks, sendTaskReminders, markOverdueTasks } from '@/server/services/task.service';
import { checkLowStockAlerts } from '@/server/services/inventory.service';
import { checkMissedLogs, expireStaleMissedLogAlerts } from '@/server/services/missed-log.service';
import { refreshAllBills } from '@/server/services/utilities.service';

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
  const today = todayFarm();
  const results: Record<string, unknown> = { dateKey };

const [generated, reminded, overdueTasks, lowStockAlerts] = await Promise.all([
  generateUpcomingTasks().catch(() => 0),
  sendTaskReminders().catch(() => 0),
  markOverdueTasks().catch(() => 0),
  checkLowStockAlerts().catch(() => 0),
]);
results.lowStockAlerts = lowStockAlerts;

  const pmRun = await runOncePerDay('missed_pm', `${dateKey}:PM`, async () => {
    const pm = await checkMissedLogs('PM', '19:00 WAT', today);

    // Only invoices that are not yet flagged OVERDUE, so each invoice alerts once (not every evening). An invoice is
    // overdue after its due day has passed (Lagos day), not at the start of the due day.
    const candidates = await prisma.sale.findMany({
      where: { status: { in: ['UNPAID', 'PARTIAL'] }, dueDate: { lt: new Date() } },
      include: {
        batch: { select: { id: true, pond: { select: { site: { select: { farmId: true } } } } } },
        referralSite: { select: { farmId: true } },
      },
    });
    const overdue = candidates.filter((s) => s.dueDate && isInvoiceOverdue(s.dueDate, today));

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
    return { checked: pm.checked, overdue: overdue.length };
  });
  if (pmRun.value) { results.pmChecked = pmRun.value.checked; results.overdue = pmRun.value.overdue; }
  if (pmRun.error) results.pmError = pmRun.error;

  // Nightly: keep unpaid rent/power bills and shared-expense allocations current (paid bills are never touched).
  const nightly = await runOncePerDay('bills_refresh', `${dateKey}:BILLS`, async () => ({
    expiredMissedLogAlerts: await expireStaleMissedLogAlerts(3),
    bills: await refreshAllBills(today),
  }));
  if (nightly.value) Object.assign(results, nightly.value);
  if (nightly.error) results.billsError = nightly.error;

  results.cronWatch = await raiseCronAlerts().catch(() => null);
  results.whatsapp = await drainQueue(25);
  return NextResponse.json({ ok: true, ...results });
}
