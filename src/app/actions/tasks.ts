'use server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

async function requireManagerOrOwner() {
  const scope = await getSessionScope();
  if (!scope) return { error: 'unauthorized' as const };
  if (scope.role !== 'OWNER' && scope.role !== 'MANAGER') {
    return { error: 'forbidden' as const };
  }
  return { scope };
}

// ============================================================
// CREATE
// ============================================================

const createSchema = z.object({
  siteId: z.string(),
  pondId: z.string().optional().nullable(),
  batchId: z.string().optional().nullable(),
  title: z.string().min(1).max(200),
  description: z.string().max(1000).optional(),
  type: z.enum([
    'WEIGH', 'POND_CLEANING', 'SORTING', 'MEDICATION', 'WATER_TEST',
    'FEED_DELIVERY', 'EQUIPMENT_MAINTENANCE', 'HARVEST_PREP', 'CUSTOM',
  ]),
  dueAt: z.string(),
  assignedToId: z.string().optional().nullable(),
  dependsOnTaskId: z.string().optional().nullable(),
});

export async function createTask(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error ?? 'forbidden', g.error === 'forbidden' ? 'Manager or Owner only' : 'Sign in');

  const p = createSchema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  if (!g.scope.siteIds.includes(p.data.siteId)) {
    return err('forbidden', 'Site not in your scope');
  }

  // The pond and batch must belong to this site (a pasted id from another site or farm is refused).
  if (p.data.pondId) {
    const pond = await prisma.pond.findUnique({ where: { id: p.data.pondId }, select: { siteId: true } });
    if (!pond || pond.siteId !== p.data.siteId) return err('validation', 'That pond is not in this site');
  }
  if (p.data.batchId) {
    const batch = await prisma.batch.findUnique({ where: { id: p.data.batchId }, select: { pond: { select: { siteId: true } } } });
    if (!batch || batch.pond.siteId !== p.data.siteId) return err('validation', 'That batch is not in this site');
  }

  if (p.data.assignedToId) {
    const assignee = await prisma.user.findUnique({ where: { id: p.data.assignedToId } });
    if (!assignee || assignee.farmId !== g.scope.farmId || !assignee.active) {
      return err('validation', 'Invalid assignee');
    }
  }

  if (p.data.dependsOnTaskId) {
    const dep = await prisma.task.findUnique({ where: { id: p.data.dependsOnTaskId } });
    if (!dep || dep.siteId !== p.data.siteId) {
      return err('validation', 'Dependency task not found in this site');
    }
  }

  try {
    const task = await prisma.task.create({
      data: {
        siteId: p.data.siteId,
        pondId: p.data.pondId ?? null,
        batchId: p.data.batchId ?? null,
        title: p.data.title,
        description: p.data.description ?? null,
        type: p.data.type,
        dueAt: new Date(p.data.dueAt),
        assignedToId: p.data.assignedToId ?? null,
        dependsOnTaskId: p.data.dependsOnTaskId ?? null,
        status: 'PENDING',
        createdById: g.scope.userId,
      },
    });
    await audit('Task', task.id, 'create', g.scope.userId, null, task);
    revalidatePath('/tasks');
    revalidatePath('/dashboard');
    return ok({ id: task.id });
  } catch (e) {
    return err('db_error', 'Internal error');
  }
}

// ============================================================
// UPDATE
// ============================================================

const updateSchema = z.object({
  taskId: z.string(),
  title: z.string().min(1).max(200).optional(),
  description: z.string().max(1000).nullable().optional(),
  dueAt: z.string().optional(),
  assignedToId: z.string().nullable().optional(),
});

export async function updateTask(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error ?? 'forbidden', 'Manager or Owner only');

  const p = updateSchema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  const task = await prisma.task.findUnique({ where: { id: p.data.taskId } });
  if (!task) return err('not_found', 'Task not found');
  if (!g.scope.siteIds.includes(task.siteId)) return err('forbidden', 'Wrong site');
  if (task.status === 'COMPLETED') return err('conflict', 'Cannot edit a completed task');

  if (p.data.assignedToId !== undefined && p.data.assignedToId !== null) {
    const assignee = await prisma.user.findUnique({ where: { id: p.data.assignedToId } });
    if (!assignee || assignee.farmId !== g.scope.farmId || !assignee.active) {
      return err('validation', 'Invalid assignee');
    }
  }

  try {
    const updateData: Record<string, unknown> = {};
    if (p.data.title !== undefined) updateData.title = p.data.title;
    if (p.data.description !== undefined) updateData.description = p.data.description;
    if (p.data.dueAt !== undefined) updateData.dueAt = new Date(p.data.dueAt);
    if (p.data.assignedToId !== undefined) updateData.assignedToId = p.data.assignedToId;

    const updated = await prisma.task.update({ where: { id: p.data.taskId }, data: updateData });
    await audit('Task', p.data.taskId, 'update', g.scope.userId, task, updated);
    revalidatePath('/tasks');
    revalidatePath(`/tasks/${p.data.taskId}`);
    return ok({ id: p.data.taskId });
  } catch (e) {
    return err('db_error', 'Internal error');
  }
}

// ============================================================
// SKIP
// ============================================================

const skipSchema = z.object({
  taskId: z.string(),
  reason: z.string().max(500).optional(),
});

export async function skipTask(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error ?? 'forbidden', 'Manager or Owner only');

  const p = skipSchema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  const task = await prisma.task.findUnique({ where: { id: p.data.taskId } });
  if (!task) return err('not_found', 'Task not found');
  if (!g.scope.siteIds.includes(task.siteId)) return err('forbidden', 'Wrong site');
  if (task.status === 'COMPLETED') return err('conflict', 'Cannot skip a completed task');

  try {
    const updated = await prisma.task.update({
      where: { id: p.data.taskId },
      data: {
        status: 'SKIPPED',
        completedAt: new Date(),
        completedById: g.scope.userId,
        notes: p.data.reason ? `Skipped: ${p.data.reason}` : task.notes,
      },
    });
    await audit('Task', p.data.taskId, 'skip', g.scope.userId, task, updated);
    revalidatePath('/tasks');
    revalidatePath(`/tasks/${p.data.taskId}`);
    revalidatePath('/dashboard');
    return ok({ id: p.data.taskId });
  } catch (e) {
    return err('db_error', 'Internal error');
  }
}

// ============================================================
// ASSIGN
// ============================================================

const assignSchema = z.object({
  taskId: z.string(),
  assignedToId: z.string().nullable(),
});

export async function assignTask(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error ?? 'forbidden', 'Manager or Owner only');

  const p = assignSchema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  const task = await prisma.task.findUnique({ where: { id: p.data.taskId } });
  if (!task) return err('not_found', 'Task not found');
  if (!g.scope.siteIds.includes(task.siteId)) return err('forbidden', 'Wrong site');

  if (p.data.assignedToId !== null) {
    const assignee = await prisma.user.findUnique({ where: { id: p.data.assignedToId } });
    if (!assignee || assignee.farmId !== g.scope.farmId || !assignee.active) {
      return err('validation', 'Invalid assignee');
    }
  }

  try {
    const updated = await prisma.task.update({
      where: { id: p.data.taskId },
      data: { assignedToId: p.data.assignedToId },
    });
    await audit('Task', p.data.taskId, 'assign', g.scope.userId, task, updated);
    revalidatePath('/tasks');
    revalidatePath(`/tasks/${p.data.taskId}`);
    return ok({ id: p.data.taskId });
  } catch (e) {
    return err('db_error', 'Internal error');
  }
}
