'use server';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { audit } from '@/lib/audit';
import { isWeakPin } from '@/lib/pin-rules';
import { ok, err, type ActionResult } from '@/lib/types/action-result';

const schema = z
  .object({
    currentPin: z.string().min(4).max(12),
    newPin: z.string().min(4).max(12),
    confirmPin: z.string().min(4).max(12),
  })
  .refine(d => d.newPin === d.confirmPin, { message: 'PINs do not match', path: ['confirmPin'] })
  .refine(d => !isWeakPin(d.newPin), { message: 'Choose a PIN that is not a repeated or sequential number', path: ['newPin'] })
  .refine(d => d.newPin !== d.currentPin, { message: 'New PIN must differ from current', path: ['newPin'] });

export async function changePin(input: unknown): Promise<ActionResult<{ ok: true }>> {
  const session = await auth();
  if (!session?.user) return err('unauthorized', 'Sign in required');

  const { ok: rlOk } = await rateLimit(`chpin:${session.user.id}`, 5, 60_000);
  if (!rlOk) return err('rate_limited', 'Too many attempts — try again in 60 seconds');

  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message, String(p.error.issues[0].path[0] ?? ''));

  const user = await prisma.user.findUnique({ where: { id: session.user.id } });
  if (!user) return err('not_found', 'User missing');
  if (!(await bcrypt.compare(p.data.currentPin, user.pinHash))) {
    return err('bad_pin', 'Current PIN incorrect', 'currentPin');
  }

  const pinHash = await bcrypt.hash(p.data.newPin, 10);
  await prisma.user.update({ where: { id: user.id }, data: { pinHash, mustChangePin: false, sessionVersion: { increment: 1 } } }); // ends every other signed-in device
  await audit('User', user.id, 'change_pin', user.id, null, { changedAt: new Date() });
  return ok({ ok: true });
}
