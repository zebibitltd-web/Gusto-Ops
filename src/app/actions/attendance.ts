'use server';
import { getSessionScope } from '@/lib/sites';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';
import { recordCheckIn, recordCheckOut } from '@/server/services/attendance.service';

export async function checkIn(): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  try {
    const log = await recordCheckIn(scope);
    revalidatePath('/dashboard'); revalidatePath('/team/performance');
    return ok({ id: log.id });
  } catch (e) { return err('validation', (e as Error).message); }
}

export async function checkOut(): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  try {
    const log = await recordCheckOut(scope);
    revalidatePath('/dashboard'); revalidatePath('/team/performance');
    return ok({ id: log.id });
  } catch (e) { return err('not_found', (e as Error).message); }
}
