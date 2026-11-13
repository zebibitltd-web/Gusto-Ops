'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const isActive =
    href === '/dashboard'
      ? pathname === href
      : pathname === href || pathname.startsWith(href + '/');

  return (
    <Link
      href={href}
      className={
        isActive
          ? 'px-3 py-1.5 rounded-md text-sm font-medium text-teal-700 bg-teal-50 transition-colors'
          : 'px-3 py-1.5 rounded-md text-sm text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors'
      }
    >
      {children}
    </Link>
  );
}
