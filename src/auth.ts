import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { authConfig, applyIdleLimit } from './auth.config';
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

        const ip = request?.headers?.get?.('x-forwarded-for')?.split(',')[0].trim() || 'unknown';

        const [phoneOk, ipOk] = await Promise.all([
          rateLimit(`login:ph:${phone}`, 5, 60_000),
          rateLimit(`login:ip:${ip}`, 20, 60_000),
        ]);
        if (!phoneOk.ok || !ipOk.ok) return null;

        try {
          const user = await prisma.user.findUnique({ where: { phone } });
          if (!user || !user.active) return null;

          // Database-backed lockout: works even when the Redis rate limiter is not configured (it fails open).
          // 10 wrong PINs in 15 minutes locks the account for the rest of that window.
          const since = new Date(Date.now() - 15 * 60_000);
          const failures = await prisma.auditLog.count({
            where: { entity: 'User', entityId: user.id, action: 'login_failed', createdAt: { gte: since } },
          });
          if (failures >= 10) return null;

          if (!(await bcrypt.compare(pin, user.pinHash))) {
            await prisma.auditLog.create({ data: { entity: 'User', entityId: user.id, action: 'login_failed', userId: user.id, ip } }).catch(() => {});
            return null;
          }

          return {
            id: user.id, 
            name: user.name, 
            role: user.role,
            farmId: user.farmId, 
            siteId: user.siteId,
            mustChangePin: user.mustChangePin,
            sessionVersion: user.sessionVersion ?? 0,
          } as any;
        } catch (error) {
          console.error("Login DB Error:", error);
          return null;
        }
      },
    }),
  ],
  callbacks: {
    ...authConfig.callbacks,
    async jwt(params: any) {
      let token = params.token;
      
      // Initial Login
      if (params.user) {
        token.id = (params.user as any).id;
        token.role = (params.user as any).role;
        token.farmId = (params.user as any).farmId;
        token.siteId = (params.user as any).siteId;
        token.mustChangePin = (params.user as any).mustChangePin;
        token.sessionVersion = (params.user as any).sessionVersion ?? 0;
        token.lastActive = Date.now();
        token.checkedAt = Date.now();
        return token;
      }

      // Subsequent requests: managers/owners expire after 12 h idle (farm hands keep the 7-day session)
      if (token?.id) {
        token = applyIdleLimit(token);
        if (!token) return null;
        try {
          const dbUser = await prisma.user.findUnique({ 
            where: { id: token.id as string },
            select: { active: true, role: true, mustChangePin: true, sessionVersion: true }
          });
          
          if (!dbUser || !dbUser.active) {
            return null; // Kick out if user deleted or deactivated
          }

          const dbVersion = dbUser.sessionVersion ?? 0;
          const tokenVersion = token.sessionVersion ?? 0;
          
          if (dbVersion !== tokenVersion) {
            return null; // Kick out if session version changed
          }
          
          token.role = dbUser.role;
          token.mustChangePin = dbUser.mustChangePin;
          token.checkedAt = Date.now();
        } catch (error) {
          // If the database is briefly unreachable, keep people working (a farm hand mid-task) for up to 30 minutes since the
          // last successful check; after that, a deactivated or reset account must not stay signed in on a stale token.
          console.error("JWT DB check failed:", error);
          const last = typeof token.checkedAt === 'number' ? token.checkedAt : 0;
          if (Date.now() - last > 30 * 60_000) return null;
        }
      }
      
      return token;
    }
  }
});
