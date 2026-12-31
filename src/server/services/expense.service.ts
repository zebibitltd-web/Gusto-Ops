import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';

export interface ExpenseInput { category: string; amount: number; note?: string | null; date: string; pondId?: string | null; siteId?: string | null; receiptUrl?: string | null }
interface Scope { userId: string; farmId: string; role: string; siteId?: string | null; siteIds: string[] }
const fail = (status: number, message: string) => Object.assign(new Error(message), { status });

/** Create an expense. Resending the same clientId returns the first one, so an expense queued offline is never saved twice. */
export async function recordExpense(scope: Scope, d: ExpenseInput, clientId?: string | null) {
  const date = new Date(`${d.date}T12:00:00.000Z`);
  if (date.getTime() > Date.now() + 86_400_000) throw fail(400, 'Date cannot be in the future');
  if (clientId) {
    const existing = await prisma.expense.findUnique({ where: { clientId } });
    if (existing) {
      if (existing.recordedById !== scope.userId) throw fail(409, 'Duplicate key');
      return existing;
    }
  }
  if (d.siteId && !scope.siteIds.includes(d.siteId)) throw fail(403, 'Wrong site');
  let pondSiteId: string | null = null;
  if (d.pondId) {
    const pond = await prisma.pond.findUnique({ where: { id: d.pondId }, select: { siteId: true } });
    if (!pond || !scope.siteIds.includes(pond.siteId)) throw fail(403, 'Wrong pond');
    pondSiteId = pond.siteId;
  }
  const isHand = scope.role === 'FARM_HAND';
  try {
    const expense = await prisma.expense.create({
      data: {
        farmId: scope.farmId,
        siteId: pondSiteId ?? (d.siteId || scope.siteId || scope.siteIds[0] || null),
        pondId: d.pondId || null,
        category: d.category, amount: d.amount, note: d.note ?? null, date,
        receiptUrl: d.receiptUrl || null,
        clientId: clientId ?? null,
        recordedById: scope.userId,
        status: isHand ? 'PENDING' : 'APPROVED',
        ...(isHand ? {} : { approvedById: scope.userId, approvedAt: new Date() }),
      },
    });
    await audit('Expense', expense.id, 'create', scope.userId, null, expense);
    return expense;
  } catch (e) {
    if ((e as { code?: string }).code === 'P2002' && clientId) {
      const again = await prisma.expense.findUnique({ where: { clientId } });
      if (again && again.recordedById === scope.userId) return again;
    }
    throw e;
  }
}
