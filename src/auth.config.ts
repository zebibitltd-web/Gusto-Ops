import type { NextAuthConfig } from 'next-auth';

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
      }
      return token;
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
