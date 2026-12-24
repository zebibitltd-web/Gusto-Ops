import { prisma } from '@/lib/prisma';

/**
 * Runs `fn` once per (job, dateKey). The day is claimed first so two overlapping calls do not both run it; if `fn` fails the
 * claim is released so the next call retries, and the failure is returned instead of being lost.
 */
export async function runOncePerDay<T>(job: string, dateKey: string, fn: () => Promise<T>):
  Promise<{ ran: boolean; value?: T; error?: string }> {
  const claimed = await prisma.cronRun
    .create({ data: { job, dateKey } })
    .then(() => true)
    .catch((e: { code?: string }) => e.code !== 'P2002');
  if (!claimed) return { ran: false };
  try {
    return { ran: true, value: await fn() };
  } catch (e) {
    await prisma.cronRun.deleteMany({ where: { job, dateKey } }).catch(() => undefined);
    return { ran: true, error: String((e as Error)?.message ?? e) };
  }
}
