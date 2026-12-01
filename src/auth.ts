import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { authConfig } from './auth.config';
import { formatPhone } from '@/lib/utils/phone';

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: { phone: {}, pin: {} },
      async authorize(c: any, request: any) {
        const phone = formatPhone(String(c?.phone ?? '').trim());
        const pin = String(c?.pin ?? '');
        if (!phone || !pin) return null;

        // FIX C1: Properly extract IP from the request object
        const ip = request?.headers?.get?.('x-forwarded-for')?.split(',')[0].trim() || 'unknown';

        const [phoneOk, ipOk] = await Promise.all([
          rateLimit(`login:ph:${phone}`, 5, 60_000),
          rateLimit(`login:ip:${ip}`, 20, 60_000),
        ]);
        if (!phoneOk.ok || !ipOk.ok) return null;

        const user = await prisma.user.findUnique({ where: { phone } });
        if (!user || !user.active) return null;
        if (!(await bcrypt.compare(pin, user.pinHash))) return null;

        return {
          id: user.id, name: user.name, role: user.role,
          farmId: user.farmId, siteId: user.siteId,
          mustChangePin: user.mustChangePin,
        } as any;
      },
    }),
  ],
});
