'use client';
import { useRouter, useSearchParams } from 'next/navigation';

export function SiteFilter({ sites }: { sites: { id: string, name: string }[] }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const currentSite = searchParams.get('site') || 'all';

  function handleChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const val = e.target.value;
    // Keep every other filter (date range, month, ...) when the site changes.
    const next = new URLSearchParams(searchParams.toString());
    if (val === 'all') next.delete('site'); else next.set('site', val);
    const qs = next.toString();
    router.push(qs ? `${window.location.pathname}?${qs}` : window.location.pathname);
  }

  return (
    <div className="flex items-center gap-2">
      <label className="text-sm font-medium text-slate-600 hidden sm:block" htmlFor="site-filter">Filter by Site:</label>
      <select id="site-filter" value={currentSite} onChange={handleChange} className="input py-1.5 px-3 text-sm font-medium bg-white min-w-[150px]">
        <option value="all">All Sites (Farm-wide)</option>
        {sites.map(s => (
          <option key={s.id} value={s.id}>{s.name}</option>
        ))}
      </select>
    </div>
  );
}
