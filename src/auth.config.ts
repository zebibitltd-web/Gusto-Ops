import type { NextAuthConfig } from 'next-auth';

/** Roles that can see costs and money data sign out after this long without activity; farm hands keep the long session. */
export const IDLE_LIMIT_MS = 12 * 60 * 60 * 1000;
const STAMP_EVERY_MS = 5 * 60 * 1000;

/** Returns the token with a fresh activity stamp, or null if a non-farm-hand has been idle too long. Edge-safe (no DB). */
export function applyIdleLimit(token: any, now: number = Date.now()): any | null {
  if (!token) return token;
  const last = typeof token.lastActive === 'number' ? token.lastActive : now;
  if (token.role && token.role !== 'FARM_HAND' && now - last > IDLE_LIMIT_MS) return null;
  if (!token.lastActive || now - last > STAMP_EVERY_MS) token.lastActive = now;
  return token;
}

export const authConfig = {
  trustHost: true, // <--- REQUIRED FOR VERCEL
  pages: { signIn: '/login' },
  session: {
    strategy: 'jwt' as const,
    maxAge: 7 * 24 * 60 * 60,
    updateAge: 24 * 60 * 60,
  },
  callbacks: {
    async jwt({ token, user }: any) {
      if (user) {
        token.id = (user as any).id;
        token.role = (user as any).role;
        token.farmId = (user as any).farmId;
        token.siteId = (user as any).siteId;
        token.mustChangePin = (user as any).mustChangePin;
        token.sessionVersion = (user as any).sessionVersion ?? 0;
        token.lastActive = Date.now();
        return token;
      }
      return applyIdleLimit(token);
    },
    async session({ session, token }: any) {
      session.user.id = token.id as string;
      session.user.role = token.role as any;
      session.user.farmId = token.farmId as string;
      session.user.siteId = token.siteId as string;
      (session.user as any).mustChangePin = token.mustChangePin === true;
      return session;
    },
    authorized({ auth, request }: any) {
      const isLoggedIn = !!auth?.user;
      const { pathname } = request.nextUrl;

      if (pathname === '/login') {
        if (isLoggedIn) return Response.redirect(new URL('/dashboard', request.nextUrl));
        return true;
      }
      if (!isLoggedIn) return false;

      const mustChangePin = (auth.user as any)?.mustChangePin === true;
      if (mustChangePin && !pathname.startsWith('/settings') && !pathname.startsWith('/api')) {
        return Response.redirect(new URL('/settings/pin', request.nextUrl));
      }

      if (pathname.startsWith('/admin') && (auth.user as any)?.role !== 'OWNER') {
        return Response.redirect(new URL('/dashboard', request.nextUrl));
      }
      return true;
    },
  },
  providers: [],
} satisfies NextAuthConfig;
