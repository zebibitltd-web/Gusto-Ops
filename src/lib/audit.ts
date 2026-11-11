import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';

/**
 * Audit helper. Pass `tx` when calling inside a transaction to avoid
 * a second connection (which deadlocks on Neon's pooled connection).
 */
export async function audit(
  entity: string,
  entityId: string,
  action: string,
  userId: string | null,
  before: unknown,
  after: unknown,
  ip?: string,
  tx?: Prisma.TransactionClient,
) {
  const client = tx ?? prisma;
  await client.auditLog.create({
    data: { entity, entityId, action, userId, ip, beforeJson: before as any, afterJson: after as any },
  });
}
