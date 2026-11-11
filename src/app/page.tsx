import { auth } from '@/auth';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default async function RootPage() {
  const session = await auth();
  redirect(session?.user ? '/dashboard' : '/login');
}
