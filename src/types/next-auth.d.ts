import 'next-auth';
import 'next-auth/jwt';

declare module 'next-auth' {
  interface Session {
    user: {
      id: string;
      role: 'OWNER' | 'MANAGER' | 'FARM_HAND';
      farmId: string;
      siteId: string;
      name?: string | null;
      mustChangePin?: boolean;
    };
  }
}
declare module 'next-auth/jwt' {
  interface JWT {
    id: string;
    role: string;
    farmId: string;
    siteId: string;
    mustChangePin?: boolean;
  }
}
