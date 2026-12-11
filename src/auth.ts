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
          id: user.id, 
          name: user.name, 
          role: user.role,
          farmId: user.farmId, 
          siteId: user.siteId,
          mustChangePin: user.mustChangePin,
          sessionVersion: user.sessionVersion, // Required for the security check
        } as any;
      },
    }),
  ],
  callbacks: {
    ...authConfig.callbacks,
    async jwt(params: any) {
      let token = params.token;
      
      if (params.user) {
        // 1. Restore the initial token setup (This was missing and caused the redirect loop)
        token.id = (params.user as any).id;
        token.role = (params.user as any).role;
        token.farmId = (params.user as any).farmId;
        token.siteId = (params.user as any).siteId;
        token.mustChangePin = (params.user as any).mustChangePin;
        
        // 2. Add the session version
        token.sessionVersion = (params.user as any).sessionVersion;
      } else if (token?.id) {
        // 3. Verify session version on subsequent requests (Kicks out fired users)
        const dbUser = await prisma.user.findUnique({ 
          where: { id: token.id as string },
          select: { active: true, role: true, mustChangePin: true, sessionVersion: true }
        });
        
        if (!dbUser || !dbUser.active || dbUser.sessionVersion !== token.sessionVersion) {
          return null; // Invalidate session completely
        }
        
        // Update token with any fresh DB data
        token.role = dbUser.role;
        token.mustChangePin = dbUser.mustChangePin;
      }
      
      return token;
    }
  }
});
