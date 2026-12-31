import NextAuth from 'next-auth';
import { authConfig } from '@/auth.config';

export default NextAuth(authConfig).auth;

export const config = {
  // Exclude API routes, Next.js static files, the login page and the public invoice check (/verify)
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|login|verify).*)'],
};
