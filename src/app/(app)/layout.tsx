import { auth } from '@/auth';
import { redirect } from 'next/navigation';
import { Nav } from '@/app/components/Nav';
import { Sidebar } from '@/app/components/Sidebar';
import { QueueOwner } from '@/app/components/QueueOwner';
import { AutoLabels } from '@/app/components/ui/AutoLabels';
import { AutoTableLabels } from '@/app/components/ui/AutoTableLabels';
import { BottomNav } from '@/app/components/BottomNav';
import { DialogHost } from '@/app/components/ui/DialogHost';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user) redirect('/login');

  return (
    <div className="flex min-h-screen bg-slate-50">
      <QueueOwner userId={session.user.id} />
      <AutoLabels />
      <AutoTableLabels />
      {/* Desktop Sidebar */}
      <Sidebar session={session} />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-screen">
        <Nav />
        <main className="flex-1 p-4 pb-24 sm:p-6 sm:pb-24 md:pb-6 lg:p-8">
          <div className="max-w-7xl mx-auto">
            {children}
            <DialogHost />
          </div>
        </main>
      </div>
      <BottomNav />
    </div>
  );
}
