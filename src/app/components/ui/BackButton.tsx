'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

const ICON = <svg aria-hidden className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>;
const CLASS = 'inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors min-h-[44px] -ml-1 px-1';

/**
 * Back to the parent page. With `href` it always goes to that page (predictable on deep links, refreshes and new
 * tabs, where browser history is empty); the label names the destination. Without `href` it uses browser history.
 */
export function BackButton({ href, label }: { href?: string; label?: string }) {
  const router = useRouter();
  const text = label ? `Back to ${label}` : 'Back';
  if (href) return <Link href={href} className={CLASS}>{ICON}{text}</Link>;
  return <button type="button" onClick={() => router.back()} className={CLASS}>{ICON}{text}</button>;
}
