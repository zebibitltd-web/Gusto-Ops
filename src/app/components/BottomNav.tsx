'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const ICON = (d: string) => <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d={d} /></svg>;
const TABS = [
  { href: '/dashboard', label: 'Today', icon: ICON('M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6') },
  { href: '/batches', label: 'Batches', icon: ICON('M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10') },
  { href: '/tasks', label: 'Tasks', icon: ICON('M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4') },
  { href: '/sales', label: 'Sales', icon: ICON('M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z') },
];

/** Thumb-reach tab bar for phones. "More" opens the existing menu drawer. */
export function BottomNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t border-slate-200 pb-[env(safe-area-inset-bottom)]">
      <ul className="grid grid-cols-5">
        {TABS.map(t => {
          const active = pathname === t.href || pathname.startsWith(`${t.href}/`);
          return (
            <li key={t.href}>
              <Link href={t.href} aria-current={active ? 'page' : undefined} className={`flex flex-col items-center justify-center gap-0.5 min-h-14 text-[11px] font-medium ${active ? 'text-teal-700' : 'text-slate-500'}`}>
                {t.icon}{t.label}
              </Link>
            </li>
          );
        })}
        <li>
          <button type="button" onClick={() => window.dispatchEvent(new Event('gusto:open-menu'))} className="flex flex-col items-center justify-center gap-0.5 min-h-14 w-full text-[11px] font-medium text-slate-500">
            {ICON('M4 6h16M4 12h16M4 18h16')}More
          </button>
        </li>
      </ul>
    </nav>
  );
}
