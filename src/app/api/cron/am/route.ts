import { NextResponse } from 'next/server';
import { runOncePerDay } from '@/lib/cron-claim';
import { prisma } from '@/lib/prisma';
import { watDateKey, todayFarm } from '@/lib/utils/date';
import { raiseCronAlerts } from '@/server/services/cron-watch.service';
import { raiseWeighInAlerts } from '@/server/services/weigh-in-alert.service';
import { drainQueue } from '@/server/services/whatsapp.service';
import { generateUpcomingTasks, sendTaskReminders, markOverdueTasks } from '@/server/services/task.service';
import { checkLowStockAlerts } from '@/server/services/inventory.service';
import { checkMissedLogs, checkProlongedHolds } from '@/server/services/missed-log.service';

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


  const am = await runOncePerDay('missed_am', `${dateKey}:AM`, async () => ({
    checked: (await checkMissedLogs('AM', '10:00 WAT', today)).checked,
    holds: await checkProlongedHolds(today),
  }));
  if (am.value) { results.amChecked = am.value.checked; results.holdAlerts = am.value.holds; }
  if (am.error) results.amError = am.error;

  results.cronWatch = await raiseCronAlerts().catch(() => null);
  results.weighIns = await raiseWeighInAlerts(today).catch(() => null);
  results.whatsapp = await drainQueue(25);
  return NextResponse.json({ ok: true, ...results });
}
