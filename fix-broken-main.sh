#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "▶ 1. Forcing Schema Update"
# Check if enum exists, if not, append it
if ! grep -q "enum ExpenseStatus" prisma/schema.prisma; then
  cat >> prisma/schema.prisma << 'EOF'
enum ExpenseStatus {
  PENDING
  APPROVED
  REJECTED
}
EOF
fi

# Ensure the status field is in the Expense model
if ! grep -q "status       ExpenseStatus" prisma/schema.prisma; then
  awk '/^model Expense {/,/^}/ { 
    if ($0 ~ /createdAt    DateTime @default\(now\(\)\)/) {
      print $0
      print "  status       ExpenseStatus @default(APPROVED)"
    } else {
      print $0
    }
  } !/^model Expense {/,/^}/ { print }' prisma/schema.prisma > prisma/schema.prisma.tmp && mv prisma/schema.prisma.tmp prisma/schema.prisma
fi

echo "  ▶ Pushing schema directly to database (bypasses drift)..."
npx prisma db push
npx prisma generate
echo "  ✓ Database and Client updated"

echo "▶ 2. Restoring Missing Expense Actions"
cat > src/app/actions/expenses.ts << 'EOF_EXP'
'use server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

export async function createExpense(input: unknown): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  
  const schema = z.object({
    siteId: z.string().optional().nullable(),
    category: z.string().min(1).max(50),
    amount: z.number().positive(),
    note: z.string().max(500).optional(),
    date: z.string(),
  });
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  try {
    const isHand = scope.role === 'FARM_HAND';
    
    const expense = await prisma.expense.create({
      data: {
        farmId: scope.farmId,
        siteId: p.data.siteId || scope.siteId || scope.siteIds[0] || null,
        category: p.data.category,
        amount: p.data.amount,
        note: p.data.note ?? null,
        date: new Date(p.data.date),
        recordedById: scope.userId,
        status: isHand ? 'PENDING' : 'APPROVED',
      },
    });
    await audit('Expense', expense.id, 'create', scope.userId, null, expense);
    revalidatePath('/expenses');
    revalidatePath('/dashboard');
    return ok({ id: expense.id });
  } catch (e) {
    return err('db_error', 'Internal error');
  }
}

export async function approveExpense(id: string): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');

  try {
    await prisma.expense.update({
      where: { id, farmId: scope.farmId },
      data: { status: 'APPROVED' },
    });
    await audit('Expense', id, 'approve', scope.userId, null, null);
    revalidatePath('/expenses');
    revalidatePath('/dashboard');
    return ok({ id });
  } catch (e) {
    return err('db_error', 'Internal error');
  }
}

export async function rejectExpense(id: string): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');

  try {
    await prisma.expense.update({
      where: { id, farmId: scope.farmId },
      data: { status: 'REJECTED' },
    });
    await audit('Expense', id, 'reject', scope.userId, null, null);
    revalidatePath('/expenses');
    revalidatePath('/dashboard');
    return ok({ id });
  } catch (e) {
    return err('db_error', 'Internal error');
  }
}
EOF_EXP

echo "▶ 3. Running typecheck..."
if npm run typecheck; then
  echo "✓ Typecheck passed!"
else
  echo "✗ Typecheck failed. Do NOT push."
  exit 1
fi