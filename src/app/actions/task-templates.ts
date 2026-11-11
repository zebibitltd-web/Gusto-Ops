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

const createSchema = z.object({
  siteId: z.string(),
  pondId: z.string().optional().nullable(),
  title: z.string().min(1).max(200),
  description: z.string().max(1000).optional(),
  type: z.enum([
    'WEIGH', 'POND_CLEANING', 'SORTING', 'MEDICATION', 'WATER_TEST',
    'FEED_DELIVERY', 'EQUIPMENT_MAINTENANCE', 'HARVEST_PREP', 'CUSTOM',
  ]),
  recurrence: z.enum(['EVERY_N_DAYS', 'WEEKLY']),
  intervalDays: z.number().int().min(1).max(365).optional(),
  dayOfWeek: z.number().int().min(0).max(6).optional(),
});

export async function createTaskTemplate(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error ?? 'forbidden', 'Manager or Owner only');

  const p = createSchema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  if (!g.scope.siteIds.includes(p.data.siteId)) {
    return err('forbidden', 'Site not in your scope');
  }

  if (p.data.recurrence === 'EVERY_N_DAYS' && !p.data.intervalDays) {
    return err('validation', 'Interval days required for EVERY_N_DAYS');
  }
  if (p.data.recurrence === 'WEEKLY' && p.data.dayOfWeek === undefined) {
    return err('validation', 'Day of week required for WEEKLY');
  }

  try {
    const template = await prisma.taskTemplate.create({
      data: {
        siteId: p.data.siteId,
        pondId: p.data.pondId ?? null,
        title: p.data.title,
        description: p.data.description ?? null,
        type: p.data.type,
        recurrence: p.data.recurrence,
        intervalDays: p.data.recurrence === 'EVERY_N_DAYS' ? p.data.intervalDays : null,
        dayOfWeek: p.data.recurrence === 'WEEKLY' ? p.data.dayOfWeek : null,
        active: true,
      },
    });
    await audit('TaskTemplate', template.id, 'create', g.scope.userId, null, template);
    revalidatePath('/tasks/templates');
    return ok({ id: template.id });
  } catch (e: any) {
    return err('db_error', (e as Error).message);
  }
}

export async function toggleTaskTemplate(input: {
  templateId: string;
  active: boolean;
}): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error ?? 'forbidden', 'Manager or Owner only');

  const template = await prisma.taskTemplate.findUnique({ where: { id: input.templateId } });
  if (!template) return err('not_found', 'Template not found');
  if (!g.scope.siteIds.includes(template.siteId)) return err('forbidden', 'Wrong site');

  try {
    await prisma.taskTemplate.update({
      where: { id: input.templateId },
      data: { active: input.active },
    });
    await audit('TaskTemplate', input.templateId, input.active ? 'activate' : 'deactivate', g.scope.userId, null, null);
    revalidatePath('/tasks/templates');
    return ok({ id: input.templateId });
  } catch (e: any) {
    return err('db_error', (e as Error).message);
  }
}

export async function deleteTaskTemplate(id: string): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error ?? 'forbidden', 'Manager or Owner only');

  const template = await prisma.taskTemplate.findUnique({ where: { id } });
  if (!template) return err('not_found', 'Template not found');
  if (!g.scope.siteIds.includes(template.siteId)) return err('forbidden', 'Wrong site');

  try {
    await prisma.taskTemplate.update({
      where: { id },
      data: { active: false },
    });
    await audit('TaskTemplate', id, 'soft_delete', g.scope.userId, null, null);
    revalidatePath('/tasks/templates');
    return ok({ id });
  } catch (e: any) {
    return err('db_error', (e as Error).message);
  }
}
