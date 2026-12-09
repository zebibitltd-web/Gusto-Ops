import Link from 'next/link';
import { prisma } from '@/lib/prisma';
import { NavLinks } from './NavLinks';

export async function Sidebar({ session }: { session: any }) {
  let farm = null;
  
  // FIX: Wrap in try/catch so Neon timeouts don't crash the whole layout
  try {
    farm = await prisma.farm.findUnique({ 
      where: { id: session.user.farmId }, 
      select: { name: true, logoUrl: true } 
    });
  } catch (error) {
    console.error('Failed to load farm details in sidebar', error);
  }

  return (
    <aside className="hidden md:flex flex-col w-64 bg-white border-r border-slate-200 h-screen sticky top-0 overflow-y-auto shrink-0">
      <div className="p-6 flex items-center gap-3 border-b border-slate-100">
        {farm?.logoUrl ? (
          <img src={farm.logoUrl} alt={farm.name} className="w-10 h-10 rounded-xl object-cover border border-slate-200" />
        ) : (
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-teal-500 to-teal-700 flex items-center justify-center text-white font-bold text-lg shadow-sm">G</div>
        )}
        <div>
          <div className="font-bold text-slate-900 leading-tight truncate w-40">{farm?.name || 'Gusto Ops'}</div>
          <div className="text-xs text-slate-500 capitalize">{session.user.role.toLowerCase()}</div>
        </div>
      </div>
      
      <div className="flex-1 py-6 px-3">
        <NavLinks role={session.user.role} vertical />
      </div>
    </aside>
  );
}
